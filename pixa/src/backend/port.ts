/**
 * The one seam between the screens and the data (plan 3.4, contracts 1.1).
 * Every read and write is `rpc(name, params)` on an api endpoint; an adapter
 * decides where it runs: Postgres in this browser for the demo
 * (adapters/pglite), Supabase for the product (adapters/supabase). Both run
 * the same SQL functions, so the screens never change.
 *
 * The port adds what every adapter needs:
 * - the allow-list: only the database's api endpoints (api.generated.ts),
 *   and the demo's tools only through the demo's adapter;
 * - an idempotency key on every command that has none (contracts 1.4);
 * - retry_conflict sent again, up to 3 times, with the same key (1.3);
 * - every error as a PixaError, in the app's language;
 * - one stream of committed commands, from this tab and the others, that
 *   the hooks invalidate their queries from (invalidation.ts).
 *
 * The envelope's shop_id and branch_id (1.2) come from the screens' scope:
 * withShopScope() adds them to every member endpoint, and the hooks do it
 * for every call (context.ts).
 *
 * Who a call runs as is the adapter's to say: the demo's persona, or the
 * server's signed-in user. A call can ask to be sent only while the adapter
 * acts as a given actor (`as`), so an answer is always the one its asker
 * keeps it for (context.ts, «The actor»).
 */
import { API, type ApiEndpoint, type ApiKind, type ApiName, type ApiScope } from './api.generated';
import { newIdempotencyKey } from './idempotency';
import { PixaError } from './pixa-error';
import { RpcError, toRpcError, type Json } from './rpc-error';

export type { ApiEndpoint, ApiKind, ApiName, ApiScope };

/** An endpoint's input: the contract's `in`, plus the envelope fields (1.2). Undefined fields are left out. */
export type RpcParams = Readonly<Record<string, Json | undefined>>;

/** What every endpoint answers (contracts 1.2). */
export interface Envelope<T = Json> {
  data: T;
  meta: { server_time: string; replayed?: true };
}

/** A command committed in this tab or another; '*' when everything changed (the demo started over, another persona). */
export interface Change {
  name: ApiName | '*';
  /** True for this tab's own command. */
  local: boolean;
}

/**
 * When the hooks may send calls (TanStack Query's `networkMode`): 'online'
 * waits while the device says it is offline, and sends once it is back;
 * 'always' sends regardless, for an adapter that needs no network.
 */
export type NetworkMode = 'online' | 'always';

/**
 * Where the files a command names by their storage path are kept: a shop's
 * logo, photos (contracts `create_attachment`). The demo's are in this
 * browser (IndexedDB, adapters/pglite/files.ts); the server's will be in
 * Storage (phase 5). The path is the record's: `<shop_id>/…`.
 */
export interface FileStore {
  /** Keeps `file` at `path`, before the command that records it is sent. */
  put(path: string, file: Blob): Promise<void>;
  /** The file at `path`, or null when it is not kept here. */
  get(path: string): Promise<Blob | null>;
}

/** Where calls run. Rejects with an RpcError (rpc-error.ts), whatever went wrong. */
export interface Adapter {
  call(name: string, params: Json): Promise<Envelope>;
  /** Commands other tabs committed (the demo's leader tells every tab). */
  subscribe?(listener: (change: Change) => void): () => void;
  /** Serves the demo's tools (API entries with `demo`): only the demo's adapter. */
  readonly demo?: boolean;
  /**
   * Whether its calls need the network: 'online' by default, as the server's
   * do. The demo's run in this browser, so an iPad on a weak Wi-Fi keeps
   * selling: 'always'.
   */
  readonly networkMode?: NetworkMode;
  /** Where the files its commands name are kept; none for an adapter that keeps none (the fixtures). */
  readonly files?: FileStore;
  /**
   * Who every call runs as from now on: a new value whenever the answers so
   * far may not be this one's. The demo's is its persona and its run, which
   * grows each time the demo starts over. The server's adapter has none: its
   * user changes only by signing in or out, and signing out clears the whole
   * cache (phase 5).
   */
  actor?(): string;
}

export interface RpcOptions {
  /**
   * Sends the call only while the adapter acts as this actor
   * (`Adapter.actor`), checked before each try. Otherwise it is not sent,
   * and rejects with `internal_error` (`details.reason:
   * 'acting_as_another'`). Null: as whoever the adapter acts as then.
   */
  as?: string | null;
}

export interface Port {
  /** Runs api.<name>(p). Resolves with the envelope; rejects with a PixaError. */
  rpc<T = Json>(name: ApiName, params?: RpcParams, options?: RpcOptions): Promise<Envelope<T>>;
  /** 'command', 'query' or 'audited' (api.generated.ts). */
  kind(name: ApiName): ApiKind;
  /** Every committed command, local or from another tab. */
  onChange(listener: (change: Change) => void): () => void;
  /** Who every call runs as now (`Adapter.actor`); null for an adapter without one. */
  actor(): string | null;
  /** The adapter's `networkMode`, which the hooks give every query and command. */
  readonly networkMode: NetworkMode;
  /** The adapter's files, or null where it keeps none. */
  readonly files: FileStore | null;
}

export interface PortOptions {
  /** How many times retry_conflict is sent again. Contracts 1.3: 3. */
  retries?: number;
  /** Waits between those tries; tests pass one that does not wait. */
  sleep?: (ms: number) => Promise<void>;
}

/** Where the member is working: the envelope of every member endpoint (contracts 1.2). */
export interface ShopScope {
  shopId: string;
  /** The active branch; null before one is chosen. */
  branchId: string | null;
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function isApiName(name: string): name is ApiName {
  return Object.hasOwn(API, name);
}

/**
 * The params of a member endpoint ('shop' in API) with the scope's shop_id
 * and branch_id; fields the caller set win. Endpoints of the caller's own
 * ('user': create_shop, get_session, get_clock, the demo's tools) refuse
 * those fields, so they get nothing.
 */
export function withShopScope(name: ApiName, params: RpcParams, scope: ShopScope | null): RpcParams {
  if (scope === null || (API[name] as ApiEndpoint).scope !== 'shop') return params;
  const envelope: Record<string, Json> = { shop_id: scope.shopId };
  if (scope.branchId !== null) envelope.branch_id = scope.branchId;
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) envelope[key] = value;
  }
  return envelope;
}

/**
 * The port, its calls sent only while the adapter acts as `actor`, unless a
 * call says otherwise (`as`, null for whoever it acts as). <ActorProvider>
 * hands it to the screens below it. Null: the port as it is.
 */
export function actingAs(port: Port, actor: string | null): Port {
  if (actor === null) return port;
  return {
    ...port,
    rpc: <T = Json>(name: ApiName, params?: RpcParams, options: RpcOptions = {}) =>
      port.rpc<T>(name, params, { ...options, as: options.as === undefined ? actor : options.as }),
  };
}

export function createPort(adapter: Adapter, options: PortOptions = {}): Port {
  const retries = options.retries ?? 3;
  const sleep = options.sleep ?? wait;
  const listeners = new Set<(change: Change) => void>();
  const emit = (change: Change) => {
    for (const listener of listeners) listener(change);
  };
  adapter.subscribe?.((change) => emit({ ...change, local: false }));
  const actor = () => adapter.actor?.() ?? null;

  async function rpc<T = Json>(name: ApiName, params: RpcParams = {}, options: RpcOptions = {}): Promise<Envelope<T>> {
    const endpoint: ApiEndpoint | undefined = isApiName(name) ? API[name] : undefined;
    if (endpoint === undefined || (endpoint.demo === true && adapter.demo !== true)) {
      throw new PixaError(new RpcError('internal_error', 'PORT', { endpoint: String(name), reason: 'not_in_api' }, false));
    }
    const input = JSON.parse(JSON.stringify(params)) as Record<string, Json>;
    if (endpoint.kind === 'command' && input.idempotency_key === undefined) input.idempotency_key = newIdempotencyKey();
    const as = options.as ?? null;

    for (let attempt = 0; ; attempt++) {
      try {
        // Right before each send, a retry's too: the adapter runs a call as whom it acts as when it is sent.
        const now = actor();
        if (as !== null && now !== null && now !== as) {
          throw new RpcError('internal_error', 'PORT', { endpoint: name, reason: 'acting_as_another' }, false);
        }
        const envelope = (await adapter.call(name, input)) as Envelope<T>;
        if (endpoint.kind === 'command') emit({ name, local: true });
        return envelope;
      } catch (e) {
        const error = toRpcError(e);
        if (error.key === 'retry_conflict' && attempt < retries) {
          await sleep(50 * 2 ** attempt);
          continue;
        }
        throw new PixaError(error, { cause: e });
      }
    }
  }

  return {
    rpc,
    kind: (name) => (API[name] as ApiEndpoint).kind,
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    actor,
    networkMode: adapter.networkMode ?? 'online',
    files: adapter.files ?? null,
  };
}
