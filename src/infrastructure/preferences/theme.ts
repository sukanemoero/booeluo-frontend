export type Theme = 'light' | 'dark' | 'system';
export type SidebarPreferences = Readonly<{ width: number; collapsed: boolean }>;
const key = 'booeluo.frontend.preferences.v1';
const sidebarKey = 'booeluo.frontend.sidebar.v1';
export const DEFAULT_SIDEBAR_WIDTH = 248;
export const MIN_SIDEBAR_WIDTH = 180;
export const MAX_SIDEBAR_WIDTH = 420;
export function clampSidebarWidth(width: number): number {
  if (!Number.isFinite(width)) return DEFAULT_SIDEBAR_WIDTH;
  return Math.max(MIN_SIDEBAR_WIDTH, Math.min(MAX_SIDEBAR_WIDTH, Math.round(width)));
}
export function readSidebarPrefs(storage: Pick<Storage, 'getItem'> | null): SidebarPreferences {
  try {
    const raw = storage?.getItem(sidebarKey);
    if (!raw || raw.length > 256) return { width: DEFAULT_SIDEBAR_WIDTH, collapsed: false };
    const v: unknown = JSON.parse(raw);
    if (v && typeof v === 'object' && 'version' in v && v.version === 1) {
      const rec = v as Record<string, unknown>;
      const width = typeof rec.width === 'number' ? clampSidebarWidth(rec.width) : DEFAULT_SIDEBAR_WIDTH;
      const collapsed = rec.collapsed === true;
      return { width, collapsed };
    }
  } catch { /* Cosmetic preferences must not prevent startup. */ }
  return { width: DEFAULT_SIDEBAR_WIDTH, collapsed: false };
}
export function writeSidebarPrefs(prefs: SidebarPreferences, storage: Pick<Storage, 'setItem'> | null): void {
  try {
    storage?.setItem(sidebarKey, JSON.stringify({ version: 1, width: clampSidebarWidth(prefs.width), collapsed: prefs.collapsed }));
  } catch { /* Safe no-op. */ }
}
export function resetSidebarPrefs(storage: Pick<Storage, 'removeItem'> | null): void {
  try {
    storage?.removeItem(sidebarKey);
  } catch { /* Safe no-op. */ }
}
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
