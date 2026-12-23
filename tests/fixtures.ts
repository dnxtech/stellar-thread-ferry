/**
 * A stand-in Testnet that answers with real XDR, so that tests can force every
 * failure. `npm run test:live` uses the real network.
 */
import { Address, rpc, SorobanDataBuilder, StrKey, xdr } from '@stellar/stellar-sdk';
import { codeKey, instanceKey, recordKey, type Deployment, type Rpc } from '../src/core/chain.js';
import { TESTNET } from '../src/core/config.js';
import { ORIGINAL } from '../src/core/examples.js';
import {
  comparisonId,
  fromHex,
  orderValue,
  type Comparison,
  type Orders,
} from '../src/core/model.js';
import { recheck } from '../src/core/recheck.js';

export const LATEST_LEDGER = 1000;

export const DEPLOYMENT: Deployment = {
  network: TESTNET.passphrase,
  contractId: StrKey.encodeContract(new Uint8Array(32).fill(7)),
  wasmHash: 'ab'.repeat(32),
  uploadTx: '1'.repeat(64),
  createTx: '2'.repeat(64),
  createLedger: 900,
  exampleId: '3'.repeat(64),
  exampleTx: '4'.repeat(64),
  deployer: StrKey.encodeEd25519PublicKey(new Uint8Array(32).fill(9)),
  deployedAt: '2026-12-23T00:00:00.000Z',
};

const map = (fields: Record<string, xdr.ScVal>) =>
  xdr.ScVal.scvMap(
    Object.keys(fields)
      .sort()
      .map((key) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(key), val: fields[key] })),
  );

/** A comparison in the form the contract returns and stores it. */
export const comparisonValue = (c: Comparison) =>
  map({
    a: orderValue(c.a),
    b: orderValue(c.b),
    same_front: xdr.ScVal.scvBool(c.sameFront),
    only_a: orderValue(c.onlyA),
    only_b: orderValue(c.onlyB),
    back_a: orderValue(c.backA),
    back_b: orderValue(c.backB),
    diagonals_a: xdr.ScVal.scvU32(c.diagonalsA),
    diagonals_b: xdr.ScVal.scvU32(c.diagonalsB),
  });

export interface Scenario {
  deployment?: Deployment;
  original?: Comparison;
  /** Published comparisons, by the orders they are filed under. */
  published?: { filedAs: Orders; comparison: Comparison }[];
  /** The code the instance points at. */
  codeHash?: string;
  liveUntil?: number;
  missing?: boolean;
  passphrase?: string;
  down?: boolean;
}

function contractData(contractId: string, key: xdr.ScVal, val: xdr.ScVal): xdr.LedgerEntryData {
  return xdr.LedgerEntryData.contractData(
    new xdr.ContractDataEntry({
      ext: xdr.ExtensionPoint.v0(),
      contract: new Address(contractId).toScAddress(),
      key,
      durability: xdr.ContractDataDurability.persistent,
      val,
    }),
  );
}

/** Every entry the scenario's ledger holds, keyed by base64 ledger key. */
function ledger(scenario: Scenario) {
  const deployment = scenario.deployment ?? DEPLOYMENT;
  const { contractId, wasmHash } = deployment;
  const entries = new Map<string, xdr.LedgerEntryData>();
  const add = (key: xdr.LedgerKey, data: xdr.LedgerEntryData) =>
    entries.set(key.toXDR('base64'), data);

  if (!scenario.missing) {
    const storage = [
      new xdr.ScMapEntry({
        key: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol('Original')]),
        val: comparisonValue(scenario.original ?? recheck(ORIGINAL)),
      }),
    ];
    const instance = xdr.ScVal.scvContractInstance(
      new xdr.ScContractInstance({
        executable: xdr.ContractExecutable.contractExecutableWasm(
          fromHex(scenario.codeHash ?? wasmHash),
        ),
        storage,
      }),
    );
    add(
      instanceKey(contractId),
      contractData(contractId, xdr.ScVal.scvLedgerKeyContractInstance(), instance),
    );
  }
  add(
    codeKey(wasmHash),
    xdr.LedgerEntryData.contractCode(
      new xdr.ContractCodeEntry({
        ext: xdr.ContractCodeEntryExt.v0(),
        hash: fromHex(wasmHash),
        code: new Uint8Array([0, 97, 115, 109]),
      }),
    ),
  );
  for (const { filedAs, comparison } of scenario.published ?? []) {
    const id = comparisonId(filedAs);
    const value = map({
      comparison: comparisonValue(comparison),
      ledger: xdr.ScVal.scvU32(950),
      timestamp: xdr.ScVal.scvU64(1_798_000_000n),
    });
    const key = xdr.ScVal.scvVec([xdr.ScVal.scvSymbol('Drawing'), xdr.ScVal.scvBytes(fromHex(id))]);
    add(recordKey(contractId, id), contractData(contractId, key, value));
  }
  return entries;
}

/** The raw JSON-RPC result for one method. */
export function answer(scenario: Scenario, method: string, params: unknown): unknown {
  if (method === 'getNetwork') {
    // A protocol far ahead of today's: nothing may depend on the number.
    return { passphrase: scenario.passphrase ?? TESTNET.passphrase, protocolVersion: '99' };
  }
  if (method === 'getLedgerEntries') {
    const held = ledger(scenario);
    const { keys } = params as { keys: string[] };
    return {
      latestLedger: LATEST_LEDGER,
      entries: keys.flatMap((key) => {
        const data = held.get(key);
        if (!data) return [];
        return [
          {
            key,
            xdr: data.toXDR('base64'),
            lastModifiedLedgerSeq: 900,
            liveUntilLedgerSeq: scenario.liveUntil ?? LATEST_LEDGER + 2_000_000,
          },
        ];
      }),
    };
  }
  throw new Error(`the stand-in does not answer ${method}`);
}

/** A successful `simulateTransaction` result returning this comparison. */
export function simulated(comparison: Comparison) {
  return {
    latestLedger: LATEST_LEDGER,
    minResourceFee: '100',
    transactionData: new SorobanDataBuilder().build().toXDR('base64'),
    results: [{ xdr: comparisonValue(comparison).toXDR('base64'), auth: [] }],
  };
}

export function fakeRpc(scenario: Scenario = {}, simulation?: object): Rpc {
  const ask = <T>(method: string, params: unknown): T => {
    if (scenario.down) throw new Error('connection refused');
    return answer(scenario, method, params) as T;
  };
  return {
    async getNetwork() {
      return ask<rpc.Api.GetNetworkResponse>('getNetwork', {});
    },
    async getLedgerEntries(...keys) {
      type Raw = {
        latestLedger: number;
        entries: { key: string; xdr: string; liveUntilLedgerSeq: number }[];
      };
      const raw = ask<Raw>('getLedgerEntries', { keys: keys.map((key) => key.toXDR('base64')) });
      return {
        latestLedger: raw.latestLedger,
        entries: raw.entries.map((entry) => ({
          key: xdr.LedgerKey.fromXDR(entry.key, 'base64'),
          val: xdr.LedgerEntryData.fromXDR(entry.xdr, 'base64'),
          liveUntilLedgerSeq: entry.liveUntilLedgerSeq,
        })),
      } as rpc.Api.GetLedgerEntriesResponse;
    },
    async simulateTransaction() {
      if (scenario.down) throw new Error('connection refused');
      return rpc.parseRawSimulation(simulation as never);
    },
  };
}
