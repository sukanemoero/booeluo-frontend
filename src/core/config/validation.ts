export class ConfigError extends Error {
  readonly field: string;
  constructor(field: string, reason: string) {
    super(`Invalid configuration at ${field}: ${reason}`);
    this.field = field;
    this.name = 'ConfigError';
  }
}
export function object(value: unknown, path: string, keys: readonly string[]): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value))
    throw new ConfigError(path, 'expected an object');
  const record = value as Record<string, unknown>;
  if (Object.keys(record).some((key) => !keys.includes(key)))
    throw new ConfigError(path, 'unknown keys are not allowed');
  for (const key of keys)
    if (!Object.hasOwn(record, key))
      throw new ConfigError(`${path}.${key}`, 'required');
  return record;
}
export function integer(value: unknown, path: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max)
    throw new ConfigError(path, `expected an integer in ${min}..${max}`);
  return value;
}
export function boolean(value: unknown, path: string): boolean {
  if (typeof value !== 'boolean')
    throw new ConfigError(path, 'expected a boolean');
  return value;
}
export function text(value: unknown, path: string, max: number): string {
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > max || /[\u0000-\u001f\u007f]/.test(value))
    throw new ConfigError(path, 'invalid text');
  return value;
}
export function choice<const T extends readonly string[]>(value: unknown, path: string, values: T): T[number] {
  if (typeof value !== 'string' || !values.includes(value))
    throw new ConfigError(path, 'unsupported value');
  return value as T[number];
}
export function deepFreeze<T>(value: T): Readonly<T> {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const item of Object.values(value))
      deepFreeze(item);
  }
  return value;
}
