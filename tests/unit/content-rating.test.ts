import test from 'node:test';
import assert from 'node:assert/strict';
import { concealContentRating, contentRatingLabel, readContentRating } from '../../src/features/library/content-rating.ts';
import { mapBooruPost } from '../../src/features/library/live.ts';

const summary = (rating: string, analysis_state = 'succeeded', detail_state = 'skipped') => ({ rating, analysis_state, detail_state, schema_version: 1 });
const metadata = (nsfw: unknown) => ({ nsfw });
const fixture = { instance_id: 'local-moebooru', id: 12, tags: ['landscape'], rating: 's', width: 100, height: 100,
  media: { preview: '/v1/booru/posts/12/media/preview', original: '/v1/booru/posts/12/media/original' } };
const link = { asset_id: '11111111-1111-4111-8111-111111111111', revision: 1 };

test('content rating schema and fallback are independent of native rating', () => {
  for (const [rating, detail] of [['general','skipped'],['sensitive','skipped'],['questionable','succeeded'],['explicit','failed']] as const) {
    assert.deepEqual(readContentRating(metadata(summary(rating,'succeeded',detail))), { rating, analysisState:'succeeded', detailState:detail, schemaVersion:1 });
  }
  const pending = readContentRating(metadata(summary('general','not_started','not_started')));
  const failed = readContentRating(metadata(summary('general','failed','not_started')));
  assert.match(contentRatingLabel(pending), /尚未分析/);
  assert.match(contentRatingLabel(failed), /分析失敗/);
  assert.match(contentRatingLabel(readContentRating(metadata(summary('explicit','succeeded','failed')))), /Explicit.*細部分類失敗/);
  assert.match(contentRatingLabel(null), /未提供/);
  for (const invalid of [undefined, null, [], {}, { nsfw: [] }, metadata({}), metadata(summary('unknown')),
    metadata(summary('explicit','not_started','not_started')), metadata(summary('general','succeeded','failed')),
    metadata(summary('questionable','succeeded','skipped')), metadata({ ...summary('general'), schema_version:2 }),
    metadata({ ...summary('general'), analysis_state:'pending' })]) assert.equal(readContentRating(invalid), null);
});

test('default show mode is nonblocking; explicit concealment never equates missing metadata with General', () => {
  const absent = null;
  const general = readContentRating(metadata(summary('general')));
  const sensitive = readContentRating(metadata(summary('sensitive')));
  const pending = readContentRating(metadata(summary('general','not_started','not_started')));
  const failed = readContentRating(metadata(summary('general','failed','not_started')));
  const high = [readContentRating(metadata(summary('questionable','succeeded','succeeded'))), readContentRating(metadata(summary('explicit','succeeded','failed')))];
  for (const value of [absent, general, sensitive, pending, failed, ...high]) assert.equal(concealContentRating(value,'show'), false);
  for (const value of [absent,pending,failed]) {
    assert.equal(concealContentRating(value,'conceal_high'), false);
    assert.equal(concealContentRating(value,'conceal_unrated'), true);
  }
  for (const value of [general,sensitive]) {
    assert.equal(concealContentRating(value,'conceal_high'), false);
    assert.equal(concealContentRating(value,'conceal_unrated'), false);
  }
  for (const value of high) {
    assert.equal(concealContentRating(value,'conceal_high'), true);
    assert.equal(concealContentRating(value,'conceal_unrated'), true);
  }
});

test('native mapper retains identity and media authorization with optional or malformed metadata', () => {
  const base = mapBooruPost(fixture);
  const processing = { ...link, metadata: metadata(summary('explicit','succeeded','succeeded')) };
  const post = mapBooruPost({ ...fixture, processing });
  assert.equal(post.nsfw?.rating, 'explicit');
  assert.equal(post.rating, 'safe');
  assert.deepEqual(post.ref, base.ref);
  assert.deepEqual(post.tags, base.tags);
  assert.deepEqual(post.media, base.media);
  assert.equal(post.asset?.contentRevision, '1');
  assert.equal(base.nsfw, null);
  assert.equal(mapBooruPost({ ...fixture, processing: link }).nsfw, null);
  assert.equal(mapBooruPost({ ...fixture, processing: { ...link, metadata: {nsfw:'bad'} } }).nsfw, null);
  const restricted = mapBooruPost({ ...fixture, processing, media_restricted:'quarantined' });
  assert.equal(restricted.nsfw, null);
  assert.equal(restricted.media?.preview, null);
  assert.equal(restricted.media?.original, null);
  assert.equal(mapBooruPost({ ...fixture, processing, status:'deleted' }).nsfw, null);
});
