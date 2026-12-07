/**
 * rpc() on PGlite: each call is one transaction, run the way PostgREST runs a
 * request (docs/contracts.md 1.1), in ONE protocol round trip
 * (docs/spikes/pglite.md 4.4):
 *
 *   1. set_config('role', …, true), set_config('request.jwt.claims', …, true),
 *      and transaction_read_only for queries;
 *   2. select api.<name>($1::text::jsonb);
 *   3. current_setting('response.status', true);
 *   then Sync.
 *
 * Postgres runs everything before a Sync as one implicit transaction: it
 * commits at Sync, or rolls back at the first error, deferred triggers
 * included. Statement 3 reads the status a function sets when it returns an
 * error that must still commit (a wrong approval PIN counts towards the
 * lockout, contracts 1.6); PostgREST answers those with the same status.
 *
 * Used by the demo's leader worker and by the database tests in Node.
 */
import { errorFromBody, RpcError, toRpcError, type Json, type PostgrestErrorBody } from '../../rpc-error.ts';

export type ApiRole = 'anon' | 'authenticated' | 'service_role';

/**
 * 'query': STABLE or IMMUTABLE. PostgREST runs those read-only whatever the
 * HTTP method, and so does this adapter. 'command': VOLATILE, read-write.
 */
export type FnKind = 'command' | 'query';

export interface FnInfo {
  kind: FnKind;
  /** The API roles allowed to execute it. */
  roles: ApiRole[];
}

/** The allow-list: every api.<name>(p jsonb), read from the database. */
export type Catalog = ReadonlyMap<string, FnInfo>;

export interface Session {
  /**
   * JWT claims as PostgREST sets them (`sub` is the user); null for a
   * visitor without a session.
   */
  claims: Record<string, Json> | null;
  /** Defaults to 'authenticated' with claims, else 'anon'. */
  role?: ApiRole;
}

/** What every api function returns (contracts 1.2). */
export interface Envelope<T = Json> {
  data: T;
  meta: { server_time: string; replayed?: true };
}

export type Rpc = <T = Json>(name: string, params: Json, session: Session) => Promise<Envelope<T>>;

export type QueryFn = (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;

const NAME_RE = /^[a-z][a-z0-9_]{0,62}$/;

export const CATALOG_SQL = `
  select p.proname as name,
         p.provolatile as volatility,
         has_function_privilege('anon', p.oid, 'execute') as anon,
         has_function_privilege('authenticated', p.oid, 'execute') as authenticated,
         has_function_privilege('service_role', p.oid, 'execute') as service_role
    from pg_catalog.pg_proc p
   where p.pronamespace = 'api'::regnamespace
     and pg_catalog.pg_get_function_identity_arguments(p.oid) = 'p jsonb'
     and p.prorettype = 'jsonb'::regtype
   order by p.proname`;

export function catalogFromRows(rows: Record<string, unknown>[]): Catalog {
  const map = new Map<string, FnInfo>();
  for (const row of rows) {
    const roles = (['anon', 'authenticated', 'service_role'] as const).filter((r) => row[r] === true);
    map.set(String(row.name), { kind: row.volatility === 'v' ? 'command' : 'query', roles });
  }
  return map;
}

export async function loadCatalog(query: QueryFn): Promise<Catalog> {
  return catalogFromRows((await query(CATALOG_SQL)).rows);
}

export interface CallPlan {
  kind: FnKind;
  setupSql: string;
  setupParams: string[];
  callSql: string;
  callParams: string[];
  statusSql: string;
}

/** The statements of one call. Shared by every adapter that runs SQL itself. */
export function planCall(catalog: Catalog, name: string, params: Json, session: Session): CallPlan {
  const info = catalog.get(name);
  if (!info || !NAME_RE.test(name)) {
    throw new RpcError('not_found', 'PORT', { entity: 'rpc', name }, false);
  }
  const role: ApiRole = session.role ?? (session.claims ? 'authenticated' : 'anon');
  return {
    kind: info.kind,
    setupSql:
      `select set_config('role', $1, true), set_config('request.jwt.claims', $2, true)` +
      // Reads run read-only, as PostgREST runs a GET.
      (info.kind === 'query' ? `, set_config('transaction_read_only', 'on', true)` : ''),
    setupParams: [role, JSON.stringify(session.claims ?? { role })],
    // $1::text::jsonb: the driver sends a string and the server parses it.
    callSql: `select api.${name}($1::text::jsonb) as r`,
    callParams: [JSON.stringify(params)],
    statusSql: `select current_setting('response.status', true) as status`,
  };
}

function isErrorBody(body: unknown): body is PostgrestErrorBody {
  const b = body as Partial<PostgrestErrorBody> | null;
  return typeof b === 'object' && b !== null && typeof b.code === 'string' && typeof b.message === 'string';
}

/** The function's return value: its result, or the error it committed. */
export function settle<T>(kind: FnKind, resultText: string | null | undefined, status: string | null | undefined): Envelope<T> {
  const body = resultText == null ? null : (JSON.parse(resultText) as unknown);
  if (status && Number(status) >= 400) {
    if (!isErrorBody(body)) {
      throw new RpcError('internal_error', 'PORT', { message: `${kind} answered ${status} without an error body` }, false);
    }
    throw errorFromBody(body);
  }
  if (body == null || typeof body !== 'object') {
    throw new RpcError('internal_error', 'PORT', { message: `${kind} returned no envelope` }, false);
  }
  return body as Envelope<T>;
}

// ---------------------------------------------------------------------------
// The wire protocol: Parse, Bind (text parameters and results), Execute.
// ---------------------------------------------------------------------------
const utf8 = new TextEncoder();

function frontendMessage(type: string, parts: Uint8Array[]): Uint8Array {
  const length = 4 + parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(1 + length);
  out[0] = type.charCodeAt(0);
  new DataView(out.buffer).setInt32(1, length);
  let at = 5;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

const cstring = (s: string) => utf8.encode(`${s}\0`);
const int16 = (n: number) => new Uint8Array([(n >> 8) & 0xff, n & 0xff]);
const int32 = (n: number) => {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setInt32(0, n);
  return b;
};

/** Parse + Bind + Execute on the unnamed statement and portal. */
function statement(sql: string, params: string[]): Uint8Array[] {
  const values = params.flatMap((v) => {
    const bytes = utf8.encode(v);
    return [int32(bytes.length), bytes];
  });
  return [
    frontendMessage('P', [cstring(''), cstring(sql), int16(0)]),
    frontendMessage('B', [cstring(''), cstring(''), int16(0), int16(params.length), ...values, int16(0)]),
    frontendMessage('E', [cstring(''), int32(0)]),
  ];
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** The part of an in-process PGlite this adapter uses. */
export interface PGliteProtocolLike {
  /** The query lock: execProtocol() is not safe to run concurrently. */
  runExclusive<T>(fn: () => Promise<T>): Promise<T>;
  /** The transaction lock, so no call runs inside someone's open transaction(). */
  _runExclusiveTransaction<T>(fn: () => Promise<T>): Promise<T>;
  execProtocol(
    message: Uint8Array,
    options?: { syncToFs?: boolean },
  ): Promise<{ messages: { name: string; fields?: (string | null)[] }[] }>;
  syncToFs(): Promise<void>;
}

export interface PgliteRpcOptions {
  /**
   * Write committed commands to storage before answering (D21: strict
   * durability). On for IndexedDB; the Node tests run in memory.
   */
  flush?: boolean;
}

export function createPgliteRpc(db: PGliteProtocolLike, catalog: Catalog, options: PgliteRpcOptions = {}): Rpc {
  return async function rpc<T = Json>(name: string, params: Json, session: Session): Promise<Envelope<T>> {
    const plan = planCall(catalog, name, params, session);
    const message = concat([
      ...statement(plan.setupSql, plan.setupParams),
      ...statement(plan.callSql, plan.callParams),
      ...statement(plan.statusSql, []),
      frontendMessage('S', []),
    ]);
    return await db._runExclusiveTransaction(() =>
      db.runExclusive(async () => {
        let rows: { fields?: (string | null)[] }[];
        try {
          const result = await db.execProtocol(message, { syncToFs: false });
          rows = result.messages.filter((m) => m.name === 'dataRow');
        } catch (e) {
          throw toRpcError(e);
        }
        // A committed error is committed too: flush it like any command.
        if (plan.kind === 'command' && options.flush) await db.syncToFs();
        return settle<T>(plan.kind, rows[1]?.fields?.[0], rows[2]?.fields?.[0]);
      }),
    );
  };
}
