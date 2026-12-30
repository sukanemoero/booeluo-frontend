import { AppError, safeError } from '../../core/errors.ts';
import { hasSecretIntent, type SecretIntent, type StagedSaveState } from './types.ts';
import type { CoreRegistryAPI, CoreResource, CoreResourceKind } from '../core-registry/index.ts';
import type { CredentialsAPI, CredentialUploadResult } from '../../infrastructure/http/credentials.ts';

export function buildCreateSettings(kind: CoreResourceKind, canonical: Record<string, unknown>): Record<string, unknown> {
  const settings: Record<string, unknown> = { ...canonical };
  if (kind === 'connection' && settings.protocol !== 'http-json') {
    // Core allocates the immutable owned credential_ref on create. Never send a
    // client-invented ref or credential_version on initial draft creation.
    delete settings.credential_ref;
    delete settings.credential_version;
    // Provide a valid placeholder ref only if Core requires non-empty on create?
    // Core Registry#create! overwrites credential_ref with allocated_cred.credential_ref,
    // and RegistryConfig validates format before save; let's check Core:
    // Core::Registry#create! merges "credential_ref" => allocated_cred.credential_ref
    // BEFORE calling append! -> RegistryConfig.validate!.
  }
  return settings;
}

// The editor may show the active revision even if a newer draft exists.
// Never substitute an unseen draft for the revision loaded in the editor.
export function activationTarget(resource: CoreResource | null, loaded: number | null) {
  return resource && resource.state !== 'archived' && loaded !== null && Number.isSafeInteger(loaded) &&
    loaded > 0 && loaded !== resource.activeRevisionId ? loaded : null;
}

type RevisionAPI = Pick<CoreRegistryAPI, 'createRevision' | 'activateRevision' | 'getResource'>;
type SettingsChange = Omit<Parameters<RevisionAPI['createRevision']>[1], 'generation'>;

export async function saveExistingRevision(api: RevisionAPI, current: CoreResource, changes: SettingsChange, apply: boolean) {
  const saved = await api.createRevision(current.id, { ...changes, generation: current.generation });
  if (saved.id !== current.id || saved.kind !== current.kind || saved.state === 'archived' ||
      saved.generation !== current.generation + 1 || saved.activeRevisionId !== current.activeRevisionId ||
      activationTarget(saved, saved.draftRevisionId) === null) {
    throw new AppError('acceptance_unknown', '無法確認新修訂，請重新載入版本紀錄，避免重複儲存。');
  }
  if (!apply) return { saved, activated: null, activationError: null };
  const matches = (value: CoreResource) => value.id === saved.id && value.kind === saved.kind &&
    value.state === 'active' && value.activeRevisionId === saved.draftRevisionId && value.generation === saved.generation + 1;
  try {
    const activated = await api.activateRevision(saved.id, {
      generation: saved.generation, revision_id: saved.draftRevisionId,
    });
    if (!matches(activated)) throw new AppError('acceptance_unknown', '無法確認啟用版本。');
    return { saved, activated, activationError: null };
  } catch (cause) {
    // The draft exists even if activation failed. A lost response permits one
    // readback of the exact version, never an automatic second write.
    const error = safeError(cause);
    if (['acceptance_unknown', 'timeout', 'unavailable', 'offline', 'unknown'].includes(error.code)) {
      try {
        const observed = await api.getResource(saved.id);
        if (matches(observed)) return { saved, activated: observed, activationError: null };
      } catch { /* Keep the confirmed draft and report the unknown activation. */ }
      return { saved, activated: null, activationError: new AppError('acceptance_unknown', '未確認啟用結果，請重新載入查證。') };
    }
    return { saved, activated: null, activationError: error };
  }
}

export type SavePlanInput = Readonly<{
  isNew: boolean;
  resource: CoreResource | null;
  nameDraft: string;
  canonical: Record<string, unknown>;
  secretIntent: SecretIntent;
  hasExistingCredential: boolean;
  dirtyConfig: boolean;
  staged: StagedSaveState;
  dependencyId: number | null;
  bindings: Record<string, unknown>[];
}>;

export type ValidationBlock = string | null;

export function validateSavePreconditions(input: SavePlanInput): ValidationBlock {
  const trimmedName = input.nameDraft.trim();
  if (!trimmedName) return '請填寫資源顯示名稱。';
  if (trimmedName.length > 120) return '顯示名稱長度不得超過 120 字元。';
  if (/[\u0000-\u001f\u007f]/.test(trimmedName)) return '顯示名稱不可包含控制字元。';

  const isConnection = input.resource ? input.resource.kind === 'connection' : input.isNew && 'protocol' in input.canonical;
  if (isConnection) {
    const proto = input.canonical.protocol;
    const hasSecret = hasSecretIntent(input.secretIntent);
    const hasCert = Boolean(input.secretIntent.clientCertPem.trim());
    const hasKey = Boolean(input.secretIntent.clientKeyPem.trim());
    if (hasCert !== hasKey) {
      return 'Client Certificate 與 Client Private Key 必須成對提供。';
    }
    if (proto === 'http-json' && hasSecret) {
      return 'HTTP 連線不可附帶 API Key 或 TLS 憑證。';
    }
    if (hasSecret && input.hasExistingCredential && !input.secretIntent.confirmReplaceBundle) {
      return '替換現有憑證會覆蓋整組憑證（API Key、CA、mTLS），請先勾選確認整組替換。';
    }
  }
  return null;
}

export type StagedCredentialHelper = Readonly<{
  uploadIfNeeded(
    api: CoreRegistryAPI,
    credentials: CredentialsAPI | null,
    resource: CoreResource,
    secretIntent: SecretIntent,
    clearSecrets: () => void,
  ): Promise<CredentialUploadResult | null>;
}>;

export function extractCredNameOrThrow(resource: CoreResource): string {
  const ref = resource.credentialRef;
  if (!ref || !ref.startsWith('security:')) {
    throw new Error('Core 未配發有效的憑證參照（credential_ref），已中止上傳以避免錯配。');
  }
  const name = ref.slice('security:'.length);
  if (!/^[a-zA-Z0-9_-]{1,96}$/.test(name)) {
    throw new Error('憑證參照格式無效，已中止上傳。');
  }
  return name;
}

export async function runNewResourceStages(params: {
  api: CoreRegistryAPI;
  credentials: CredentialsAPI | null;
  kind: CoreResourceKind;
  name: string;
  settings: Record<string, unknown>;
  dependencyId: number | null;
  bindings: Record<string, unknown>[];
  secretIntent: SecretIntent;
  existingStaged: StagedSaveState;
  onStageChange: (state: StagedSaveState) => void;
  onClearSecrets: () => void;
}): Promise<{ ok: true; resource: CoreResource; draftRevisionId: number | null } | { ok: false; state: StagedSaveState }> {
  const { api, credentials, kind, name, settings, dependencyId, bindings, secretIntent, existingStaged, onStageChange, onClearSecrets } = params;
  const needSecretUpload = kind === 'connection' && settings.protocol !== 'http-json' && hasSecretIntent(secretIntent);

  // Stage 1: Create Core draft once (never duplicate if already created).
  let resource: CoreResource;
  let draftRevisionId: number | null = null;
  if (existingStaged.stage === 'partial-created' || existingStaged.stage === 'upload-uncertain' || existingStaged.stage === 'upload-confirmed-pending-finalize') {
    resource = existingStaged.resource;
    draftRevisionId = existingStaged.draftRevisionId;
  } else {
    onStageChange({ stage: 'creating' });
    try {
      const created = await api.createResource({
        kind,
        name: name.trim(),
        settings: buildCreateSettings(kind, settings),
        ...(dependencyId !== null ? { dependency_id: dependencyId } : {}),
        ...(bindings.length > 0 ? { bindings } : {}),
      });
      resource = created;
      draftRevisionId = created.draftRevisionId;
    } catch (err) {
      const status = err && typeof err === 'object' && 'status' in err ? (err as { status: unknown }).status : null;
      const msg = status === 409 ? '資源名稱或狀態衝突（409）。' : '建立草稿失敗，請確認欄位內容、相依修訂與權限。';
      const next: StagedSaveState = status === 409 ? { stage: 'conflict', resource: null, error: msg } : { stage: 'idle' };
      onStageChange(next);
      return { ok: false, state: next };
    }
  }

  if (!needSecretUpload && existingStaged.stage !== 'upload-confirmed-pending-finalize') {
    onStageChange({ stage: 'idle' });
    return { ok: true, resource, draftRevisionId };
  }

  // Stage 2: Write-only credential upload using Core-owned immutable ref.
  let receipt: CredentialUploadResult;
  if (existingStaged.stage === 'upload-confirmed-pending-finalize') {
    receipt = existingStaged.receipt;
  } else {
    if (!credentials) {
      const next: StagedSaveState = {
        stage: 'partial-created',
        resource,
        draftRevisionId: draftRevisionId ?? 0,
        error: '草稿已建立，但憑證服務未設定，尚未上傳 API Key / TLS。',
      };
      onStageChange(next);
      return { ok: false, state: next };
    }
    onStageChange({ stage: 'uploading', resource, draftRevisionId: draftRevisionId ?? 0 });
    let credName: string;
    try {
      credName = extractCredNameOrThrow(resource);
    } catch (err) {
      const next: StagedSaveState = {
        stage: 'partial-created',
        resource,
        draftRevisionId: draftRevisionId ?? 0,
        error: err instanceof Error ? err.message : '憑證參照無效。',
      };
      onStageChange(next);
      return { ok: false, state: next };
    }
    try {
      const operationId = `credop-new-${resource.id}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
      receipt = await credentials.upload({
        name: credName,
        resourceId: resource.id,
        apiKey: secretIntent.apiKey,
        customCaPem: secretIntent.caPem,
        clientCertPem: secretIntent.clientCertPem,
        clientKeyPem: secretIntent.clientKeyPem,
        expectedVersion: 0,
        operationId,
      });
      // Immediately clear raw secret bytes once receipt is confirmed.
      onClearSecrets();
    } catch (err) {
      const rec = err && typeof err === 'object' ? (err as { status?: unknown; code?: unknown }) : {};
      const status = typeof rec.status === 'number' ? rec.status : null;
      const code = typeof rec.code === 'string' ? rec.code : '';
      const uncertain = status === null || status === 504 || status === 502 || status === 0 || code === 'timeout' || code === 'network_error';
      if (uncertain) {
        let observedVersion: number | null = null;
        try {
          const meta = await credentials.getMetadata(credName, resource.id);
          if (meta && meta.currentVersion > 0) observedVersion = meta.currentVersion;
        } catch {
          // Metadata lookup failed; keep observedVersion null.
        }
        const next: StagedSaveState = {
          stage: 'upload-uncertain',
          resource,
          draftRevisionId: draftRevisionId ?? 0,
          observedVersion,
          error: '憑證上傳結果未確認（網路或逾時）。請先確認實際版本狀態，再決定是否重試。',
        };
        onStageChange(next);
        return { ok: false, state: next };
      }
      const next: StagedSaveState = {
        stage: 'partial-created',
        resource,
        draftRevisionId: draftRevisionId ?? 0,
        error: '草稿已建立，但憑證上傳失敗（不會重複建立新資源）。請修正後重試上傳。',
      };
      onStageChange(next);
      return { ok: false, state: next };
    }
  }

  // Stage 3: Finalize nonactive revision referencing confirmed credential version.
  onStageChange({ stage: 'finalizing', resource, draftRevisionId, receipt });
  try {
    const finalized = await api.createRevision(resource.id, {
      generation: resource.generation,
      settings: {
        ...settings,
        credential_ref: receipt.credentialRef,
        credential_version: receipt.credentialVersion,
      },
    });
    onStageChange({ stage: 'idle' });
    return { ok: true, resource: finalized, draftRevisionId: finalized.draftRevisionId };
  } catch (err) {
    const status = err && typeof err === 'object' && 'status' in err ? Number((err as { status: unknown }).status) : null;
    const next: StagedSaveState = {
      stage: 'upload-confirmed-pending-finalize',
      resource,
      draftRevisionId,
      receipt,
      error: status === 409
        ? `憑證已儲存為 v${receipt.credentialVersion}，但修訂最終化發生版本衝突（409）。請重新載入最新狀態並套用此版本。`
        : `憑證已儲存為 v${receipt.credentialVersion}，但最終化修訂失敗。請重試最終化（不需重傳憑證）。`,
    };
    onStageChange(next);
    return { ok: false, state: next };
  }
}
