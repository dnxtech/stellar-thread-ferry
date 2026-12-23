/**
 * Reads from the live contract. Nothing is cached and there is no fallback: any
 * doubt raises a ChainError, and the caller shows no result.
 */
import {
  Account,
  Address,
  BASE_FEE,
  Keypair,
  Operation,
  rpc,
  scValToNative,
  TransactionBuilder,
  xdr,
} from '@stellar/stellar-sdk';
import { TESTNET } from './config.js';
import {
  comparisonId,
  decodeComparison,
  decodeRecord,
  DecodeError,
  fromHex,
  orderValue,
  toHex,
  type Comparison,
  type Orders,
  type PublishedRecord,
} from './model.js';

/** The RPC calls a read needs, so that tests can stand in for the network. */
export type Rpc = Pick<rpc.Server, 'getNetwork' | 'getLedgerEntries' | 'simulateTransaction'>;

/** What deployment.json records about the contract to trust. */
export interface Deployment {
  network: string;
  contractId: string;
  wasmHash: string;
  uploadTx: string;
  createTx: string;
  createLedger: number;
  /** The cross-stitch example, published when the contract was deployed. */
  exampleId: string;
  exampleTx: string;
  deployer: string;
  deployedAt: string;
}

export type Reason =
  | 'unavailable'
  | 'wrong-network'
  | 'unexpected-contract'
  | 'expired'
  | 'not-found'
  | 'refused'
  | 'malformed';

export class ChainError extends Error {
  constructor(
    readonly reason: Reason,
    message: string,
  ) {
    super(message);
  }
}

/** Why the contract refuses two sewing orders, by its error number. */
export const CONTRACT_ERRORS: Record<number, string> = {
  1: 'each sampler needs at least one stitch',
  2: 'a sampler has too many stitches',
  3: 'a stitch leaves the grid',
  4: 'a stitch starts and ends in the same hole',
};

export function contractRefusal(message: string): string | undefined {
  const code = /Error\(Contract, #(\d+)\)/.exec(message)?.[1];
  return code ? CONTRACT_ERRORS[Number(code)] : undefined;
}

const contractData = (contractId: string, key: xdr.ScVal) =>
  xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: new Address(contractId).toScAddress(),
      key,
      durability: xdr.ContractDataDurability.persistent,
    }),
  );

export const instanceKey = (contractId: string) =>
  contractData(contractId, xdr.ScVal.scvLedgerKeyContractInstance());

export const codeKey = (wasmHash: string) =>
  xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: fromHex(wasmHash) }));

export const recordKey = (contractId: string, id: string) =>
  contractData(
    contractId,
    xdr.ScVal.scvVec([xdr.ScVal.scvSymbol('Drawing'), xdr.ScVal.scvBytes(fromHex(id))]),
  );

const TIMEOUT_MS = 15_000;

async function answer<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('it did not answer in time')), TIMEOUT_MS);
  });
  try {
    return await Promise.race([work, deadline]);
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    throw new ChainError('unavailable', `A fresh read from Testnet failed: ${why}.`);
  } finally {
    clearTimeout(timer);
  }
}

async function entries(server: Rpc, ...keys: xdr.LedgerKey[]) {
  const state = await answer(server.getLedgerEntries(...keys));
  const find = (key: xdr.LedgerKey) => {
    const wanted = key.toXDR('base64');
    return state.entries.find((entry) => entry.key.toXDR('base64') === wanted);
  };
  const live = (key: xdr.LedgerKey) => {
    const entry = find(key);
    if (entry && (entry.liveUntilLedgerSeq ?? 0) < state.latestLedger) {
      throw new ChainError('expired', 'The storage for this has lapsed on the ledger.');
    }
    return entry;
  };
  return { latestLedger: state.latestLedger, live };
}

export interface Contract {
  original: Comparison;
  readLedger: number;
}

/** Reads the instance and its code, and refuses anything but the recorded code. */
export async function readContract(server: Rpc, deployment: Deployment): Promise<Contract> {
  const network = await answer(server.getNetwork());
  if (network.passphrase !== TESTNET.passphrase || deployment.network !== TESTNET.passphrase) {
    throw new ChainError('wrong-network', 'The RPC server is not on Stellar Testnet.');
  }

  const instanceAt = instanceKey(deployment.contractId);
  const codeAt = codeKey(deployment.wasmHash);
  const state = await entries(server, instanceAt, codeAt);
  const instance = state.live(instanceAt);
  if (!instance || instance.val.type !== 'contractData') {
    throw new ChainError(
      'unexpected-contract',
      'The recorded contract is not on Testnet. Testnet may have been reset.',
    );
  }
  const { val } = instance.val.contractData;
  if (
    val.type !== 'scvContractInstance' ||
    val.instance.executable.type !== 'contractExecutableWasm' ||
    toHex(val.instance.executable.wasmHash.toBytes()) !== deployment.wasmHash
  ) {
    throw new ChainError('unexpected-contract', 'That contract runs different code.');
  }
  if (!state.live(codeAt)) {
    throw new ChainError('expired', 'The contract code is no longer on the ledger.');
  }

  const stored = val.instance.storage?.find((entry) => {
    const key: unknown = scValToNative(entry.key);
    return Array.isArray(key) && key[0] === 'Original';
  });
  if (!stored) throw new ChainError('malformed', 'The contract holds no original edition.');
  return {
    original: decoded(() => decodeComparison(stored.val)),
    readLedger: state.latestLedger,
  };
}

function decoded<T>(decode: () => T): T {
  try {
    return decode();
  } catch (error) {
    const why = error instanceof DecodeError ? `: ${error.message}` : '';
    throw new ChainError('malformed', `The contract's answer could not be read${why}.`);
  }
}

export interface Stored {
  record: PublishedRecord;
  readLedger: number;
  liveUntilLedger: number;
}

/** Reads one published comparison straight from ledger storage. */
export async function readRecord(server: Rpc, deployment: Deployment, id: string): Promise<Stored> {
  await readContract(server, deployment);
  const key = recordKey(deployment.contractId, id);
  const state = await entries(server, key);
  const entry = state.live(key);
  if (!entry || entry.val.type !== 'contractData') {
    throw new ChainError('not-found', 'Nothing is published under that ID on this contract.');
  }
  const value = entry.val.contractData.val;
  const record = decoded(() => decodeRecord(value));
  if (comparisonId(record.comparison) !== id) {
    throw new ChainError('malformed', 'The stored stitches do not match this ID.');
  }
  return {
    record,
    readLedger: state.latestLedger,
    liveUntilLedger: entry.liveUntilLedgerSeq!,
  };
}

/** Has the contract compare two sewing orders without storing or signing anything. */
export async function checkOnChain(
  server: Rpc,
  deployment: Deployment,
  orders: Orders,
): Promise<{ comparison: Comparison; readLedger: number }> {
  await readContract(server, deployment);
  // A simulation needs a source account in the envelope, but it need not exist.
  const source = new Account(Keypair.random().publicKey(), '0');
  const transaction = new TransactionBuilder(source, {
    fee: BASE_FEE,
    networkPassphrase: TESTNET.passphrase,
  })
    .addOperation(
      Operation.invokeContractFunction({
        contract: deployment.contractId,
        function: 'check',
        args: [orderValue(orders.a), orderValue(orders.b)],
      }),
    )
    .setTimeout(60)
    .build();

  const simulation = await answer(server.simulateTransaction(transaction));
  if (rpc.Api.isSimulationError(simulation)) {
    const reason = contractRefusal(simulation.error);
    throw new ChainError(
      'refused',
      reason ? `The contract refused: ${reason}.` : `The contract call failed: ${simulation.error}`,
    );
  }
  const value = simulation.result?.retval;
  if (!value) throw new ChainError('malformed', 'The contract returned nothing.');
  const comparison = decoded(() => decodeComparison(value));
  if (comparisonId(comparison) !== comparisonId(orders)) {
    throw new ChainError('malformed', 'The answer is about different stitches.');
  }
  return { comparison, readLedger: simulation.latestLedger };
}
