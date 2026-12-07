import type { NavigationPort } from '../../core/navigation.ts';
/** One port per application scope. Browser listeners live only while subscribed. */
export function createBrowserNavigation(browser: Window): NavigationPort {
  const navigationEvent = 'booeluo:navigate';
  return {
    getLocation: () => browser.location.pathname + browser.location.search,
    subscribe(listener) {
      browser.addEventListener('popstate', listener);
      browser.addEventListener(navigationEvent, listener);
      return () => {
        browser.removeEventListener('popstate', listener);
        browser.removeEventListener(navigationEvent, listener);
      };
    },
    navigate(path, replace = false) {
      const url = new URL(path, browser.location.origin);
      if (url.origin !== browser.location.origin || !path.startsWith('/') || path.startsWith('//'))
        throw new Error('Navigation must be same-origin.');
      browser.history[replace ? 'replaceState' : 'pushState'](null, '', url.pathname + url.search + url.hash);
      browser.dispatchEvent(new Event(navigationEvent));
    },
  };
}
