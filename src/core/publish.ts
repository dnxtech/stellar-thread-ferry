/** Signed Testnet transactions, used by the web app and the deploy script. */
import {
  BASE_FEE,
  Keypair,
  Operation,
  rpc,
  scValToNative,
  SorobanDataBuilder,
  TransactionBuilder,
  xdr,
} from '@stellar/stellar-sdk';
import { ChainError, contractRefusal } from './chain.js';
import { TESTNET } from './config.js';
import { comparisonId, orderValue, toHex, type Orders } from './model.js';

/** Gives a new Testnet account its test XLM. */
export async function fundWithFriendbot(publicKey: string): Promise<void> {
  const response = await fetch(`${TESTNET.friendbotUrl}?addr=${encodeURIComponent(publicKey)}`);
  if (!response.ok) {
    throw new Error(`Friendbot could not fund the account (HTTP ${response.status}).`);
  }
}

/** Simulates, signs, sends and waits for one Soroban operation. */
export async function submit(
  server: rpc.Server,
  keypair: Keypair,
  operation: xdr.Operation,
  footprint?: SorobanDataBuilder,
): Promise<{ hash: string; result: rpc.Api.GetSuccessfulTransactionResponse }> {
  const account = await server.getAccount(keypair.publicKey());
  const builder = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: TESTNET.passphrase,
  })
    .addOperation(operation)
    .setTimeout(120);
  if (footprint) builder.setSorobanData(footprint.build());
  const transaction = builder.build();

  const simulation = await server.simulateTransaction(transaction);
  if (rpc.Api.isSimulationError(simulation)) {
    const reason = contractRefusal(simulation.error);
    throw new ChainError(
      'refused',
      reason ? `The contract refused: ${reason}.` : `Simulation failed: ${simulation.error}`,
    );
  }
  const prepared = rpc.assembleTransaction(transaction, simulation).build();
  prepared.sign(keypair);

  const sent = await server.sendTransaction(prepared);
  if (sent.status !== 'PENDING') {
    throw new Error(`Testnet did not accept the transaction (${sent.status}).`);
  }
  const result = await server.pollTransaction(sent.hash, { attempts: 40 });
  if (result.status !== rpc.Api.GetTransactionStatus.SUCCESS) {
    throw new Error(`Transaction ${sent.hash} ended as ${result.status}.`);
  }
  return { hash: sent.hash, result };
}

/** Stores a comparison on chain and returns the ID anyone can read it by. */
export async function publishComparison(
  server: rpc.Server,
  keypair: Keypair,
  contractId: string,
  orders: Orders,
): Promise<{ id: string; txHash: string }> {
  const { hash, result } = await submit(
    server,
    keypair,
    Operation.invokeContractFunction({
      contract: contractId,
      function: 'publish',
      args: [orderValue(orders.a), orderValue(orders.b)],
    }),
  );
  const returned: unknown = result.returnValue && scValToNative(result.returnValue);
  if (!(returned instanceof Uint8Array) || toHex(returned) !== comparisonId(orders)) {
    throw new ChainError('malformed', `Transaction ${hash} returned an unexpected ID.`);
  }
  return { id: toHex(returned), txHash: hash };
}
