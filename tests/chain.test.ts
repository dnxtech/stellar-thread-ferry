import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ChainError,
  checkOnChain,
  contractRefusal,
  readContract,
  readRecord,
  type Reason,
} from '../src/core/chain.js';
import { CROSS_ROW, ORIGINAL } from '../src/core/examples.js';
import { comparisonId, segment } from '../src/core/model.js';
import { recheck } from '../src/core/recheck.js';
import { DEPLOYMENT, fakeRpc, simulated, type Scenario } from './fixtures.js';

const rejects = (work: Promise<unknown>, reason: Reason) =>
  assert.rejects(work, (error: unknown) => error instanceof ChainError && error.reason === reason);

test('the original edition is what the contract stores, on any protocol version', async () => {
  // The stored value here is deliberately not the built-in lesson: the reader
  // must show the chain's answer, not one it already knows.
  const stored = recheck(CROSS_ROW);
  const found = await readContract(fakeRpc({ original: stored }), DEPLOYMENT);
  assert.deepEqual(found.original, stored);
  assert.equal(found.readLedger, 1000);
});

const failures: [string, Scenario, Reason][] = [
  ['no connection', { down: true }, 'unavailable'],
  [
    'another network',
    { passphrase: 'Public Global Stellar Network ; September 2015' },
    'wrong-network',
  ],
  ['a missing contract', { missing: true }, 'unexpected-contract'],
  ['other code', { codeHash: 'cd'.repeat(32) }, 'unexpected-contract'],
  ['lapsed storage', { liveUntil: 999 }, 'expired'],
];

for (const [name, scenario, reason] of failures) {
  test(`${name} yields no result`, async () => {
    await rejects(readContract(fakeRpc(scenario), DEPLOYMENT), reason);
  });
}

test('a published comparison is read back by its ID', async () => {
  const comparison = recheck(CROSS_ROW);
  const server = fakeRpc({ published: [{ filedAs: CROSS_ROW, comparison }] });
  const found = await readRecord(server, DEPLOYMENT, comparisonId(CROSS_ROW));
  assert.deepEqual(found.record, { comparison, ledger: 950, timestamp: 1_798_000_000 });
});

test('an unknown ID is reported as not found', async () => {
  await rejects(readRecord(fakeRpc(), DEPLOYMENT, comparisonId(CROSS_ROW)), 'not-found');
});

test('stitches filed under another ID are refused', async () => {
  const server = fakeRpc({
    published: [{ filedAs: CROSS_ROW, comparison: recheck(ORIGINAL) }],
  });
  await rejects(readRecord(server, DEPLOYMENT, comparisonId(CROSS_ROW)), 'malformed');
});

test('a simulated check returns the contract’s answer', async () => {
  const comparison = recheck(CROSS_ROW);
  const server = fakeRpc({}, simulated(comparison));
  const found = await checkOnChain(server, DEPLOYMENT, CROSS_ROW);
  assert.deepEqual(found.comparison, comparison);
});

test('an answer about other stitches is refused', async () => {
  const server = fakeRpc({}, simulated(recheck(ORIGINAL)));
  await rejects(checkOnChain(server, DEPLOYMENT, CROSS_ROW), 'malformed');
});

test('a contract refusal is explained', async () => {
  const error = 'HostError: Error(Contract, #3)';
  const server = fakeRpc({}, { latestLedger: 1000, error, events: [] });
  const orders = { a: ORIGINAL.a, b: [segment(0, 0, 1, 1)] };
  await rejects(checkOnChain(server, DEPLOYMENT, orders), 'refused');
  assert.equal(contractRefusal(error), 'a stitch leaves the grid');
  assert.equal(contractRefusal('HostError: Error(Budget, ExceededLimit)'), undefined);
});
