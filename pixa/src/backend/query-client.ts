import { QueryClient } from '@tanstack/react-query';
import { PixaError } from './pixa-error';

/** How many times a failed query is asked again, at most. */
export const QUERY_RETRIES = 2;

/**
 * Whether a failed query is asked again (TanStack Query's `retry`), after
 * `failures` failures so far:
 *
 * - what the database refused is its answer, shown at once: never again
 *   (permission_denied, not_found, feature_not_entitled…), unless the error
 *   says it may be sent again (`retryable`: retry_conflict, which the port
 *   has already resent);
 * - a transport failure (network_unavailable), or a throw from outside the
 *   port: at most twice.
 *
 * A query the adapter no longer acts for is not asked again either: the port
 * refuses it (acting_as_another), and useRpcQuery cancels it first.
 */
export function retryQuery(failures: number, error: unknown): boolean {
  if (failures >= QUERY_RETRIES) return false;
  if (!(error instanceof PixaError)) return true;
  return error.retryable || error.key === 'network_unavailable';
}

/**
 * The app's QueryClient (src/app/providers.tsx): its queries ask again only
 * as retryQuery says. Its commands never ask again by themselves (TanStack
 * Query's default): the port resends retry_conflict with the same
 * idempotency key (contracts 1.3), and anything else is the member's to
 * send again.
 */
export function createQueryClient(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retry: retryQuery } } });
}
