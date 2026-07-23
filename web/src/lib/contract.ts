/**
 * All interaction with the LivePoll Soroban contract on the Stellar testnet:
 * read-only simulations, a signed `vote` write, and contract-event polling.
 */
import {
  rpc,
  Contract,
  Address,
  Account,
  TransactionBuilder,
  BASE_FEE,
  nativeToScVal,
  scValToNative,
  xdr,
} from '@stellar/stellar-sdk';
import {
  CONTRACT_ID,
  RPC_URL,
  HORIZON_URL,
  NETWORK_PASSPHRASE,
  READ_SOURCE,
} from './constants';

export const server = new rpc.Server(RPC_URL);
const contract = new Contract(CONTRACT_ID);

// ---------------------------------------------------------------- reads ----
async function simulateRead<T>(method: string, ...args: xdr.ScVal[]): Promise<T> {
  const source = new Account(READ_SOURCE, '0');
  const tx = new TransactionBuilder(source, {
    fee: BASE_FEE,
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(contract.call(method, ...args))
    .setTimeout(30)
    .build();

  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
  const retval = sim.result?.retval;
  if (!retval) throw new Error(`Empty result from ${method}`);
  return scValToNative(retval) as T;
}

export interface PollSnapshot {
  question: string;
  options: string[];
  results: number[];
}

export async function getPoll(): Promise<PollSnapshot> {
  const [question, options, results] = await Promise.all([
    simulateRead<string>('question'),
    simulateRead<string[]>('options'),
    simulateRead<number[]>('results'),
  ]);
  return { question, options, results: results.map(Number) };
}

export function hasVoted(address: string): Promise<boolean> {
  return simulateRead<boolean>('has_voted', new Address(address).toScVal());
}

// -------------------------------------------------------------- writes -----
export class NotFundedError extends Error {}
export class AlreadyVotedError extends Error {}

/** Build + simulate + assemble a `vote` transaction, returning its XDR to sign. */
export async function prepareVoteXdr(voter: string, option: number): Promise<string> {
  let account: Account;
  try {
    account = await server.getAccount(voter);
  } catch {
    throw new NotFundedError(
      'Account not funded on testnet — use “Fund with Friendbot”, then try again.',
    );
  }

  const tx = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(
      contract.call(
        'vote',
        new Address(voter).toScVal(),
        nativeToScVal(option, { type: 'u32' }),
      ),
    )
    .setTimeout(60)
    .build();

  // Simulation surfaces contract errors (e.g. AlreadyVoted) before signing.
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) {
    if (/AlreadyVoted|Error\(Contract, #4\)/i.test(sim.error)) {
      throw new AlreadyVotedError('This account has already voted.');
    }
    throw new Error(sim.error);
  }
  return rpc.assembleTransaction(tx, sim).build().toXDR();
}

export interface VoteResult {
  hash: string;
  newCount: number | null;
}

/** Submit a signed vote and wait for the ledger result. */
export async function submitSignedVote(signedXdr: string): Promise<VoteResult> {
  const tx = TransactionBuilder.fromXDR(signedXdr, NETWORK_PASSPHRASE);
  const sent = await server.sendTransaction(tx);
  if (sent.status === 'ERROR') {
    throw new Error(`Submission rejected: ${JSON.stringify(sent.errorResult)}`);
  }

  const hash = sent.hash;
  let got = await server.getTransaction(hash);
  const deadline = Date.now() + 30_000;
  while (
    got.status === rpc.Api.GetTransactionStatus.NOT_FOUND &&
    Date.now() < deadline
  ) {
    await new Promise((r) => setTimeout(r, 1500));
    got = await server.getTransaction(hash);
  }

  if (got.status === rpc.Api.GetTransactionStatus.SUCCESS) {
    let newCount: number | null = null;
    try {
      if (got.returnValue) newCount = Number(scValToNative(got.returnValue));
    } catch {
      /* return value is optional for the UI */
    }
    return { hash, newCount };
  }
  throw new Error(`Transaction failed on-chain (${got.status}).`);
}

// -------------------------------------------------------------- events -----
export interface VoteEvent {
  ledger: number;
  voter: string;
  option: number;
  count: number;
  txHash?: string;
}

export async function getLatestLedger(): Promise<number> {
  return (await server.getLatestLedger()).sequence;
}

/** Poll contract events from `startLedger`; returns vote events + the tip ledger. */
export async function fetchVoteEvents(
  startLedger: number,
): Promise<{ events: VoteEvent[]; latestLedger: number }> {
  const res = await server.getEvents({
    startLedger,
    filters: [{ type: 'contract', contractIds: [CONTRACT_ID] }],
    limit: 100,
  });

  const events: VoteEvent[] = [];
  for (const ev of res.events ?? []) {
    try {
      const topics = ev.topic.map((t) => scValToNative(t));
      if (topics[0] !== 'vote') continue;
      const data = scValToNative(ev.value) as unknown;
      const tuple = Array.isArray(data) ? data : [data, 0];
      events.push({
        ledger: ev.ledger,
        voter: String(topics[1]),
        option: Number(tuple[0]),
        count: Number(tuple[1]),
        txHash: (ev as { txHash?: string }).txHash,
      });
    } catch {
      /* skip malformed event */
    }
  }
  return { events, latestLedger: res.latestLedger };
}

// ------------------------------------------------------------- friendbot ---
export async function fundWithFriendbot(address: string): Promise<void> {
  const res = await fetch(
    `https://friendbot.stellar.org/?addr=${encodeURIComponent(address)}`,
  );
  if (!res.ok && res.status !== 400) {
    throw new Error(`Friendbot funding failed (${res.status}).`);
  }
}

export async function isFunded(address: string): Promise<boolean> {
  const res = await fetch(`${HORIZON_URL}/accounts/${address}`);
  return res.ok;
}
