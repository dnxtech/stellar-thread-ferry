/**
 * Checks the live contract from the command line: reads the original edition, or
 * a published comparison, straight from ledger storage, derives it again here and
 * compares the two.
 *
 *   npm run verify
 *   npm run verify -- <comparison id>
 */
import { rpc } from '@stellar/stellar-sdk';
import { isDeepStrictEqual } from 'node:util';
import deployment from '../deployment.json' with { type: 'json' };
import { readContract, readRecord } from '../src/core/chain.js';
import { TESTNET } from '../src/core/config.js';
import { isComparisonId, type Segment } from '../src/core/model.js';
import { recheck } from '../src/core/recheck.js';

const server = new rpc.Server(TESTNET.rpcUrl);
const id = process.argv[2];
if (id !== undefined && !isComparisonId(id)) {
  console.error('A comparison ID is 64 lowercase hex characters.');
  process.exit(2);
}

const found = id
  ? await readRecord(server, deployment, id).then(({ record, readLedger }) => ({
      comparison: record.comparison,
      readLedger,
      title: `comparison ${id}\npublished at ledger ${record.ledger}`,
    }))
  : await readContract(server, deployment).then(({ original, readLedger }) => ({
      comparison: original,
      readLedger,
      title: 'original edition',
    }));

const { comparison } = found;
const show = (list: Segment[]) =>
  list.map(({ from, to }) => `(${from.x},${from.y})>(${to.x},${to.y})`).join('  ') || 'none';

console.log(`contract   ${deployment.contractId}`);
console.log(`${found.title}\nread at ledger ${found.readLedger}`);
console.log(`same front ${comparison.sameFront}`);
console.log(`A sewn     ${show(comparison.a)}`);
console.log(`A behind   ${show(comparison.backA)}  [${comparison.diagonalsA} diagonal]`);
console.log(`B sewn     ${show(comparison.b)}`);
console.log(`B behind   ${show(comparison.backB)}  [${comparison.diagonalsB} diagonal]`);

if (!isDeepStrictEqual(comparison, recheck(comparison))) {
  console.error('MISMATCH: deriving these again here gives a different result.');
  process.exit(1);
}
console.log('AGREES: deriving these again here gives the same result.');
