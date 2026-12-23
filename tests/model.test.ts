import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CROSS_ROW, ORIGINAL } from '../src/core/examples.js';
import {
  comparisonId,
  decodeComparison,
  DecodeError,
  isDiagonal,
  MAX_STITCHES,
  segment,
  threadKey,
  reversed,
} from '../src/core/model.js';
import { recheck } from '../src/core/recheck.js';
import { frameFor, placer } from '../src/web/hoop.js';
import { threadNames } from '../src/web/names.js';
import { comparisonValue } from './fixtures.js';

test('the ID matches the one the contract computes', () => {
  // contract/tests/thread_ferry.rs asserts the same bytes.
  assert.equal(
    comparisonId(ORIGINAL),
    '9984ee8e01908c4d8ab47c80d74e8a655f77c5bbcc8bbeccd987d5d2c1bfb42e',
  );
});

test('a thread reads the same from the front whichever way it was sewn', () => {
  const stitch = segment(1, 2, 3, 4);
  assert.equal(threadKey(stitch), threadKey(reversed(stitch)));
  assert.notEqual(threadKey(stitch), threadKey(segment(1, 2, 4, 3)));
});

test('the original lesson has one front and one slanted back', () => {
  const found = recheck(ORIGINAL);
  assert.equal(found.sameFront, true);
  assert.deepEqual([found.diagonalsA, found.diagonalsB], [0, 1]);
  assert.deepEqual(found.backB[0], segment(3, 2, 0, 0));
});

test('the cross-stitch example has one front and two different backs', () => {
  const found = recheck(CROSS_ROW);
  assert.equal(found.sameFront, true);
  assert.deepEqual([found.diagonalsA, found.diagonalsB], [0, 2]);
  assert.equal(found.backA.filter(isDiagonal).length, 0);
});

test('a comparison survives its XDR form', () => {
  const found = recheck(CROSS_ROW);
  assert.deepEqual(decodeComparison(comparisonValue(found)), found);
});

test('an answer that does not hang together is refused', () => {
  const found = recheck(ORIGINAL);
  for (const broken of [
    { ...found, backA: found.backA.slice(1) },
    { ...found, a: [] },
    { ...found, a: [segment(0, 0, 9, 0), ...found.a.slice(1)] },
  ]) {
    assert.throws(() => decodeComparison(comparisonValue(broken)), DecodeError);
  }
});

test('the same thread keeps one name across both samplers', () => {
  const [p, q, r] = ORIGINAL.a;
  const name = threadNames({ a: ORIGINAL.a, b: [reversed(r), p, segment(5, 5, 6, 6)] });
  assert.deepEqual([p, q, r, reversed(p)].map(name), ['P', 'Q', 'R', 'P']);
  assert.equal(name(segment(5, 5, 6, 6)), 'S');
});

test('every thread of two full samplers gets its own name', () => {
  const rows = (y: number) =>
    Array.from({ length: MAX_STITCHES }, (_, i) =>
      segment(i % 7, y + Math.floor(i / 7), (i % 7) + 1, y + Math.floor(i / 7)),
    );
  const draft = { a: rows(0), b: rows(4) };
  const name = threadNames(draft);
  const all = [...draft.a, ...draft.b];
  assert.equal(new Set(all.map(name)).size, all.length);
});

test('a back is drawn mirrored but holes keep their coordinates', () => {
  const frame = frameFor([...ORIGINAL.a, ...ORIGINAL.b]);
  assert.deepEqual(frame, { x: 0, y: 0, holes: 4 });
  const front = placer(frame, false);
  const back = placer(frame, true);
  assert.equal(back({ x: 0, y: 1 }).x, front({ x: 3, y: 1 }).x);
  assert.equal(back({ x: 0, y: 1 }).y, front({ x: 0, y: 1 }).y);
});

test('the drawing frame stays on the grid', () => {
  assert.deepEqual(frameFor([segment(7, 7, 6, 7)]), { x: 4, y: 4, holes: 4 });
  assert.deepEqual(frameFor([segment(0, 0, 7, 7)]), { x: 0, y: 0, holes: 8 });
});
