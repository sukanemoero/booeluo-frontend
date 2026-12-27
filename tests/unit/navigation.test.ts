import test from 'node:test';
import assert from 'node:assert/strict';
import { createBrowserNavigation } from '../../src/infrastructure/navigation/history.ts';
function browserFixture() {
  const target = new EventTarget();
  const location = { origin: 'http://127.0.0.1:3000', pathname: '/posts', search: '', hash:'' };
  const entries:{url:string;state:unknown}[]=[{url:'/posts',state:null}];
  let cursor=0;
  function apply(url:string){const p=new URL(url,location.origin);location.pathname=p.pathname;location.search=p.search;location.hash=p.hash;}
  const history={
    get state(){return entries[cursor]?.state;},
    pushState(state:unknown,_unused:string,url:string){entries.splice(cursor+1);entries.push({url,state});cursor++;apply(url);},
    replaceState(state:unknown,_unused:string,url:string){entries[cursor]={url,state};apply(url);},
    back(){if(cursor>0){cursor--;apply(entries[cursor]!.url);target.dispatchEvent(new Event('popstate'));}},
  };
  const browser={location,history,addEventListener:target.addEventListener.bind(target),removeEventListener:target.removeEventListener.bind(target),dispatchEvent:target.dispatchEvent.bind(target)} as unknown as Window;
  return {target,location,entries,browser};
}
test('browser history port publishes route changes and unsubscribes',()=>{
  const f=browserFixture();const nav=createBrowserNavigation(f.browser);let updates=0;
  const off=nav.subscribe(()=>updates++);
  nav.navigate('/jobs/a');assert.equal(nav.getLocation(),'/jobs/a');assert.equal(updates,1);
  nav.navigate('/posts?tags=landscape',true);assert.equal(nav.getLocation(),'/posts?tags=landscape');
  off();nav.navigate('/system');assert.equal(updates,2);
});
test('back restores the exact history entry even when paths repeat',()=>{
  const f=browserFixture();const nav=createBrowserNavigation(f.browser);let updates=0;const off=nav.subscribe(()=>updates++);
  const first=nav.getEntryKey!();nav.navigate('/posts/demo/1');const detail=nav.getEntryKey!();nav.navigate('/posts');const duplicate=nav.getEntryKey!();
  assert.notEqual(first,duplicate);nav.back!();assert.equal(nav.getEntryKey!(),detail);nav.back!();assert.equal(nav.getEntryKey!(),first);
  assert.equal(nav.getLocation(),'/posts');assert.equal(updates,4);off();
});
test('external, protocol-relative and relative imperative navigation reject',()=>{
  const f=browserFixture();const nav=createBrowserNavigation(f.browser);
  for(const value of ['https://example.com','//example.com/path','jobs/1','javascript:alert(1)'])assert.throws(()=>nav.navigate(value));
  assert.equal(f.entries.length,1);
});

test('browser history initializes on private HTTP LAN without crypto.randomUUID', () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis.crypto, 'randomUUID');
  Object.defineProperty(globalThis.crypto, 'randomUUID', { value: undefined, configurable: true });
  try {
    const f = browserFixture();
    f.location.origin = 'http://192.168.0.126:3000';
    const nav = createBrowserNavigation(f.browser);
    const first = nav.getEntryKey!();
    assert.match(first, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    nav.navigate('/system');
    assert.equal(nav.getLocation(), '/system');
    assert.notEqual(first, nav.getEntryKey!());
  } finally {
    if (descriptor) Object.defineProperty(globalThis.crypto, 'randomUUID', descriptor);
    else Reflect.deleteProperty(globalThis.crypto, 'randomUUID');
  }
});

test('query-only replace retains mounted entry identity; pathname changes and pushes do not', () => {
  const f = browserFixture();
  const nav = createBrowserNavigation(f.browser);
  nav.navigate('/ai-providers/connections/new');
  const editor = nav.getEntryKey!();
  nav.navigate('/ai-providers/connections/new?tab=advanced', true);
  assert.equal(nav.getEntryKey!(), editor);
  nav.navigate('/ai-providers/connections/new', true);
  assert.equal(nav.getEntryKey!(), editor);
  nav.navigate('/ai-providers/connections/42', true);
  assert.notEqual(nav.getEntryKey!(), editor);
  const saved = nav.getEntryKey!();
  nav.navigate('/ai-providers/connections/42?tab=revisions');
  assert.notEqual(nav.getEntryKey!(), saved);
});
