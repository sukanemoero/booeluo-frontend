import test from 'node:test';
import assert from 'node:assert/strict';
import { createBrowserNavigation } from '../../src/infrastructure/navigation/history.ts';
function browserFixture() {
  const target = new EventTarget();
  const location = { origin: 'http://127.0.0.1:3000', pathname: '/posts', search: '' };
  const history: string[] = [];
  const change = (_data: unknown, _unused: string, url?: string | URL | null) => {
    const parsed = new URL(String(url), location.origin);
    location.pathname = parsed.pathname; location.search = parsed.search;
    history.push(parsed.pathname + parsed.search);
  };
  return { target, location, history, browser: { location, history: { pushState: change, replaceState: change }, addEventListener: target.addEventListener.bind(target), removeEventListener: target.removeEventListener.bind(target), dispatchEvent: target.dispatchEvent.bind(target) } as unknown as Window };
}
test('browser history port publishes route changes and unsubscribes', () => {
  const f = browserFixture(); const nav = createBrowserNavigation(f.browser); let updates = 0;
  const off = nav.subscribe(() => updates++);
  nav.navigate('/jobs/a'); assert.equal(nav.getLocation(), '/jobs/a'); assert.equal(updates, 1);
  nav.navigate('/posts?tags=landscape', true); assert.equal(nav.getLocation(), '/posts?tags=landscape');
  off(); nav.navigate('/system'); assert.equal(updates, 2);
});
test('browser back/forward uses the same external-store subscription', () => {
  const f = browserFixture(); const nav = createBrowserNavigation(f.browser); let updates = 0;
  const off = nav.subscribe(() => updates++); f.target.dispatchEvent(new Event('popstate')); assert.equal(updates, 1); off();
});
test('external, protocol-relative and relative imperative navigation reject', () => {
  const f = browserFixture(); const nav = createBrowserNavigation(f.browser);
  for (const value of ['https://example.com', '//example.com/path', 'jobs/1', 'javascript:alert(1)']) assert.throws(() => nav.navigate(value));
  assert.equal(f.history.length, 0);
});
