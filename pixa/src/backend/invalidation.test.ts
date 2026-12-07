import { describe, expect, it } from 'vitest';
import { API, type ApiEndpoint, type ApiName } from './api.generated';
import { INVALIDATES, staleAfter } from './invalidation';

describe('staleAfter', () => {
  it('names the queries a listed command changes', () => {
    expect(staleAfter({ name: 'update_shop_profile', local: true })).toEqual([
      'get_shop',
      'get_session',
      'get_pos_context',
      'price_cart',
      'list_sellables',
      'search_sellables',
    ]);
    expect(staleAfter({ name: 'create_role', local: false })).toEqual(['list_roles']);
    expect(staleAfter({ name: 'park_cart', local: true })).toEqual(['list_parked_carts']);
  });

  it('refetches everything after a command it does not list, and after a reset or a persona switch', () => {
    expect(staleAfter({ name: 'create_shop', local: true })).toBe('all');
    expect(staleAfter({ name: '*', local: false })).toBe('all');
  });

  it('lists only commands, each making only queries stale', () => {
    const kind = (name: string) => (API as Readonly<Record<string, ApiEndpoint | undefined>>)[name]?.kind;
    for (const [command, queries] of Object.entries(INVALIDATES) as [ApiName, readonly ApiName[]][]) {
      expect(kind(command), command).toBe('command');
      for (const query of queries) expect(kind(query), `${command} → ${query}`).toBe('query');
    }
  });
});
