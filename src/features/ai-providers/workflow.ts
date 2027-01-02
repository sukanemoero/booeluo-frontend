import { AppError, safeError } from '../../core/errors.ts';
import { classifyProviderError, hasSecretIntent, isStagedReconcileRequired, type SecretIntent, type StagedSaveState } from './types.ts';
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

  // Never allow a second write while outcome of a previous write is unconfirmed.
  if (isStagedReconcileRequired(existingStaged)) {
    return { ok: false, state: existingStaged };
  }

  // Once a connection draft exists in partial-created state (e.g. after 403 policy denial
  // cleared the secret input), retrying without re-entering a credential must NOT report success.
  if (existingStaged.stage === 'partial-created' && !needSecretUpload) {
    const next: StagedSaveState = {
      ...existingStaged,
      error: '請先重新輸入 API Key 或 TLS 憑證再重試寫入，或點選「先保留草稿」結束本次流程。',
    };
    onStageChange(next);
    return { ok: false, state: next };
  }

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
      if (!created || !Number.isSafeInteger(created.id) || created.id < 1 || !Number.isSafeInteger(created.draftRevisionId) || created.draftRevisionId < 1) {
        throw new AppError('acceptance_unknown', '建立回應缺少有效的資源與修訂識別。');
      }
      resource = created;
      draftRevisionId = created.draftRevisionId;
    } catch (err) {
      const classified = classifyProviderError(err, 'create');
      const next: StagedSaveState = classified.category === 'conflict'
        ? { stage: 'conflict', resource: null, error: classified.message, classified }
        : classified.uncertain
          ? { stage: 'create-uncertain', error: classified.message, classified }
          : { stage: 'create-failed', error: classified.message, classified };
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
        error: '連線草稿已建立，但憑證服務未設定，尚未寫入 API Key 或 TLS 憑證。',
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
      const classified = classifyProviderError(err, 'upload');
      if (classified.uncertain) {
        // Clear in-memory secrets when outcome is uncertain so raw keys do not linger.
        onClearSecrets();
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
          error: classified.message,
          classified,
          secretCleared: true,
        };
        onStageChange(next);
        return { ok: false, state: next };
      }
      // Clear raw secrets on policy/auth denials so sensitive input does not remain in DOM.
      const shouldClear = classified.category === 'policy_denied' || classified.category === 'unauthenticated' || classified.category === 'forbidden' || classified.category === 'step_up_required';
      if (shouldClear) onClearSecrets();
      const partialMessage = classified.category === 'policy_denied'
        ? '連線草稿已建立，憑證服務拒絕寫入。請管理員檢查此連線的憑證寫入政策。'
        : `連線草稿已建立，但憑證寫入失敗（不會重複建立新資源）：${classified.message}`;
      const next: StagedSaveState = {
        stage: 'partial-created',
        resource,
        draftRevisionId: draftRevisionId ?? 0,
        error: partialMessage,
        classified,
        secretCleared: shouldClear,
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
    if (
      !finalized ||
      finalized.id !== resource.id ||
      finalized.kind !== resource.kind ||
      finalized.state === 'archived' ||
      finalized.generation !== resource.generation + 1 ||
      finalized.activeRevisionId !== resource.activeRevisionId ||
      !Number.isSafeInteger(finalized.draftRevisionId) ||
      finalized.draftRevisionId < 1
    ) {
      throw new AppError('acceptance_unknown', '修訂回應的資源識別或版本與預期不符，請重新查證狀態。');
    }
    onStageChange({ stage: 'idle' });
    return { ok: true, resource: finalized, draftRevisionId: finalized.draftRevisionId };
  } catch (err) {
    const classified = classifyProviderError(err, 'revise');
    const next: StagedSaveState = {
      stage: 'upload-confirmed-pending-finalize',
      resource,
      draftRevisionId,
      receipt,
      classified,
      uncertain: classified.uncertain,
      error: classified.category === 'conflict'
        ? `憑證已儲存為 v${receipt.credentialVersion}，但修訂套用發生版本衝突（409）。請重新載入最新狀態後再補完套用（不需重傳憑證）。`
        : classified.uncertain
          ? `憑證已儲存為 v${receipt.credentialVersion}，但修訂套用結果尚未確認。請先至已建立草稿查證，避免重複儲存（不需重傳憑證）。`
          : `憑證已儲存為 v${receipt.credentialVersion}，但修訂套用失敗（${classified.message}）。可重試套用修訂（不會重複寫入憑證）。`,
    };
    onStageChange(next);
    return { ok: false, state: next };
  }
}
