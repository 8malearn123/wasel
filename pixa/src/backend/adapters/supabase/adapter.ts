/**
 * The port's adapter for Supabase (plan phase 5): each call is
 * `supabase.schema('api').rpc(name, { p })`, which PostgREST runs as one
 * transaction with the user's JWT, the way the PGlite adapter runs it in the
 * demo (contracts 1.1). Written now so the port has both of its adapters
 * from the start; nothing uses it until v2 has a server.
 *
 * It takes any client with that one method, so v2 adds @supabase/supabase-js
 * only when it is wired, in phase 5, with v2's own self-hosted project:
 * never v1's live one.
 */
import type { Adapter, Envelope } from '../../port';
import { errorFromBody, RpcError, type Json } from '../../rpc-error';

/** What PostgREST answers with when a call fails, as supabase-js passes it on. */
export interface SupabaseError {
  code?: string;
  message: string;
  details?: string | null;
  hint?: string | null;
}

/** The part of a SupabaseClient this adapter uses. */
export interface SupabaseRpcClient {
  schema(schema: 'api'): {
    rpc(fn: string, args: { p: Json }): PromiseLike<{ data: unknown; error: SupabaseError | null; status?: number }>;
  };
}

/** An error from the call, in the port's shape (contracts 1.3). */
export function supabaseError(error: SupabaseError, status: number | undefined): RpcError {
  // supabase-js reports a failed fetch as an error with no code and status 0.
  if (!error.code && (status === undefined || status === 0)) {
    return new RpcError('network_unavailable', 'PORT', { message: error.message }, false);
  }
  if (!error.code) {
    return new RpcError('internal_error', 'PORT', { message: error.message, status: status ?? null }, false);
  }
  // A raised error, or one a function committed with response.status (a
  // wrong approval PIN, D26): the same { code, message, details, hint } body.
  return errorFromBody({ code: error.code, message: error.message, details: error.details ?? null, hint: error.hint ?? null });
}

export function createSupabaseAdapter(client: SupabaseRpcClient): Adapter {
  return {
    async call(name, params) {
      let result: Awaited<ReturnType<ReturnType<SupabaseRpcClient['schema']>['rpc']>>;
      try {
        result = await client.schema('api').rpc(name, { p: params });
      } catch (e) {
        throw new RpcError('network_unavailable', 'PORT', { message: e instanceof Error ? e.message : String(e) }, false, {
          cause: e,
        });
      }
      if (result.error) throw supabaseError(result.error, result.status);
      return result.data as Envelope;
    },
  };
}
