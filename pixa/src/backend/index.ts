/**
 * The backend port (plan 3.4): rpc() on the database's api endpoints, its
 * errors in the app's language, the TanStack Query hooks, and the database's
 * clock. Import from '@/backend'. The adapters load on their own:
 * adapters/pglite (the demo, lazily: it starts a worker) and
 * adapters/supabase. How to use it: ./README.md.
 */
export {
  API,
  READ_ONLY_COMMANDS,
  WIND_DOWN_COMMANDS,
  type ApiEndpoint,
  type ApiKind,
  type ApiName,
  type ApiScope,
} from './api.generated';
export { clockFrom, DEVICE_CLOCK, type Clock, type ClockData } from './clock';
export {
  rpcKey,
  useActor,
  useClock,
  useClockQuery,
  useErrorText,
  useNow,
  usePort,
  useRpcMutation,
  useRpcQuery,
  useShopScope,
  type RpcMutationOptions,
  type RpcQueryOptions,
} from './context';
export { newIdempotencyKey } from './idempotency';
export { INVALIDATES, staleAfter } from './invalidation';
export { isPixaError, PixaError } from './pixa-error';
export {
  actingAs,
  createPort,
  isApiName,
  withShopScope,
  type Adapter,
  type Change,
  type Envelope,
  type FileStore,
  type NetworkMode,
  type Port,
  type PortOptions,
  type RpcOptions,
  type RpcParams,
  type ShopScope,
} from './port';
export { ActorProvider, BackendProvider, ClockProvider, ShopScopeProvider } from './provider';
export { createQueryClient, QUERY_RETRIES, retryQuery } from './query-client';
export type { Json } from './rpc-error';
