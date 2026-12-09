import { useCallback } from 'react';
import { useActor, usePort, useShopScope, withShopScope, type ApiName, type Json, type RpcParams } from '@/backend';

/**
 * Selling's inputs are plain JSON objects built here (no undefined values,
 * no class instances); this tells TypeScript so, in one place.
 */
export function asParams(value: object): RpcParams {
  return value as RpcParams;
}

export function asJson(value: unknown): Json {
  return value as Json;
}

/**
 * A query asked once, when the cashier acts (a scanned IMEI, a device's
 * reason for not being here), rather than kept on screen: in the member's
 * shop and branch, as the hooks send it.
 */
export function useRpcCall() {
  const port = usePort();
  const actor = useActor();
  const scope = useShopScope();
  return useCallback(
    async <T>(name: ApiName, params: object): Promise<T> =>
      (await port.rpc<T>(name, withShopScope(name, asParams(params), scope), { as: actor })).data,
    [port, actor, scope],
  );
}
