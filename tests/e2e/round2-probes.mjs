// Round two regression helpers for the synthetic server only.
// Use only the suite's isolated Playwright page and fake server. No real credentials.
import assert from 'node:assert/strict';

export async function checkSearchTabs(page) {
  // Call after the existing A4 check of #ai-profile-contract == search.
  const label = 'QA-Search-Draft-Retention';
  await page.fill('#ai-resource-name', label);
  await page.getByRole('button',{name:'新增 Model binding'}).click();
  await page.locator('#ai-bind-model-0').selectOption('91');
  const role = await page.locator('#ai-bind-role-0').inputValue();
  await page.getByRole('tab',{name:'Advanced',exact:true}).click();
  await page.getByRole('tab',{name:'Advanced',exact:true,selected:true}).waitFor();
  assert.equal(new URL(page.url()).searchParams.get('contract'), 'search');
  await page.getByRole('tab',{name:'General',exact:true}).click();
  await page.locator('#ai-profile-contract').waitFor();
  assert.equal(await page.locator('#ai-profile-contract').inputValue(), 'search');
  assert.equal(await page.locator('#ai-resource-name').inputValue(), label);
  assert.equal(await page.locator('#ai-bind-model-0').inputValue(), '91');
  assert.equal(await page.locator('#ai-bind-role-0').inputValue(), role);
}

export async function checkEmptyRetry(page, state) {
  // Call at A6 immediately after the initial 403, before entering a new test value.
  assert.equal(await page.locator('#ai-cred-api-key').inputValue(), '');
  const action=page.getByRole('button',{name:/重試上傳並完成|重試寫入憑證/});
  for(const button of await action.all()) assert.equal(await button.isEnabled(), false, 'Empty retry must be disabled or absent');
  assert.match(await page.locator('.ai-savebar-status').innerText(),/草稿 #\d+ 已建立/);
  assert.deepEqual([state.createCalls,state.uploadCalls,state.finalizeCalls],[1,1,0]);
}

export async function checkUnknownRevision(page, state) {
  // The caller verifies the synthetic finalize HTTP status.
  await page.getByText(/修訂套用結果尚未確認|尚未確認新修訂是否已儲存/).first().waitFor();
  for(const button of await page.getByRole('button',{name:/套用至新修訂|重試套用修訂|銷毀未套用憑證/}).all()) {
    assert.equal(await button.isEnabled(),false,'Do not retry or revoke before reconciliation');
  }
  assert.equal(state.finalizeCalls,1);
}
