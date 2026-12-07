# supabase adapter

The port's adapter for the product, once v2 has a server (plan phase 5):
each call is `supabase.schema('api').rpc(name, { p })`, which PostgREST runs
as one transaction with the user's JWT. It calls the same SQL functions as
the PGlite adapter, so the screens do not change.

- It takes any client with that one method (`SupabaseRpcClient`), so
  `@supabase/supabase-js` is added only when it is wired, with v2's own
  self-hosted project, never v1's.
- PostgREST's error body becomes the port's error (contracts 1.3), the same
  way for a raised error and for one a function committed with
  `response.status` (a wrong approval PIN, D26). A request that never reached
  the server is `network_unavailable`.

Nothing uses it yet; `adapter.test.ts` checks the call and the errors.
