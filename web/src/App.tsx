import { useCallback, useEffect, useRef, useState } from 'react';
import './App.css';
import {
  getPoll,
  hasVoted,
  isFunded,
  fundWithFriendbot,
  prepareVoteXdr,
  submitSignedVote,
  fetchVoteEvents,
  getLatestLedger,
  NotFundedError,
  AlreadyVotedError,
  type PollSnapshot,
  type VoteEvent,
} from './lib/contract';
import {
  openWalletModal,
  signXdr,
  mapWalletError,
  WalletClosed,
  type ConnectedWallet,
} from './lib/wallet';
import {
  CONTRACT_ID,
  explorerContract,
  explorerTx,
  explorerAccount,
} from './lib/constants';

type TxState = 'idle' | 'pending' | 'success' | 'error';
interface Tx {
  state: TxState;
  message?: string;
  hash?: string;
}

const short = (a: string, n = 4) =>
  a.length <= n * 2 + 1 ? a : `${a.slice(0, n)}…${a.slice(-n)}`;

export default function App() {
  const [poll, setPoll] = useState<PollSnapshot | null>(null);
  const [pollError, setPollError] = useState<string | null>(null);

  const [wallet, setWallet] = useState<ConnectedWallet | null>(null);
  const [funded, setFunded] = useState<boolean | null>(null);
  const [voted, setVoted] = useState(false);
  const [funding, setFunding] = useState(false);

  const [tx, setTx] = useState<Tx>({ state: 'idle' });
  const [busyOption, setBusyOption] = useState<number | null>(null);

  const [events, setEvents] = useState<VoteEvent[]>([]);
  const cursor = useRef<number>(0);
  const seen = useRef<Set<string>>(new Set());

  const refreshResults = useCallback(async () => {
    try {
      setPoll(await getPoll());
      setPollError(null);
    } catch (e) {
      setPollError(e instanceof Error ? e.message : 'Failed to load poll.');
    }
  }, []);

  const pollEvents = useCallback(async () => {
    try {
      // Soroban RPC scans ~forward from startLedger with a bounded range, so
      // stay within a recent window to reliably catch the latest vote events.
      const start = cursor.current || (await getLatestLedger()) - 8_000;
      const { events: fresh, latestLedger } = await fetchVoteEvents(Math.max(1, start));
      cursor.current = latestLedger;
      // Dedup OUTSIDE the state updater: mutating `seen` inside setEvents breaks
      // under React StrictMode, which double-invokes the (expected-pure) updater.
      const toAdd: VoteEvent[] = [];
      for (const ev of fresh) {
        const key = `${ev.ledger}:${ev.voter}:${ev.count}`;
        if (seen.current.has(key)) continue;
        seen.current.add(key);
        toAdd.push(ev);
      }
      if (toAdd.length) {
        setEvents((prev) => [...toAdd.reverse(), ...prev].slice(0, 12));
      }
    } catch {
      /* transient RPC hiccup — the next tick retries */
    }
  }, []);

  // Initial load + live polling loop.
  useEffect(() => {
    refreshResults();
    pollEvents();
    const id = setInterval(() => {
      refreshResults();
      pollEvents();
    }, 5000);
    return () => clearInterval(id);
  }, [refreshResults, pollEvents]);

  const onConnect = async () => {
    try {
      const w = await openWalletModal();
      setWallet(w);
      setTx({ state: 'idle' });
      const [f, v] = await Promise.all([isFunded(w.address), hasVoted(w.address)]);
      setFunded(f);
      setVoted(v);
    } catch (e) {
      if (e instanceof WalletClosed) return; // user dismissed the picker
      setTx({ state: 'error', message: e instanceof Error ? e.message : 'Could not connect.' });
    }
  };

  const onDisconnect = () => {
    setWallet(null);
    setFunded(null);
    setVoted(false);
    setTx({ state: 'idle' });
  };

  const onFund = async () => {
    if (!wallet) return;
    setFunding(true);
    try {
      await fundWithFriendbot(wallet.address);
      setFunded(await isFunded(wallet.address));
    } catch (e) {
      setTx({ state: 'error', message: e instanceof Error ? e.message : 'Funding failed.' });
    } finally {
      setFunding(false);
    }
  };

  const describeVoteError = (e: unknown): string => {
    if (e instanceof NotFundedError || e instanceof AlreadyVotedError) return e.message;
    return mapWalletError(e);
  };

  const onVote = async (option: number) => {
    if (!wallet || voted || busyOption !== null) return;
    setBusyOption(option);
    setTx({ state: 'pending', message: 'Preparing transaction…' });
    try {
      const xdr = await prepareVoteXdr(wallet.address, option);
      setTx({ state: 'pending', message: 'Waiting for wallet signature…' });
      const signed = await signXdr(xdr, wallet.address);
      setTx({ state: 'pending', message: 'Submitting to the testnet…' });
      const { hash } = await submitSignedVote(signed);
      setTx({ state: 'success', message: 'Vote confirmed on-chain.', hash });
      setVoted(true);
      await refreshResults();
      await pollEvents();
    } catch (e) {
      setTx({ state: 'error', message: describeVoteError(e) });
    } finally {
      setBusyOption(null);
    }
  };

  const total = poll ? poll.results.reduce((a, b) => a + b, 0) : 0;

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">▚</span>
          <div>
            <h1>LivePoll</h1>
            <p className="tagline">On-chain voting on Stellar — live results</p>
          </div>
        </div>
        <span className="net-badge">TESTNET</span>
      </header>

      <main className="stack">
        {/* Poll */}
        <section className="card card--gold">
          <div className="eyebrow">
            <span className="idx">01</span> Ballot · Soroban contract
          </div>
          {pollError && !poll && <p className="error-text">{pollError}</p>}
          {!poll && !pollError && <p className="muted">Loading poll…</p>}
          {poll && (
            <>
              <h2 className="question">{poll.question}</h2>
              <p className="subtle">
                {total} vote{total === 1 ? '' : 's'} · one account, one vote
              </p>
              <ul className="options">
                {poll.options.map((label, i) => {
                  const count = poll.results[i] ?? 0;
                  const pct = total ? Math.round((count / total) * 100) : 0;
                  const canVote = !!wallet && !voted && busyOption === null && funded !== false;
                  return (
                    <li key={i} className="option">
                      <button
                        className="option-btn"
                        onClick={() => onVote(i)}
                        disabled={!canVote}
                        title={!wallet ? 'Connect a wallet to vote' : undefined}
                      >
                        <span className="option-fill" style={{ width: `${pct}%` }} aria-hidden="true" />
                        <span className="option-label">
                          {busyOption === i ? '…' : label}
                        </span>
                        <span className="option-count">
                          {count} · {pct}%
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              {wallet && voted && <p className="voted-note">✓ You’ve voted from this account.</p>}
            </>
          )}
        </section>

        {/* Wallet + tx status */}
        <section className="card card--blue wallet-card">
          <div className="eyebrow">
            <span className="idx">02</span> Wallet
          </div>
          {!wallet ? (
            <div className="row between wrap">
              <p className="muted small" style={{ maxWidth: '58%' }}>
                Connect any Stellar wallet (Freighter, xBull, Albedo, Lobstr…) on Testnet to vote.
              </p>
              <button className="btn primary" onClick={onConnect}>
                Connect wallet
              </button>
            </div>
          ) : (
            <>
              <div className="row between wrap">
                <div>
                  <span className="label">Connected · {wallet.walletName}</span>
                  <a className="mono addr" href={explorerAccount(wallet.address)} target="_blank" rel="noreferrer">
                    {short(wallet.address, 6)}
                  </a>
                </div>
                <div className="row gap">
                  {funded === false && (
                    <button className="btn primary sm" onClick={onFund} disabled={funding}>
                      {funding ? 'Funding…' : 'Fund with Friendbot'}
                    </button>
                  )}
                  <button className="btn ghost sm" onClick={onDisconnect}>
                    Disconnect
                  </button>
                </div>
              </div>
              {funded === false && (
                <p className="error-text small">
                  This account isn’t funded on testnet yet — fund it to cover the transaction fee.
                </p>
              )}
            </>
          )}

          {tx.state !== 'idle' && (
            <div className={`tx-result ${tx.state}`}>
              <span className="tx-dot" aria-hidden="true" />
              <div>
                <strong>
                  {tx.state === 'pending' && 'Processing'}
                  {tx.state === 'success' && 'Success'}
                  {tx.state === 'error' && 'Error'}
                </strong>
                <p>{tx.message}</p>
                {tx.hash && (
                  <a className="mono" href={explorerTx(tx.hash)} target="_blank" rel="noreferrer">
                    {short(tx.hash, 8)} ↗
                  </a>
                )}
              </div>
            </div>
          )}
        </section>

        {/* Live event feed */}
        <section className="card card--green">
          <div className="row between">
            <div className="eyebrow" style={{ marginBottom: 0 }}>
              <span className="idx">03</span> Live activity
            </div>
            <span className="live-dot" title="Streaming contract events">● live</span>
          </div>
          {events.length === 0 ? (
            <p className="muted small">Waiting for on-chain vote events…</p>
          ) : (
            <ul className="feed">
              {events.map((ev, i) => (
                <li key={`${ev.ledger}-${ev.voter}-${i}`} className="feed-item">
                  <span className="mono">{short(ev.voter)}</span> voted{' '}
                  <strong>{poll?.options[ev.option] ?? `#${ev.option}`}</strong>
                  <span className="feed-meta">
                    tally {ev.count} · ledger {ev.ledger}
                    {ev.txHash && (
                      <>
                        {' · '}
                        <a href={explorerTx(ev.txHash)} target="_blank" rel="noreferrer">
                          tx ↗
                        </a>
                      </>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>

      <footer className="foot">
        <a className="mono" href={explorerContract(CONTRACT_ID)} target="_blank" rel="noreferrer">
          {short(CONTRACT_ID, 6)} ↗
        </a>
        <span>Stellar Yellow Belt · Rise In</span>
      </footer>
    </div>
  );
}
