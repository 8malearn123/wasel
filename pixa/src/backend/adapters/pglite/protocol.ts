/**
 * The messages of the demo's database (docs/spikes/pglite.md 4.3).
 *
 * Every tab starts the same worker (leader.worker.ts). The workers ask for
 * one Web Lock; the one that holds it opens PGlite and leads. Tabs talk to
 * the leader over one BroadcastChannel, both named after the database, so
 * tabs of two builds with the same SQL share a leader and other SQL never
 * does:
 *
 *   lock     pixa-db:<name>:leader
 *   channel  pixa-db:<name>
 *
 * A leader answers each request once (it keeps the last 500 answers by id),
 * and tabs send again whatever is unanswered when a new leader announces
 * itself. Commands carry idempotency keys, so one that committed under the
 * old leader replays its answer under the new one.
 */
import type { Json } from '../../rpc-error.ts';
import type { Envelope, Session } from './rpc.ts';

export const lockName = (name: string) => `pixa-db:${name}:leader`;
export const channelName = (name: string) => `pixa-db:${name}`;

/** An RpcError on the wire. */
export interface WireError {
  key: string;
  code: string;
  details: Json;
  retryable: boolean;
}

/** How the leader opened the database. */
export interface OpenInfo {
  /** 'snapshot': the first visit (or a reset) loaded the build's snapshot; 'browser': IndexedDB had it. */
  from: 'snapshot' | 'browser';
  /** Milliseconds from the leader's start to each step. */
  timings: Record<string, number>;
  /** The leader that answered: a new id each time a worker leads. */
  leader: string;
}

/** Tab → leader, on the channel. */
export type Request =
  | { t: 'call'; id: string; name: string; params: Json; session: Session }
  /** Answered with OpenInfo once the database is open (or its failure). */
  | { t: 'status'; id: string }
  /** Start the demo over from the snapshot, for every tab. */
  | { t: 'reset'; id: string };

/** Leader → tabs, on the channel. Every tab sees every message. */
export type Broadcast =
  | { t: 'ret'; id: string; ok: true; value: Envelope | OpenInfo | null }
  | { t: 'ret'; id: string; ok: false; error: WireError }
  /** A new leader: send again what it has not answered. */
  | { t: 'leader'; leader: string }
  /** The request `id` committed a command; '*' after a reset. Other tabs refetch. */
  | { t: 'changed'; id: string; name: string };

/** Tab → its own worker. */
export type ToWorker = { t: 'init'; name: string } | { t: 'visibility'; hidden: boolean };

/** A worker → its own tab. */
export type FromWorker = { t: 'leading'; leader: string } | { t: 'following' };
