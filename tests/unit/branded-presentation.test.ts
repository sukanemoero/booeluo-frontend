import test from 'node:test';
import assert from 'node:assert/strict';
import { readContentRating,verifiedContentRating } from '../../src/core/content-rating.ts';
import { routePresentation } from '../../src/app/route.ts';

test('rating placeholder colors use only verified grades',()=>{
  assert.equal(verifiedContentRating(null),'unknown');
  for(const analysis_state of ['not_started','failed']){
    assert.equal(verifiedContentRating(readContentRating({nsfw:{rating:'general',analysis_state,detail_state:'not_started',schema_version:1}})),'unknown');
  }
  for(const rating of ['general','sensitive','questionable','explicit']){
    assert.equal(verifiedContentRating(readContentRating({nsfw:{rating,analysis_state:'succeeded',detail_state:rating==='general'||rating==='sensitive'?'skipped':'succeeded',schema_version:1}})),rating);
  }
});
test('brand variant follows route hierarchy, not viewport; queries do not restart gallery route',()=>{
  assert.equal(routePresentation('/posts').variant,'relay');
  assert.equal(routePresentation('/search?q=flower').variant,'relay');
  assert.equal(routePresentation('/posts?tags=flower').identity,routePresentation('/posts').identity);
  assert.equal(routePresentation('/posts/instance/123').variant,'monogram');
  assert.equal(routePresentation('/settings').variant,'monogram');
  assert.equal(routePresentation('/system/connection').variant,'monogram');
  const asset='/asset/12345678-1234-1234-1234-123456789abc';
  assert.notEqual(routePresentation(asset+'?revision=1').identity,routePresentation(asset+'?revision=2').identity);
});
