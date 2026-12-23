/**
 * Against the real Testnet deployment: reads the original edition, then has the
 * contract compare, store and return two samplers of the largest allowed size.
 * Needs the network and Friendbot.
 *
 *   npm run test:live
 */
import { Keypair, rpc } from '@stellar/stellar-sdk';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import deployment from '../deployment.json' with { type: 'json' };
import { checkOnChain, readContract, readRecord } from '../src/core/chain.js';
import { TESTNET } from '../src/core/config.js';
import { ORIGINAL } from '../src/core/examples.js';
import { MAX_STITCHES, reversed, segment, type Orders } from '../src/core/model.js';
import { fundWithFriendbot, publishComparison } from '../src/core/publish.js';
import { recheck } from '../src/core/recheck.js';

const server = new rpc.Server(TESTNET.rpcUrl);

/** Two full samplers, different on every run so that publishing stores anew. */
function largest(): Orders {
  const holes = () => Math.floor(Math.random() * 8);
  const a = Array.from({ length: MAX_STITCHES }, () => {
    const x = holes();
    const y = holes();
    return segment(x, y, (x + 1 + (holes() % 7)) % 8, holes());
  });
  return { a, b: [...a].reverse().map(reversed) };
}

test('the original edition on chain is the teaching lesson', async () => {
  const { original } = await readContract(server, deployment);
  assert.deepEqual(original, recheck(ORIGINAL));
});

test('two full samplers are compared, published and read back', async () => {
  const orders = largest();
  const expected = recheck(orders);

  const simulated = await checkOnChain(server, deployment, orders);
  assert.deepEqual(simulated.comparison, expected);

  const keypair = Keypair.random();
  await fundWithFriendbot(keypair.publicKey());
  const { id, txHash } = await publishComparison(server, keypair, deployment.contractId, orders);
  console.log(`published ${id} in transaction ${txHash}`);

  const { record, readLedger, liveUntilLedger } = await readRecord(server, deployment, id);
  assert.deepEqual(record.comparison, expected);
  assert.ok(liveUntilLedger - readLedger > 60 * 17_280, 'kept for more than 60 days');
});
