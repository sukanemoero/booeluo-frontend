// Local browser only. Explicit allowlist, synthetic pixels and identity, no real services.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const origin = 'http://127.0.0.1:3000';
const browser = await chromium.launch({
  headless: true,
  ...(process.env.BOOELUO_BROWSER_EXECUTABLE ? { executablePath: process.env.BOOELUO_BROWSER_EXECUTABLE } : {}),
});
const page = await browser.newPage({
  viewport: { width: 1440, height: 970 },
  reducedMotion: 'reduce',
  serviceWorkers: 'block',
});
page.setDefaultTimeout(7500);
const errors = [],
  external = [],
  writes = [],
  media = [],
  links = [],
  queries = [];
page.on('pageerror', (e) => errors.push(e.message));
const caps = {
  version: '1',
  authentication_configured: true,
  resource_registry: true,
  registry_snapshots: true,
  service_delegation: true,
  ingestion: true,
  library_api: true,
  ux_features: {
    build_info_v1: true,
    preferences_v1: true,
    favorites_v1: true,
    post_filters_v1: true,
    pools_v1: true,
    smart_collections_v1: true,
    trash_v1: true,
  },
};
const scopes = ['core.library.read', 'core.library.write', 'core.registry.read', 'core.registry.use'];
const backend = ['backend.jobs.read', 'backend.jobs.write'];
let pageHistory = false, revokeSecond = false;
const suggestions = [];
let user = 'A',
  rejectSave = false;
const profiles = new Map(
  ['A', 'B'].map((u) => [
    u,
    {
      generation: 1,
      display_name: 'Account ' + u,
      avatar_post_id: null,
      theme: 'system',
      rating_display: 'conceal_high',
      density: 'normal',
    },
  ]),
);
const pixel = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3iUAAAAASUVORK5CYII=',
  'base64',
);
const id = (i) => '00000000-0000-4000-8000-' + String(i).padStart(12, '0');
const fav = new Set();
const post = (i) => ({
  id: i,
  tags: ['cat'],
  rating: i === 13 ? 'e' : 's',
  width: 1,
  height: 1,
  file_ext: 'png',
  status: 'active',
  is_favorite: fav.has(user + ':' + i),
  tag_digest: 'a'.repeat(64),
});
let pool = { id: 1, name: 'Gallery', generation: 1, cover_post_id: 1, post_ids: [1, 2, 3, 4, 5, 6, 7, 8] };
try {
  const config = await (await page.request.get(origin + '/runtime-config.json')).json();
  assert.equal(config.dataSource.mode, 'offline');
  await page.route('**/*', async (route) => {
    const req = route.request(),
      url = new URL(req.url()),
      p = url.pathname,
      method = req.method();
    if (url.origin !== origin) {
      external.push(url.origin);
      return route.abort();
    }
    const json = (value, status = 200) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(value) });
    if (p === '/runtime-config.json')
      return json({ ...config, modules: { ...config.modules, library: { ...config.modules.library, pageSize: 50 } }, dataSource: { mode: 'live', bffAuth: true, coreConfigured: true } });
    if (method !== 'GET') writes.push(p);
    if (p === '/auth/session')
      return json({
        auth_configured: true,
        authenticated: true,
        security_state: 'ready',
        user: { sub: user, name: user },
        csrf_token: 'synth-csrf-token',
        scopes,
        audiences: {
          core: { configured: true, available: true, expires_at: null, scopes, reason: 'ok' },
          backend: { configured: true, available: true, expires_at: null, scopes: backend, reason: 'ok' },
        },
        expires_at: null,
      });
    if (p === '/v1/frontend/readiness')
      return json({
        observed_at: new Date().toISOString(),
        security: { state: 'online', configured: true, reason: 'fixture' },
        core: { state: 'online', reason: 'fixture', configured: true, capabilities: caps },
        backend: { state: 'online', reason: 'fixture', configured: true, audience_configured: true },
      });
    if (p === '/v1/capabilities') return json({ ux_features: { build_info_v1: true, job_attention_v1: true } });
    if (p === '/core/v1/capabilities') return json(caps);
    if(p==='/core/v1/build-info'||p==='/v1/build-info')return json({component:p.startsWith('/core/')?'core':'backend',version:null,commit:null,channel:null,built_at:null});
    if(p==='/core/v1/resources')return json({items:[],next:null});
    if(p==='/core/v1/me/analysis-profile'||p==='/core/v1/me/search-profile')return json({state:'unset',generation:0,profile:null});
    if (p === '/core/v1/me')
      return json({ user_id: 1, name: user, is_admin: true, account_state: 'active', groups: [], level: 2 });
    if (p === '/core/v1/me/preferences') {
      const current = profiles.get(user);
      if (method === 'POST') {
        const body = req.postDataJSON();
        if (rejectSave || body.generation !== current.generation)
          return json({ error: { code: 'stale_generation' } }, 409);
        Object.assign(current, body.changes);
        current.generation++;
      }
      return json(current);
    }
    if (p === '/core/v1/posts') {
      queries.push(url.search);
      const collection = url.searchParams.get('collection') ?? 'all';
      return json({
        collection,
        sort: 'newest',
        filters_applied: true,
        next: null,
        items: Array.from({ length: 13 }, (_, i) => post(i + 1)).filter(
          (i) => collection !== 'favorites' || i.is_favorite,
        ),
      });
    }
    if (p === '/core/v1/pools') return json({ items: [pool], next: null });
    if (p === '/core/v1/pools/1' && method === 'PATCH') {
      const edit = req.postDataJSON();
      if (edit.generation !== pool.generation) return json({ error: { code: 'stale_generation' } }, 409);
      pool = { ...pool, ...edit, generation: pool.generation + 1 };
      return json(pool);
    }
    if (p === '/core/v1/smart-collections')
      return json({
        items: [
          { id: 3, name: 'Cats', generation: 2, filters: { tags: 'cat', match: 'exact', exclude: 'dog' } },
        ],
        next: null,
      });
    if (p === '/core/v1/trash') return json({ items: [], next: null });
    if (p === '/v1/jobs/attention')
      return json({
        total_images: 1,
        items: [{ asset_id: id(1), revision: 1, job_count: 5, reasons: ['uncertain'], post_id: 1 }],
        next: null,
      });
    if (p === '/core/v1/tags') {
      const q = url.searchParams.get('q');
      suggestions.push(q);
      return json({items:[
        {name:'night_artist',tag_type:1,aliases:['夜空'],post_count:3},
        {name:'night_cast',tag_type:4,aliases:['夜空の人'],post_count:1},
      ], next:null});
    }
    if (p === '/core/v1/ingestions' && pageHistory) {
      const before = url.searchParams.get('before');
      const start = before === id(50) ? 51 : 1;
      const items = Array.from({length: start===1 ? 50 : 1}, (_, i) => ({
        ingestion_id:id(start+i), post_id:start+i, status:'published', created_at:'2026-12-30T00:00:00Z',
      }));
      return json({items, next: start===1 ? id(50) : null});
    }
    if(p==='/core/v1/ingestions')return json({items:[1,61,62].map(n=>({ingestion_id:id(n),post_id:n===62?null:n,status:n===62?'pending':'published',created_at:'2026-12-30T00:00:00Z'})),next:null});
    const detail = /^\/core\/v1\/posts\/(\d+)(?:\/(favorite|preview|original))?$/.exec(p);
    if (detail) {
      const n = Number(detail[1]);
      if(n===61 || (n===2 && revokeSecond))return json({error:{code:'forbidden'}},403);
      if (!detail[2]) return json(post(n));
      if (detail[2] === 'favorite') {
        const mark = req.postDataJSON().favorite;
        if (mark) fav.add(user + ':' + n);
        else fav.delete(user + ':' + n);
        return json({ post_id: n, is_favorite: mark });
      }
      media.push(n);
      return route.fulfill({ contentType: 'image/png', body: pixel });
    }
    const link = /^\/v1\/core\/posts\/(\d+)\/asset-link$/.exec(p);
    if (link) {
      const n = Number(link[1]);
      links.push(n);
      if (n > 10) return json({ error: { code: 'forbidden' } }, 403);
      return json({
        state: 'unlinked',
        analysis_ready: false,
        source: {
          post_id: n,
          schema_version: 1,
          media_revision: 1,
          file_size: 100,
          content_type: 'image/png',
          sha256: 'a'.repeat(64),
          ingestion_id: id(n),
        },
      });
    }
    if (/^\/(core|v1|auth|health)\//.test(p) || method !== 'GET')
      return json({ error: { code: 'unavailable' } }, 503);
    return route.continue();
  });
  const goto = (path) => page.goto(origin + path);
  const button = (name) => page.getByRole('button', { name, exact: true });
  const capture=async name=>{
    if(process.env.BOOELUO_UX_PREVIEWS)await page.screenshot({path:process.env.BOOELUO_UX_PREVIEWS+'/'+name+'.png',animations:'disabled',fullPage:true});
  };
  await goto('/settings/interface');
  await page.getByText('設定已同步至目前帳號。').waitFor();
  assert.equal(await page.locator('nav[aria-label="設定分區"] [aria-current=page]').innerText(), '介面與版本');
  const inset = () => page.locator('.settings-workspace').evaluate(e => {
    const style = getComputedStyle(e);
    return [parseFloat(style.rowGap), parseFloat(style.getPropertyValue('--information-inset'))];
  });
  const normalInset = await inset();
  assert.equal(normalInset[0], normalInset[1]);
  await page.locator('input[name=theme][value=dark]').check();
  await page.locator('.information-density-setting select').selectOption('compact');
  await page.getByText('設定已同步至目前帳號。').waitFor();
  assert.equal(profiles.get('A').theme, 'dark');
  assert.equal(profiles.get('A').density, 'compact');
  const compactInset = await inset();
  assert.equal(compactInset[0], compactInset[1]);
  assert.ok(compactInset[0] < normalInset[0]);
  assert.equal(await page.locator('.settings-versions').getByText('未知',{exact:true}).count(),3);
  await capture('interface');
  await goto('/settings/account');
  const name = page.getByLabel('顯示名稱', { exact: true });
  await name.fill('First');
  await button('儲存個人資料').click();
  await page.getByText('設定已同步至目前帳號。').waitFor();
  assert.equal(profiles.get('A').display_name, 'First');
  await capture('account');
  rejectSave = true;
  await name.fill('Conflict');
  await button('儲存個人資料').click();
  const retry = button('重新讀取帳號設定');
  await retry.waitFor();
  const total = writes.length;
  await page.waitForTimeout(160);
  assert.equal(writes.length, total);
  rejectSave = false;
  await retry.click();
  await page.getByText('設定已同步至目前帳號。').waitFor();
  assert.equal(profiles.get('A').display_name, 'First');
  console.log('Account sync, immediate theme/density and failed-save retry gate passed.');
  await goto('/history');
  await page.getByRole('link',{name:/開啟圖片 #1/}).waitFor();
  assert.equal(await page.getByRole('link',{name:/開啟圖片 #61/}).count(),0);
  assert.equal(await page.locator('.data-list li').count(),3);
  assert.equal(media.length,0);
  pageHistory = true;
  for (const path of ['/history','/upload']) {
    await goto(path);
    const links = page.locator('main a[href^="/posts/core/"]');
    await page.locator('main a[href="/posts/core/50"]').first().waitFor();
    await page.waitForFunction(() => new Set([...document.querySelectorAll('main a[href^="/posts/core/"]')].map(a=>a.href)).size === 50);
    await button('下一頁').click();
    await page.locator('main a[href="/posts/core/51"]').first().waitFor();
    assert.equal(await links.count(),1);
    assert.equal(await button('下一頁').isDisabled(),true);
    await button('上一頁').click();
    await page.locator('main a[href="/posts/core/50"]').first().waitFor();
    assert.equal(await page.locator('main a[href="/posts/core/51"]').count(),0);
    assert.equal(await button('上一頁').isDisabled(),true);
  }
  assert.ok(!media.includes(13), 'Upload receipts must not fetch native E previews');
  pageHistory = false;
  console.log('51 synthetic receipts paginated from both history and upload.');
  await goto('/posts');
  const checkbox = (n) => page.getByLabel('選取 #' + n, { exact: true });
  await checkbox(1).waitFor();
  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 970 });
    const fits = await page.locator('.search-field').evaluate(label => {
      const input = label.querySelector('input').getBoundingClientRect();
      const button = label.nextElementSibling.getBoundingClientRect();
      return input.width > 80 && input.right <= label.getBoundingClientRect().right &&
        (input.right <= button.left || input.bottom <= button.top);
    });
    assert.ok(fits, 'Search and submit must stay separate at ' + width);
  }
  assert.ok(!(await page.locator('#header-search').getAttribute('placeholder')).includes('-duplicate'));
  const tagInput = page.locator('.search-field input');
  await tagInput.focus();
  const lookups = suggestions.length;
  await tagInput.dispatchEvent('compositionstart');
  await tagInput.fill('よ');
  await page.waitForTimeout(390);
  assert.equal(suggestions.length,lookups);
  await tagInput.fill('夜空');
  await tagInput.dispatchEvent('compositionend',{data:'夜空'});
  await page.getByRole('button',{name:/night_artist · 作者/}).waitFor();
  assert.equal(suggestions.at(-1),'夜空');
  await page.getByRole('button',{name:/night_cast · 角色/}).click();
  assert.equal(await tagInput.inputValue(),'night_cast ');
  await tagInput.fill('');
  await page.getByLabel('比對方式').selectOption('exact');
  await page.getByLabel('排除標籤').fill('dog');
  await Promise.all([page.waitForResponse((r) => r.url().includes('exclude=dog')), button('套用排除').click()]);
  await checkbox(1).check();
  await checkbox(2).check();
  await button('比較兩張圖').click();
  await page.getByAltText('比較圖片 #1', { exact: true }).waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  await button('切換至 B').click();
  await page.getByAltText('比較圖片 #2', { exact: true }).waitFor();
  revokeSecond=true;
  await page.getByText('圖片目前不可讀或已遮蔽',{exact:true}).waitFor({timeout:22000});
  assert.equal(await page.getByAltText('比較圖片 #2',{exact:true}).count(),0);
  await button('切換至 A').click();
  assert.ok(await page.getByAltText('比較圖片 #1',{exact:true}).isVisible());
  revokeSecond=false;
  await button('結束比較').click();
  await page.setViewportSize({ width: 768, height: 940 });
  for (let n = 3; n <= 12; n++) await checkbox(n).check();
  assert.equal(links.length, 0);
  await button('檢查批次分析資格').click();
  await page.getByText(/已選 12 張，可繼續 10 張，略過 2 張/).waitFor();
  assert.equal(links.length, 12);
  assert.ok(!media.includes(13), 'native E was fetched');
  assert.equal(writes.length, total);
  console.log('12 selected, 10 eligible, no inference, 390px comparison and E media block passed.');
  await button('收藏').first().click();
  await button('取消收藏').waitFor();
  await goto('/favorites?tags=cat');
  await button('取消收藏').waitFor();
  assert.ok(queries.some((q) => q.includes('collection=favorites') && q.includes('tags=cat')));
  await goto('/pools');
  await page.getByRole('button', { name: /Gallery/ }).click();
  await page.getByLabel(/依序輸入圖片編號/).fill('1,8,2,3,4,5,6,7');
  await button('儲存圖集').click();
  await page.getByText(/已儲存「Gallery」/).waitFor();
  assert.deepEqual(pool.post_ids, [1, 8, 2, 3, 4, 5, 6, 7]);
  await button('智慧圖集').click();
  await button('Cats').click();
  await page.getByText(/已儲存條件的即時結果/).waitFor();
  assert.ok(
    queries.at(-1).includes('match=exact') &&
      queries.at(-1).includes('exclude=dog') &&
      queries.at(-1).includes('tags=cat'),
  );
  await button('圖片回收桶').click();
  await page.getByText('目前沒有可復原的圖片。').waitFor();
  await goto('/jobs');
  await page.getByText(/5 項任務 · 結果待查證/).waitFor();
  await page.setViewportSize({width:320,height:640});
  assert.ok(await page.getByLabel('待處理原因').evaluate(e => e.clientWidth > 100));
  await page.setViewportSize({width:1440,height:970});
  user = 'B';
  await goto('/settings/account');
  await name.waitFor();
  assert.equal(await name.inputValue(), 'Account B');
  await goto('/favorites');
  await page.getByText('我的收藏目前是空的').waitFor();
  assert.equal(fav.has('A:1'), true);
  assert.equal(fav.has('B:1'), false);
  assert.deepEqual(errors, []);
  assert.deepEqual(external, []);
  assert.ok(
    writes.every((p) =>
      ['/core/v1/me/preferences', '/core/v1/posts/1/favorite', '/core/v1/pools/1'].includes(p),
    ),
  );
  console.log('Favorites, user isolation, pool order, live collection filters, trash and attention passed.');
} catch (e) {
  console.log((await page.locator('body').innerText()).slice(0, 650));
  throw e;
} finally {
  await browser.close();
}
