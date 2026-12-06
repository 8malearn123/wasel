/**
 * Errors from an RPC, in one shape whatever the adapter (docs/contracts.md
 * 1.3). `key` is a key of the error catalog (contracts 2.4): the P0001
 * message the database raised, or the key the port assigns to other SQLSTATEs
 * and to transport failures. The port turns it into a PixaError with the
 * catalog's message and hint in the current language (src/i18n).
 */
export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

export class RpcError extends Error {
  /** Catalog key, e.g. 'imei_duplicate' or 'retry_conflict'. */
  readonly key: string;
  /** SQLSTATE, or 'PORT' for errors made by the port itself. */
  readonly code: string;
  /** The error's `details`: a JSON object for database errors. */
  readonly details: Json;
  /** The port sends it again by itself, with the same idempotency key. */
  readonly retryable: boolean;

  constructor(key: string, code: string, details: Json, retryable: boolean, options?: { cause?: unknown }) {
    super(key, options);
    this.name = 'RpcError';
    this.key = key;
    this.code = code;
    this.details = details;
    this.retryable = retryable;
  }
}

/** The body PostgREST returns for an error, and api functions for a committed one. */
export interface PostgrestErrorBody {
  code: string;
  message: string;
  details: string | null;
  hint: string | null;
}

function parseDetails(details: string | null | undefined): Json {
  if (details == null || details === '') return {};
  try {
    return JSON.parse(details) as Json;
  } catch {
    return { text: details };
  }
}

/**
 * Contracts 1.3: what the port does with each SQLSTATE. P0001 carries its own
 * key. PXA01 is approval_invalid, which commands normally catch (1.6).
 */
export function keyForSqlState(code: string, message: string): { key: string; retryable: boolean } {
  if (code === 'P0001' || code.startsWith('PX')) return { key: message, retryable: false };
  switch (code) {
    case '40001': // serialization_failure
    case '40P01': // deadlock_detected
      return { key: 'retry_conflict', retryable: true };
    case '42501': // insufficient_privilege
      return { key: 'permission_denied', retryable: false };
    case '57014': // query_canceled (statement_timeout): the user may send it again
      return { key: 'timeout', retryable: false };
    default:
      // 23505, 23514, 23503 and the rest: a constraint the command did not
      // translate is a bug, shown as internal_error.
      return { key: 'internal_error', retryable: false };
  }
}

/** An error body (raised, or committed by the function) as an RpcError. */
export function errorFromBody(body: PostgrestErrorBody, cause?: unknown): RpcError {
  const { key, retryable } = keyForSqlState(body.code, body.message);
  const details = body.code === 'P0001' || body.code.startsWith('PX') ? parseDetails(body.details) : { message: body.message };
  return new RpcError(key, body.code, details, retryable, { cause });
}

/** Any thrown value (a driver error, a PGlite error, anything else) as an RpcError. */
export function toRpcError(e: unknown): RpcError {
  if (e instanceof RpcError) return e;
  const err = e as { code?: unknown; message?: unknown; detail?: unknown } | null;
  if (err && typeof err.code === 'string' && /^[0-9A-Z]{5}$/.test(err.code)) {
    return errorFromBody(
      {
        code: err.code,
        message: typeof err.message === 'string' ? err.message : '',
        details: typeof err.detail === 'string' ? err.detail : null,
        hint: null,
      },
      e,
    );
  }
  const message = err && typeof err.message === 'string' ? err.message : String(e);
  return new RpcError('internal_error', 'PORT', { message }, false, { cause: e });
}
