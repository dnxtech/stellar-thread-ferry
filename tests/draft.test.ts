import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ORIGINAL } from '../src/core/examples.js';
import { MAX_STITCHES, reversed } from '../src/core/model.js';
import {
  addStitch,
  copyAToB,
  emptyDraft,
  moveStitch,
  parseDraft,
  removeStitch,
  reverseStitch,
  shuffleB,
} from '../src/web/draft.js';

const [p, q, r] = ORIGINAL.a;

test('a stitch is added to one sampler, but never from a hole to itself', () => {
  const draft = addStitch(emptyDraft(), 'b', p.from, p.to);
  assert.deepEqual(draft, { a: [], b: [p] });
  assert.equal(addStitch(draft, 'b', p.from, p.from), draft);
});

test('a sampler stops at the contract’s stitch limit', () => {
  let draft = emptyDraft();
  for (let i = 0; i <= MAX_STITCHES; i += 1) draft = addStitch(draft, 'a', p.from, p.to);
  assert.equal(draft.a.length, MAX_STITCHES);
});

test('stitches can be reordered, reversed and removed', () => {
  const draft = { a: [p, q, r], b: [] };
  assert.deepEqual(moveStitch(draft, 'a', 2, -1).a, [p, r, q]);
  assert.equal(moveStitch(draft, 'a', 0, -1), draft);
  assert.deepEqual(reverseStitch(draft, 'a', 1).a, [p, reversed(q), r]);
  assert.deepEqual(removeStitch(draft, 'a', 0).a, [q, r]);
});

test('B can start as a copy of A and be shuffled without changing its stitches', () => {
  const copied = copyAToB({ a: [p, q, r], b: [] });
  assert.deepEqual(copied.b, [p, q, r]);
  const shuffled = shuffleB(copied, () => 0);
  assert.notDeepEqual(shuffled.b, copied.b);
  assert.equal(shuffled.b.length, 3);
  assert.deepEqual(shuffled.a, [p, q, r]);
});

test('a saved drawing is restored, and a damaged one ignored', () => {
  assert.deepEqual(parseDraft(JSON.stringify(ORIGINAL)), ORIGINAL);
  for (const bad of [
    null,
    'not json',
    '{}',
    '{"a":[{"from":{"x":99,"y":0},"to":{"x":0,"y":0}}],"b":[]}',
    '{"a":[{"from":{"x":1,"y":1},"to":{"x":1,"y":1}}],"b":[]}',
  ]) {
    assert.deepEqual(parseDraft(bad), emptyDraft());
  }
});
