import { noticeTiming } from '../../core/motion.ts';
import { inspectImpact, matchesImpact, impactSummary } from './impact.ts';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from '../../shared/navigation.tsx';
import { Icon } from '../../shared/ui/Icon.tsx';
import { CopyableValue } from '../../shared/ui/Information.tsx';
import { configFingerprint as serializeSnapshot, createDraftState, switchEditorMode, type ConfigDraftState, type EditorMode } from '../../shared/config-editor/state.ts';
import type { CredentialMetadata, CredentialsAPI } from '../../infrastructure/http/credentials.ts';
import type { CoreRegistryAPI, CoreResource } from '../core-registry/index.ts';
import { ConnectionCredentialsSection } from './ConnectionCredentialsSection.tsx';
import { GeneralForm, ModeSegmentedControl, type DependencyOption } from './GeneralForm.tsx';
import { AdvancedForm } from './AdvancedForm.tsx';
import { PermissionsTab } from './PermissionsTab.tsx';
import { RevisionsTab } from './RevisionsTab.tsx';
import { StateChip, stateLabel } from './ResourceListView.tsx';
import { RuntimeStatusPanel } from './RuntimeStatusPanel.tsx';
import {
  KIND_META,
  SECTION_TO_KIND,
  aiProvidersDetailPath,
  aiProvidersListPath,
  aiProvidersNewPath,
  aiProvidersOverviewPath,
  classifyProviderError,
  defaultSettingsForKind,
  deriveTlsSummary,
  emptySecretIntent,
  errorMessage,
  errorStatus,
  extractCredentialName,
  hasSecretIntent,
  hasUnsupportedBindingFields,
  isStagedReconcileRequired,
  normalizeBindings,
  serializeBindings,
  validateProfileBindings,
  type AIProvidersDetailTab,
  type AIProvidersSection,
  type BindingDraft,
  type ClassifiedProviderError,
  type CredentialMetaState,
  type ModelCapabilitySnapshot,
  type SecretIntent,
  type StagedSaveState,
} from './types.ts';
import { activationTarget, saveExistingRevision, runNewResourceStages, validateSavePreconditions } from './workflow.ts';

function DiagnosticDetails({ classified }: { classified: ClassifiedProviderError | undefined }) {
  if (!classified || (classified.status === null && !classified.backendCode && !classified.requestId)) return null;
  return (
    <details className="ai-diag-inline">
      <summary style={{ cursor: 'pointer' }}>檢視診斷代碼</summary>
      <div style={{ marginTop: 6, display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
        {classified.status !== null && <span>HTTP {classified.status}</span>}
        {classified.backendCode && <CopyableValue label="代碼" value={classified.backendCode} />}
        {classified.requestId && <CopyableValue label="Request ID" value={classified.requestId} />}
      </div>
    </details>
  );
}

export function ResourceDetailView({
  api,
  credentials,
  section,
  resourceId,
  initialTab = 'general',
  initialContract,
  loginHref,
  onCountsChanged, writable=false,
}: {
  writable?:boolean;
  api: CoreRegistryAPI;
  credentials: CredentialsAPI | null;
  section: AIProvidersSection;
  resourceId: number | null;
  initialTab?: AIProvidersDetailTab;
  initialContract?: 'analysis' | 'search' | undefined;
  loginHref?: ((returnTo: string) => string) | undefined;
  onCountsChanged?: (() => void) | undefined;
}) {
  const navigate = useNavigate();
  const currentLocation = useLocation();
  const isNew = resourceId === null;
  const kind = SECTION_TO_KIND[section];
  const meta = KIND_META[kind];

  const sanitizeTab = useCallback((t: AIProvidersDetailTab): AIProvidersDetailTab => {
    if (isNew && t !== 'general' && t !== 'advanced') return 'general';
    if (t === 'credentials' && kind !== 'connection') return 'general';
    if (t === 'status' && kind === 'strategy') return 'general';
    return t;
  }, [isNew, kind]);

  const tabsId = useId();
  const [focusedTab, setFocusedTab] = useState<AIProvidersDetailTab | null>(null);
  const [tab, setTab] = useState<AIProvidersDetailTab>(() => sanitizeTab(initialTab));
  const normalTabRef = useRef<'general' | 'advanced'>(initialTab === 'advanced' ? 'advanced' : 'general');
  const [resource, setResource] = useState<CoreResource | null>(null);
  const [loading, setLoading] = useState(!isNew);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editableByAcl, setCanEdit] = useState(true);
  const [manageableByAcl, setCanManage] = useState(false);
  const canEdit=writable&&editableByAcl;
  const canManage=writable&&manageableByAcl;

  const initialDefaults = defaultSettingsForKind(kind, initialContract ? { workflowContract: initialContract } : undefined);
  const [nameDraft, setNameDraft] = useState('');
  const [baseName, setBaseName] = useState('');
  const [draft, setDraft] = useState<ConfigDraftState>(() =>
    createDraftState(kind, initialDefaults, { allowPendingCredentialRef: isNew && kind === 'connection' }),
  );
  const [baseCanonicalJson, setBaseCanonicalJson] = useState(() => serializeSnapshot(initialDefaults));
  const [activeSettings, setActiveSettings] = useState<Record<string, unknown> | null>(null);
  const [loadedRevisionId, setLoadedRevisionId] = useState<number | null>(null);
  const [draftRevisionId, setDraftRevisionId] = useState<number | null>(null);

  const [dependencyId, setDependencyId] = useState('');
  const [baseDependencyId, setBaseDependencyId] = useState('');
  const [bindings, setBindings] = useState<BindingDraft[]>([]);
  const [baseBindingsJson, setBaseBindingsJson] = useState('[]');
  const [modelSnapshots, setModelSnapshots] = useState<ReadonlyMap<number, ModelCapabilitySnapshot>>(() => new Map());

  const [secretIntent, setSecretIntent] = useState<SecretIntent>(() => emptySecretIntent());
  const [credMeta, setCredMeta] = useState<CredentialMetadata | null>(null);
  const [credMetaState, setCredMetaState] = useState<CredentialMetaState>('idle');
  const [credMetaError, setCredMetaError] = useState<ClassifiedProviderError | null>(null);
  const [revokeBusy, setRevokeBusy] = useState(false);
  const [revokeConfirmVersion, setRevokeConfirmVersion] = useState<number | null>(null);
  const [reconciling, setReconciling] = useState(false);
  const [conflictRemote, setConflictRemote] = useState<{
    resource: CoreResource;
    revId: number | null;
    name: string;
    settings: Record<string, unknown>;
    bindings: BindingDraft[];
    dependencyId: string;
  } | null>(null);
  const [conflictCompareLoading, setConflictCompareLoading] = useState(false);
  const reconcileBtnRef = useRef<HTMLButtonElement>(null);

  const [connectionOptions, setConnectionOptions] = useState<DependencyOption[]>([]);
  const [selectedConnectionProvider, setSelectedConnectionProvider] = useState<{ revision: string; provider: string } | null>(null);
  const [modelOptions, setModelOptions] = useState<DependencyOption[]>([]);
  const [profileOptions, setProfileOptions] = useState<DependencyOption[]>([]);

  const [modeNotice, setModeNotice] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveErrorClassified, setSaveErrorClassified] = useState<ClassifiedProviderError | null>(null);
  const [staged, setStaged] = useState<StagedSaveState>({ stage: 'idle' });
  const [toast, setToast] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [activateBusy, setActivateBusy] = useState(false);
  const [discardDialogOpen, setDiscardDialogOpen] = useState(false);
  const [pendingLeaveHref, setPendingLeaveHref] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const saveRunRef = useRef(0);
  const savingRef = useRef(false);
  const toastTimerRef = useRef<number | null>(null);
  const discardDialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      saveRunRef.current += 1;
    };
  }, []);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), noticeTiming.toast);
  }, []);

  const clearSecrets = useCallback(() => {
    setSecretIntent(emptySecretIntent());
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Always clear secret inputs on unmount.
  useEffect(() => () => clearSecrets(), [clearSecrets]);

  // Sync tab with URL query prop when navigating.
  useEffect(() => {
    setTab(sanitizeTab(initialTab));
  }, [initialTab, sanitizeTab]);

  const loadCredentialMetadata = useCallback(async (res: CoreResource, signal?: AbortSignal) => {
    if (res.kind !== 'connection' || !credentials) {
      setCredMetaState('idle');
      setCredMetaError(null);
      return;
    }
    const credName = extractCredentialName(res.credentialRef);
    if (!credName) {
      setCredMeta(null);
      setCredMetaState('missing');
      setCredMetaError(null);
      return;
    }
    setCredMetaState('loading');
    setCredMetaError(null);
    try {
      const metaRes = await credentials.getMetadata(credName, res.id, signal ? { signal } : undefined);
      if (signal?.aborted || !mountedRef.current) return;
      setCredMeta(metaRes);
      setCredMetaState(metaRes && metaRes.currentVersion > 0 ? 'loaded' : 'missing');
    } catch (err) {
      if (err && typeof err === 'object' && 'name' in err && (err as { name: unknown }).name === 'AbortError') return;
      if (signal?.aborted || !mountedRef.current) return;
      const classified = classifyProviderError(err, 'metadata');
      setCredMeta(null);
      setCredMetaError(classified);
      if (classified.category === 'policy_denied') setCredMetaState('policy_denied');
      else if (classified.category === 'step_up_required') setCredMetaState('step_up_required');
      else if (classified.category === 'unauthenticated') setCredMetaState('denied');
      else if (classified.category === 'forbidden') setCredMetaState('denied');
      else if (classified.category === 'not_found') setCredMetaState('missing');
      else if (classified.category === 'unavailable' || classified.category === 'uncertain') setCredMetaState('unavailable');
      else setCredMetaState('unknown');
    }
  }, [credentials]);

  const loadRevisionIntoEditor = useCallback(async (res: CoreResource, revId: number, markAsActive: boolean, signal?: AbortSignal) => {
    try {
      const context = signal ? { signal } : undefined;
      let editable = res.state !== 'archived';
      const rev = await api.getRevision(res.id, revId, { view: 'editor' }, context).catch(err => {
        if (signal?.aborted || ![403, 404].includes(errorStatus(err) ?? 0)) throw err;
        // A viewer may read public settings, but must not save a redacted snapshot.
        editable = false;
        return api.getRevision(res.id, revId, undefined, context);
      });
      if (signal?.aborted) return;
      if (rev.kind !== res.kind) throw new Error('修訂與資源類別不符。');
      const nextSettings = { ...rev.settings };
      setDraft(createDraftState(res.kind, nextSettings));
      setBaseCanonicalJson(serializeSnapshot(nextSettings));
      if (markAsActive) setActiveSettings(nextSettings);
      const depStr = rev.dependencyId !== null ? String(rev.dependencyId) : '';
      setDependencyId(depStr);
      setBaseDependencyId(depStr);
      const nextBindings = normalizeBindings(rev.bindings);
      setBindings(nextBindings);
      setBaseBindingsJson(JSON.stringify(nextBindings));
      setLoadedRevisionId(revId);
      setCanEdit(editable);
    } catch (err) {
      const st = errorStatus(err);
      if (st === 403 || st === 404) {
        setCanEdit(false);
      }
      throw err;
    }
  }, [api]);

  const loadExistingResource = useCallback(async (id: number, signal?: AbortSignal) => {
    setLoading(true);
    setCanManage(false);
    setLoadError(null);
    setSaveError(null);
    try {
      const res = await api.getResource(id, signal ? { signal } : undefined);
      if (res.kind !== kind) {
        setLoadError(`找不到指定的 ${meta.label}（資源類型不符）。`);
        setResource(null);
        return;
      }
      setResource(res);
      setNameDraft(res.name);
      setBaseName(res.name);
      setCanEdit(res.state !== 'archived');

      // Check effective permissions for edit/manage hint
      try {
        const eff = await api.getEffectivePermissions(res.id, undefined, signal ? { signal } : undefined);
        if (signal?.aborted) return;
        const editable = res.state !== 'archived' && (eff.isOwner || eff.effectivePermissions.includes('edit') || eff.effectivePermissions.includes('manage'));
        setCanEdit(editable);
        setCanManage(eff.isOwner || eff.effectivePermissions.includes('manage'));
      } catch {
        // Keep optimistic edit until server rejects.
      }

      if (signal?.aborted) return;
      setLoadedRevisionId(null);
      setDraftRevisionId(null);
      setActiveSettings(null);
      // Load the active revision first. Keep newer drafts separate from the activation target.
      let revToLoad = res.activeRevisionId;
      try {
        const revList = await api.listRevisions(res.id, { order: 'desc' }, signal ? { signal } : undefined);
        if (revList.items.length > 0) {
          const newest = revList.items.reduce((a, b) => (b.id > a.id ? b : a));
          if (revToLoad === null) {
            revToLoad = newest.id;
            setDraftRevisionId(newest.id);
          } else if (newest.id > revToLoad) {
            setDraftRevisionId(newest.id);
          }
        }
      } catch {
        // Proceed with activeRevisionId if listRevisions unavailable.
      }

      if (signal?.aborted) return;
      if (revToLoad === null) {
        setCanEdit(false);
        setLoadError('未取得可檢視的修訂，請重新載入或確認存取權限。');
        return;
      }
      await loadRevisionIntoEditor(res, revToLoad, revToLoad === res.activeRevisionId, signal);
      if (signal?.aborted) return;

      if (res.kind === 'connection') {
        void loadCredentialMetadata(res, signal);
      }
    } catch (err) {
      if (err && typeof err === 'object' && 'name' in err && (err as { name: unknown }).name === 'AbortError') return;
      if (signal?.aborted) return;
      setLoadError(errorMessage(err, `無法載入 ${meta.label} #${id}。`));
      setResource(null);
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [api, kind, meta.label, loadRevisionIntoEditor, loadCredentialMetadata]);

  useEffect(() => {
    if (isNew) {
      setResource(null);
      setLoading(false);
      setLoadError(null);
      setSaveError(null);
      setSaveErrorClassified(null);
      setStaged({ stage: 'idle' });
      setNameDraft('');
      setBaseName('');
      const def = defaultSettingsForKind(kind, initialContract ? { workflowContract: initialContract } : undefined);
      setDraft(createDraftState(kind, def, { allowPendingCredentialRef: kind === 'connection' }));
      setBaseCanonicalJson(serializeSnapshot(def));
      setDependencyId('');
      setBaseDependencyId('');
      setBindings([]);
      setBaseBindingsJson('[]');
      setLoadedRevisionId(null);
      setDraftRevisionId(null);
      setActiveSettings(null);
      setCredMeta(null);
      setCredMetaState('idle');
      setCredMetaError(null);
      setCanEdit(true);
      clearSecrets();
      return;
    }
    const ac = new AbortController();
    void loadExistingResource(resourceId, ac.signal);
    return () => ac.abort();
  }, [isNew, resourceId, kind, initialContract, loadExistingResource, clearSecrets]);

  // Load authorized dependency options for Model / Profile / Strategy.
  useEffect(() => {
    const ac = new AbortController();
    const loadOptions = async () => {
      try {
        if (kind === 'model') {
          const res = await api.listResources({ kind: 'connection' }, { signal: ac.signal });
          if (!ac.signal.aborted) setConnectionOptions(res.items.map(r => ({ resource: r, revisionId: r.activeRevisionId })));
        } else if (kind === 'profile') {
          const res = await api.listResources({ kind: 'model' }, { signal: ac.signal });
          if (ac.signal.aborted) return;
          const opts = res.items.map(r => ({ resource: r, revisionId: r.activeRevisionId }));
          setModelOptions(opts);
          // Read active revision metadata for up to 24 models so binding compatibility can be checked before submit.
          const activeModels = opts.filter((o): o is { resource: CoreResource; revisionId: number } => o.revisionId !== null).slice(0, 24);
          const entries = await Promise.all(activeModels.map(async o => {
            try {
              const rev = await api.getRevision(o.resource.id, o.revisionId, undefined, { signal: ac.signal });
              const caps = Array.isArray(rev.settings.capabilities) ? rev.settings.capabilities.filter((x): x is string => typeof x === 'string') : [];
              const mods = Array.isArray(rev.settings.modalities) ? rev.settings.modalities.filter((x): x is string => typeof x === 'string') : [];
              const maxOut = typeof rev.settings.max_output_tokens === 'number' ? rev.settings.max_output_tokens : null;
              const ctxWin = typeof rev.settings.context_window === 'number' ? rev.settings.context_window : null;
              return [o.revisionId, Object.freeze({ capabilities: caps, modalities: mods, maxOutputTokens: maxOut, contextWindow: ctxWin })] as const;
            } catch {
              return null;
            }
          }));
          if (!ac.signal.aborted) {
            const nextMap = new Map<number, ModelCapabilitySnapshot>();
            for (const item of entries) if (item) nextMap.set(item[0], item[1]);
            setModelSnapshots(nextMap);
          }
        } else if (kind === 'strategy') {
          const res = await api.listResources({ kind: 'profile' }, { signal: ac.signal });
          if (!ac.signal.aborted) setProfileOptions(res.items.map(r => ({ resource: r, revisionId: r.activeRevisionId })));
        }
      } catch {
        // Leave options empty; user sees honest unavailable options.
      }
    };
    void loadOptions();
    return () => ac.abort();
  }, [api, kind]);

  // Observe the exact selected dependency without mutating the editor draft.
  useEffect(() => {
    if (kind !== 'model' || !dependencyId) return;
    const selected = connectionOptions.find(option => String(option.revisionId) === dependencyId);
    if (!selected?.revisionId) return;
    const ac = new AbortController();
    void api.getRevision(selected.resource.id, selected.revisionId, undefined, { signal: ac.signal }).then(rev => {
      if (!ac.signal.aborted && typeof rev.settings.provider === 'string') {
        setSelectedConnectionProvider({ revision: dependencyId, provider: rev.settings.provider });
      }
    }).catch(() => { /* The code editor remains available for previously pinned/hidden connections. */ });
    return () => ac.abort();
  }, [api, kind, dependencyId, connectionOptions]);

  const dirtyName = nameDraft.trim() !== baseName;
  const dirtyConfig =
    !draft.parseValid ||
    serializeSnapshot(draft.canonical) !== baseCanonicalJson ||
    dependencyId !== baseDependencyId ||
    JSON.stringify(bindings) !== baseBindingsJson;
  const dirtySecret = hasSecretIntent(secretIntent);
  const dirty = dirtyName || dirtyConfig || dirtySecret;

  // Warn before browser tab close/reload if unsaved changes (including secret intent).
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  useEffect(() => {
    const dlg = discardDialogRef.current;
    if (!dlg) return;
    if (discardDialogOpen && !dlg.open) dlg.showModal();
    if (!discardDialogOpen && dlg.open) dlg.close();
  }, [discardDialogOpen]);

  const requestNavigate = (href: string) => {
    if (dirty || staged.stage === 'partial-created' || staged.stage === 'upload-uncertain' || staged.stage === 'upload-confirmed-pending-finalize') {
      setPendingLeaveHref(href);
      setDiscardDialogOpen(true);
      return;
    }
    clearSecrets();
    navigate(href);
  };

  const confirmDiscardAndLeave = () => {
    const target = pendingLeaveHref ?? aiProvidersListPath(section);
    clearSecrets();
    setDiscardDialogOpen(false);
    setPendingLeaveHref(null);
    setStaged({ stage: 'idle' });
    navigate(target);
  };

  const navigateToTab = (nextTab: AIProvidersDetailTab) => {
    setTab(nextTab);
    if (isNew) {
      navigate(aiProvidersNewPath(section, nextTab === 'advanced' ? 'advanced' : 'general', initialContract), true);
    } else if (resource) {
      navigate(aiProvidersDetailPath(section, resource.id, nextTab), true);
    }
  };

  const handleTabChange = (nextTab: AIProvidersDetailTab) => {
    if (nextTab === 'advanced' && draft.mode !== 'normal') return;
    if (draft.mode === 'normal' && (nextTab === 'general' || nextTab === 'advanced')) {
      normalTabRef.current = nextTab;
    }
    navigateToTab(nextTab);
  };

  const handleModeSwitch = (nextMode: EditorMode) => {
    const res = switchEditorMode(draft, nextMode);
    setModeNotice(res.blockedReason);
    if (res.blockedReason || nextMode === draft.mode) return;
    setDraft(res.state);
    if (nextMode !== 'normal' && tab === 'advanced') {
      normalTabRef.current = 'advanced';
      navigateToTab('general');
    } else if (nextMode === 'normal' && tab === 'general' && normalTabRef.current === 'advanced') {
      navigateToTab('advanced');
    }
  };

  const bindingErrors = kind === 'profile' ? validateProfileBindings(draft.canonical, bindings, modelSnapshots) : [];
  const unsupportedBindingErrors = kind === 'profile' ? hasUnsupportedBindingFields(bindings) : [];
  const hasBlockingBindingErrors = kind === 'profile' && (unsupportedBindingErrors.length > 0 || (bindings.length > 0 && bindingErrors.length > 0));
  const reconcileRequired = isStagedReconcileRequired(staged);
  const partialNeedsSecret = staged.stage === 'partial-created' && kind === 'connection' && draft.canonical.protocol !== 'http-json' && !hasSecretIntent(secretIntent);
  const mayApply = !isNew && canEdit && resource && !resource.paused && resource.state !== 'archived' && dirtyConfig &&
    !dirtySecret && staged.stage === 'idle' && !reconcileRequired && !hasBlockingBindingErrors;
  const handleSave = async (apply = false) => {
    if (savingRef.current || activateBusy || reconciling || !canEdit || (apply && !mayApply)) return;
    if (reconcileRequired) {
      setSaveError('前次寫入結果尚未確認，請先執行「重新查證」核對伺服器狀態後再決定下一步。');
      return;
    }
    if (partialNeedsSecret) {
      setSaveError('請先重新輸入 API Key 或 TLS 憑證再重試寫入，或點選「先保留草稿」結束本次流程。');
      return;
    }
    setSaveError(null);
    setSaveErrorClassified(null);
    setModeNotice(null);

    if (!draft.parseValid || draft.diagnostics.length > 0) {
      setSaveError('設定草稿尚有語法或驗證錯誤，請修正標示欄位後再儲存。');
      return;
    }

    const hasExistingCred = Boolean(
      !isNew &&
      kind === 'connection' &&
      ((credMeta?.currentVersion ?? 0) > 0 || typeof draft.canonical.credential_version === 'number'),
    );

    const preErr = validateSavePreconditions({
      isNew,
      resource,
      nameDraft,
      canonical: draft.canonical,
      secretIntent,
      hasExistingCredential: hasExistingCred,
      dirtyConfig,
      staged,
      dependencyId: dependencyId ? Number(dependencyId) : null,
      bindings: kind === 'profile' ? serializeBindings(bindings) : [],
    });
    if (preErr) {
      setSaveError(preErr);
      return;
    }

    let depNum: number | null = null;
    if (kind === 'model' || kind === 'strategy') {
      depNum = Number(dependencyId);
      if (!Number.isInteger(depNum) || depNum < 1) {
        setSaveError(kind === 'model' ? '請選擇一個有效的 Connection 修訂。' : '請選擇一個有效的 Profile 修訂。');
        return;
      }
    }

    let serializedBindings: Record<string, unknown>[] = [];
    if (kind === 'profile') {
      if (unsupportedBindingErrors.length > 0) {
        setSaveError(unsupportedBindingErrors[0]!);
        return;
      }
      const preBindingErrors = validateProfileBindings(draft.canonical, bindings, modelSnapshots);
      if (preBindingErrors.length > 0) {
        setSaveError(preBindingErrors[0]!);
        return;
      }
      serializedBindings = serializeBindings(bindings);
    }

    const runId = ++saveRunRef.current;
    const isCurrentRun = () => mountedRef.current && saveRunRef.current === runId;
    savingRef.current = true;
    setSaving(true);
    try {
      // CASE A: Creating a new resource (staged 1 -> 2 -> 3)
      if (isNew) {
        const result = await runNewResourceStages({
          api,
          credentials,
          kind,
          name: nameDraft,
          settings: draft.canonical,
          dependencyId: depNum,
          bindings: serializedBindings,
          secretIntent,
          existingStaged: staged,
          onStageChange: nextState => { if (isCurrentRun()) setStaged(nextState); },
          onClearSecrets: () => { if (isCurrentRun()) clearSecrets(); },
        });
        if (!isCurrentRun()) return;
        if (!result.ok) {
          if ('error' in result.state) {
            setSaveError(result.state.error);
            if ('classified' in result.state && result.state.classified) {
              setSaveErrorClassified(result.state.classified);
            }
          } else {
            setSaveError('建立草稿失敗，請確認欄位內容與網路連線。');
          }
          return;
        }
        showToast(`已建立 ${meta.label}「${result.resource.name}」草稿（尚未啟用）。`);
        onCountsChanged?.();
        clearSecrets();
        navigate(aiProvidersDetailPath(section, result.resource.id), true);
        return;
      }

      // CASE B: Existing resource
      if (!resource) return;
      let current = resource;

      // Step B1: Rename if display name changed (does NOT create a config revision).
      if (dirtyName) {
        try {
          current = await api.renameResource(current.id, { generation: current.generation, name: nameDraft.trim() });
          if (!isCurrentRun()) return;
          setResource(current);
          setBaseName(current.name);
        } catch (err) {
          if (!isCurrentRun()) return;
          const classified = classifyProviderError(err, 'revise');
          setSaveError(classified.message);
          setSaveErrorClassified(classified);
          if (classified.category === 'conflict') setStaged({ stage: 'conflict', resource: current, error: classified.message, classified });
          return;
        }
      }

      // If name-only change, finish cleanly without creating a revision!
      if (!dirtyConfig && !dirtySecret && staged.stage !== 'upload-confirmed-pending-finalize') {
        showToast(`已更新名稱為「${current.name}」。`);
        return;
      }

      // Step B2: Upload credential bundle if secret intent present.
      let nextSettings: Record<string, unknown> = { ...draft.canonical };
      let uploadedReceipt: import('../../infrastructure/http/credentials.ts').CredentialUploadResult | null = null;
      if (kind === 'connection' && nextSettings.protocol !== 'http-json' && dirtySecret) {
        if (!credentials) {
          setSaveError('憑證服務未設定，無法上傳憑證。');
          return;
        }
        const credName = extractCredentialName(current.credentialRef);
        if (!credName) {
          setSaveError('此連線缺少 Core 配發的憑證參照（credential_ref），無法上傳。');
          return;
        }
        if (hasExistingCred && !secretIntent.confirmReplaceBundle) {
          setSaveError('更新既有憑證會整組替換 API Key 與 TLS 憑證，請先勾選明確確認選項，並填入所有需保留的欄位。');
          return;
        }
        if (hasExistingCred && (credMeta === null || credMeta.currentVersion < 1)) {
          setSaveError('尚未確認目前憑證版本（CAS），請先重新查詢憑證狀態後再儲存，避免覆寫衝突。');
          return;
        }
        const expectedVersion = hasExistingCred ? credMeta!.currentVersion : 0;
        const operationId = `credop-${current.id}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
        setStaged({ stage: 'uploading', resource: current, draftRevisionId: draftRevisionId ?? current.activeRevisionId ?? 0 });
        try {
          const receipt = await credentials.upload({
            name: credName,
            resourceId: current.id,
            apiKey: secretIntent.apiKey,
            customCaPem: secretIntent.caPem,
            clientCertPem: secretIntent.clientCertPem,
            clientKeyPem: secretIntent.clientKeyPem,
            ...(hasExistingCred ? { replaceBundle: true } : {}),
            expectedVersion,
            operationId,
          });
          if (!isCurrentRun()) return;
          uploadedReceipt = receipt;
          clearSecrets();
          nextSettings = {
            ...nextSettings,
            credential_ref: receipt.credentialRef,
            credential_version: receipt.credentialVersion,
          };
          setStaged({ stage: 'finalizing', resource: current, draftRevisionId, receipt });
        } catch (err) {
          if (!isCurrentRun()) return;
          const classified = classifyProviderError(err, 'upload');
          if (classified.uncertain) {
            clearSecrets();
            let observedVersion: number | null = null;
            try {
              const m = await credentials.getMetadata(credName, current.id);
              if (m && m.currentVersion > 0) observedVersion = m.currentVersion;
            } catch {
              // ignore
            }
            if (!isCurrentRun()) return;
            setStaged({ stage: 'upload-uncertain', resource: current, draftRevisionId, observedVersion, error: classified.message, classified, secretCleared: true });
            setSaveError(classified.message);
            setSaveErrorClassified(classified);
          } else {
            if (classified.category === 'policy_denied' || classified.category === 'unauthenticated' || classified.category === 'forbidden' || classified.category === 'step_up_required') {
              clearSecrets();
            }
            setStaged({ stage: 'idle' });
            setSaveError(classified.message);
            setSaveErrorClassified(classified);
          }
          return;
        }
      } else if (staged.stage === 'upload-confirmed-pending-finalize') {
        uploadedReceipt = staged.receipt;
        nextSettings = {
          ...nextSettings,
          credential_ref: staged.receipt.credentialRef,
          credential_version: staged.receipt.credentialVersion,
        };
      }

      // Step B3: Append immutable revision referencing confirmed credential version.
      try {
        const { saved, activated, activationError } = await saveExistingRevision(api, current, {
          settings: nextSettings,
          ...(depNum !== null ? { dependency_id: depNum } : {}),
          ...(serializedBindings.length > 0 ? { bindings: serializedBindings } : {}),
        }, apply);
        if (!isCurrentRun()) return;
        setResource(activated ?? saved);
        setDraftRevisionId(activated ? null : saved.draftRevisionId);
        setLoadedRevisionId(saved.draftRevisionId);
        const savedDraft = createDraftState(saved.kind, nextSettings);
        const restoredMode = switchEditorMode(savedDraft, draft.mode);
        setDraft(restoredMode.state);
        setModeNotice(restoredMode.blockedReason);
        setBaseCanonicalJson(serializeSnapshot(nextSettings));
        setBaseDependencyId(dependencyId);
        setBaseBindingsJson(JSON.stringify(bindings));
        setStaged({ stage: 'idle' });
        if (activated) {
          setActiveSettings({ ...nextSettings });
          showToast('已儲存並啟用修訂 #' + saved.draftRevisionId + '。');
        } else if (activationError) {
          const classified = classifyProviderError(activationError, 'activate');
          const message = '已儲存修訂 #' + saved.draftRevisionId + '。' + classified.message;
          if (activationError.code === 'conflict' || activationError.code === 'acceptance_unknown') {
            setStaged({ stage: 'conflict', resource: saved, error: message, classified });
          } else {
            setSaveError(message);
            setSaveErrorClassified(classified);
          }
        } else showToast('已儲存為新修訂 #' + saved.draftRevisionId + '（尚未啟用）。');
        if (saved.kind === 'connection') void loadCredentialMetadata(saved);
      } catch (err) {
        if (!isCurrentRun()) return;
        const classified = classifyProviderError(err, 'revise');
        setSaveError(classified.message);
        setSaveErrorClassified(classified);
        if (uploadedReceipt) {
          setStaged({
            stage: 'upload-confirmed-pending-finalize',
            resource: current,
            draftRevisionId,
            receipt: uploadedReceipt,
            classified,
            uncertain: classified.uncertain,
            error: `憑證已儲存為 v${uploadedReceipt.credentialVersion}，但新修訂寫入失敗（${classified.message}）。可重試套用修訂（不需重傳憑證），或銷毀此未套用的憑證版本。`,
          });
        } else if (classified.category === 'conflict') {
          setStaged({ stage: 'conflict', resource: current, error: classified.message, classified });
        } else {
          setStaged({ stage: 'idle' });
        }
      }
    } finally {
      if (isCurrentRun()) {
        savingRef.current = false;
        setSaving(false);
      }
    }
  };

  const handleActivateTarget = async () => {
    const targetRev = targetRevForActivate;
    if (!resource || targetRev === null || dirty || !canEdit || savingRef.current || activateBusy || staged.stage !== 'idle') return;
    setActivateBusy(true);
    setSaveError(null);
    try {
      const updated = await api.activateRevision(resource.id, {
        generation: resource.generation,
        revision_id: targetRev,
      });
      setResource(updated);
      if (draftRevisionId === targetRev) setDraftRevisionId(null);
      setActiveSettings({ ...draft.canonical });
      showToast(`已啟用修訂 #${targetRev}。`);
    } catch (err) {
      setSaveError(errorMessage(err, '啟用修訂失敗，請確認權限、相依修訂與憑證狀態。'));
    } finally {
      setActivateBusy(false);
    }
  };

  const handleRevokeCredentialVersion = async (version: number): Promise<boolean> => {
    if (!resource || !credentials || reconcileRequired || revokeBusy) return false;
    const credName = extractCredentialName(resource.credentialRef);
    if (!credName) return false;
    setRevokeBusy(true);
    setSaveError(null);
    try {
      await credentials.revoke(credName, resource.id, version);
      showToast(`已銷毀憑證版本 v${version}。`);
      await loadCredentialMetadata(resource);
      return true;
    } catch (err) {
      setSaveError(errorMessage(err, `銷毀憑證版本 v${version} 失敗，已保留待處理狀態。`));
      return false;
    } finally {
      setRevokeBusy(false);
    }
  };

  const handleReconcilePending = async () => {
    const target = 'resource' in staged ? staged.resource : resource;
    if (!target || reconciling) return;
    setReconciling(true);
    setSaveError(null);
    try {
      const observed = await api.getResource(target.id);
      if (observed.id !== target.id || observed.kind !== target.kind) {
        setSaveError('查證回應的資源識別不符，已保留待查證鎖定，請重新整理或聯繫管理員。');
        return;
      }
      let newestRevId: number | null = observed.activeRevisionId;
      try {
        const revList = await api.listRevisions(target.id, { order: 'desc' });
        if (revList.items.length > 0) {
          newestRevId = revList.items.reduce((a, b) => (b.id > a.id ? b : a)).id;
        }
      } catch {
        // Keep activeRevisionId when list is unavailable.
      }
      let observedCredVer: number | null = null;
      if (target.kind === 'connection' && credentials) {
        const credName = extractCredentialName(observed.credentialRef);
        if (credName) {
          try {
            const metaRes = await credentials.getMetadata(credName, target.id);
            if (metaRes && metaRes.currentVersion > 0) observedCredVer = metaRes.currentVersion;
          } catch {
            // Keep null when metadata unavailable.
          }
        }
      }
      setResource(observed);
      setDraftRevisionId(newestRevId !== observed.activeRevisionId ? newestRevId : null);
      if (staged.stage === 'upload-confirmed-pending-finalize') {
        if (observed.generation > target.generation && newestRevId !== null && newestRevId !== target.activeRevisionId) {
          setStaged({ stage: 'idle' });
          setLoadedRevisionId(newestRevId);
          showToast(`查證完成：新修訂 #${newestRevId} 已建立（尚未啟用）。`);
        } else if (observed.generation === target.generation) {
          setStaged({ ...staged, uncertain: false, error: `查證完成：修訂尚未寫入（目前仍為 g${observed.generation}）。現在可安全重試套用修訂（不重傳憑證）。` });
          showToast('查證完成：確認尚未套用修訂，可安全重試。');
        } else {
          setStaged({ ...staged, uncertain: true, error: `查證發現版本已變更至 g${observed.generation}，請核對版本紀錄再決定下一步。` });
        }
      } else if (staged.stage === 'upload-uncertain') {
        setStaged({
          ...staged,
          observedVersion: observedCredVer ?? staged.observedVersion,
          error: observedCredVer !== null
            ? `查證完成：憑證服務目前最新版本為 v${observedCredVer}。請前往憑證頁核對版本並決定後續套用。`
            : '查證完成：尚未查詢到新憑證版本（若服務仍異常，請稍後再查證）。',
        });
      }
      if (observed.kind === 'connection') void loadCredentialMetadata(observed);
    } catch (err) {
      setSaveError(errorMessage(err, '重新查證失敗，已保留鎖定狀態，請稍後再試。'));
    } finally {
      setReconciling(false);
    }
  };

  const handleLoadConflictRemote = async () => {
    if (!resource || conflictCompareLoading) return;
    setConflictCompareLoading(true);
    setSaveError(null);
    try {
      const remoteRes = await api.getResource(resource.id);
      const revList = await api.listRevisions(resource.id, { order: 'desc' }).catch(() => ({ items: [] }));
      const newestId = revList.items.length > 0
        ? revList.items.reduce((a, b) => (b.id > a.id ? b : a)).id
        : remoteRes.activeRevisionId;
      const targetRevId = remoteRes.activeRevisionId ?? newestId;
      if (targetRevId !== null) {
        const remoteRev = await api.getRevision(resource.id, targetRevId, { view: 'editor' })
          .catch(() => api.getRevision(resource.id, targetRevId));
        setConflictRemote({
          resource: remoteRes,
          revId: targetRevId,
          name: remoteRes.name,
          settings: { ...remoteRev.settings },
          bindings: normalizeBindings(remoteRev.bindings),
          dependencyId: remoteRev.dependencyId !== null ? String(remoteRev.dependencyId) : '',
        });
      } else {
        setConflictRemote({
          resource: remoteRes,
          revId: null,
          name: remoteRes.name,
          settings: {},
          bindings: [],
          dependencyId: '',
        });
      }
    } catch (err) {
      setSaveError(errorMessage(err, '讀取遠端版本失敗，已完整保留您的本機草稿。'));
    } finally {
      setConflictCompareLoading(false);
    }
  };

  useEffect(() => {
    if (reconcileRequired && reconcileBtnRef.current) {
      reconcileBtnRef.current.focus();
    }
  }, [reconcileRequired]);

  const pauseGuard = useRef<AbortController|null>(null);
  useEffect(()=>{const ctrl=new AbortController();pauseGuard.current=ctrl;return ()=>{ctrl.abort();pauseGuard.current=null;};},[resource?.id,resource?.generation]);
  const [pauseBusy, setPauseBusy] = useState(false);
  const busy = pauseBusy || saving || activateBusy || staged.stage === 'creating' || staged.stage === 'uploading' || staged.stage === 'finalizing';
  const busyLabel =
    staged.stage === 'creating' ? '建立草稿中…'
      : staged.stage === 'uploading' ? '安全上傳憑證中…'
        : staged.stage === 'finalizing' ? '儲存最終修訂中…'
          : activateBusy ? '啟用中…' : saving ? '儲存中…' : null;

  const displayName = nameDraft.trim() || (isNew ? `新增 ${meta.label}` : (resource?.name ?? meta.label));
  const targetRevForActivate = resource?.paused ? null : activationTarget(resource, loadedRevisionId);
  async function togglePause() {
    if (!resource || resource.paused === undefined || !api.setPaused || busy || dirty || !canManage || staged.stage !== 'idle') return;
    const paused = !resource.paused;
    const guard=pauseGuard.current;
    if(!guard)return;
    setPauseBusy(true);
    setSaveError(null);
    try {
      const action=paused?'pause':'resume';
      const impact=await inspectImpact(api,resource,action,guard.signal);
      if(guard.signal.aborted)return;
      if(!impact||!matchesImpact(resource,impact,action)){
        setSaveError('無法完整確認影響範圍或權限。請重新載入資源後再操作。');
        return;
      }
      const rows=impact.affected.slice(0,8).map(row=>row.name+' · '+(row.depth===1?'直接使用':'間接使用'));
      if(impact.affected.length>8)rows.push('另有 '+(impact.affected.length-8)+' 項');
      if(!window.confirm([paused?'暫停「'+resource.name+'」及相依的新工作？':'恢復「'+resource.name+'」的執行檢查？',
        impactSummary(impact),...rows,'保留已啟用版本。已送出的工作不會取消，失敗的工作也不會重送。'].join('\n')))return;
      setResource(await api.setPaused(resource.id, { generation: resource.generation, paused }));
    } catch {
      setSaveError('無法確認執行狀態，請重新整理後再操作。');
    } finally {
      setPauseBusy(false);
    }
  }

  if (loading) {
    return (
      <div>
        <div className="ai-breadcrumbs" aria-label="導覽路徑">
          <Link href={aiProvidersOverviewPath()}>AI Providers</Link>
          <Icon name="chevron" />
          <Link href={aiProvidersListPath(section)}>{meta.plural}</Link>
          <Icon name="chevron" />
          <strong>{meta.label}</strong>
        </div>
        <div className="ai-panel-enter" aria-busy="true">
          <div className="ai-skeleton" style={{ width: 280, height: 32, marginBottom: 24 }} />
          <div className="ai-card ai-card-pad">
            <div className="ai-skeleton" style={{ height: 42, marginBottom: 16 }} />
            <div className="ai-skeleton" style={{ height: 42, marginBottom: 16 }} />
            <div className="ai-skeleton" style={{ height: 120 }} />
          </div>
        </div>
      </div>
    );
  }

  if (!isNew && loadError) {
    return (
      <div>
        <Link className="ai-backlink" href={aiProvidersListPath(section)}>
          <Icon name="arrow" />
          返回 {meta.plural}
        </Link>
        <div className="ai-callout error" role="alert">
          <Icon name="alert" />
          <div className="ai-grow">{loadError}</div>
          {resourceId !== null && (
            <button type="button" className="button small-button" onClick={() => void loadExistingResource(resourceId)}>
              重試
            </button>
          )}
        </div>
      </div>
    );
  }

  const tabs: Array<{ key: AIProvidersDetailTab; label: string }> = isNew
    ? [
      { key: 'general', label: 'General' },
      { key: 'advanced', label: 'Advanced' },
    ]
    : [
      { key: 'general', label: 'General' },
      { key: 'advanced', label: 'Advanced' },
      ...(kind !== 'strategy' ? [{ key: 'status' as const, label: '執行狀態' }] : []),
      ...(kind === 'connection' ? [{ key: 'credentials' as const, label: 'Credentials' }] : []),
      { key: 'permissions', label: 'Permissions' },
      { key: 'revisions', label: 'Revisions' },
    ];

  const visibleTabs = tabs.filter(t => draft.mode === 'normal' || t.key !== 'advanced');
  const focusKey = visibleTabs.some(t => t.key === focusedTab) ? focusedTab : tab;
  const sectionHeading =
    tab === 'general' ? (draft.mode === 'normal' ? { title: 'General settings', desc: '編輯資源的主要設定。' } : { title: 'Complete configuration', desc: '完整設定（包含 General 與 Advanced）；相依修訂及憑證獨立管理。' })
      : tab === 'advanced' ? { title: 'Advanced settings', desc: '不常使用的進階參數與唯讀診斷資訊。' }
        : tab === 'status' ? { title: '執行狀態與預算', desc: '主動查詢目前啟用修訂的相依圖、憑證版本、預算帳戶與傳輸探測。' }
          : tab === 'credentials' ? { title: 'Credentials & TLS', desc: 'Write-only 上傳 API Key、自訂 CA 與 mTLS 金鑰，或管理歷史憑證版本。' }
            : tab === 'permissions' ? { title: 'Access management', desc: '管理共享對象、有效權限與相依檢查。' }
              : { title: 'Revision history', desc: '檢視歷史修訂、執行啟用或回滾。' };

  const stagedResource = 'resource' in staged ? staged.resource : null;
  const effectiveResource = resource ?? stagedResource;
  const isEffectivelyNew = isNew && !effectiveResource;
  const showConnectionStepper = kind === 'connection' && (isNew || staged.stage !== 'idle') && draft.canonical.protocol !== 'http-json';
  const stepperState = (() => {
    const s1 = effectiveResource ? 'done' : staged.stage === 'creating' ? 'current' : (staged.stage === 'create-failed' || staged.stage === 'create-uncertain' || staged.stage === 'conflict') ? 'failed' : 'current';
    const s2 = staged.stage === 'finalizing' || staged.stage === 'upload-confirmed-pending-finalize'
      ? 'done'
      : staged.stage === 'uploading'
        ? 'current'
        : staged.stage === 'upload-uncertain'
          ? 'current'
          : staged.stage === 'partial-created'
            ? 'failed'
            : effectiveResource ? 'current' : 'pending';
    const s3 = staged.stage === 'finalizing'
      ? 'current'
      : staged.stage === 'upload-confirmed-pending-finalize'
        ? (staged.uncertain ? 'current' : 'failed')
        : 'pending';
    const s4 = (staged.stage === 'idle' && effectiveResource?.state === 'active') ? 'done' : 'pending';
    return [
      { label: '1. 建立資源草稿', state: s1 },
      { label: staged.stage === 'upload-uncertain' ? '2. 憑證待查證' : '2. 寫入憑證', state: s2 },
      { label: staged.stage === 'upload-confirmed-pending-finalize' && staged.uncertain ? '3. 修訂待查證' : '3. 儲存修訂', state: s3 },
      { label: '4. 啟用版本', state: s4 },
    ] as const;
  })();

  const savebarStatusText = (() => {
    if (busyLabel) return busyLabel;
    if (reconciling) return '正在重新查證伺服器狀態…';
    if (staged.stage === 'create-uncertain') return '尚未確認是否建立成功，請先前往清單查證';
    if (staged.stage === 'create-failed') return '建立草稿未完成，請依上方提示修正';
    if (staged.stage === 'partial-created') return `草稿 #${staged.resource.id} 已建立 · 憑證尚未寫入`;
    if (staged.stage === 'upload-uncertain') return `草稿 #${staged.resource.id} 已建立 · 憑證寫入結果未確認`;
    if (staged.stage === 'upload-confirmed-pending-finalize') {
      return staged.uncertain
        ? `憑證 v${staged.receipt.credentialVersion} 已寫入 · 修訂套用結果尚未確認`
        : `憑證 v${staged.receipt.credentialVersion} 已寫入 · 待套用至修訂`;
    }
    if (staged.stage === 'conflict') return '版本衝突（409），已保留本機草稿';
    if (isEffectivelyNew) return '尚未建立資源';
    if (!canEdit) return '唯讀檢視模式';
    if (dirty) return dirtyName && !dirtyConfig && !dirtySecret ? '僅修改名稱（不建立新修訂）' : '有未儲存的變更';
    return '所有變更已儲存';
  })();

  const primaryActionLabel = (() => {
    if (busyLabel) return busyLabel;
    if (staged.stage === 'partial-created') return '重試寫入憑證';
    if (staged.stage === 'upload-confirmed-pending-finalize') return '套用至新修訂';
    if (!isNew && tab === 'credentials' && dirtySecret) return '上傳並套用憑證';
    if (isEffectivelyNew) return '建立草稿';
    if (dirtyName && !dirtyConfig && !dirtySecret) return '儲存名稱';
    return '儲存草稿';
  })();

  const asideCredentialLabel = (() => {
    if (draft.canonical.protocol === 'http-json') return '不需要（HTTP）';
    if (isEffectivelyNew) return hasSecretIntent(secretIntent) ? '待建立後寫入' : '尚未設定';
    if (staged.stage === 'partial-created') return '尚未寫入（寫入遭拒或失敗）';
    if (staged.stage === 'upload-uncertain') return staged.observedVersion ? `已觀測 v${staged.observedVersion}（待確認）` : '寫入結果未確認';
    if (staged.stage === 'upload-confirmed-pending-finalize') return `v${staged.receipt.credentialVersion}（尚未套用至修訂）`;
    const pinned = typeof draft.canonical.credential_version === 'number' ? draft.canonical.credential_version : null;
    if (credMetaState === 'loading') return '查詢中…';
    if (credMetaState === 'policy_denied') return '政策拒絕查詢';
    if (credMetaState === 'step_up_required') return '需要二次驗證';
    if (credMetaState === 'denied') return '無權查詢';
    if (credMetaState === 'unavailable' || credMetaState === 'unknown') return '暫時無法確認';
    if (credMeta?.currentVersion) {
      return pinned !== null && pinned !== credMeta.currentVersion
        ? `最新 v${credMeta.currentVersion}（釘選 v${pinned}）`
        : `v${credMeta.currentVersion}`;
    }
    if (pinned !== null) return credMetaState === 'missing' ? `v${pinned}（版本不存在）` : `v${pinned}`;
    return '尚未設定';
  })();

  return (
    <div>
      <div className="ai-breadcrumbs" aria-label="導覽路徑">
        <a href={aiProvidersOverviewPath()} onClick={e => { e.preventDefault(); requestNavigate(aiProvidersOverviewPath()); }}>
          AI Providers
        </a>
        <Icon name="chevron" />
        <a href={aiProvidersListPath(section)} onClick={e => { e.preventDefault(); requestNavigate(aiProvidersListPath(section)); }}>
          {meta.plural}
        </a>
        <Icon name="chevron" />
        <strong>{displayName}</strong>
      </div>

      <button
        type="button"
        className="ai-backlink"
        style={{ background: 'transparent', border: 0, padding: 0 }}
        onClick={() => requestNavigate(aiProvidersListPath(section))}
      >
        <Icon name="arrow" />
        返回 {meta.plural}
      </button>

      <div className="ai-heading">
        <div className="ai-heading-left">
          <span className="ai-resource-icon">
            <Icon name={meta.icon} />
          </span>
          <div>
            <div className="ai-heading-title-row">
              <h1>{displayName}</h1>
              {isEffectivelyNew ? (
                <span className="ai-chip draft">
                  <span className="ai-chip-dot" aria-hidden="true" />
                  未建立
                </span>
              ) : effectiveResource ? (
                <StateChip state={effectiveResource.state} />
              ) : null}
            </div>
            <p className="ai-sub">
              {isEffectivelyNew
                ? '填寫基本設定後建立草稿（進入本頁不會送出任何建立請求）'
                : `${meta.label}${effectiveResource?.activeRevisionId ? ` · 目前啟用修訂 #${effectiveResource.activeRevisionId}` : ' · 草稿，尚未啟用'}`}
              {loadedRevisionId !== null && ` · 編輯修訂 #${loadedRevisionId}`}
              {draftRevisionId !== null && draftRevisionId !== effectiveResource?.activeRevisionId && ` · 較新草稿 #${draftRevisionId} 未啟用`}
            </p>
          </div>
        </div>
        <div className="ai-heading-actions">
          {isEffectivelyNew ? (
            <button
              type="button"
              className="button"
              onClick={() => requestNavigate(aiProvidersListPath(section))}
            >
              取消新增
            </button>
          ) : effectiveResource && isNew ? (
            <button
              type="button"
              className="button"
              onClick={() => {
                clearSecrets();
                navigate(aiProvidersDetailPath(section, effectiveResource.id), true);
              }}
            >
              開啟已建立的草稿
            </button>
          ) : (
            <>
              {resource?.paused && <strong role="status">已暫停新工作</strong>}
              {resource && resource.state !== 'archived' && resource.paused !== undefined && canManage && api.setPaused && (resource.paused || resource.activeRevisionId !== null) && (
                <button type="button" className="button" disabled={dirty || busy || revokeBusy || staged.stage !== 'idle'} onClick={() => void togglePause()}>
                  {pauseBusy ? '更新中…' : resource.paused ? '恢復執行' : '暫停執行'}
                </button>
              )}
              {resource && resource.state !== 'archived' && canEdit && targetRevForActivate !== null && (
                <button
                  type="button"
                  className="button primary"
                  disabled={dirty || busy || staged.stage !== 'idle'}
                  title={dirty ? '請先儲存或取消變更，再啟用指定修訂。' : undefined}
                  onClick={() => void handleActivateTarget()}
                >
                  {activateBusy ? '啟用中…' : '啟用'}
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {showConnectionStepper && (
        <ol className="ai-stepper" aria-label="建立與憑證設定進度">
          {stepperState.map(step => (
            <li key={step.label} className={`ai-step ${step.state}`}>
              <span className="ai-step-dot" aria-hidden="true">
                {step.state === 'done' ? '✓' : step.state === 'failed' ? '!' : '·'}
              </span>
              <span>{step.label}</span>
            </li>
          ))}
        </ol>
      )}

      <nav className="ai-tabs" role="tablist" aria-label="資源設定分頁"
        onBlur={event => {
          if (!event.currentTarget.contains(event.relatedTarget)) setFocusedTab(null);
        }}
        onKeyDown={event => {
          // Manual activation keeps permission and runtime reads out of arrow navigation.
          if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
          const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
          const index = buttons.findIndex(button => button === event.target);
          if (index < 0) return;
          const last = buttons.length - 1;
          const next = event.key === 'ArrowRight' ? (index === last ? 0 : index + 1)
            : event.key === 'ArrowLeft' ? (index === 0 ? last : index - 1)
            : event.key === 'Home' ? 0 : event.key === 'End' ? last : null;
          if (next === null) return;
          event.preventDefault();
          buttons[next]?.focus();
        }}
      >
        {visibleTabs.map(t => (
          <button
            key={t.key}
            type="button"
            role="tab"
            id={tabsId + '-' + t.key}
            tabIndex={focusKey === t.key ? 0 : -1}
            onFocus={() => setFocusedTab(t.key)}
            aria-controls={tab === t.key ? tabsId + '-panel' : undefined}
            aria-selected={tab === t.key}
            className={`ai-tab ${tab === t.key ? 'active' : ''}`}
            onClick={() => handleTabChange(t.key)}
          >
            {t.key === 'general' && draft.mode !== 'normal' ? 'Configuration' : t.label}
          </button>
        ))}
      </nav>

      {staged.stage === 'create-failed' && (
        <div className="ai-callout error" role="alert">
          <Icon name="alert" />
          <div className="ai-grow">
            <strong>建立草稿失敗</strong>
            <p className="small" style={{ marginTop: 4 }}>{staged.error}</p>
            <DiagnosticDetails classified={staged.classified} />
            <div className="ai-row-actions" style={{ justifyContent: 'flex-start', marginTop: 10 }}>
              {staged.classified.needsLogin && loginHref && (
                <a className="button small-button primary" href={loginHref(currentLocation)}>前往登入</a>
              )}
              <button type="button" className="button small-button" onClick={() => setStaged({ stage: 'idle' })}>關閉提示</button>
            </div>
          </div>
        </div>
      )}

      {staged.stage === 'create-uncertain' && (
        <div className="ai-callout warning" role="alert">
          <Icon name="alert" />
          <div className="ai-grow">
            <strong>尚未確認是否建立成功</strong>
            <p className="small" style={{ marginTop: 4 }}>{staged.error}</p>
            <p className="small muted" style={{ marginTop: 4 }}>
              您的非機密草稿仍保留於本頁。請勿僅憑同名資源假定建立成功，請前往清單核對實際項目。
            </p>
            <DiagnosticDetails classified={staged.classified} />
            <div className="ai-row-actions" style={{ justifyContent: 'flex-start', marginTop: 10 }}>
              <Link className="button small-button primary" href={aiProvidersListPath(section)}>前往 {meta.plural} 清單查證</Link>
              <button type="button" className="button small-button" onClick={() => setStaged({ stage: 'idle' })}>
                我已確認未建立，重新嘗試
              </button>
            </div>
          </div>
        </div>
      )}

      {staged.stage === 'partial-created' && (
        <div className="ai-callout warning" role="alert">
          <Icon name="alert" />
          <div className="ai-grow">
            <strong>部分完成：草稿「{staged.resource.name}」（#{staged.resource.id}）已建立</strong>
            <p className="small" style={{ marginTop: 4 }}>{staged.error}</p>
            {staged.secretCleared && (
              <p className="small muted" style={{ marginTop: 4 }}>
                基於安全原則，已清除先前的機密輸入欄位；問題排除後請重新輸入再重試（不會重複建立新連線）。
              </p>
            )}
            <DiagnosticDetails classified={staged.classified} />
            <div className="ai-row-actions" style={{ justifyContent: 'flex-start', marginTop: 10 }}>
              {staged.classified?.needsLogin && loginHref && (
                <a className="button small-button primary" href={loginHref(aiProvidersDetailPath(section, staged.resource.id, 'credentials'))}>
                  前往登入
                </a>
              )}
              <button
                type="button"
                className="button small-button primary"
                disabled={partialNeedsSecret || busy}
                title={partialNeedsSecret ? '請先重新輸入 API Key 或 TLS 憑證' : undefined}
                onClick={() => void handleSave()}
              >
                重試上傳並完成
              </button>
              <button
                type="button"
                className="button small-button"
                onClick={() => {
                  clearSecrets();
                  navigate(aiProvidersDetailPath(section, staged.resource.id), true);
                }}
              >
                先保留草稿
              </button>
            </div>
          </div>
        </div>
      )}

      {staged.stage === 'upload-uncertain' && (
        <div className="ai-callout warning" role="alert">
          <Icon name="alert" />
          <div className="ai-grow">
            <strong>憑證上傳狀態未確認（資源 #{staged.resource.id}）</strong>
            <p className="small" style={{ marginTop: 4 }}>
              {staged.error}
              {staged.observedVersion !== null ? `（目前查詢到最新版本為 v${staged.observedVersion}）` : ''}
            </p>
            <DiagnosticDetails classified={staged.classified} />
            <div className="ai-row-actions" style={{ justifyContent: 'flex-start', marginTop: 10 }}>
              <button
                ref={reconcileBtnRef}
                type="button"
                className="button small-button primary"
                disabled={reconciling}
                onClick={() => void handleReconcilePending()}
              >
                {reconciling ? '查證中…' : '重新查證'}
              </button>
              <button
                type="button"
                className="button small-button"
                onClick={() => {
                  clearSecrets();
                  navigate(aiProvidersDetailPath(section, staged.resource.id, 'credentials'), true);
                }}
              >
                前往資源憑證頁查證
              </button>
            </div>
          </div>
        </div>
      )}

      {staged.stage === 'upload-confirmed-pending-finalize' && (
        <div className="ai-callout warning" role="alert">
          <Icon name="alert" />
          <div className="ai-grow">
            <strong>憑證已儲存為 v{staged.receipt.credentialVersion}，尚未套用至新修訂</strong>
            <p className="small" style={{ marginTop: 4 }}>{staged.error}</p>
            <DiagnosticDetails classified={staged.classified} />
            <div className="ai-row-actions" style={{ justifyContent: 'flex-start', marginTop: 10 }}>
              {staged.uncertain ? (
                <button
                  ref={reconcileBtnRef}
                  type="button"
                  className="button small-button primary"
                  disabled={reconciling}
                  onClick={() => void handleReconcilePending()}
                >
                  {reconciling ? '查證中…' : '重新查證'}
                </button>
              ) : (
                <button type="button" className="button small-button primary" disabled={busy || reconcileRequired} onClick={() => void handleSave()}>
                  重試套用修訂（不重傳憑證）
                </button>
              )}
              <button
                type="button"
                className="button small-button"
                onClick={() => {
                  clearSecrets();
                  navigate(aiProvidersDetailPath(section, staged.resource.id, 'revisions'), true);
                }}
              >
                開啟已建立的草稿
              </button>
              {canManage && !isNew && (
                <button
                  type="button"
                  className="button small-button ai-btn-danger"
                  disabled={revokeBusy || reconcileRequired || staged.uncertain === true}
                  title={reconcileRequired || staged.uncertain ? '請先完成重新查證，確認此憑證未被新修訂引用' : undefined}
                  onClick={() => setRevokeConfirmVersion(staged.receipt.credentialVersion)}
                >
                  銷毀未套用憑證 v{staged.receipt.credentialVersion}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {staged.stage === 'conflict' && (
        <div className="ai-callout error" role="alert">
          <Icon name="alert" />
          <div className="ai-grow">
            <strong>{staged.error}</strong>
            <p className="small muted" style={{ marginTop: 4 }}>
              您的本機非機密草稿與復原紀錄已保留，不會在讀取遠端時被覆蓋。
            </p>
            <DiagnosticDetails classified={staged.classified} />
            <div className="ai-row-actions" style={{ justifyContent: 'flex-start', marginTop: 10 }}>
              {resource ? (
                <>
                  <button
                    type="button"
                    className="button small-button primary"
                    disabled={conflictCompareLoading}
                    onClick={() => void handleLoadConflictRemote()}
                  >
                    {conflictCompareLoading ? '讀取中…' : conflictRemote ? '重新讀取遠端' : '比對遠端版本'}
                  </button>
                  <button
                    type="button"
                    className="button small-button"
                    onClick={() => { setStaged({ stage: 'idle' }); setConflictRemote(null); }}
                  >
                    保留本機繼續編輯
                  </button>
                </>
              ) : (
                <Link className="button small-button" href={aiProvidersListPath(section)}>
                  前往清單查證
                </Link>
              )}
            </div>
            {conflictRemote && (
              <div className="ai-conflict-compare" style={{ marginTop: 12, display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
                <div className="panel panel-body">
                  <strong>本機草稿（目前保留）</strong>
                  <div className="small" style={{ marginTop: 6 }}>名稱：{nameDraft}</div>
                  {kind === 'profile' && <div className="small">綁定數量：{bindings.length}</div>}
                  <div className="small muted">復原紀錄索引：{draft.historyIndex}</div>
                </div>
                <div className="panel panel-body">
                  <strong>遠端版本（g{conflictRemote.resource.generation}{conflictRemote.revId ? ` · 修訂 #${conflictRemote.revId}` : ''}）</strong>
                  <div className="small" style={{ marginTop: 6 }}>名稱：{conflictRemote.name}</div>
                  {kind === 'profile' && <div className="small">綁定數量：{conflictRemote.bindings.length}</div>}
                  <div className="ai-row-actions" style={{ justifyContent: 'flex-start', marginTop: 8 }}>
                    <button
                      type="button"
                      className="button small-button"
                      onClick={() => {
                        setResource(conflictRemote.resource);
                        setNameDraft(conflictRemote.name);
                        setBaseName(conflictRemote.name);
                        setDraft(createDraftState(kind, conflictRemote.settings));
                        setBaseCanonicalJson(serializeSnapshot(conflictRemote.settings));
                        setDependencyId(conflictRemote.dependencyId);
                        setBaseDependencyId(conflictRemote.dependencyId);
                        setBindings(conflictRemote.bindings);
                        setBaseBindingsJson(JSON.stringify(conflictRemote.bindings));
                        setLoadedRevisionId(conflictRemote.revId);
                        setConflictRemote(null);
                        setStaged({ stage: 'idle' });
                        showToast('已套用遠端版本至編輯器。');
                      }}
                    >
                      改採遠端版本
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {saveError && (staged.stage === 'idle' || !('error' in staged) || staged.error !== saveError) && (
        <div className="ai-callout error" role="alert">
          <Icon name="alert" />
          <div className="ai-grow">
            <div>{saveError}</div>
            <DiagnosticDetails classified={saveErrorClassified ?? undefined} />
            {saveErrorClassified?.needsLogin && loginHref && (
              <div className="ai-row-actions" style={{ justifyContent: 'flex-start', marginTop: 8 }}>
                <a className="button small-button primary" href={loginHref(currentLocation)}>前往登入</a>
              </div>
            )}
          </div>
        </div>
      )}

      <div className="ai-detail-grid ai-panel-enter" key={tab}
        id={tabsId + '-panel'} role="tabpanel" aria-labelledby={tabsId + '-' + tab} tabIndex={0}>
        <div className="ai-card">
          <div className="ai-card-pad ai-section-header" style={{ paddingBottom: 0, marginBottom: 0 }}>
            <div>
              <h2>{sectionHeading.title}</h2>
              <p>{sectionHeading.desc}</p>
              {tab === 'advanced' && modeNotice && <p role="alert" className="small">{modeNotice}</p>}
            </div>
            {(tab === 'general' || tab === 'advanced') && (
              <ModeSegmentedControl mode={draft.mode} onSelect={handleModeSwitch} />
            )}
          </div>

          <div className="ai-settings-body">
            {(tab === 'general' || (tab === 'advanced' && draft.mode !== 'normal')) && (
              <GeneralForm
                kind={kind}
                nameDraft={nameDraft}
                onNameChange={setNameDraft}
                draft={draft}
                onDraftChange={setDraft}
                bindings={bindings}
                onBindingsChange={setBindings}
                dependencyId={dependencyId}
                onDependencyIdChange={setDependencyId}
                connectionOptions={connectionOptions}
                modelOptions={modelOptions}
                profileOptions={profileOptions}
                modeNotice={modeNotice}
                onModeNotice={setModeNotice}
                bindingErrors={bindingErrors}
                readOnly={!canEdit || busy}
              >
                {isNew && kind === 'connection' && (
                  <ConnectionCredentialsSection
                    isNew={isNew}
                    settings={draft.canonical}
                    secretIntent={secretIntent}
                    onSecretIntentChange={setSecretIntent}
                    metadata={credMeta}
                    metadataState={credMetaState}
                    metadataError={credMetaError}
                    secretClearedNotice={(staged.stage === 'partial-created' || staged.stage === 'upload-uncertain') && staged.secretCleared === true}
                    stepUpHref={loginHref ? loginHref(currentLocation) + '&step_up=1' : undefined}
                    canEdit={canEdit && !busy}
                    canRevoke={canManage}
                    revokeBusy={revokeBusy}
                    onRevokeVersion={v => void handleRevokeCredentialVersion(v)}
                  />
                )}
              </GeneralForm>
            )}

            {tab === 'advanced' && draft.mode === 'normal' && (
              <AdvancedForm
                kind={kind}
                draft={draft}
                onDraftChange={setDraft}
                connectionProvider={selectedConnectionProvider?.revision === dependencyId ? selectedConnectionProvider.provider : null}
                readOnly={!canEdit || busy}
              />
            )}

            {tab === 'status' && resource && (
              <RuntimeStatusPanel key={resource.id + ':' + resource.activeRevisionId} api={api} resource={resource} />
            )}

            {tab === 'credentials' && !isNew && kind === 'connection' && (
              <ConnectionCredentialsSection
                isNew={false}
                settings={draft.canonical}
                secretIntent={secretIntent}
                onSecretIntentChange={setSecretIntent}
                metadata={credMeta}
                metadataState={credMetaState}
                metadataError={credMetaError}
                onRefreshMetadata={resource ? () => void loadCredentialMetadata(resource) : undefined}
                stepUpHref={loginHref ? loginHref(currentLocation) + '&step_up=1' : undefined}
                canEdit={canEdit && !busy}
                canRevoke={canManage}
                revokeBusy={revokeBusy}
                onRevokeVersion={v => void handleRevokeCredentialVersion(v)}
              />
            )}

            {tab==='permissions'&&!writable&&<p>目前只有檢視權限，無法管理分享設定。</p>}
            {tab === 'permissions' && resource && writable && (
              <PermissionsTab
                api={api}
                resource={resource}
                onResourceUpdated={setResource}
                onToast={showToast}
              />
            )}

            {tab === 'revisions' && resource && (
              <RevisionsTab
                api={api}
                resource={resource}
                activeSettings={activeSettings}
                currentDraftSettings={draft.canonical}
                dirty={dirty}
                blocked={!writable || busy || staged.stage !== 'idle'}
                onLoadRevision={revId => {
                  void loadRevisionIntoEditor(resource, revId, revId === resource.activeRevisionId).then(() => {
                    setTab('general');
                    navigate(aiProvidersDetailPath(section, resource.id, 'general'), true);
                    showToast(`已載入修訂 #${revId} 至編輯器。`);
                  }).catch(err => setSaveError(errorMessage(err, `無法載入修訂 #${revId}。`)));
                }}
                onResourceUpdated={updated => {
                  setResource(updated);
                  void loadExistingResource(updated.id);
                }}
                onArchived={archived => {
                  setResource(archived);
                  setCanEdit(false);
                  onCountsChanged?.();
                  showToast(`已封存「${archived.name}」。`);
                }}
                onToast={showToast}
                canPauseHistorical={Boolean(canManage && api.setPaused)}
                pauseBusy={pauseBusy}
                onPauseHistorical={() => void togglePause()}
              />
            )}
          </div>

          {(tab === 'general' || tab === 'advanced' || tab === 'credentials') && (
            <div className="ai-savebar">
              <span className="ai-savebar-status" role="status" aria-live="polite">
                {savebarStatusText}
              </span>
              <div className="ai-heading-actions">
                <button
                  type="button"
                  className="button"
                  disabled={busy}
                  onClick={() => requestNavigate(aiProvidersListPath(section))}
                >
                  {isEffectivelyNew ? '取消' : '返回清單'}
                </button>
                {mayApply && (
                  <button type="button" className="button"
                    disabled={busy || !draft.parseValid || draft.diagnostics.length > 0 || hasBlockingBindingErrors}
                    onClick={() => void handleSave(true)}>
                    儲存並啟用
                  </button>
                )}
                {canEdit && (
                  <button
                    type="button"
                    className="button primary"
                    aria-busy={busy}
                    disabled={busy || reconcileRequired || partialNeedsSecret || staged.stage === 'conflict' || (!isNew && !dirty && staged.stage !== 'upload-confirmed-pending-finalize') || !draft.parseValid || draft.diagnostics.length > 0 || hasBlockingBindingErrors}
                    onClick={() => void handleSave()}
                  >
                    {primaryActionLabel}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        <aside className="ai-aside">
          <div className="ai-card">
            <div className="ai-aside-title">資源摘要</div>
            <div className="ai-aside-body">
              <div className="ai-kv">
                <span>設定狀態</span>
                <span>{isEffectivelyNew ? '未建立' : effectiveResource ? stateLabel(effectiveResource.state) : '—'}</span>
              </div>
              {effectiveResource?.paused && (
                <div className="ai-kv">
                  <span>執行控制</span>
                  <span>已暫停新工作</span>
                </div>
              )}
              <div className="ai-kv">
                <span>啟用版本</span>
                <span>{effectiveResource?.activeRevisionId ? `修訂 #${effectiveResource.activeRevisionId}` : '尚未啟用'}</span>
              </div>
              {draftRevisionId !== null && draftRevisionId !== effectiveResource?.activeRevisionId && (
                <div className="ai-kv">
                  <span>較新草稿</span>
                  <span>修訂 #{draftRevisionId}</span>
                </div>
              )}
              {kind === 'connection' && (
                <>
                  <div className="ai-kv">
                    <span>憑證版本</span>
                    <span>{asideCredentialLabel}</span>
                  </div>
                  <div className="ai-kv">
                    <span>TLS</span>
                    <span>{deriveTlsSummary(draft.canonical).split('（')[0]}</span>
                  </div>
                </>
              )}
              {effectiveResource && (
                <details style={{ marginTop: 12 }}>
                  <summary className="small muted" style={{ cursor: 'pointer' }}>進階識別資訊</summary>
                  <div style={{ marginTop: 8 }}>
                    <div className="ai-kv">
                      <span>資源 ID</span>
                      <code>#{effectiveResource.id}</code>
                    </div>
                    <div className="ai-kv">
                      <span>變更序號</span>
                      <code>g{effectiveResource.generation}</code>
                    </div>
                    {loadedRevisionId !== null && (
                      <div className="ai-kv">
                        <span>編輯修訂</span>
                        <code>#{loadedRevisionId}</code>
                      </div>
                    )}
                    {effectiveResource.credentialRef && (
                      <div className="ai-kv">
                        <span>憑證參照</span>
                        <code>{effectiveResource.credentialRef}</code>
                      </div>
                    )}
                  </div>
                </details>
              )}
            </div>
          </div>

          <div className="ai-card">
            <div className="ai-aside-title">
              <Icon name="help" />
              工作方式
            </div>
            <div className="ai-aside-body">
              <p className="small muted">
                編輯設定不會立即影響執行中的工作。儲存草稿後，需另行啟用指定修訂。
              </p>
              {isNew ? (
                <p className="small muted" style={{ marginTop: 10 }}>
                  建立草稿後即可管理權限、憑證版本與歷史修訂。
                </p>
              ) : (
                <div style={{ marginTop: 10 }}>
                  <button type="button" className="ai-aside-link" onClick={() => handleTabChange('revisions')}>
                    <Icon name="clock" />
                    查看歷史修訂
                  </button>
                  <button type="button" className="ai-aside-link" onClick={() => handleTabChange('permissions')}>
                    <Icon name="shield" />
                    管理資源權限
                  </button>
                </div>
              )}
            </div>
          </div>
        </aside>
      </div>

      {toast && (
        <div className="ai-toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}

      {revokeConfirmVersion !== null && (
        <dialog
          open
          className="ai-dialog"
          aria-labelledby="ai-revoke-confirm-title"
          onCancel={() => setRevokeConfirmVersion(null)}
        >
          <div className="ai-dialog-head">
            <h3 id="ai-revoke-confirm-title">確認銷毀憑證版本 v{revokeConfirmVersion}？</h3>
            <button type="button" className="icon-button" aria-label="關閉" onClick={() => setRevokeConfirmVersion(null)}>
              <Icon name="close" />
            </button>
          </div>
          <div className="ai-dialog-body">
            <p className="small">
              此操作會永久銷毀未套用的憑證版本 v{revokeConfirmVersion}。銷毀前請確認沒有任何修訂正在引用此版本；若失敗或結果未明，系統將保留待處理狀態。
            </p>
          </div>
          <div className="ai-dialog-foot">
            <button type="button" className="button" onClick={() => setRevokeConfirmVersion(null)}>取消</button>
            <button
              type="button"
              className="button ai-btn-danger"
              disabled={revokeBusy || reconcileRequired}
              onClick={() => {
                const v = revokeConfirmVersion;
                setRevokeConfirmVersion(null);
                void handleRevokeCredentialVersion(v).then(ok => {
                  if (ok && staged.stage === 'upload-confirmed-pending-finalize' && staged.receipt.credentialVersion === v) {
                    setStaged({ stage: 'idle' });
                  }
                });
              }}
            >
              確認銷毀 v{revokeConfirmVersion}
            </button>
          </div>
        </dialog>
      )}

      <dialog
        ref={discardDialogRef}
        className="ai-dialog"
        aria-labelledby="ai-discard-title"
        onClose={() => { setDiscardDialogOpen(false); setPendingLeaveHref(null); }}
        onClick={e => { if (e.target === e.currentTarget) { setDiscardDialogOpen(false); setPendingLeaveHref(null); } }}
      >
        <div className="ai-dialog-head">
          <h3 id="ai-discard-title">捨棄未儲存的變更？</h3>
          <button type="button" className="icon-button" aria-label="關閉" onClick={() => { setDiscardDialogOpen(false); setPendingLeaveHref(null); }}>
            <Icon name="close" />
          </button>
        </div>
        <div className="ai-dialog-body">
          <p className="small">
            目前有尚未儲存的設定變更或已輸入的憑證資料。離開後將捨棄本機變更，並立即清除暫存的機密欄位。
          </p>
        </div>
        <div className="ai-dialog-foot">
          <button type="button" className="button" onClick={() => { setDiscardDialogOpen(false); setPendingLeaveHref(null); }}>
            繼續編輯
          </button>
          <button type="button" className="button ai-btn-danger" onClick={confirmDiscardAndLeave}>
            捨棄並離開
          </button>
        </div>
      </dialog>
    </div>
  );
}
