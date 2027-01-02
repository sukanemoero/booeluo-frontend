import type { ConfigDiagnostic } from './json-codec.ts';

export type ConfigResourceKind = 'connection' | 'model' | 'profile' | 'strategy';
export type ValidateConfigOptions = Readonly<{ allowPendingCredentialRef?: boolean }>;

const SECRET_KEYS = new Set(['api_key', 'secret', 'password', 'private_key', 'client_key', 'token', 'pem', 'authorization']);

const FORBIDDEN_AUTH_HEADERS = new Set([
  'authorization', 'proxy-authorization', 'host', 'cookie', 'set-cookie',
  'content-length', 'transfer-encoding', 'connection', 'upgrade', 'te', 'trailer',
  'keep-alive', 'proxy-connection', 'forwarded', 'x-forwarded-for', 'x-forwarded-host',
  'x-forwarded-proto', 'x-real-ip', 'x-csrf-token', 'x-core-delegation-token',
  'x-core-bearer-token', 'x-core-resource-id', 'origin', 'referer', 'content-type',
  'accept', 'accept-encoding', 'user-agent',
]);

export function validateAuthHeaderName(raw: unknown): string | null {
  if (typeof raw !== 'string') return 'auth_header_name must be a non-empty ASCII HTTP header name.';
  if (raw.length < 1 || raw.length > 64) return 'auth_header_name must be between 1 and 64 characters.';
  if (!/^[A-Za-z0-9-]+$/.test(raw)) return 'auth_header_name may only contain ASCII letters, digits, and hyphens.';
  const lower = raw.toLowerCase();
  if (FORBIDDEN_AUTH_HEADERS.has(lower) || lower.startsWith('sec-') || lower.startsWith('proxy-') || lower.startsWith('x-forwarded-') || lower.startsWith('x-core-')) {
    return `auth_header_name "${raw}" is forbidden.`;
  }
  return null;
}

const ALLOWED_KEYS: Record<ConfigResourceKind, ReadonlySet<string>> = {
  connection: new Set([
    'schema_version', 'protocol', 'endpoint', 'credential_ref', 'credential_version',
    'provider', 'dialect', 'auth', 'auth_header_name', 'tls_policy_ref', 'tls_ca_ref',
    'tls_client_cert_ref', 'tls_client_key_ref', 'tls_policy_version', 'endpoint_policy',
    'connect_timeout_seconds', 'read_timeout_seconds', 'max_request_bytes',
    'rate_limit_rpm', 'max_concurrency', 'budget_usd_daily', 'zero_data_retention',
    'routing', 'capabilities', 'enabled',
  ]),
  model: new Set([
    'schema_version', 'model_code', 'display_name', 'upstream_revision',
    'capabilities', 'modalities', 'embedding_dimensions', 'context_window',
    'max_output_tokens', 'default_params', 'pricing', 'vector_space_id',
    'preprocessing_version', 'content_rating_contract', 'routing', 'truncate',
  ]),
  profile: new Set(['schema_version', 'workflow_contract', 'workflow_version', 'overrides', 'search_config']),
  strategy: new Set([
    'semantics_version', 'timeout_seconds', 'max_attempts', 'selection',
    'retry_backoff_ms', 'max_concurrency', 'budget_tokens',
  ]),
};

function scanSecrets(val: unknown, basePath: string, diags: ConfigDiagnostic[]): void {
  if (Array.isArray(val)) {
    val.forEach((item, idx) => scanSecrets(item, `${basePath === '/' ? '' : basePath}/${idx}`, diags));
    return;
  }
  if (!val || typeof val !== 'object') return;
  for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
    const p = `${basePath === '/' ? '' : basePath}/${k}`;
    if (SECRET_KEYS.has(k.toLowerCase())) {
      diags.push({
        severity: 'error',
        code: 'forbidden_secret_field',
        message: `Secret field "${k}" is forbidden in configuration code. Use the dedicated credential upload panel.`,
        path: p,
      });
    }
    scanSecrets(v, p, diags);
  }
}

function isIntIn(v: unknown, min: number, max: number): boolean {
  return typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function validateRouting(value: unknown, diags: ConfigDiagnostic[]): void {
  const error = (field: string, message: string) => diags.push({ severity: 'error', code: 'invalid_routing', path: '/routing' + field, message });
  if (!isRecord(value)) {
    error('', 'routing must be an object.');
    return;
  }
  for (const key of Object.keys(value)) {
    if (!['only', 'require_parameters', 'data_collection', 'zdr'].includes(key)) error('/' + key, 'Unsupported routing field.');
  }
  if ('only' in value && (!Array.isArray(value.only) || value.only.length < 1 || value.only.length > 4 ||
    value.only.some(v => typeof v !== 'string' || !/^[a-z0-9][a-z0-9._-]{0,63}(\/[a-z0-9][a-z0-9._-]{0,63}){0,3}$/.test(v)) ||
    new Set(value.only).size !== value.only.length)) {
    error('/only', 'Provide 1–4 unique approved upstream slugs.');
  }
  for (const key of ['require_parameters', 'zdr']) {
    if (key in value && typeof value[key] !== 'boolean') error('/' + key, 'Expected boolean.');
  }
  if ('data_collection' in value && value.data_collection !== 'deny') error('/data_collection', 'Only deny is supported.');
}

const SEARCH_REPRESENTATIONS = new Set(['embedding', 'semantic', 'affective', 'subject', 'region_embedding', 'enriched']);
const SEARCH_QUERY_MODALITIES = new Set(['text', 'image']);

function validateOverrides(value: unknown, basePath: string, diags: ConfigDiagnostic[]): void {
  if (!isRecord(value)) {
    diags.push({ severity: 'error', code: 'invalid_type', path: basePath, message: 'overrides 必須為物件。' });
    return;
  }
  for (const [key, val] of Object.entries(value)) {
    if (key === 'temperature') {
      if (typeof val !== 'number' || !Number.isFinite(val) || val < 0 || val > 2) {
        diags.push({ severity: 'error', code: 'invalid_parameter', path: `${basePath}/temperature`, message: 'temperature 必須介於 0 到 2 之間。' });
      }
    } else if (key === 'top_p') {
      if (typeof val !== 'number' || !Number.isFinite(val) || val <= 0 || val > 1) {
        diags.push({ severity: 'error', code: 'invalid_parameter', path: `${basePath}/top_p`, message: 'top_p 必須大於 0 且不超過 1。' });
      }
    } else if (key === 'max_output_tokens') {
      if (!isIntIn(val, 1, 1_048_576)) {
        diags.push({ severity: 'error', code: 'invalid_parameter', path: `${basePath}/max_output_tokens`, message: 'max_output_tokens 必須為 1 到 1048576 的整數。' });
      }
    } else {
      diags.push({ severity: 'error', code: 'invalid_parameter', path: `${basePath}/${key}`, message: `不支援的覆寫參數 "${key}"。` });
    }
  }
}

function validateSearchConfig(value: unknown, diags: ConfigDiagnostic[]): void {
  const err = (field: string, message: string) => diags.push({ severity: 'error', code: 'invalid_search_config', path: '/search_config' + field, message });
  if (!isRecord(value)) {
    err('', 'search_config must be an object.');
    return;
  }
  for (const key of Object.keys(value)) {
    if (!['target_representation', 'query_modalities', 'default_top_k', 'rerank'].includes(key)) {
      err('/' + key, `Unknown search_config field "${key}".`);
    }
  }
  if ('target_representation' in value && (typeof value.target_representation !== 'string' || !SEARCH_REPRESENTATIONS.has(value.target_representation))) {
    err('/target_representation', 'target_representation 必須為 embedding、semantic、affective、subject、region_embedding 或 enriched。');
  }
  if ('query_modalities' in value) {
    if (!Array.isArray(value.query_modalities) || value.query_modalities.length < 1 ||
      value.query_modalities.some(m => typeof m !== 'string' || !SEARCH_QUERY_MODALITIES.has(m)) ||
      new Set(value.query_modalities).size !== value.query_modalities.length) {
      err('/query_modalities', 'query_modalities 必須為不重複且非空的 text 或 image 清單。');
    }
  }
  if ('default_top_k' in value && !isIntIn(value.default_top_k, 1, 100)) {
    err('/default_top_k', 'default_top_k must be an integer between 1 and 100.');
  }
  if ('rerank' in value) {
    const r = value.rerank;
    if (!isRecord(r)) {
      err('/rerank', 'rerank must be an object.');
    } else {
      for (const k of Object.keys(r)) {
        if (!['enabled', 'candidate_limit', 'return_limit', 'failure_policy'].includes(k)) {
          err('/rerank/' + k, `Unknown rerank field "${k}".`);
        }
      }
      if ('enabled' in r && typeof r.enabled !== 'boolean') err('/rerank/enabled', 'enabled must be boolean.');
      if ('candidate_limit' in r && !isIntIn(r.candidate_limit, 1, 128)) err('/rerank/candidate_limit', 'candidate_limit must be 1..128.');
      if ('return_limit' in r && !isIntIn(r.return_limit, 1, 100)) err('/rerank/return_limit', 'return_limit must be 1..100.');
      if (typeof r.candidate_limit === 'number' && typeof r.return_limit === 'number' && r.return_limit > r.candidate_limit) {
        err('/rerank/return_limit', 'return_limit cannot exceed candidate_limit.');
      }
      if ('failure_policy' in r && !['required', 'optional'].includes(String(r.failure_policy))) {
        err('/rerank/failure_policy', 'failure_policy must be required or optional.');
      }
    }
  }
}

export function validateConfig(kind: ConfigResourceKind, settings: Record<string, unknown>, options: ValidateConfigOptions = {}): readonly ConfigDiagnostic[] {
  const diags: ConfigDiagnostic[] = [];
  scanSecrets(settings, '/', diags);

  const allowed = ALLOWED_KEYS[kind];
  for (const key of Object.keys(settings)) {
    if (!allowed.has(key) && !SECRET_KEYS.has(key.toLowerCase())) {
      diags.push({
        severity: 'error',
        code: 'unknown_property',
        message: `Unknown property "${key}" for ${kind}.`,
        path: `/${key}`,
      });
    }
  }

  if ((kind === 'connection' || kind === 'model') && 'routing' in settings) {
    validateRouting(settings.routing, diags);
  }

  if (kind === 'connection') {
    if ('routing' in settings && settings.provider !== 'openrouter') {
      diags.push({ severity: 'error', code: 'unsupported_routing', path: '/routing', message: 'Provider routing requires OpenRouter.' });
    }
    if (settings.provider === 'openrouter' && settings.zero_data_retention === true && isRecord(settings.routing) && settings.routing.zdr === false) {
      diags.push({ severity: 'error', code: 'invalid_routing', path: '/routing/zdr', message: 'routing.zdr=false contradicts zero_data_retention=true.' });
    }
    if (settings.dialect !== undefined && settings.dialect !== 'openai_v1' && settings.dialect !== 'ollama_native') {
      diags.push({ severity: 'error', code: 'unsupported_adapter', path: '/dialect', message: 'Supported execution dialects are openai_v1 and ollama_native.' });
    }
    if (settings.dialect === 'ollama_native') {
      if (settings.provider !== 'ollama') {
        diags.push({ severity: 'error', code: 'unsupported_adapter', path: '/provider', message: 'ollama_native requires provider=ollama.' });
      }
      if (typeof settings.endpoint === 'string' && /\/(?:api(?:\/.*)?|v[0-9]+(?:\/.*)?)$/i.test(settings.endpoint.replace(/\/+$/, ''))) {
        diags.push({ severity: 'error', code: 'unsupported_adapter', path: '/endpoint', message: 'Ollama Native uses the base URL without /api or /v1; the adapter appends /api/chat or /api/embed.' });
      }
      if (Array.isArray(settings.capabilities) && settings.capabilities.some(c => !['chat', 'vision', 'embeddings', 'content_rating', 'regions'].includes(String(c)))) {
        diags.push({ severity: 'error', code: 'unsupported_adapter', path: '/capabilities', message: 'Ollama Native supports structured chat and text embeddings, not reranking, audio or image generation.' });
      }
    }
    const proto = settings.protocol;
    if (proto !== 'https-json' && proto !== 'http-json') {
      diags.push({ severity: 'error', code: 'invalid_enum', message: 'protocol must be "https-json" (or policy-approved "http-json").', path: '/protocol' });
    }
    if (proto === 'http-json') {
      if (settings.auth !== undefined && settings.auth !== 'none') {
        diags.push({ severity: 'error', code: 'insecure_http', path: '/auth', message: 'http-json cannot carry bearer or API key authentication.' });
      }
      if ('auth_header_name' in settings) {
        diags.push({ severity: 'error', code: 'insecure_http', path: '/auth_header_name', message: 'http-json cannot specify auth_header_name.' });
      }
      if (settings.endpoint_policy === 'public') {
        diags.push({ severity: 'error', code: 'insecure_http', path: '/endpoint_policy', message: 'http-json cannot use public endpoint_policy.' });
      }
    } else {
      if (settings.auth !== undefined && settings.auth !== 'bearer' && settings.auth !== 'api_key_header') {
        diags.push({ severity: 'error', code: 'unsupported_adapter', path: '/auth', message: 'Supported authentication modes for HTTPS are bearer and api_key_header.' });
      }
      if (settings.auth === 'api_key_header') {
        const hdrErr = validateAuthHeaderName(settings.auth_header_name);
        if (hdrErr) diags.push({ severity: 'error', code: 'invalid_auth_header', path: '/auth_header_name', message: hdrErr });
      } else if ('auth_header_name' in settings && settings.auth_header_name !== undefined && settings.auth_header_name !== '') {
        diags.push({ severity: 'error', code: 'unexpected_auth_header', path: '/auth_header_name', message: 'auth_header_name is only allowed when auth is api_key_header.' });
      }
    }
    if (typeof settings.endpoint !== 'string' || !/^https?:\/\/.+/.test(settings.endpoint)) {
      diags.push({ severity: 'error', code: 'invalid_type', message: 'endpoint must be an absolute http(s) URL.', path: '/endpoint' });
    } else if (proto === 'https-json' && !settings.endpoint.startsWith('https://')) {
      diags.push({ severity: 'error', code: 'protocol_mismatch', message: 'https-json requires an https:// endpoint URL.', path: '/endpoint' });
    } else if (proto === 'http-json' && !settings.endpoint.startsWith('http://')) {
      diags.push({ severity: 'error', code: 'protocol_mismatch', message: 'http-json requires an http:// endpoint URL.', path: '/endpoint' });
    }
    if (typeof settings.endpoint === 'string') {
      try {
        const url = new URL(settings.endpoint);
        if (url.username || url.password || url.search || url.hash) {
          diags.push({ severity: 'error', code: 'invalid_format', path: '/endpoint', message: 'Endpoint cannot contain credentials, a query or a fragment.' });
        }
        if (proto === 'http-json' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
          diags.push({ severity: 'error', code: 'insecure_http', path: '/endpoint', message: 'Plain HTTP requires an explicitly policy-approved loopback endpoint.' });
        }
      } catch {
        diags.push({ severity: 'error', code: 'invalid_format', path: '/endpoint', message: 'Endpoint must be a valid URL.' });
      }
    }
    if (proto === 'https-json') {
      const hasRef = settings.credential_ref !== undefined && settings.credential_ref !== '';
      if (hasRef) {
        if (typeof settings.credential_ref !== 'string' || !/^security:[a-zA-Z0-9_-]{1,96}$/.test(settings.credential_ref)) {
          diags.push({ severity: 'error', code: 'invalid_format', message: 'credential_ref must match security:<name>.', path: '/credential_ref' });
        }
      } else if (!options.allowPendingCredentialRef) {
        diags.push({ severity: 'error', code: 'required', message: 'credential_ref matching security:<name> is required for https-json.', path: '/credential_ref' });
      }
    }
    const hasCert = 'tls_client_cert_ref' in settings && settings.tls_client_cert_ref !== undefined;
    const hasKey = 'tls_client_key_ref' in settings && settings.tls_client_key_ref !== undefined;
    if (hasCert !== hasKey) {
      diags.push({ severity: 'error', code: 'partial_mtls', message: 'tls_client_cert_ref and tls_client_key_ref must be set together.', path: '/tls_client_cert_ref' });
    }
    if ('read_timeout_seconds' in settings && !isIntIn(settings.read_timeout_seconds, 1, 120)) {
      diags.push({ severity: 'error', code: 'range', message: 'read_timeout_seconds must be an integer between 1 and 120.', path: '/read_timeout_seconds' });
    }
    if ('connect_timeout_seconds' in settings && !isIntIn(settings.connect_timeout_seconds, 1, 30)) {
      diags.push({ severity: 'error', code: 'range', message: 'connect_timeout_seconds must be an integer between 1 and 30.', path: '/connect_timeout_seconds' });
    }
    if ('max_request_bytes' in settings && !isIntIn(settings.max_request_bytes, 1024, 16_777_216)) {
      diags.push({ severity: 'error', code: 'range', message: 'max_request_bytes must be between 1024 and 16777216.', path: '/max_request_bytes' });
    }
    if ('rate_limit_rpm' in settings && !isIntIn(settings.rate_limit_rpm, 1, 100_000)) {
      diags.push({ severity: 'error', code: 'range', message: 'rate_limit_rpm must be between 1 and 100000.', path: '/rate_limit_rpm' });
    }
    if ('max_concurrency' in settings && !isIntIn(settings.max_concurrency, 1, 256)) {
      diags.push({ severity: 'error', code: 'range', message: 'max_concurrency must be between 1 and 256.', path: '/max_concurrency' });
    }
    if ('credential_version' in settings && !isIntIn(settings.credential_version, 1, 1_000_000)) {
      diags.push({ severity: 'error', code: 'range', message: 'credential_version must be an integer >= 1.', path: '/credential_version' });
    }
    if (proto === 'http-json' && ['credential_ref', 'credential_version', 'tls_policy_ref', 'tls_policy_version', 'tls_ca_ref', 'tls_client_cert_ref', 'tls_client_key_ref'].some(key => key in settings)) {
      diags.push({ severity: 'error', code: 'insecure_http', message: 'http-json cannot carry credentials or TLS material.', path: '/protocol' });
    }
  } else if (kind === 'model') {
    if (typeof settings.model_code !== 'string' || !/^[a-zA-Z0-9_./:-]{1,120}$/.test(settings.model_code)) {
      diags.push({ severity: 'error', code: 'required', message: 'model_code is required and must match [a-zA-Z0-9_./:-]{1,120}.', path: '/model_code' });
    }
    if ('context_window' in settings && !isIntIn(settings.context_window, 1, 1_048_576)) {
      diags.push({ severity: 'error', code: 'range', message: 'context_window must be an integer between 1 and 1048576.', path: '/context_window' });
    }
    if ('max_output_tokens' in settings && !isIntIn(settings.max_output_tokens, 1, 1_048_576)) {
      diags.push({ severity: 'error', code: 'range', message: 'max_output_tokens must be an integer between 1 and 1048576.', path: '/max_output_tokens' });
    }
    if (typeof settings.max_output_tokens === 'number' && typeof settings.context_window === 'number' && settings.max_output_tokens > settings.context_window) {
      diags.push({ severity: 'error', code: 'range', message: 'max_output_tokens cannot exceed context_window.', path: '/max_output_tokens' });
    }
    if ('embedding_dimensions' in settings && !isIntIn(settings.embedding_dimensions, 1, 65536)) {
      diags.push({ severity: 'error', code: 'range', message: 'embedding_dimensions must be an integer between 1 and 65536.', path: '/embedding_dimensions' });
    }
    if (settings.embedding_dimensions !== undefined && (!Array.isArray(settings.capabilities) || !settings.capabilities.includes('embeddings'))) {
      diags.push({ severity: 'error', code: 'dependency_required', message: '設定 embedding_dimensions 時，capabilities 必須包含 embeddings。', path: '/embedding_dimensions' });
    }
    if ('truncate' in settings && typeof settings.truncate !== 'boolean') {
      diags.push({ severity: 'error', code: 'invalid_type', message: 'truncate must be boolean.', path: '/truncate' });
    }
    if ('truncate' in settings && settings.truncate !== undefined && (!Array.isArray(settings.capabilities) || !settings.capabilities.includes('embeddings'))) {
      diags.push({ severity: 'error', code: 'dependency_required', message: '設定 truncate 時，capabilities 必須包含 embeddings。', path: '/truncate' });
    }
    for (const strKey of ['vector_space_id', 'preprocessing_version', 'content_rating_contract'] as const) {
      if (strKey in settings) {
        const sv = settings[strKey];
        if (typeof sv !== 'string' || sv.trim().length === 0 || sv.length > 120) {
          diags.push({ severity: 'error', code: 'invalid_format', path: '/' + strKey, message: `${strKey} must be a non-empty string (<= 120 chars).` });
        }
      }
    }
    if ('default_params' in settings) {
      const params = settings.default_params;
      if (!isRecord(params)) diags.push({ severity: 'error', code: 'invalid_type', path: '/default_params', message: 'Expected an object.' });
      else {
        for (const [key, value] of Object.entries(params)) {
          const ok = key === 'temperature' ? typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 2
            : key === 'top_p' ? typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= 1
              : key === 'max_output_tokens' && isIntIn(value, 1, 1_048_576);
          if (!ok) diags.push({ severity: 'error', code: 'invalid_parameter', path: '/default_params/' + key, message: 'Unsupported parameter or value outside its bounds.' });
        }
        if (typeof params.max_output_tokens === 'number' && typeof settings.max_output_tokens === 'number' && params.max_output_tokens > settings.max_output_tokens) {
          diags.push({ severity: 'error', code: 'range', path: '/default_params/max_output_tokens', message: 'default_params.max_output_tokens cannot exceed model max_output_tokens.' });
        }
      }
    }
    if ('pricing' in settings) {
      const pricing = settings.pricing;
      if (!isRecord(pricing) || Object.keys(pricing).length === 0) {
        diags.push({ severity: 'error', code: 'invalid_price', path: '/pricing', message: 'pricing must be a non-empty object.' });
      } else {
        let hasNumericRate = false;
        for (const [key, value] of Object.entries(pricing)) {
          if (['input_per_1m_usd', 'output_per_1m_usd', 'image_per_1m_usd', 'request_usd'].includes(key)) {
            if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 10000) {
              diags.push({ severity: 'error', code: 'invalid_price', path: '/pricing/' + key, message: 'Invalid USD rate.' });
            } else {
              hasNumericRate = true;
            }
          } else if (key === 'currency') {
            if (value !== 'USD') diags.push({ severity: 'error', code: 'invalid_price', path: '/pricing/currency', message: 'Only USD currency is supported.' });
          } else if (key === 'provenance') {
            if (typeof value !== 'string' || value.trim().length === 0 || value.length > 120) {
              diags.push({ severity: 'error', code: 'invalid_price', path: '/pricing/provenance', message: 'Invalid provenance.' });
            }
          } else {
            diags.push({ severity: 'error', code: 'invalid_price', path: '/pricing/' + key, message: 'Unknown pricing field.' });
          }
        }
        if (!hasNumericRate) {
          diags.push({ severity: 'error', code: 'invalid_price', path: '/pricing', message: 'pricing must include at least one numeric USD rate.' });
        }
      }
    }
  } else if (kind === 'profile') {
    if ('schema_version' in settings && !isIntIn(settings.schema_version, 1, 1)) {
      diags.push({ severity: 'error', code: 'range', path: '/schema_version', message: 'schema_version 僅支援整數 1。' });
    }
    const hasContract = 'workflow_contract' in settings && settings.workflow_contract !== undefined;
    const wc = settings.workflow_contract;
    if (hasContract && wc !== 'analysis' && wc !== 'search') {
      diags.push({
        severity: 'error',
        code: wc === 'vision_analysis' ? 'legacy_workflow_contract' : 'invalid_enum',
        path: '/workflow_contract',
        message: wc === 'vision_analysis'
          ? '舊版值 "vision_analysis" 不被 Core 接受，請改為 "analysis" 或 "search"。'
          : 'workflow_contract 僅支援「圖片分析（analysis）」或「搜尋與重排（search）」。',
      });
    }
    const hasVersion = 'workflow_version' in settings && settings.workflow_version !== undefined;
    if (hasVersion) {
      if (!isIntIn(settings.workflow_version, 1, 1)) {
        diags.push({ severity: 'error', code: 'range', path: '/workflow_version', message: '目前工作流程契約僅支援版本 1。' });
      }
      if (!hasContract) {
        diags.push({ severity: 'error', code: 'dependency_required', path: '/workflow_version', message: '填寫 workflow_version 時，必須同時指定 workflow_contract（analysis 或 search）。' });
      }
    }
    if ('overrides' in settings && settings.overrides !== undefined) {
      validateOverrides(settings.overrides, '/overrides', diags);
    }
    if ('search_config' in settings && settings.search_config !== undefined) {
      if (wc !== 'search') {
        diags.push({ severity: 'error', code: 'invalid_search_config', path: '/search_config', message: 'search_config 僅可在 workflow_contract 為 search 時使用。' });
      } else {
        validateSearchConfig(settings.search_config, diags);
      }
    }
  } else if (kind === 'strategy') {
    if (settings.semantics_version !== 1) {
      diags.push({ severity: 'error', code: 'invalid_enum', message: 'semantics_version must be 1.', path: '/semantics_version' });
    }
    if (!isIntIn(settings.timeout_seconds, 1, 120)) {
      diags.push({ severity: 'error', code: 'range', message: 'timeout_seconds must be an integer between 1 and 120.', path: '/timeout_seconds' });
    }
  }
  return diags;
}

export function redactForExport(settings: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(settings)) {
    if (SECRET_KEYS.has(k.toLowerCase())) continue;
    if (k === 'credential_ref' || k === 'credential_version' || k.startsWith('tls_')) continue;
    out[k] = v && typeof v === 'object' && !Array.isArray(v)
      ? redactForExport(v as Record<string, unknown>)
      : v;
  }
  return out;
}
