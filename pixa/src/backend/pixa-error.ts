import { errorText, type ErrorText, type Language } from '@/i18n';
import { RpcError, toRpcError, type Json } from './rpc-error';

/**
 * The error every call of the port rejects with (contracts 1.3): a key of the
 * error catalog (2.4) and its details, whatever the adapter. Its words come
 * from the catalog in the app's language:
 *
 * - `message` and `hint` are in the language of the moment it was made, for
 *   logs and plain `catch` blocks;
 * - `describe(language)` writes them in any language. Screens use
 *   `useErrorText(error)`, which follows a language switch.
 */
export class PixaError extends Error {
  /** The catalog key: 'version_conflict', 'retry_conflict', 'demo_unavailable'… */
  readonly key: string;
  /** The SQLSTATE, or 'PORT' for an error the port made itself. */
  readonly code: string;
  /** What the database said about it, as JSON: `{ field, rule }`, `{ entity, id }`… */
  readonly details: Json;
  /** The port retried it already (retry_conflict) or the user may send it again safely. */
  readonly retryable: boolean;
  /** How to fix it, in the language of the moment it was made; null when the catalog has no hint. */
  readonly hint: string | null;

  constructor(error: Pick<RpcError, 'key' | 'code' | 'details' | 'retryable'>, options?: { cause?: unknown }) {
    const text = errorText(error.key, error.details);
    super(text.message, options);
    this.name = 'PixaError';
    this.key = error.key;
    this.code = error.code;
    this.details = error.details;
    this.retryable = error.retryable;
    this.hint = text.hint;
  }

  /** The message and hint in a language (the current one by default). */
  describe(language?: Language): ErrorText {
    return errorText(this.key, this.details, language);
  }

  /** Anything thrown, as a PixaError: an RpcError keeps its key; anything else is internal_error. */
  static from(error: unknown): PixaError {
    if (error instanceof PixaError) return error;
    return new PixaError(toRpcError(error), { cause: error });
  }
}

export function isPixaError(error: unknown, key?: string): error is PixaError {
  return error instanceof PixaError && (key === undefined || error.key === key);
}

export { RpcError };
