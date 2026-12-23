/**
 * Publishes the contract code, the original teaching edition and the
 * cross-stitch example to Testnet, then records them in deployment.json and
 * README.md. Run it again after a Testnet reset.
 *
 *   npm run deploy
 *
 * With DEPLOYER_SECRET set, that Testnet account pays and signs. Otherwise a
 * throwaway key is made, funded by Friendbot and forgotten.
 */
import { Address, hash, Keypair, Operation, rpc, SorobanDataBuilder } from '@stellar/stellar-sdk';
import { readFile, writeFile } from 'node:fs/promises';
import { codeKey, instanceKey, readContract, type Deployment } from '../src/core/chain.js';
import { TESTNET } from '../src/core/config.js';
import { CROSS_ROW, ORIGINAL } from '../src/core/examples.js';
import { orderValue, toHex } from '../src/core/model.js';
import { fundWithFriendbot, publishComparison, submit } from '../src/core/publish.js';

const LEDGERS_PER_DAY = 17_280;
/** Keep the deployment live this long, comfortably past judging. */
const KEEP_DAYS = 150;

const server = new rpc.Server(TESTNET.rpcUrl);
const secret = process.env.DEPLOYER_SECRET;
const keypair = secret ? Keypair.fromSecret(secret.trim()) : Keypair.random();
try {
  await server.getAccount(keypair.publicKey());
} catch {
  await fundWithFriendbot(keypair.publicKey());
}
console.log(`deployer  ${keypair.publicKey()}`);

const wasm = await readFile('build/wasm/thread_ferry.wasm');
const wasmHash = toHex(hash(wasm));
const upload = await submit(server, keypair, Operation.uploadContractWasm({ wasm }));
console.log(`code      ${wasmHash}\n  upload  ${upload.hash}`);

const created = await submit(
  server,
  keypair,
  Operation.createCustomContract({
    address: new Address(keypair.publicKey()),
    wasmHash: hash(wasm),
    salt: crypto.getRandomValues(new Uint8Array(32)),
    constructorArgs: [orderValue(ORIGINAL.a), orderValue(ORIGINAL.b)],
  }),
);
if (!created.result.returnValue) throw new Error('The deployment returned no contract ID.');
const contractId = Address.fromScVal(created.result.returnValue).toString();
console.log(`contract  ${contractId}\n  create  ${created.hash}`);

const keys = [instanceKey(contractId), codeKey(wasmHash)];
const extension = await submit(
  server,
  keypair,
  Operation.extendFootprintTtl({ extendTo: KEEP_DAYS * LEDGERS_PER_DAY }),
  new SorobanDataBuilder().setReadOnly(keys),
);
console.log(`  extend  ${extension.hash}`);

const example = await publishComparison(server, keypair, contractId, CROSS_ROW);
console.log(`example   ${example.id}\n  publish ${example.txHash}`);

const deployment: Deployment = {
  network: TESTNET.passphrase,
  contractId,
  wasmHash,
  uploadTx: upload.hash,
  createTx: created.hash,
  createLedger: created.result.ledger,
  exampleId: example.id,
  exampleTx: example.txHash,
  deployer: keypair.publicKey(),
  deployedAt: new Date(created.result.createdAt * 1000).toISOString(),
};
await readContract(server, deployment);

const state = await server.getLedgerEntries(...keys);
for (const entry of state.entries) {
  const days = (entry.liveUntilLedgerSeq! - state.latestLedger) / LEDGERS_PER_DAY;
  console.log(`  ${entry.val.type} lives about ${days.toFixed(0)} more days`);
}

await writeFile('deployment.json', `${JSON.stringify(deployment, null, 2)}\n`);

const link = (kind: string, id: string) => `[\`${id}\`](${TESTNET.explorerUrl}/${kind}/${id})`;
const block = `<!-- deployment:start -->
| What | Testnet reference |
| --- | --- |
| Contract | ${link('contract', contractId)} |
| Code (Wasm SHA-256) | \`${wasmHash}\` |
| Upload transaction | ${link('tx', upload.hash)} |
| Creation transaction | ${link('tx', created.hash)} |
| Published cross-stitch example (ID) | \`${example.id}\` |
| Its publishing transaction | ${link('tx', example.txHash)} |
<!-- deployment:end -->`;
const readme = await readFile('README.md', 'utf8');
const marked = /<!-- deployment:start -->[\s\S]*<!-- deployment:end -->/;
if (marked.test(readme)) await writeFile('README.md', readme.replace(marked, block));
console.log('recorded in deployment.json and README.md');
