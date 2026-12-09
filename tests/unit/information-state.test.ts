import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseDisclosure, disclosureOpen, parseInformationDensity } from '../../src/shared/ui/information-state.ts';

test('density accepts only the three UI modes and defaults safely', () => {
  for (const density of ['comfortable', 'compact', 'technical']) assert.equal(parseInformationDensity(density), density);
  for (const invalid of [null, undefined, 'admin', 'compact ', {}, 0]) assert.equal(parseInformationDensity(invalid), 'comfortable');
});

test('live defaults are used until a person explicitly changes a row', () => {
  const empty = new Map<string, boolean>();
  assert.equal(disclosureOpen(empty, 'step1', false), false);
  assert.equal(disclosureOpen(empty, 'step1', true), true);
  const choices = chooseDisclosure(empty, ['step1'], false);
  assert.equal(disclosureOpen(choices, 'step1', true), false);
  assert.equal(disclosureOpen(choices, 'step2', true), true);
  assert.equal(empty.size, 0);
});

test('bulk changes apply to current IDs and preserve unrelated choices', () => {
  const before = chooseDisclosure(new Map(), ['old'], true);
  const expanded = chooseDisclosure(before, ['second', 'first'], true);
  const collapsed = chooseDisclosure(expanded, ['first', 'second'], false);
  assert.equal(disclosureOpen(collapsed, 'first', true), false);
  assert.equal(disclosureOpen(collapsed, 'second', true), false);
  assert.equal(disclosureOpen(collapsed, 'old'), true);
  assert.equal(disclosureOpen(expanded, 'first'), true);
  assert.equal(disclosureOpen(collapsed, 'new', true), true);
});
