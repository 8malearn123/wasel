// rpc(): the one port the UI talks to (plan 3.4).
//
// Every call is ONE transaction, the way PostgREST runs a request:
//   BEGIN
//   select set_config('role', <role>, true), set_config('request.jwt.claims', <json>, true), ...
//   select api.<name>($1::jsonb)
//   COMMIT
// Adapters differ only in how they run that transaction:
//   - createPgliteRpc(): PGlite in-process, the whole call as ONE protocol
//     round trip (browser leader worker, and Node tests);
//   - createRpc(pgliteRunner()): PGlite or PGliteWorker via transaction();
//   - createRpc(pgRunner()): node-postgres, for the Postgres 17 parity tests.
// The production adapter will be supabase.schema('api').rpc(name, { p }), and
// PostgREST does the role/claims part itself.

export type Json = null | boolean | number | string | Json[] | { [k: string]: Json }

export type ApiRole = 'anon' | 'authenticated' | 'service_role'

export interface Session {
  /** JWT claims as PostgREST would set them. null = visitor (anon). */
  claims: ({ sub: string; role?: string } & Record<string, Json>) | null
  /** Defaults to claims.role, else 'authenticated' with claims, else 'anon'. */
  role?: ApiRole
}

export interface CallOptions {
  /** Fake time for private.clock_now(), ISO 8601. Tests and the demo only. */
  now?: string
}

/** 'command' = SECURITY DEFINER / volatile; 'query' = INVOKER and stable. */
export type FnKind = 'command' | 'query'

export type QueryFn = (
  sql: string,
  params?: unknown[],
) => Promise<{ rows: Record<string, unknown>[] }>

/** What an adapter provides: run fn inside exactly one transaction. */
export interface TxRunner {
  transaction<T>(fn: (q: QueryFn) => Promise<T>): Promise<T>
  /** After a committed command (PGlite + IndexedDB: flush to storage). */
  afterCommand?(): Promise<void>
}

/** Normalised error. `key` is the stable P0001 message, e.g. 'unit.not_in_stock'. */
export class RpcError extends Error {
  readonly key: string
  readonly code: string
  readonly detail: Json | null
  /** Safe to retry with the same idempotency key. */
  readonly retryable: boolean
  constructor(
    key: string,
    code: string,
    detail: Json | null,
    retryable: boolean,
    cause?: unknown,
  ) {
    super(key, { cause })
    this.name = 'RpcError'
    this.key = key
    this.code = code
    this.detail = detail
    this.retryable = retryable
  }
}

// 40001 serialization_failure, 40P01 deadlock_detected, 55P03 lock_not_available,
// 57014 query_canceled (statement_timeout)
const RETRYABLE_SQLSTATES = new Set(['40001', '40P01', '55P03', '57014'])

export function toRpcError(e: unknown): RpcError {
  if (e instanceof RpcError) return e
  const err = e as { name?: string; code?: string; message?: string; detail?: string }
  // PGliteWorker rejects in-flight calls when the leader tab goes away.
  if (err?.name === 'LeaderChangedError' || /leader changed/i.test(err?.message ?? '')) {
    return new RpcError('rpc.leader_changed', 'LEADER', null, true, e)
  }
  if (typeof err?.code === 'string' && /^[0-9A-Z]{5}$/.test(err.code)) {
    let detail: Json | null = null
    if (err.detail) {
      try {
        detail = JSON.parse(err.detail) as Json
      } catch {
        detail = err.detail
      }
    }
    if (err.code === 'P0001') {
      return new RpcError(err.message ?? 'unknown', err.code, detail, false, e)
    }
    return new RpcError(
      `db.${err.code}`,
      err.code,
      detail ?? (err.message ?? null),
      RETRYABLE_SQLSTATES.has(err.code),
      e,
    )
  }
  return new RpcError('rpc.transport', 'TRANSPORT', (err?.message ?? String(e)) as Json, false, e)
}

const NAME_RE = /^[a-z_][a-z0-9_]{0,62}$/

/** The allow-list, read from the database itself (plan 3.4). */
export async function loadCatalog(q: QueryFn): Promise<Map<string, FnKind>> {
  const r = await q(
    `select p.proname as name, p.prosecdef as definer, p.provolatile as volatility
       from pg_catalog.pg_proc p
      where p.pronamespace = 'api'::regnamespace
        and pg_catalog.pg_get_function_identity_arguments(p.oid) = 'p jsonb'`,
  )
  const map = new Map<string, FnKind>()
  for (const row of r.rows) {
    const query = row.definer === false && row.volatility !== 'v'
    map.set(String(row.name), query ? 'query' : 'command')
  }
  return map
}

export type Rpc = <T = Json>(
  name: string,
  params: Json,
  session: Session,
  options?: CallOptions,
) => Promise<T>

/** The two statements of a call, shared by every adapter. */
function plan(catalog: Map<string, FnKind>, name: string, params: Json, session: Session, options: CallOptions) {
  const kind = catalog.get(name)
  if (!kind || !NAME_RE.test(name)) {
    throw new RpcError('rpc.unknown_function', 'CLIENT', { name }, false)
  }
  const role: ApiRole =
    session.role ?? ((session.claims?.role as ApiRole | undefined) ?? (session.claims ? 'authenticated' : 'anon'))
  return {
    kind,
    // Reads also run read-only, like PostgREST does for GET.
    setupSql:
      `select set_config('role', $1, true), set_config('request.jwt.claims', $2, true),` +
      ` set_config('pixa.clock_now', $3, true)` +
      (kind === 'query' ? `, set_config('transaction_read_only', 'on', true)` : ''),
    setupParams: [role, JSON.stringify(session.claims ?? { role }), options.now ?? ''],
    // $1::text::jsonb: the driver sends a string, the server parses it.
    callSql: `select api.${name}($1::text::jsonb) as r`,
    callParams: [JSON.stringify(params)],
  }
}

export function createRpc(runner: TxRunner, catalog: Map<string, FnKind>): Rpc {
  return async function rpc<T = Json>(
    name: string,
    params: Json,
    session: Session,
    options: CallOptions = {},
  ): Promise<T> {
    const c = plan(catalog, name, params, session, options)
    let result: unknown
    try {
      result = await runner.transaction(async (q) => {
        await q(c.setupSql, c.setupParams)
        const r = await q(c.callSql, c.callParams)
        return r.rows[0]?.r
      })
    } catch (e) {
      throw toRpcError(e)
    }
    if (c.kind === 'command' && runner.afterCommand) await runner.afterCommand()
    return result as T
  }
}

// ---------------------------------------------------------------------------
// PGlite in-process, one round trip per call
// ---------------------------------------------------------------------------

/** Structural subset of an in-process PGlite instance. */
export interface PGliteProtocolLike {
  runExclusive<T>(fn: () => Promise<T>): Promise<T>
  /** Public but undocumented: the mutex transaction() holds from BEGIN to COMMIT. */
  _runExclusiveTransaction<T>(fn: () => Promise<T>): Promise<T>
  execProtocol(
    message: Uint8Array,
    options?: { syncToFs?: boolean },
  ): Promise<{ messages: { name: string; fields?: (string | null)[] }[] }>
  syncToFs(): Promise<void>
}

const utf8 = new TextEncoder()
function frontendMessage(type: string, parts: Uint8Array[]): Uint8Array {
  const length = 4 + parts.reduce((n, p) => n + p.length, 0)
  const out = new Uint8Array(1 + length)
  out[0] = type.charCodeAt(0)
  new DataView(out.buffer).setInt32(1, length)
  let at = 5
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}
const cstring = (s: string) => utf8.encode(`${s}\0`)
const int16 = (n: number) => new Uint8Array([(n >> 8) & 0xff, n & 0xff])
const int32 = (n: number) => {
  const b = new Uint8Array(4)
  new DataView(b.buffer).setInt32(0, n)
  return b
}
/** Parse + Bind (text parameters, text results) + Execute, unnamed statement and portal. */
function statement(sql: string, params: string[]): Uint8Array[] {
  const values = params.flatMap((v) => {
    const bytes = utf8.encode(v)
    return [int32(bytes.length), bytes]
  })
  return [
    frontendMessage('P', [cstring(''), cstring(sql), int16(0)]),
    frontendMessage('B', [cstring(''), cstring(''), int16(0), int16(params.length), ...values, int16(0)]),
    frontendMessage('E', [cstring(''), int32(0)]),
  ]
}

/**
 * rpc() on an in-process PGlite with ONE protocol round trip per call:
 * Parse/Bind/Execute for both statements, then Sync, sent together. Postgres
 * runs everything before a Sync as one implicit transaction (committed at
 * Sync, rolled back on the first error), exactly like BEGIN ... COMMIT, but:
 *   - no BEGIN/COMMIT round trips;
 *   - PGlite does not sync to IndexedDB at all for reads (transaction() syncs
 *     after BEGIN even for a read), and once, after COMMIT, for commands.
 * Calls hold both PGlite mutexes: the query one (execProtocol() is not safe to
 * run concurrently, and nothing may run while a command is being flushed) and
 * the transaction one (or the call would run INSIDE a transaction() someone
 * else has open on the same instance, between two of its queries).
 */
export function createPgliteRpc(
  db: PGliteProtocolLike,
  catalog: Map<string, FnKind>,
  opts: { flush?: boolean } = {},
): Rpc {
  return async function rpc<T = Json>(
    name: string,
    params: Json,
    session: Session,
    options: CallOptions = {},
  ): Promise<T> {
    const c = plan(catalog, name, params, session, options)
    const parts = [
      ...statement(c.setupSql, c.setupParams),
      ...statement(c.callSql, c.callParams),
      frontendMessage('S', []),
    ]
    const message = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
    let at = 0
    for (const p of parts) {
      message.set(p, at)
      at += p.length
    }
    return await db._runExclusiveTransaction(() =>
      db.runExclusive(async () => {
        let rows: { name: string; fields?: (string | null)[] }[]
        try {
          rows = (await db.execProtocol(message, { syncToFs: false })).messages.filter((m) => m.name === 'dataRow')
        } catch (e) {
          throw toRpcError(e)
        }
        if (c.kind === 'command' && opts.flush) await db.syncToFs()
        const text = rows[rows.length - 1]?.fields?.[0]
        return (text == null ? null : JSON.parse(text)) as T
      }),
    )
  }
}

// ---------------------------------------------------------------------------
// Adapters
// ---------------------------------------------------------------------------

/** Structural subset of PGlite / PGliteWorker that we use. */
export interface PGliteLike {
  transaction<T>(
    fn: (tx: {
      query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }>
    }) => Promise<T>,
  ): Promise<T>
  syncToFs(): Promise<void>
}

/**
 * PGlite in-process or PGliteWorker. `flush`: PGlite does not sync the
 * filesystem after COMMIT inside transaction() (only after statements run
 * outside one), so with idb:// a committed command must be flushed
 * explicitly or it is lost if the tab closes before the next query.
 */
export function pgliteRunner(db: PGliteLike, opts: { flush?: boolean } = {}): TxRunner {
  return {
    transaction: (fn) =>
      db.transaction((tx) =>
        fn(async (sql, params) => {
          const r = await tx.query(sql, params)
          return { rows: r.rows as Record<string, unknown>[] }
        }),
      ),
    afterCommand: opts.flush ? () => db.syncToFs() : undefined,
  }
}

/** Structural subset of pg.Pool. */
export interface PgPoolLike {
  connect(): Promise<{
    query: (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>
    release: (err?: Error | boolean) => void
  }>
}

/** node-postgres. Connect the pool as `authenticator`, like PostgREST. */
export function pgRunner(pool: PgPoolLike): TxRunner {
  return {
    async transaction(fn) {
      const client = await pool.connect()
      let broken: Error | undefined
      try {
        await client.query('begin')
        const out = await fn((sql, params) => client.query(sql, params))
        await client.query('commit')
        return out
      } catch (e) {
        // After a failed COMMIT the server has already rolled back; this is a no-op then.
        await client.query('rollback').catch((re: Error) => (broken = re))
        throw e
      } finally {
        client.release(broken)
      }
    },
  }
}
