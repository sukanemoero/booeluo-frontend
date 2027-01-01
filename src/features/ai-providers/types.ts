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
export const BINDING_ROLES = ['vision', 'embedding', 'primary', 'fallback', 'content_rating', 'regions', 'compare', 'rerank'] as const;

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

export function aiProvidersNewPath(section: AIProvidersSection, tab?: 'general' | 'advanced'): string {
  return `/ai-providers/${section}/new${tab && tab !== 'general' ? `?tab=${tab}` : ''}`;
}

export function aiProvidersDetailPath(section: AIProvidersSection, id: number, tab?: AIProvidersDetailTab): string {
  return `/ai-providers/${section}/${id}${tab && tab !== 'general' ? `?tab=${tab}` : ''}`;
}

export type BindingDraft = Readonly<{
  role: string;
  model_revision_id: string;
  priority: number;
  required: boolean;
  overrides: Readonly<{
    temperature?: number;
    top_p?: number;
    max_output_tokens?: number;
  }>;
}>;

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

export function defaultSettingsForKind(kind: CoreResourceKind): Record<string, unknown> {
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
    return {
      schema_version: 1,
      workflow_contract: 'vision_analysis',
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
  | Readonly<{ stage: 'uploading'; resource: CoreResource; draftRevisionId: number }>
  | Readonly<{ stage: 'finalizing'; resource: CoreResource; draftRevisionId: number | null; receipt: CredentialUploadResult | null }>
  | Readonly<{ stage: 'partial-created'; resource: CoreResource; draftRevisionId: number; error: string }>
  | Readonly<{ stage: 'upload-uncertain'; resource: CoreResource; draftRevisionId: number | null; error: string; observedVersion: number | null }>
  | Readonly<{ stage: 'upload-confirmed-pending-finalize'; resource: CoreResource; draftRevisionId: number | null; receipt: CredentialUploadResult; error: string }>
  | Readonly<{ stage: 'conflict'; resource: CoreResource | null; error: string }>;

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
    const overrides: { temperature?: number; top_p?: number; max_output_tokens?: number } = {};
    if (typeof ov.temperature === 'number') overrides.temperature = ov.temperature;
    if (typeof ov.top_p === 'number') overrides.top_p = ov.top_p;
    if (typeof ov.max_output_tokens === 'number') overrides.max_output_tokens = ov.max_output_tokens;
    return {
      role: typeof b.role === 'string' ? b.role : 'vision',
      model_revision_id: b.model_revision_id !== undefined && b.model_revision_id !== null ? String(b.model_revision_id) : '',
      priority: typeof b.priority === 'number' && Number.isInteger(b.priority) ? b.priority : 0,
      required: b.required !== false,
      overrides,
    };
  });
}

export function serializeBindings(bindings: readonly BindingDraft[]): Record<string, unknown>[] {
  return bindings.map(b => {
    const ov: Record<string, number> = {};
    if (b.overrides.temperature !== undefined) ov.temperature = b.overrides.temperature;
    if (b.overrides.top_p !== undefined) ov.top_p = b.overrides.top_p;
    if (b.overrides.max_output_tokens !== undefined) ov.max_output_tokens = b.overrides.max_output_tokens;
    return {
      role: b.role.trim(),
      model_revision_id: Number(b.model_revision_id.trim()),
      priority: Number.isInteger(b.priority) ? b.priority : 0,
      required: b.required,
      ...(Object.keys(ov).length > 0 ? { overrides: ov } : {}),
    };
  });
}

export function errorStatus(error: unknown): number | null {
  // The shared JSON client normalizes HTTP failures to AppError.
  if (error instanceof AppError) {
    if (error.code === 'unauthenticated') return 401;
    if (error.code === 'conflict') return 409;
    if (error.code === 'forbidden') return 403;
    if (error.code === 'not_found') return 404;
  }
  if (error && typeof error === 'object' && 'status' in error && typeof (error as { status: unknown }).status === 'number') {
    return (error as { status: number }).status;
  }
  return null;
}

export function errorMessage(error: unknown, fallback: string): string {
  if (error && typeof error === 'object') {
    const rec = error as { code?: unknown; status?: unknown; message?: unknown };
    const code = typeof rec.code === 'string' ? rec.code : '';
    if (error instanceof AppError && error.backendCode==='resource_in_use') return '仍有使用中的相依資源。請先改綁並啟用新版，再重新查證。';
    if (code === 'unauthenticated' || rec.status === 401) return '請確認登入狀態，若工作階段已過期請重新登入。';
    if (code === 'step_up_required') return '此操作需要完成 step-up（aal2）身份驗證。';
    if (code === 'conflict') return '資源已被其他人或分頁更新（版本衝突 409），請重新載入最新狀態後再試。';
    if (code === 'partial_mtls_pair') return 'Client Certificate 與 Private Key 必須成對提供。';
    if (code === 'invalid_ca_pem') return '自訂 CA PEM 憑證格式無效。';
    if (code === 'invalid_client_keypair') return '用戶端憑證與私鑰不匹配或格式無效。';
    if (code === 'resource_permission_denied') return '權限不足，無法操作此資源或憑證。';
    if (code === 'insufficient_scope') return '目前登入工作階段缺乏所需權限範圍（scope）。';
    if (code === 'credential_broker_unavailable') return '憑證寫入服務目前無法使用。';
    if (rec.status === 409) return '資源版本衝突（409），請重新載入最新狀態後再確認儲存。';
    if (rec.status === 403) return '服務拒絕這次操作。請先檢查登入狀態，再向管理員確認資源權限。';
    if (rec.status === 404) return '找不到指定的資源或您沒有檢視權限（404）。';
    if (rec.status === 503 || rec.status === 502) return '後端或憑證服務暫時無法連線，請稍後再試。';
    if (code === 'timeout') return '請求逾時，寫入結果尚未確認；請先重新載入確認實際狀態。';
    if (typeof rec.message === 'string' && rec.message.length > 0 && rec.message.length <= 160) return rec.message;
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
