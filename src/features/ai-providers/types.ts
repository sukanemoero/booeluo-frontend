import { AppError } from '../../core/errors.ts';
import type { CoreResource, CoreResourceKind, CoreResourceState } from '../core-registry/index.ts';
import type { CredentialUploadResult } from '../../infrastructure/http/credentials.ts';

export type AIProvidersSection = 'connections' | 'models' | 'profiles' | 'strategies';
export type AIProvidersDetailTab = 'general' | 'advanced' | 'status' | 'credentials' | 'permissions' | 'revisions';
export type AIProvidersFilterState = '' | CoreResourceState;

export type KindMeta = Readonly<{
  kind: CoreResourceKind;
  section: AIProvidersSection;
  label: string;
  plural: string;
  description: string;
  icon: 'server' | 'grid' | 'jobs' | 'settings';
  namePlaceholder: string;
}>;

export const KIND_META: Readonly<Record<CoreResourceKind, KindMeta>> = {
  connection: {
    kind: 'connection',
    section: 'connections',
    label: 'Connection',
    plural: 'Connections',
    description: '管理服務端點、驗證方式與安全傳輸設定。',
    icon: 'server',
    namePlaceholder: '例如 OpenAI main',
  },
  model: {
    kind: 'model',
    section: 'models',
    label: 'Model',
    plural: 'Models',
    description: '為每個模型定義能力、限制與來源 Connection 修訂。',
    icon: 'grid',
    namePlaceholder: '例如 GPT-4o mini',
  },
  profile: {
    kind: 'profile',
    section: 'profiles',
    label: 'Profile',
    plural: 'Profiles',
    description: '將模型修訂分配給工作流程中的各個任務角色。',
    icon: 'jobs',
    namePlaceholder: '例如 Default image analysis',
  },
  strategy: {
    kind: 'strategy',
    section: 'strategies',
    label: 'Strategy',
    plural: 'Strategies',
    description: '相容性執行策略（指向既有 Profile 修訂）。',
    icon: 'settings',
    namePlaceholder: '例如 Default strategy',
  },
};

export const SECTION_TO_KIND: Readonly<Record<AIProvidersSection, CoreResourceKind>> = {
  connections: 'connection',
  models: 'model',
  profiles: 'profile',
  strategies: 'strategy',
};

export const CAPABILITIES = ['chat', 'embeddings', 'image_generation', 'vision', 'speech_to_text', 'text_to_speech', 'content_rating', 'regions', 'rerank'] as const;
export const MODALITIES = ['text', 'image', 'audio', 'video'] as const;
export const PROVIDER_OPTIONS = [
  ['openai_compatible', 'OpenAI-compatible'],
  ['openrouter', 'OpenRouter'],
  ['groq', 'Groq'],
  ['litellm', 'LiteLLM'],
  ['ollama', 'Ollama'],
  ['vllm', 'vLLM'],
  ['custom', 'Custom'],
] as const;
export const DIALECT_OPTIONS = [
  ['openai_v1', 'OpenAI v1'],
  ['ollama_native', 'Ollama native'],
] as const;
export const AUTH_OPTIONS = [
  ['bearer', 'Bearer token'],
  ['api_key_header', 'API key header'],
] as const;
export const PROTOCOL_OPTIONS = [
  ['https-json', 'HTTPS / JSON'],
  ['http-json', 'HTTP / JSON（僅限政策允許本機）'],
] as const;
export const ANALYSIS_BINDING_ROLES = ['vision', 'primary', 'content_rating', 'embedding', 'semantic', 'affective', 'subject', 'region_detect', 'region_embedding', 'enriched', 'compare'] as const;
export const SEARCH_BINDING_ROLES = ['query_embedding', 'embedding', 'semantic', 'affective', 'subject', 'region_embedding', 'enriched', 'rerank'] as const;
export const BINDING_ROLES = [
  'vision', 'primary', 'content_rating', 'query_embedding', 'embedding',
  'semantic', 'affective', 'subject', 'region_detect', 'region_embedding', 'enriched', 'compare', 'rerank',
] as const;

export function bindingRolesForContract(contract: unknown): readonly string[] {
  if (contract === 'search') return SEARCH_BINDING_ROLES;
  if (contract === 'analysis') return ANALYSIS_BINDING_ROLES;
  return BINDING_ROLES;
}

export function defaultBindingRoleForContract(contract: unknown): string {
  return contract === 'search' ? 'query_embedding' : 'vision';
}

export type CredentialMetaState =
  | 'idle'
  | 'loading'
  | 'loaded'
  | 'missing'
  | 'policy_denied'
  | 'step_up_required'
  | 'denied'
  | 'unknown'
  | 'unavailable';

export type ProviderErrorCategory =
  | 'unauthenticated'
  | 'policy_denied'
  | 'step_up_required'
  | 'forbidden'
  | 'conflict'
  | 'validation'
  | 'rate_limited'
  | 'uncertain'
  | 'unavailable'
  | 'not_found'
  | 'unknown';

export type ClassifiedProviderError = Readonly<{
  category: ProviderErrorCategory;
  status: number | null;
  backendCode: string | null;
  requestId: string | null;
  message: string;
  uncertain: boolean;
  needsLogin: boolean;
  fieldErrors: readonly Readonly<{ path: string; message: string }>[];
}>;

export function aiProvidersOverviewPath(): string {
  return '/ai-providers';
}

export function aiProvidersListPath(section: AIProvidersSection, params?: { q?: string; state?: string }): string {
  const sp = new URLSearchParams();
  if (params?.q?.trim()) sp.set('q', params.q.trim());
  if (params?.state) sp.set('state', params.state);
  const qs = sp.toString();
  return `/ai-providers/${section}${qs ? `?${qs}` : ''}`;
}

export function aiProvidersNewPath(
  section: AIProvidersSection,
  tab?: 'general' | 'advanced',
  contract?: 'analysis' | 'search',
): string {
  const sp = new URLSearchParams();
  if (tab && tab !== 'general') sp.set('tab', tab);
  if (section === 'profiles' && contract) sp.set('contract', contract);
  const qs = sp.toString();
  return `/ai-providers/${section}/new${qs ? `?${qs}` : ''}`;
}

export function aiProvidersDetailPath(section: AIProvidersSection, id: number, tab?: AIProvidersDetailTab): string {
  return `/ai-providers/${section}/${id}${tab && tab !== 'general' ? `?tab=${tab}` : ''}`;
}

export type RoutingOverrides = Readonly<{
  only?: readonly string[];
  require_parameters?: boolean;
  zdr?: boolean;
  data_collection?: 'deny';
}>;

export type BindingOverrides = Readonly<{
  temperature?: number;
  top_p?: number;
  max_output_tokens?: number;
  routing?: RoutingOverrides;
}>;

export type BindingDraft = Readonly<{
  role: string;
  model_revision_id: string;
  priority: number;
  required: boolean;
  overrides: BindingOverrides;
  unsupportedOverrideKeys?: readonly string[];
  unsupportedRoutingKeys?: readonly string[];
}>;

const ALLOWED_OVERRIDE_KEYS = new Set(['temperature', 'top_p', 'max_output_tokens', 'routing']);
const ALLOWED_ROUTING_KEYS = new Set(['only', 'require_parameters', 'zdr', 'data_collection']);

export function normalizeRoutingOverrides(raw: unknown): {
  routing?: RoutingOverrides;
  unsupportedKeys: string[];
} {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { unsupportedKeys: [] };
  }
  const src = raw as Record<string, unknown>;
  const unsupportedKeys: string[] = [];
  const out: {
    only?: string[];
    require_parameters?: boolean;
    zdr?: boolean;
    data_collection?: 'deny';
  } = {};
  for (const key of Object.keys(src)) {
    if (!ALLOWED_ROUTING_KEYS.has(key)) {
      unsupportedKeys.push(key);
    }
  }
  if (Array.isArray(src.only)) {
    const slugs = src.only.filter((x): x is string => typeof x === 'string');
    if (slugs.length > 0 && slugs.length === src.only.length) {
      out.only = slugs;
    } else if (src.only.length > 0) {
      unsupportedKeys.push('only');
    }
  } else if ('only' in src && src.only !== undefined) {
    unsupportedKeys.push('only');
  }
  if (typeof src.require_parameters === 'boolean') {
    out.require_parameters = src.require_parameters;
  } else if ('require_parameters' in src && src.require_parameters !== undefined) {
    unsupportedKeys.push('require_parameters');
  }
  if (typeof src.zdr === 'boolean') {
    out.zdr = src.zdr;
  } else if ('zdr' in src && src.zdr !== undefined) {
    unsupportedKeys.push('zdr');
  }
  if (src.data_collection === 'deny') {
    out.data_collection = 'deny';
  } else if ('data_collection' in src && src.data_collection !== undefined) {
    unsupportedKeys.push('data_collection');
  }
  return {
    ...(Object.keys(out).length > 0 ? { routing: out } : {}),
    unsupportedKeys,
  };
}

export type SecretIntent = Readonly<{
  apiKey: string;
  caPem: string;
  caName: string;
  clientCertPem: string;
  clientCertName: string;
  clientKeyPem: string;
  clientKeyName: string;
  confirmReplaceBundle: boolean;
}>;

export function emptySecretIntent(): SecretIntent {
  return {
    apiKey: '',
    caPem: '',
    caName: '',
    clientCertPem: '',
    clientCertName: '',
    clientKeyPem: '',
    clientKeyName: '',
    confirmReplaceBundle: false,
  };
}

export function hasSecretIntent(intent: SecretIntent): boolean {
  return Boolean(
    intent.apiKey.trim() ||
    intent.caPem.trim() ||
    intent.clientCertPem.trim() ||
    intent.clientKeyPem.trim(),
  );
}

export function defaultSettingsForKind(
  kind: CoreResourceKind,
  opts?: { workflowContract?: 'analysis' | 'search' },
): Record<string, unknown> {
  if (kind === 'connection') {
    return {
      protocol: 'https-json',
      provider: 'openai_compatible',
      dialect: 'openai_v1',
      auth: 'bearer',
      endpoint: '',
      enabled: true,
    };
  }
  if (kind === 'model') {
    return {
      model_code: '',
      capabilities: ['vision'],
      modalities: ['text', 'image'],
    };
  }
  if (kind === 'profile') {
    const contract = opts?.workflowContract === 'search' ? 'search' : 'analysis';
    return {
      schema_version: 1,
      workflow_contract: contract,
      workflow_version: 1,
    };
  }
  return {
    semantics_version: 1,
    timeout_seconds: 30,
    max_attempts: 1,
    selection: 'ordered',
  };
}

export function deriveTlsSummary(settings: Record<string, unknown>): string {
  const protocol = settings.protocol;
  const endpoint = typeof settings.endpoint === 'string' ? settings.endpoint : '';
  if (protocol === 'http-json' || endpoint.startsWith('http://')) {
    return 'HTTP · 無 TLS（僅限政策允許本機，不可附帶憑證）';
  }
  const hasCa = Boolean(settings.tls_ca_ref);
  const hasMtls = Boolean(settings.tls_client_cert_ref && settings.tls_client_key_ref);
  if (hasCa && hasMtls) return 'HTTPS · 自訂 CA + 雙向 mTLS（自動推導）';
  if (hasMtls) return 'HTTPS · 系統 CA + 雙向 mTLS（自動推導）';
  if (hasCa) return 'HTTPS · 自訂 CA（自動推導）';
  return 'HTTPS · 系統 CA（自動推導）';
}

export type StagedSaveState =
  | Readonly<{ stage: 'idle' }>
  | Readonly<{ stage: 'creating' }>
  | Readonly<{ stage: 'create-failed'; error: string; classified: ClassifiedProviderError }>
  | Readonly<{ stage: 'create-uncertain'; error: string; classified: ClassifiedProviderError }>
  | Readonly<{ stage: 'uploading'; resource: CoreResource; draftRevisionId: number }>
  | Readonly<{ stage: 'finalizing'; resource: CoreResource; draftRevisionId: number | null; receipt: CredentialUploadResult | null }>
  | Readonly<{ stage: 'partial-created'; resource: CoreResource; draftRevisionId: number; error: string; classified?: ClassifiedProviderError; secretCleared?: boolean }>
  | Readonly<{ stage: 'upload-uncertain'; resource: CoreResource; draftRevisionId: number | null; error: string; observedVersion: number | null; classified?: ClassifiedProviderError; secretCleared?: boolean }>
  | Readonly<{ stage: 'upload-confirmed-pending-finalize'; resource: CoreResource; draftRevisionId: number | null; receipt: CredentialUploadResult; error: string; classified?: ClassifiedProviderError; uncertain?: boolean }>
  | Readonly<{ stage: 'conflict'; resource: CoreResource | null; error: string; classified?: ClassifiedProviderError }>;

export function extractCredentialName(ref: string | null | undefined): string | null {
  if (!ref || !ref.startsWith('security:')) return null;
  const name = ref.slice('security:'.length);
  return /^[a-zA-Z0-9_-]{1,96}$/.test(name) ? name : null;
}

export function normalizeBindings(raw: readonly Readonly<Record<string, unknown>>[]): BindingDraft[] {
  return raw.map(b => {
    const ov = b.overrides && typeof b.overrides === 'object' && !Array.isArray(b.overrides)
      ? (b.overrides as Record<string, unknown>)
      : {};
    const unsupportedOverrideKeys = Object.keys(ov).filter(k => !ALLOWED_OVERRIDE_KEYS.has(k));
    const overrides: {
      temperature?: number;
      top_p?: number;
      max_output_tokens?: number;
      routing?: RoutingOverrides;
    } = {};
    if (typeof ov.temperature === 'number') overrides.temperature = ov.temperature;
    if (typeof ov.top_p === 'number') overrides.top_p = ov.top_p;
    if (typeof ov.max_output_tokens === 'number') overrides.max_output_tokens = ov.max_output_tokens;
    let unsupportedRoutingKeys: string[] = [];
    if ('routing' in ov && ov.routing !== undefined) {
      const normalized = normalizeRoutingOverrides(ov.routing);
      if (normalized.routing) overrides.routing = normalized.routing;
      unsupportedRoutingKeys = normalized.unsupportedKeys;
    }
    return {
      role: typeof b.role === 'string' ? b.role : 'vision',
      model_revision_id: b.model_revision_id !== undefined && b.model_revision_id !== null ? String(b.model_revision_id) : '',
      priority: typeof b.priority === 'number' && Number.isInteger(b.priority) ? b.priority : 0,
      required: b.required !== false,
      overrides,
      ...(unsupportedOverrideKeys.length > 0 ? { unsupportedOverrideKeys } : {}),
      ...(unsupportedRoutingKeys.length > 0 ? { unsupportedRoutingKeys } : {}),
    };
  });
}

export function serializeBindings(bindings: readonly BindingDraft[]): Record<string, unknown>[] {
  return bindings.map(b => {
    const ov: Record<string, unknown> = {};
    if (b.overrides.temperature !== undefined) ov.temperature = b.overrides.temperature;
    if (b.overrides.top_p !== undefined) ov.top_p = b.overrides.top_p;
    if (b.overrides.max_output_tokens !== undefined) ov.max_output_tokens = b.overrides.max_output_tokens;
    if (b.overrides.routing) {
      const rt: Record<string, unknown> = {};
      if (b.overrides.routing.only && b.overrides.routing.only.length > 0) rt.only = [...b.overrides.routing.only];
      if (b.overrides.routing.require_parameters !== undefined) rt.require_parameters = b.overrides.routing.require_parameters;
      if (b.overrides.routing.zdr !== undefined) rt.zdr = b.overrides.routing.zdr;
      if (b.overrides.routing.data_collection === 'deny') rt.data_collection = 'deny';
      if (Object.keys(rt).length > 0) ov.routing = rt;
    }
    return {
      role: b.role.trim(),
      model_revision_id: Number(b.model_revision_id.trim()),
      priority: Number.isInteger(b.priority) ? b.priority : 0,
      required: b.required,
      ...(Object.keys(ov).length > 0 ? { overrides: ov } : {}),
    };
  });
}

export function hasUnsupportedBindingFields(bindings: readonly BindingDraft[]): string[] {
  const issues: string[] = [];
  for (let i = 0; i < bindings.length; i++) {
    const b = bindings[i]!;
    if (b.unsupportedOverrideKeys && b.unsupportedOverrideKeys.length > 0) {
      issues.push(`Binding #${i + 1} 含不支援的 overrides 欄位（${b.unsupportedOverrideKeys.join(', ')}），已阻止儲存以避免遺失設定。`);
    }
    if (b.unsupportedRoutingKeys && b.unsupportedRoutingKeys.length > 0) {
      issues.push(`Binding #${i + 1} 含不支援的 overrides.routing 欄位（${b.unsupportedRoutingKeys.join(', ')}），已阻止儲存以避免遺失路由限制。`);
    }
  }
  return issues;
}

export function isStagedReconcileRequired(staged: StagedSaveState): boolean {
  return (
    staged.stage === 'create-uncertain' ||
    staged.stage === 'upload-uncertain' ||
    (staged.stage === 'upload-confirmed-pending-finalize' && staged.uncertain === true)
  );
}

export type ModelCapabilitySnapshot = Readonly<{
  capabilities: readonly string[];
  modalities: readonly string[];
  maxOutputTokens: number | null;
  contextWindow: number | null;
}>;

/** Client-side pre-check mirroring Core Registry#append_bindings! and validate_profile_bindings!.
 * Core remains authoritative; omitted or hidden model metadata is not guessed. */
export function validateProfileBindings(
  settings: Record<string, unknown>,
  bindings: readonly BindingDraft[],
  modelSnapshots?: ReadonlyMap<number, ModelCapabilitySnapshot>,
): string[] {
  const errors: string[] = [];
  if (bindings.length === 0) {
    errors.push('Profile 必須至少包含一個 Model binding。');
    return errors;
  }
  if (bindings.length > 16) {
    errors.push('Profile 最多只能設定 16 筆 Model binding。');
  }
  const contract = settings.workflow_contract;
  const searchConfig = settings.search_config && typeof settings.search_config === 'object' && !Array.isArray(settings.search_config)
    ? (settings.search_config as Record<string, unknown>)
    : null;
  const rerankCfg = searchConfig?.rerank && typeof searchConfig.rerank === 'object' && !Array.isArray(searchConfig.rerank)
    ? (searchConfig.rerank as Record<string, unknown>)
    : null;
  const reqQueryModalities = Array.isArray(searchConfig?.query_modalities)
    ? searchConfig.query_modalities.filter((x): x is string => typeof x === 'string')
    : [];

  if (!bindings.some(b => b.required)) {
    errors.push('至少需要一筆 Model binding 勾選為必要任務（required）。');
  }

  const seenRolePriority = new Set<string>();
  const seenRoleModel = new Set<string>();
  const rolesPresent = new Set<string>();

  bindings.forEach((b, idx) => {
    const label = `Binding ${idx + 1}`;
    const role = b.role.trim();
    if (!/^[a-z][a-z0-9_]{0,31}$/.test(role)) {
      errors.push(`${label}：角色名稱格式無效。`);
    } else {
      rolesPresent.add(role);
      if (contract === 'search' && !(SEARCH_BINDING_ROLES as readonly string[]).includes(role)) {
        errors.push(`${label}：搜尋 Profile 不支援角色「${role}」（僅支援 ${SEARCH_BINDING_ROLES.join('、')}）。`);
      } else if (contract === 'analysis' && !(ANALYSIS_BINDING_ROLES as readonly string[]).includes(role)) {
        errors.push(`${label}：圖片分析 Profile 不支援角色「${role}」（僅支援 ${ANALYSIS_BINDING_ROLES.join('、')}）。`);
      }
    }

    const revId = Number(b.model_revision_id.trim());
    if (!b.model_revision_id.trim() || !Number.isInteger(revId) || revId < 1) {
      errors.push(`${label}：請選擇一個有效的 Model 修訂。`);
    }

    if (!Number.isInteger(b.priority) || b.priority < 0 || b.priority > 1000) {
      errors.push(`${label}：優先順序必須為 0 到 1000 的整數。`);
    }

    if (role) {
      const rpKey = `${role}:${b.priority}`;
      if (seenRolePriority.has(rpKey)) {
        errors.push(`${label}：相同角色「${role}」不可使用重複的優先順序 ${b.priority}。`);
      } else {
        seenRolePriority.add(rpKey);
      }
      if (Number.isInteger(revId) && revId >= 1) {
        const rmKey = `${role}:${revId}`;
        if (seenRoleModel.has(rmKey)) {
          errors.push(`${label}：相同角色「${role}」不可重複綁定同一個模型修訂 #${revId}。`);
        } else {
          seenRoleModel.add(rmKey);
        }
      }
    }

    // Override parameter bounds
    if (b.overrides.temperature !== undefined && (!Number.isFinite(b.overrides.temperature) || b.overrides.temperature < 0 || b.overrides.temperature > 2)) {
      errors.push(`${label}：Temperature 必須介於 0 到 2 之間。`);
    }
    if (b.overrides.top_p !== undefined && (!Number.isFinite(b.overrides.top_p) || b.overrides.top_p <= 0 || b.overrides.top_p > 1)) {
      errors.push(`${label}：Top P 必須大於 0 且不超過 1。`);
    }
    if (b.overrides.max_output_tokens !== undefined && (!Number.isInteger(b.overrides.max_output_tokens) || b.overrides.max_output_tokens < 1 || b.overrides.max_output_tokens > 1_048_576)) {
      errors.push(`${label}：Max output tokens 必須為 1 到 1048576 的整數。`);
    }

    // Model capability & modality compatibility when model revision metadata is known
    const snap = Number.isInteger(revId) && revId >= 1 ? modelSnapshots?.get(revId) : undefined;
    if (snap && role) {
      const caps = snap.capabilities;
      const mods = snap.modalities;
      const ceiling = snap.maxOutputTokens ?? snap.contextWindow ?? 1_048_576;
      const profileMaxTok = settings.overrides && typeof settings.overrides === 'object' && !Array.isArray(settings.overrides)
        ? (settings.overrides as Record<string, unknown>).max_output_tokens
        : undefined;
      const effectiveMaxTok = b.overrides.max_output_tokens ?? (typeof profileMaxTok === 'number' ? profileMaxTok : undefined);
      if (effectiveMaxTok !== undefined && effectiveMaxTok > ceiling) {
        errors.push(`${label}：max_output_tokens（${effectiveMaxTok}）超過所選模型上限（${ceiling}）。`);
      }

      if (contract === 'search') {
        if (role === 'rerank') {
          if (!caps.includes('rerank')) {
            errors.push(`${label}：角色 rerank 需要具備 rerank 能力的模型。`);
          }
        } else {
          if (!caps.includes('embeddings')) {
            errors.push(`${label}：搜尋角色「${role}」需要具備 embeddings 能力的模型。`);
          }
          if (role === 'query_embedding' && reqQueryModalities.length > 0 && mods.length > 0) {
            const missingMods = reqQueryModalities.filter(m => !mods.includes(m));
            if (missingMods.length > 0) {
              errors.push(`${label}：所選模型缺少 search_config.query_modalities 要求的模態（${missingMods.join('、')}）。`);
            }
          }
        }
      } else if (contract === 'analysis' && caps.length > 0) {
        if (['embedding', 'semantic', 'affective', 'subject', 'region_embedding', 'enriched'].includes(role)) {
          if (!caps.includes('embeddings')) {
            errors.push(`${label}：角色「${role}」需要具備 embeddings 能力的模型。`);
          }
        } else if ((role === 'vision' || role === 'compare') && !caps.some(c => c === 'vision' || c === 'chat')) {
          errors.push(`${label}：角色「${role}」需要具備 vision 或 chat 能力的模型。`);
        } else if (role === 'content_rating' && !caps.some(c => c === 'content_rating' || c === 'vision' || c === 'chat')) {
          errors.push(`${label}：角色 content_rating 需要具備 content_rating、vision 或 chat 能力的模型。`);
        } else if (role === 'region_detect' && !caps.some(c => c === 'regions' || c === 'vision' || c === 'chat')) {
          errors.push(`${label}：角色 region_detect 需要具備 regions、vision 或 chat 能力的模型。`);
        }
      }
    }
  });

  if (contract === 'search' && rerankCfg?.enabled === true && !rolesPresent.has('rerank')) {
    errors.push('已啟用搜尋 Rerank（search_config.rerank.enabled），必須加入至少一筆角色為 rerank 的 Model binding。');
  }

  return errors;
}

export function errorStatus(error: unknown): number | null {
  // Handle both shared HTTP client AppError and credentials client errors uniformly.
  if (error instanceof AppError) {
    if (error.httpStatus !== null) return error.httpStatus;
    if (error.code === 'unauthenticated') return 401;
    if (error.code === 'forbidden') return 403;
    if (error.code === 'not_found') return 404;
    if (error.code === 'conflict') return 409;
    if (error.code === 'validation') return 422;
    if (error.code === 'rate_limited') return 429;
    if (error.code === 'timeout') return 504;
  }
  if (error && typeof error === 'object' && 'status' in error && typeof (error as { status: unknown }).status === 'number') {
    return (error as { status: number }).status;
  }
  return null;
}

export function classifyProviderError(
  error: unknown,
  context: 'create' | 'revise' | 'upload' | 'metadata' | 'activate' | 'general' = 'general',
): ClassifiedProviderError {
  const status = errorStatus(error);
  const appErr = error instanceof AppError ? error : null;
  const rec = error && typeof error === 'object' ? (error as { code?: unknown; backendCode?: unknown; requestId?: unknown; message?: unknown }) : {};
  const appCode = appErr?.code ?? (typeof rec.code === 'string' ? rec.code : '');
  const backendCode = appErr?.backendCode ?? (typeof rec.backendCode === 'string' ? rec.backendCode : (appCode && !['offline', 'unauthenticated', 'forbidden', 'not_found', 'conflict', 'validation', 'rate_limited', 'unavailable', 'timeout', 'acceptance_unknown', 'unsupported', 'canceled', 'unknown'].includes(appCode) ? appCode : null));
  const requestId = appErr?.requestId ?? (typeof rec.requestId === 'string' ? rec.requestId : null);
  const fieldErrors = appErr?.fieldErrors ?? [];

  const isWriteContext = context === 'create' || context === 'revise' || context === 'upload' || context === 'activate';
  const isUncertain =
    appCode === 'acceptance_unknown' ||
    appCode === 'timeout' ||
    appCode === 'offline' ||
    appCode === 'network_error' ||
    status === 0 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    (isWriteContext && (appCode === 'unavailable' || (status !== null && status >= 500)));

  if (status === 401 || appCode === 'unauthenticated' || backendCode === 'authentication_required' || backendCode === 'session_expired' || backendCode === 'core_token_expired' || backendCode === 'core_token_unavailable' || backendCode === 'core_token_invalid') {
    return Object.freeze({
      category: 'unauthenticated',
      status: status ?? 401,
      backendCode,
      requestId,
      message: '尚未登入或工作階段已過期，請重新登入後再繼續（將保留返回位置）。',
      uncertain: false,
      needsLogin: true,
      fieldErrors,
    });
  }

  if (backendCode === 'credential_policy_denied') {
    const msg = context === 'upload'
      ? '憑證服務拒絕寫入此連線的憑證路徑。請管理員檢查此連線的憑證寫入政策。'
      : context === 'metadata'
        ? '憑證服務拒絕查詢此連線的憑證版本。請管理員檢查 OpenBao workload 政策。'
        : '憑證服務政策拒絕此操作。請管理員檢查對應連線的憑證政策。';
    return Object.freeze({
      category: 'policy_denied',
      status: status ?? 403,
      backendCode,
      requestId,
      message: msg,
      uncertain: false,
      needsLogin: false,
      fieldErrors,
    });
  }

  if (backendCode === 'step_up_required' || backendCode === 'insufficient_assurance') {
    return Object.freeze({
      category: 'step_up_required',
      status: status ?? 403,
      backendCode,
      requestId,
      message: '此操作需要較高安全等級的二次驗證（aal2），請重新驗證身分後再試。',
      uncertain: false,
      needsLogin: true,
      fieldErrors,
    });
  }

  if (status === 403 || appCode === 'forbidden' || backendCode === 'resource_permission_denied' || backendCode === 'insufficient_scope' || backendCode === 'invalid_csrf') {
    const msg = backendCode === 'insufficient_scope'
      ? '目前工作階段缺少此操作所需的權限範圍（scope）。'
      : backendCode === 'invalid_csrf'
        ? '工作階段安全驗證失敗，請重新整理或更新工作階段後再試。'
        : backendCode === 'resource_permission_denied'
          ? '目前帳號無權操作此資源或憑證，請聯繫管理員確認資源授權。'
          : context === 'create'
            ? '目前帳號沒有建立此資源的權限，或受到政策限制。'
            : '服務拒絕此操作，請確認帳號權限或資源授權設定。';
    return Object.freeze({
      category: 'forbidden',
      status: status ?? 403,
      backendCode,
      requestId,
      message: msg,
      uncertain: false,
      needsLogin: false,
      fieldErrors,
    });
  }

  if (backendCode === 'credential_operation_ambiguous') {
    return Object.freeze({
      category: 'uncertain',
      status: status ?? 409,
      backendCode,
      requestId,
      message: '憑證寫入結果尚未確認（credential_operation_ambiguous）。已清除機密輸入，請先查詢憑證版本並核對狀態後再決定下一步。',
      uncertain: true,
      needsLogin: false,
      fieldErrors,
    });
  }

  if (status === 409 || appCode === 'conflict' || backendCode === 'stale_generation' || backendCode === 'resource_in_use' || backendCode === 'credential_version_conflict') {
    const msg = backendCode === 'resource_in_use'
      ? '仍有使用中的相依資源。請先改綁並啟用新版，再重新查證。'
      : backendCode === 'credential_version_conflict'
        ? '憑證版本已更新（CAS 衝突），請重新查詢最新版本後再試。'
        : '資源狀態或版本發生衝突（409），請重新讀取最新狀態並比對後再試。';
    return Object.freeze({
      category: 'conflict',
      status: status ?? 409,
      backendCode,
      requestId,
      message: msg,
      uncertain: false,
      needsLogin: false,
      fieldErrors,
    });
  }

  if (status === 429 || appCode === 'rate_limited') {
    return Object.freeze({
      category: 'rate_limited',
      status: status ?? 429,
      backendCode,
      requestId,
      message: '請求過於頻繁（429），請稍候片刻再重試。',
      uncertain: false,
      needsLogin: false,
      fieldErrors,
    });
  }

  if (status === 422 || status === 400 || appCode === 'validation' || backendCode === 'invalid_request' || backendCode === 'invalid_ca_pem' || backendCode === 'invalid_client_keypair' || backendCode === 'partial_mtls_pair') {
    const msg = backendCode === 'partial_mtls_pair'
      ? 'Client Certificate 與 Private Key 必須成對提供。'
      : backendCode === 'invalid_ca_pem'
        ? '自訂 CA PEM 憑證格式無效，請確認檔案內容。'
        : backendCode === 'invalid_client_keypair'
          ? '用戶端憑證與私鑰不匹配或格式無效。'
          : fieldErrors.length > 0
            ? `設定欄位不符合規範（${fieldErrors.map(f => f.path).join('、')}），請檢查標示欄位後重試。`
            : '送出的設定或相依修訂不符合規範（422）。請檢查表單欄位、模型能力相容性與相依修訂後重試。';
    return Object.freeze({
      category: 'validation',
      status: status ?? 422,
      backendCode,
      requestId,
      message: msg,
      uncertain: false,
      needsLogin: false,
      fieldErrors,
    });
  }

  if (status === 404 || appCode === 'not_found' || backendCode === 'credential_not_found') {
    return Object.freeze({
      category: 'not_found',
      status: status ?? 404,
      backendCode,
      requestId,
      message: backendCode === 'credential_not_found'
        ? '此連線尚無已建立的憑證版本。'
        : '找不到指定的資源、修訂或相依項目，或您沒有檢視權限（404）。',
      uncertain: false,
      needsLogin: false,
      fieldErrors,
    });
  }

  if (isUncertain) {
    const msg = context === 'create'
      ? '尚未確認是否建立成功（連線中斷、逾時或伺服器回應不明）。系統不會自動重送，請先前往清單查證，避免重複建立。'
      : context === 'upload'
        ? '憑證上傳結果尚未確認（連線中斷、逾時或伺服器異常）。請先查詢憑證版本狀態，再決定是否重試。'
        : context === 'revise'
          ? '尚未確認新修訂是否已儲存。請先重新讀取版本紀錄查證，避免重複寫入。'
          : '後端或憑證服務暫時無法確認結果，請先重新整理確認實際狀態。';
    return Object.freeze({
      category: 'uncertain',
      status,
      backendCode,
      requestId,
      message: msg,
      uncertain: true,
      needsLogin: false,
      fieldErrors,
    });
  }

  if (appCode === 'unavailable' || backendCode === 'credential_broker_unavailable' || backendCode === 'credential_metadata_unavailable') {
    return Object.freeze({
      category: 'unavailable',
      status,
      backendCode,
      requestId,
      message: backendCode === 'credential_broker_unavailable'
        ? '憑證寫入服務目前無法使用，請稍後再試。'
        : '後端或憑證服務暫時無法連線，請稍後再試。',
      uncertain: false,
      needsLogin: false,
      fieldErrors,
    });
  }

  return Object.freeze({
    category: 'unknown',
    status,
    backendCode,
    requestId,
    message: '操作未能完成，請檢查輸入內容或稍後再試。',
    uncertain: isWriteContext && status === null,
    needsLogin: false,
    fieldErrors,
  });
}

export function errorMessage(error: unknown, fallback: string): string {
  const c = classifyProviderError(error);
  if (c.category !== 'unknown') return c.message;
  if (error && typeof error === 'object' && 'message' in error) {
    const msg = (error as { message: unknown }).message;
    if (typeof msg === 'string' && msg.length > 0 && msg.length <= 160 && !(error instanceof Error && !(error instanceof AppError))) {
      return msg;
    }
  }
  return fallback;
}

export function formatShortTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('zh-TW', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
}

export function boundedEndpointHost(endpoint: unknown): string | null {
  if (typeof endpoint !== 'string' || !endpoint) return null;
  try {
    const u = new URL(endpoint);
    return u.origin + (u.pathname !== '/' ? u.pathname : '');
  } catch {
    return null;
  }
}
