import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { classifyCoreRoute, validateCoreQuery } from '../../scripts/bff/core-policy.ts';

describe('Core BFF policy (integrated application plane)', () => {
  it('accepts connection kind and rejects legacy provider kind', () => {
    const decision = classifyCoreRoute('GET', '/core/v1/resources');
    assert.equal(decision.kind, 'allow');
    if (decision.kind === 'allow') {
      assert.equal(validateCoreQuery(decision.route, 'kind=connection'), true);
      assert.equal(validateCoreQuery(decision.route, 'kind=provider'), false);
    }
  });

  it('allows Bearer-authenticated registry writes and ACL routes', () => {
    const create = classifyCoreRoute('POST', '/core/v1/resources');
    assert.equal(create.kind, 'allow');
    if (create.kind === 'allow') assert.equal(create.route.requiredScope, 'core.registry.write');

    const acl = classifyCoreRoute('PATCH', '/core/v1/resources/42/permissions');
    assert.equal(acl.kind, 'allow');
    if (acl.kind === 'allow') assert.equal(acl.route.requiredScope, 'core.registry.write');

    const eff = classifyCoreRoute('GET', '/core/v1/resources/42/effective-permissions');
    assert.equal(eff.kind, 'allow');
    if (eff.kind === 'allow') assert.equal(eff.route.requiredScope, 'core.registry.read');

    const archive = classifyCoreRoute('POST', '/core/v1/resources/42/archive');
    assert.equal(archive.kind, 'allow');
    if (archive.kind === 'allow') assert.equal(archive.route.requiredScope, 'core.registry.write');

    const rename = classifyCoreRoute('PATCH', '/core/v1/resources/42');
    assert.equal(rename.kind, 'allow');
    if (rename.kind === 'allow') {
      assert.equal(rename.route.operation, 'update-resource');
      assert.equal(rename.route.requiredScope, 'core.registry.write');
    }

    const badRename = classifyCoreRoute('PATCH', '/core/v1/resources/not-an-id');
    assert.equal(badRename.kind, 'deny');
  });

  it('allows Core library and admin routes with proper scopes', () => {
    const posts = classifyCoreRoute('GET', '/core/v1/posts');
    assert.equal(posts.kind, 'allow');
    if (posts.kind === 'allow') assert.equal(posts.route.requiredScope, 'core.library.read');

    const admin = classifyCoreRoute('GET', '/core/v1/admin/accounts');
    assert.equal(admin.kind, 'allow');
    if (admin.kind === 'allow') assert.equal(admin.route.requiredScope, 'core.accounts.admin');
  });
});


it('allows self-only personal profile read/write with use scope, without a registry edit grant',()=>{
  for(const method of ['GET','POST']){
    const d=classifyCoreRoute(method,'/core/v1/me/analysis-profile');
    assert.equal(d.kind,'allow');
    if(d.kind==='allow'){
      assert.equal(d.route.requiredScope,'core.registry.use');
      assert.equal(validateCoreQuery(d.route,''),true);
      assert.equal(validateCoreQuery(d.route,'user_id=42'),false);
    }
  }
  assert.equal(classifyCoreRoute('POST','/core/v1/users/42/analysis-profile').kind,'deny');
  assert.equal(classifyCoreRoute('DELETE','/core/v1/me/analysis-profile').kind,'deny');
});


it('never exposes the internal runtime context to the browser',()=>{
  assert.equal(classifyCoreRoute('GET','/core/v1/runtime-context/1/2').kind,'deny');
});
