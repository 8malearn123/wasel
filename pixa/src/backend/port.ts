/**
 * The one seam between the screens and the data. Every read and write is a
 * named RPC. An adapter decides where it runs: Postgres in the browser
 * (adapters/pglite) for the demo, Supabase (adapters/supabase) later. Both
 * run the same SQL functions, so the screens do not change.
 *
 * A stub for now: phase 3 types `name` and `params` from docs/contracts.md.
 */
export type RpcParams = Readonly<Record<string, unknown>>;

export type Rpc = (name: string, params: RpcParams) => Promise<unknown>;
