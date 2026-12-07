export type Theme = 'light' | 'dark' | 'system';
const key = 'booeluo.frontend.preferences.v1';
function valid(value: unknown): value is Theme { return value === 'light' || value === 'dark' || value === 'system'; }
export function readTheme(fallback: Theme, storage: Pick<Storage, 'getItem'> | null): Theme {
  try {
    const raw = storage?.getItem(key);
    if (!raw || raw.length > 256)
      return fallback;
    const value: unknown = JSON.parse(raw);
    if (value !== null && typeof value === 'object' && 'version' in value && value.version === 1 && 'theme' in value && valid(value.theme))
      return value.theme;
  }
  catch { /* Storage may be disabled; cosmetic preferences must not prevent startup. */ }
  return fallback;
}
export function writeTheme(theme: Theme, storage: Pick<Storage, 'setItem'> | null): void {
  try {
    storage?.setItem(key, JSON.stringify({ version: 1, theme }));
  }
  catch { /* No persistence is required. */ }
}
export function resetTheme(storage: Pick<Storage, 'removeItem'> | null): void {
  try {
    storage?.removeItem(key);
  }
  catch { /* Safe no-op. */ }
}
export function browserStorage(): Storage | null {
  try {
    return window.localStorage;
  }
  catch {
    return null;
  }
}
