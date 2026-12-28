import type { ConfigDiagnostic } from './json-codec.ts';

export type ConfigResourceKind = 'connection' | 'model' | 'profile' | 'strategy';
export type ValidateConfigOptions = Readonly<{ allowPendingCredentialRef?: boolean }>;

const SECRET_KEYS = new Set(['api_key', 'secret', 'password', 'private_key', 'client_key', 'token', 'pem', 'authorization']);

const ALLOWED_KEYS: Record<ConfigResourceKind, ReadonlySet<string>> = {
  connection: new Set([
    'schema_version', 'protocol', 'endpoint', 'credential_ref', 'credential_version',
    'provider', 'dialect', 'auth', 'tls_policy_ref', 'tls_ca_ref', 'tls_client_cert_ref',
    'tls_client_key_ref', 'tls_policy_version', 'endpoint_policy',
    'connect_timeout_seconds', 'read_timeout_seconds', 'max_request_bytes',
    'rate_limit_rpm', 'max_concurrency', 'budget_usd_daily', 'zero_data_retention',
    'routing', 'capabilities', 'enabled',
  ]),
  model: new Set([
    'schema_version', 'model_code', 'display_name', 'upstream_revision',
    'capabilities', 'modalities', 'embedding_dimensions', 'context_window',
    'max_output_tokens', 'default_params', 'pricing', 'vector_space_id',
    'preprocessing_version', 'content_rating_contract', 'routing',
  ]),
  profile: new Set(['schema_version', 'workflow_contract', 'workflow_version', 'overrides']),
  strategy: new Set([
    'semantics_version', 'timeout_seconds', 'max_attempts', 'selection',
    'retry_backoff_ms', 'max_concurrency', 'budget_tokens',
  ]),
};

function scanSecrets(obj: Record<string, unknown>, basePath: string, diags: ConfigDiagnostic[]): void {
  for (const [k, v] of Object.entries(obj)) {
    const p = `${basePath === '/' ? '' : basePath}/${k}`;
    if (SECRET_KEYS.has(k.toLowerCase())) {
      diags.push({
        severity: 'error',
        code: 'forbidden_secret_field',
        message: `Secret field "${k}" is forbidden in configuration code. Use the dedicated credential upload panel.`,
        path: p,
      });
    }
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      scanSecrets(v as Record<string, unknown>, p, diags);
    }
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
    if (isRecord(settings.routing) && Object.keys(settings.routing).length > 0 && settings.provider !== 'openrouter') {
      diags.push({ severity: 'error', code: 'unsupported_routing', path: '/routing', message: 'Provider routing requires OpenRouter.' });
    }
    if (settings.dialect !== undefined && settings.dialect !== 'openai_v1' && settings.dialect !== 'ollama_native') {
      diags.push({ severity: 'error', code: 'unsupported_adapter', path: '/dialect', message: 'Supported execution dialects are openai_v1 and ollama_native.' });
    }
    if (settings.dialect === 'ollama_native') {
      if (settings.provider !== 'ollama') {
        diags.push({ severity: 'error', code: 'unsupported_adapter', path: '/provider', message: 'ollama_native requires provider=ollama.' });
      }
      if (typeof settings.endpoint === 'string' && /\/(?:api|v[0-9]+)\/?$/.test(settings.endpoint)) {
        diags.push({ severity: 'error', code: 'unsupported_adapter', path: '/endpoint', message: 'Ollama Native uses the base URL without /api or /v1; the adapter appends /api/chat or /api/embed.' });
      }
      if (Array.isArray(settings.capabilities) && settings.capabilities.some(c => !['chat', 'vision', 'embeddings', 'content_rating', 'regions'].includes(c))) {
        diags.push({ severity: 'error', code: 'unsupported_adapter', path: '/capabilities', message: 'Ollama Native supports structured chat and text embeddings, not reranking, audio or image generation.' });
      }
    }
    if (settings.auth !== undefined && settings.auth !== 'bearer') {
      diags.push({ severity: 'error', code: 'unsupported_adapter', path: '/auth', message: 'Only bearer authentication is implemented by the integrated adapter.' });
    }
    const proto = settings.protocol;
    if (proto !== 'https-json' && proto !== 'http-json') {
      diags.push({ severity: 'error', code: 'invalid_enum', message: 'protocol must be "https-json" (or policy-approved "http-json").', path: '/protocol' });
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
    if ('default_params' in settings) {
      const params = settings.default_params;
      if (!isRecord(params)) diags.push({ severity: 'error', code: 'invalid_type', path: '/default_params', message: 'Expected an object.' });
      else {
        for (const [key, value] of Object.entries(params)) {
          const ok = key === 'temperature' ? typeof value === 'number' && value >= 0 && value <= 2
            : key === 'top_p' ? typeof value === 'number' && value > 0 && value <= 1
              : key === 'max_output_tokens' && isIntIn(value, 1, 1_048_576);
          if (!ok) diags.push({ severity: 'error', code: 'invalid_parameter', path: '/default_params/' + key, message: 'Unsupported parameter or value outside its bounds.' });
        }
      }
    }
    if ('pricing' in settings) {
      const pricing = settings.pricing;
      if (!isRecord(pricing)) diags.push({ severity: 'error', code: 'invalid_type', path: '/pricing', message: 'Expected an object.' });
      else {
        for (const [key, value] of Object.entries(pricing)) {
          const ok = ['input_per_1m_usd', 'output_per_1m_usd', 'image_per_1m_usd'].includes(key)
            ? typeof value === 'number' && value >= 0 && value <= 10000
            : key === 'currency' ? typeof value === 'string' && value.length >= 3 && value.length <= 8
              : key === 'provenance' && typeof value === 'string' && value.length >= 1 && value.length <= 120;
          if (!ok) diags.push({ severity: 'error', code: 'invalid_price', path: '/pricing/' + key, message: 'Unknown pricing field or invalid value.' });
        }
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
