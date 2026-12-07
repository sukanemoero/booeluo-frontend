import { boolean, ConfigError, integer, object } from '../../core/config/validation.ts';
export function parseUploadConfig(value: unknown) {
  const p = 'modules.upload';
  const r = object(value, p, ['enabled', 'maxConcurrent', 'maxFilesPerBatch', 'maxQueueItems', 'maxFileBytes', 'allowedExtensions']);
  const enabled = boolean(r.enabled, `${p}.enabled`);
  const maxFilesPerBatch = integer(r.maxFilesPerBatch, `${p}.maxFilesPerBatch`, 1, 100);
  const maxQueueItems = integer(r.maxQueueItems, `${p}.maxQueueItems`, maxFilesPerBatch, 500);
  const maxConcurrent = integer(r.maxConcurrent, `${p}.maxConcurrent`, 1, Math.min(maxFilesPerBatch, 8));
  const maxFileBytes = integer(r.maxFileBytes, `${p}.maxFileBytes`, 1, 100 * 1024 * 1024);
  const extensions = r.allowedExtensions;
  if (!Array.isArray(extensions) || extensions.length < 1 || extensions.length > 3 || !extensions.every((e: unknown) => typeof e === 'string' && ['.png', '.jpg', '.jpeg'].includes(e)) || new Set(extensions).size !== extensions.length)
    throw new ConfigError(`${p}.allowedExtensions`, 'expected a unique PNG/JPEG allowlist');
  return { enabled, maxConcurrent, maxFilesPerBatch, maxQueueItems, maxFileBytes, allowedExtensions: extensions as string[] } as const;
}
export type UploadConfig = ReturnType<typeof parseUploadConfig>;
