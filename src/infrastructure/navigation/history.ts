import type { NavigationPort } from '../../core/navigation.ts';
import { createUuidV4 } from '../../core/uuid.ts';
/** Only an opaque history-entry identity is stored; viewer data stays in memory. */
export function createBrowserNavigation(browser: Window): NavigationPort {
  const navigationEvent = 'booeluo:navigate';
  const stateKey = 'booeluoEntry';
  function entryKey(): string {
    const state = browser.history.state;
    if (state && typeof state[stateKey] === 'string') return state[stateKey];
    const key = createUuidV4();
    browser.history.replaceState({ ...(state && typeof state === 'object' ? state : {}), [stateKey]: key }, '', browser.location.pathname + browser.location.search + (browser.location.hash || ''));
    return key;
  }
  entryKey();
  return {
    getLocation: () => browser.location.pathname + browser.location.search,
    getEntryKey: entryKey,
    back: () => browser.history.back(),
    subscribe(listener) {
      const notify = () => { entryKey(); listener(); };
      browser.addEventListener('popstate', notify);
      browser.addEventListener(navigationEvent, notify);
      return () => {
        browser.removeEventListener('popstate', notify);
        browser.removeEventListener(navigationEvent, notify);
      };
    },
    navigate(path, replace = false) {
      const url = new URL(path, browser.location.origin);
      if (url.origin !== browser.location.origin || !path.startsWith('/') || path.startsWith('//'))
        throw new Error('Navigation must be same-origin.');
      // Query-only replacement changes presentation, not the mounted page identity.
      // A different pathname (including new -> saved resource) still gets a fresh key.
      const key = replace && url.pathname === browser.location.pathname ? entryKey() : createUuidV4();
      browser.history[replace ? 'replaceState' : 'pushState']({ [stateKey]: key }, '', url.pathname + url.search + url.hash);
      browser.dispatchEvent(new Event(navigationEvent));
    },
  };
}
