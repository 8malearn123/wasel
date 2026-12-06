# Technical architecture for a multi-tenant retail POS/ERP SaaS on Supabase (state as of December 2026)

Scope note for the report writer: research was done on 2026-12-06. Primary sources (Supabase docs and changelog, PostgreSQL and PostgREST docs, the ZATCA E-invoicing Detailed Technical Guideline PDF, and vendor docs) are preferred. Version-specific details are flagged inline. Inferences are kept apart from cited facts. "PIXA" is the product being rebuilt. Its chosen rules: browser read-only through RLS; every multi-table write goes through one idempotent server command; prices, VAT and invoice numbers computed on the server; online-only POS first, but retry-safe commands so offline can come later.

## 1. Tenant isolation on Supabase: shared schema + tenant_id + RLS, performance patterns, pgTAP testing, footguns

### Takeaway
The Supabase-native model is a shared schema with a `tenant_id` column and RLS. The 2026 official guidance is to:
- index each policy column in the leading position;
- wrap `auth.*` and helper calls in `(select …)` so they run once per statement;
- name roles with `TO`;
- replace join policies with "fetch the caller's allowed ids into a set", using SECURITY DEFINER helpers kept in a schema the API does not expose;
- test with pgTAP.

The biggest footguns:
- views, which bypass RLS unless `security_invoker`;
- materialized views, which cannot have RLS;
- SECURITY DEFINER functions in exposed schemas;
- Realtime Postgres Changes, which does not apply RLS to DELETE events;
- the 2026 Supabase change that stops auto-granting Data API access to new `public` tables. Grants now have to be explicit in migrations.

### Cited Findings
**RLS performance (current Supabase docs)**
- Index every policy filter column: "an unindexed filter column turns a read into a sequential scan." Also: "A column counts as indexed only when it comes first in a `btree` index", so a composite primary key indexes only its first column. When a policy checks several columns, index each one separately. When a policy has a fixed condition (e.g. `not is_archived`), use a partial index and "Write the policy condition and the index predicate the same way." — [Supabase: Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security)
- Write `(select auth.uid())` instead of `auth.uid()`. This also applies to JWT functions and security definer functions. It lets Postgres cache the result once per statement instead of calling the function per row. Caveat: "You can only use this technique if the results of the query or function do not change based on the row data." — [Supabase: RLS](https://supabase.com/docs/guides/database/postgres/row-level-security)
- "Always name the role a policy applies to, using the `to` clause." — [Supabase: RLS](https://supabase.com/docs/guides/database/postgres/row-level-security)
- Avoid joins in policies: "You can often rewrite a policy to avoid a join between the source and the target table… Fetch the relevant data from the target table into an array or set instead", e.g. `team_id in (select team_id from team_user where user_id = (select auth.uid()))`.
  - "You can also use a security definer function to bypass RLS on the join table."
  - Caveat: "If the list exceeds 1000 items, a different approach may be needed."
  - Add explicit filters in client queries even though they duplicate the policy, because "Postgres can use the filter to construct a better query plan."
  - The current page gives no before/after benchmark numbers. Its only timing is a diagnostic example: a 171.033 ms seq scan with 100,000 rows removed by the filter. — [Supabase: RLS performance](https://supabase.com/docs/guides/database/postgres/row-level-security-performance)
- Performance Advisor lints catch these patterns automatically:
  - `auth_rls_initplan` (0003): "Slow security policy detected", an auth helper evaluated per row.
  - `multiple_permissive_policies` (0006).
  - `unindexed_foreign_keys` (0001).
  - `duplicate_index` / `unused_index`.
  
  — [Supabase: Database Advisors](https://supabase.com/docs/guides/database/database-advisors)

**SECURITY DEFINER helpers (rules from the RLS guide)**
- "Never create one in a schema listed under 'Exposed schemas'"; put them in an unexposed schema such as `private`. An exposed one "is callable over the Data API with the creator's privileges." — [Supabase: RLS](https://supabase.com/docs/guides/database/postgres/row-level-security)
- Pin `search_path = ''` and schema-qualify every name. Revoke execute from `public`, then grant it to the roles that need it. — [Supabase: RLS](https://supabase.com/docs/guides/database/postgres/row-level-security)
- The function skips RLS only if its owner can. On Supabase that owner is `postgres`, which has `bypassrls`. A function owned by a role without bypassrls, or one reading a table with `force row level security`, can recurse again. — [Supabase: RLS](https://supabase.com/docs/guides/database/postgres/row-level-security)
- Security lints related to functions:
  - `anon_security_definer_function_executable` (0028): "callable without signing in".
  - `authenticated_security_definer_function_executable` (0029): "callable by signed-in users… potentially bypassing RLS".
  - `anon_dynamic_sql_function_executable` (0031): a function that EXECUTEs a SQL string from the caller.
  - `function_search_path_mutable` (0011).
  
  — [Supabase: Database Advisors](https://supabase.com/docs/guides/database/database-advisors)

**Footguns**
- Views: "Views bypass RLS by default because they are usually created with the `postgres` user." On Postgres 15+, set `security_invoker = true`. On older versions, revoke access from anon/authenticated or move the view to an unexposed schema. Lint `security_definer_view` (0010) is ERROR level. — [Supabase: RLS](https://supabase.com/docs/guides/database/postgres/row-level-security); [Advisors](https://supabase.com/docs/guides/database/database-advisors)
- Materialized views and foreign tables cannot use RLS, so anon and authenticated see every row. Lints: `materialized_view_in_api` (0016) and `foreign_table_in_api` (0017). — [Advisors](https://supabase.com/docs/guides/database/database-advisors)
- Never authorize from `raw_user_meta_data`, which users can change via `supabase.auth.update()`. Use `raw_app_meta_data`. The matching lint is `rls_references_user_metadata` (0015, ERROR). — [Supabase: RLS](https://supabase.com/docs/guides/database/postgres/row-level-security); [Advisors](https://supabase.com/docs/guides/database/database-advisors)
- Other security lints:
  - `rls_disabled_in_public` (0013, ERROR).
  - `permissive_rls_policy` (0024): an always-true policy.
  - `rls_enabled_no_policy` (0008).
  - `auth_users_exposed` (0002).
  - `sensitive_columns_exposed` (0023).
  - `anon_auth_allow_anonymous_sign_ins` (0012): "Anonymous users share the `authenticated` role, so existing policies may apply to them."
  
  — [Advisors](https://supabase.com/docs/guides/database/database-advisors)
- **2026 breaking change: Data API exposure of `public` tables.**
  - April 28, 2026: new projects can opt out of auto-exposure.
  - May 18, 2026: pg_graphql no longer enabled by default.
  - May 30, 2026: opt-out becomes the default for new projects (gradual rollout).
  - October 30, 2026: "the setting will be applied it to all existing projects."
  
  Existing tables keep their grants. New `public` tables need explicit `grant … to anon/authenticated/service_role`; without one, PostgREST returns `42501` "permission denied for table". Supabase recommends putting the GRANT in the same migration as `ENABLE ROW LEVEL SECURITY` and the policies. Direct Postgres connections are unaffected. — [Supabase changelog #45329](https://supabase.com/changelog/45329-breaking-change-tables-not-exposed-to-data-and-graphql-api-automatically)
- Secret keys: "Never use a secret key in the browser." A secret key bypasses RLS only when "the request carries no user access token." — [Supabase: RLS](https://supabase.com/docs/guides/database/postgres/row-level-security)
- Secret keys are blocked in browsers: Supabase matches on `User-Agent` and returns 401. That does not make a leaked key safe. — [Supabase: API keys](https://supabase.com/docs/guides/api/api-keys)

**Realtime authorization**
- Broadcast and Presence are authorized by RLS policies on `realtime.messages`. Policies use `realtime.topic()` and the `extension` column (`broadcast`/`presence`).
  - Private channels require turning off "Allow public access", and the client uses `config: { private: true }`.
  - Policies are checked on join, and access is "cached for the duration of the connection". Revoked access lasts until the JWT expires or a new token is sent, so keep JWT expiry short.
  - Don't run `ALTER TABLE realtime.messages ENABLE ROW LEVEL SECURITY` in migrations: it fails with a must-be-owner error and aborts the migration.
  
  — [Supabase: Realtime Authorization](https://supabase.com/docs/guides/realtime/authorization)
- Postgres Changes: "authorizes every event against each subscriber" (100 subscribers means 100 checks), and "Changes are also processed on a single thread". "larger compute add-ons don't meaningfully increase Postgres Changes throughput."
  - Estimator tables: Micro with RLS handles about 3,000 msgs/s total. Large to 16XL with RLS tops out around 4,000.
  - Supabase's advice: "If you expect more than ~3,000 concurrent subscribers on the same changes, use Broadcast."
  - "Realtime doesn't apply RLS policies to `DELETE` events". DELETE filtering needs replica identity `full`. With RLS on, `old` holds only the primary key.
  
  — [Supabase: Postgres Changes](https://supabase.com/docs/guides/realtime/postgres-changes)

**Storage**
- Access is controlled by RLS on `storage.objects`: "By default Storage does not allow any uploads to buckets without RLS policies."
  - Upsert needs INSERT plus SELECT and UPDATE. Folder rules use `(storage.foldername(name))[1]`.
  - Public-bucket URLs and signed URLs skip policy checks at access time.
  - "Service keys entirely bypass RLS policies."
  - Without the `allow_any_operation()` filter, a broad SELECT can expose bucket listings.
  
  — [Supabase: Storage access control](https://supabase.com/docs/guides/storage/security/access-control). Lint `public_bucket_allows_listing` (0025). — [Advisors](https://supabase.com/docs/guides/database/database-advisors)

**Testing RLS**
- Supabase recommends pgTAP run by `supabase test db`.
  - Test as a user with `set local role authenticated;` and `set local "request.jwt.claims"`.
  - Test create/read/update/delete for anon and authenticated, including negative cases. Wrap each test in begin/rollback.
  - CI example: `actions/checkout@v4`, then `supabase/setup-cli@v1`, then `supabase start`, then `supabase test db` on every PR.
  
  — [Supabase: Testing overview](https://supabase.com/docs/guides/local-development/testing/overview)
- Basejump's community `supabase-test-helpers` provide `tests.create_supabase_user()`, `tests.authenticate_as()`, `tests.authenticate_as_service_role()`, `tests.clear_authentication()` and `tests.rls_enabled(schema)`. Supabase's advanced pgTAP guide pins version 0.0.6, installed via dbdev. pgTAP files run alphabetically, so the helpers go in a `000-setup…` file. — [Supabase: Advanced pgTAP testing](https://supabase.com/docs/guides/local-development/testing/pgtap-extended); [usebasejump/supabase-test-helpers](https://github.com/usebasejump/supabase-test-helpers)

### Inferences
- Key shape: make `tenant_id` the first column of every tenant table's PK and unique indexes, e.g. `(tenant_id, id)` and `(tenant_id, branch_id, …)`. Supabase says only leading btree columns count as indexed, and policies always filter on tenant first.
- Policy shape for PIXA:
  - `using (tenant_id in (select private.my_tenant_ids()))`.
  - For branch-scoped tables: `branch_id = any ((select private.my_branch_ids('sales.read')))`.
  
  The helper result does not depend on row data, so it qualifies for the per-statement caching that Supabase documents. That holds while a user's branch list stays well under the ~1,000-item caveat. The helpers live in `private`; `authenticated` gets USAGE/EXECUTE on them, but the schema is not exposed to PostgREST.
- Because the browser only reads, the cleanest grant model after the October 2026 change is:
  - `authenticated` gets SELECT only on tables. No INSERT/UPDATE/DELETE grants at all, so no write policies are needed and direct table writes are impossible.
  - Each command (`post_sale`, `refund`, …) is a SECURITY DEFINER function in a dedicated exposed `api` schema. It authorizes explicitly at the top (membership, permission, branch, plan), has `search_path=''`, and has EXECUTE revoked from `public`/`anon`.
  
  Lint 0029 will then flag every command by design. Treat that as an accepted warning, and give each command pgTAP tests of its authorization, including negative cases.
- Public storefront reads: RLS is row-level, so a policy that lets `anon` read `products` would expose every column, including cost price. Expose storefront data through a separate schema/table or `security_invoker` views that select only safe columns, or through column-level grants.
- Realtime: avoid Postgres Changes on tenant tables. Per-subscriber RLS scales poorly, and DELETE events skip RLS, which can leak the primary keys of other tenants' deleted rows. Commands should instead emit Broadcast messages to private per-tenant/branch topics (e.g. `t:{tenant}:b:{branch}:stock`) authorized by `realtime.messages` policies.
- Storage: prefix object paths with `tenant_id/`, enforce `(storage.foldername(name))[1]` in policies, and keep public buckets only for storefront media.

### Gaps
- Current Supabase docs no longer publish quantified before/after RLS benchmarks. Older figures circulating online could not be re-verified.
- The Data API changelog covers tables and sequences only. It is unclear whether the October 30, 2026 change also affected default EXECUTE on functions (Postgres grants EXECUTE to PUBLIC by default). Verify on a fresh project.
- The Postgres major version on new Supabase projects in December 2026 was not verified. PostgreSQL.org's "current" docs fetched were labelled v19.

## 2. RBAC with custom roles and per-branch scoping; JWT claims vs permission tables; plan entitlements and subscription enforcement

### Takeaway
Supabase documents an RBAC pattern:
- `user_roles` and `role_permissions` tables;
- a Custom Access Token Hook that stamps a role claim;
- a SECURITY DEFINER `authorize()` used in policies.

But JWT claims stay stale until the token refreshes: the default access token lives 1 hour, and Supabase advises against going below 5 minutes. Cookies cap at about 4 KB, and Realtime caches authorization for the whole connection. For tenant-defined custom roles scoped per branch, the robust design is permissions in tables, read through cached helper sets. JWT claims should carry only small, slow-changing facts. Commands must always re-check permissions live. Store plan entitlements in the database (Stripe's own advice) and enforce them inside commands, not only in the UI.

### Cited Findings
- **Supabase RBAC pattern:**
  - `user_roles(user_id, role)` and `role_permissions(role, permission)` with unique constraints, both with RLS enabled.
  - `custom_access_token_hook(event jsonb)` writes a `user_role` claim, or null.
  - `authorize(requested_permission)` reads `auth.jwt() ->> 'user_role'` and checks `role_permissions`. It is `security definer` with `search_path = ''` and is used in policies as `(SELECT authorize('channels.delete'))`.
  - Grants: `supabase_auth_admin` gets usage on the schema, execute on the hook, all on `user_roles`, plus a select policy. Execute and table rights are revoked from authenticated/anon/public.
  - The hook "will only modify the access token JWT but not the auth response", so clients decode `session.access_token` (e.g. with jwt-decode).
  
  — [Supabase: Custom claims & RBAC](https://supabase.com/docs/guides/database/postgres/custom-claims-and-role-based-access-control-rbac)
- **Custom Access Token Hook:**
  - It "runs before a token is issued".
  - Required claims (`iss, aud, exp, iat, sub, role, aal, session_id, email, phone, is_anonymous`) "cannot be removed".
  - It can return an error object instead of claims.
  - It can be a Postgres function or an HTTP (Edge Function) hook.
  - A "Minimal JWT" section lists the common causes of large tokens.
  - The input's `authentication_method` includes a `token_refresh` value. That suggests refreshes pass through the hook, but the page does not state it explicitly.
  - No hook timeout or latency limits are documented.
  
  — [Supabase: Custom Access Token Hook](https://supabase.com/docs/guides/auth/auth-hooks/custom-access-token-hook)
- **Staleness:** "Keep in mind that a JWT is not always up-to-date." Removing a user from a team won't show in `auth.jwt()` until the token refreshes. Some browsers cap a cookie at 4096 bytes, so the JWT must fit. — [Supabase: RLS](https://supabase.com/docs/guides/database/postgres/row-level-security)
- **Session lifetimes:**
  - Default access-token expiry is 1 hour, "usually between 5 minutes and 1 hour". "We do not recommend going below 5 minutes."
  - Refresh tokens are single-use, with a 10 s reuse interval.
  - Changed custom claims aren't reflected until refresh; call `refreshSession()`.
  - To block a JWT after sign-out, check that its `session_id` exists in `auth.sessions`. Supabase advises this "only for the most sensitive actions".
  - Time-boxed sessions and inactivity timeouts are Pro+ features.
  
  — [Supabase: User sessions](https://supabase.com/docs/guides/auth/sessions)
- **MFA step-up:** a restrictive policy can require `(select auth.jwt()->>'aal') = 'aal2'`. — [Supabase: RLS](https://supabase.com/docs/guides/database/postgres/row-level-security)
- **JWT signing keys (asymmetric):**
  - Supabase replaced the shared JWT secret with asymmetric signing keys and a JWKS endpoint.
  - `getClaims()` verifies tokens locally against the JWKS and falls back to `getUser()` for legacy symmetric tokens.
  - Migration is done in the dashboard. PowerSync notes that skipping the final "Rotate to asymmetric JWTs" step causes auth failures.
  
  — [Supabase blog: JWT Signing Keys](https://supabase.com/blog/jwt-signing-keys); [Supabase docs: Signing keys](https://supabase.com/docs/guides/auth/signing-keys); [PowerSync: Supabase Auth](https://docs.powersync.com/configuration/auth/supabase-auth)
- **New API keys:**
  - `sb_publishable_…` maps to anon/authenticated and is safe in clients.
  - `sb_secret_…` maps to `service_role` (BYPASSRLS) and is for the backend only.
  - "Supabase is deprecating the `anon` and `service_role` keys in early 2027." Creating new keys does not revoke the legacy ones.
  
  — [Supabase: API keys](https://supabase.com/docs/guides/api/api-keys)
- **Plan entitlements (Stripe pattern):**
  - Stripe sends `entitlements.active_entitlement_summary.updated` when entitlements change (subscribe, upgrade, downgrade, cancel).
  - The webhook summary holds at most 10 entitlements; use the URL in the payload to page through the rest.
  - Stripe advises to "persist these entitlements internally for faster resolution" and to reconcile against the list endpoint after webhook failures.
  
  — [Stripe: Entitlements](https://docs.stripe.com/billing/entitlements)

### Inferences
- **Recommended data model:**
  - `permissions` is a fixed catalog of keys shipped with the app, e.g. `sales.post`, `sales.refund`, `inventory.adjust`, `reports.view_cost`.
  - `roles(tenant_id, id, name)` are tenant-defined custom bundles.
  - `role_permissions(role_id, permission_key)`.
  - `memberships(tenant_id, user_id, role_id)` and `membership_branches(membership_id, branch_id)`, or an "all branches" flag.
  
  Expose `private.my_branch_ids(perm)` and `private.has_perm(tenant, branch, perm)` as STABLE SECURITY DEFINER helpers. Policies use the set-returning form so it is cached per statement.
- **Keep the JWT small:** at most `tenant_ids`, or a single `active_tenant`, plus a `perm_version` integer. Do not put the full permission matrix in the token. Cookie size, the 1-hour staleness window and the per-connection Realtime cache all argue against it.
- Commands (`post_sale`, `refund`, `close_shift`) re-check permissions from tables inside the transaction. Revoking a cashier then takes effect immediately for writes. Reads become safe at once if policies are table-based. To cut off live sessions as well, also revoke sessions or sign the user out via the admin API.
- **Plan gating on the server:**
  - Model `tenant_subscription(tenant_id, plan_code, status, period_end, grace_until)` and `plan_features(plan_code, feature_key, limit_value)`. Fill them from webhooks of the billing provider, and reconcile them periodically.
  - Commands call `private.require_feature(tenant,'online_store')` and `private.require_quota(tenant,'branches')` while holding a row lock on the tenant's subscription row. Without the lock, two concurrent "add branch" commands could both pass the limit check.
  - UI menu hiding is cosmetic only.
- **Subscription lapse:** a sensible state machine is active, then past_due (grace period, full access), then read-only (block all commands except payment, export and close-shift), then suspended. Never delete tenant data on lapse.
- **Multi-tenant users** (an accountant serving several shops): let RLS allow all of the user's tenants, and have the client pass the active tenant as a filter. Commands take `tenant_id` as a parameter and validate membership. This avoids re-issuing a JWT on every tenant switch.

### Gaps
- No official Supabase guide covers organization/branch-scoped claims or the hook's timeout and latency budget.
- Stripe's availability to a Saudi-domiciled SaaS entity, and whether local gateways offer an equivalent entitlement feature, were not researched. Verify before choosing a billing provider.

## 3. Business transactions: Postgres functions as commands, idempotency, concurrency, serial units, negative stock, gapless numbering under ZATCA ICV/PIH, immutable ledgers, audit logging

### Takeaway
Implement every multi-table command as one PL/pgSQL function called over PostgREST RPC. PostgREST runs each request in a single transaction that rolls back on any error, so the function is atomic. Use Edge Functions only for work that needs outside network calls (ZATCA APIs, payment gateways, webhooks), given their 2 s CPU and 150/400 s wall-clock limits. The building blocks:
- a client-generated idempotency key stored in the same transaction;
- row locks on narrow counter/stock rows, acquired in a consistent order;
- conditional `UPDATE … WHERE status='in_stock'` plus constraints, so a serial can't be sold twice and stock can't go negative;
- a locked counter row for gapless numbers, since Postgres sequences explicitly cannot be gapless.

ZATCA requires a single document sequence per onboarded EGS unit. A cloud server needs one CSID per unique sequence. Each document's previous-document hash must equal the hash of the last document generated. Rejected documents stay in the chain. Generation must therefore be serialized per EGS, but submission can be asynchronous.

### Cited Findings
**Commands: PostgREST RPC vs Edge Functions**
- "every request to an API resource runs inside a transaction". "Any database failure(like a failed constraint) will result in a rollback". "You can also RAISE an error inside a function to cause a rollback".
  - Default isolation is READ COMMITTED.
  - Isolation can be set per role (`ALTER ROLE … SET default_transaction_isolation`) or per function (`SET default_transaction_isolation TO 'serializable'` in the function definition).
  - GET/HEAD calls run READ ONLY. POST calls run READ WRITE only for VOLATILE functions, and a data-modifying VOLATILE function called with GET returns HTTP 405.
  
  — [PostgREST: Transactions](https://docs.postgrest.org/en/stable/references/transactions.html)
- Edge Functions limits:
  - 256 MB memory.
  - Wall clock: 150 s (Free) / 400 s (Pro+).
  - "CPU time: 2s per worker, not counting async I/O".
  - Request idle timeout: 150 s, then 504.
  - Function size: 20 MB (CLI bundle) / 5 MB (server-side bundle).
  - Functions per project: Free 100 / Pro 1,000 / Team 2,000.
  - Outbound ports 25 and 587 blocked.
  - Secrets: 100 per project, 48 KiB each, names must not start with `SUPABASE_`.
  
  — [Supabase: Edge Functions limits](https://supabase.com/docs/guides/functions/limits)

**Idempotency (reference design)**
- Brandur's Stripe-style design:
  - An `idempotency_keys` table: key (≤100 chars), `request_method`, `request_path`, `request_params` jsonb, `locked_at`, `recovery_point`, `response_code`, `response_body`, `user_id`.
  - A unique index on `(user_id, idempotency_key)`.
  - A key that is locked, or reused with different params, gets 409 Conflict.
  - Work is split into "atomic phases" between foreign side effects, with recovery points.
  - SERIALIZABLE isolation is used.
  - Keys are reaped after about 24 hours, or about 72 hours (both figures appear in the article).
  
  — [Brandur: Implementing Stripe-like Idempotency Keys in Postgres](https://brandur.org/idempotency-keys)

**Concurrency primitives (PostgreSQL docs, "current" = v19 at access time)**
- Lock modes:
  - `FOR UPDATE` blocks others from locking, modifying or deleting the row until commit.
  - `FOR NO KEY UPDATE` is weaker and is what a plain UPDATE takes.
  - "Row-level locks are released at transaction end or during savepoint rollback."
  
  — [PostgreSQL: Explicit Locking](https://www.postgresql.org/docs/current/explicit-locking.html)
- Deadlocks: "The best defense against deadlocks is generally to avoid them by being certain that all applications using a database acquire locks on multiple objects in a consistent order." Also take the most restrictive lock first, and retry when a deadlock aborts the transaction. — [PostgreSQL: Explicit Locking](https://www.postgresql.org/docs/current/explicit-locking.html)
- Advisory locks:
  - Transaction-level locks release automatically at transaction end.
  - Session-level locks survive rollback ("do not honor transaction semantics").
  - A `LIMIT` combined with a locking function can acquire unexpected locks that leak.
  - Advisory and regular locks share the `max_locks_per_transaction` memory pool.
  
  — [PostgreSQL: Explicit Locking](https://www.postgresql.org/docs/current/explicit-locking.html)
- Read Committed (the default): when a row was changed concurrently, the second updater waits. "The search condition of the command (the `WHERE` clause) is re-evaluated to see if the updated version of the row still matches." — [PostgreSQL: Transaction Isolation](https://www.postgresql.org/docs/current/transaction-iso.html)
- Serializable:
  - Failures come back as SQLSTATE 40001, and apps "should retry the transaction until it succeeds".
  - Unique-constraint violations can appear from overlapping serializable transactions even after an explicit existence check.
  - Performance tips: declare READ ONLY where possible, keep transactions small, avoid idle-in-transaction, and drop explicit `FOR UPDATE` that serializable makes redundant.
  - "A sequential scan will always necessitate a relation-level predicate lock."
  
  — [PostgreSQL: Transaction Isolation](https://www.postgresql.org/docs/current/transaction-iso.html)

**Gapless numbering**
- "the value obtained by `nextval` is not reclaimed for re-use if the calling transaction later aborts… INSERT with an ON CONFLICT clause will compute the to-be-inserted tuple, including doing any required nextval calls, before detecting any conflict… Thus, PostgreSQL sequence objects *cannot be used to obtain 'gapless' sequences*." — [PostgreSQL: Sequence functions](https://www.postgresql.org/docs/current/functions-sequence.html)
- Toast generates offline check numbers from the device number. Once devices are back online, "check numbering resumes from where it left off before going offline". — [Toast: Offline mode with local sync](https://doc.toasttab.com/doc/platformguide/platformOfflineModeLocalSync.html)

**ZATCA constraints (primary: E-invoicing Detailed Technical Guideline PDF, text extracted 2026-12-06)**
- "Taxpayers must generate documents in a single sequence per EGS that it has onboarded and this sequence applies to both Standard (B2B) and Simplified (B2C) documents."
  - "The Previous Document Hash (PDH) of a document should always be equal to the Hash of the last document that generated prior to the Submission."
  - "documents need not be submitted in the same sequence as they were generated as long as the PDH in the document always refers to document of the last document that was generated."
  - "The PDH must be maintained even in the case of documents which were rejected by ZATCA's FATOORA platform as the platform does record the document hash of rejected submissions." (§4.3, p. 47)
  
  — [ZATCA: E-invoicing Detailed Technical Guideline](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/E-invoicing-Detailed-Technical-Guideline.pdf)
- §3.5 CSID scenarios (pp. 42–43):
  - §3.5.1, centralized server, on-premise or cloud: "There should be one CSID per Taxpayer and also one CSID per unique sequence of generated documents."
  - §3.5.2, branch smart POS devices that issue and send invoices: "a CSID is required on each POS device."
  - §3.5.4, dumb-terminal POS: "the server must stamp the invoices and apply the QR code before presenting the invoice to the customers from the POS." In that case the device needs no CSID.
  
  — [ZATCA: Detailed Technical Guideline](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/E-invoicing-Detailed-Technical-Guideline.pdf)
- Timing:
  - Simplified (B2C) documents are reported "within 24 hours of the transaction being completed" (§4.3.1).
  - Standard (B2B) documents must be cleared "prior to providing the documents to the Buyer"; a B2B document "is only considered valid if it has already been cleared by ZATCA" (§4.3.2).
  
  — [ZATCA: Detailed Technical Guideline](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/E-invoicing-Detailed-Technical-Guideline.pdf)
- ZATCA staff on the official developer forum (July–Sept 2024):
  - ICV is assigned "incrementally with each generated invoice/document" in generation order, not submission order.
  - "there are no limitation on the submission order."
  - PIH is not tied to document type; after a credit note, the next PIH is the credit note's hash.
  - After a 400 rejection, the corrected invoice needs a new ICV, hash, PIH and UUID.
  
  — [ZATCA Fatoora Developer Community thread](https://zatca1.discourse.group/t/pih-icv-building-and-sequence-number-and-order/2080)
- Field IDs and hash: KSA-16 is the invoice counter value and KSA-13 the previous invoice hash. The hash is a base64 SHA-256 of the previous invoice's business payload, with the QR (KSA-14) and stamp (KSA-15) removed. — [ZATCA E-Invoice Data Dictionary (Scribd copy)](https://www.scribd.com/document/519322139/E-Invoice-Data-Dictionary).
- First-invoice PIH:
  - A community library says it is the base64 SHA-256 of "0" (BR-KSA-26). — [khaledhajsalem/zatca-php](https://packagist.org/packages/khaledhajsalem/zatca-php)
  - Qoyod says the platform rejects an ICV that isn't previous+1 (error 1004). — [Qoyod: error 1004](https://www.qoyod.com/en/learn/error-1004/)
  - Sources disagree on whether ICV starts at 0 or 1. — [Qoyod: ICV](https://www.qoyod.com/en/learn/icv-invoice-counter/)
- Signing curve: ZATCA onboarding uses ECDSA on secp256k1. ZATCA's developer-portal manual says its Java SDK needs JDK 11–14 "to comply with secp256k1". — [ZATCA Developer Portal manual](https://sandbox.zatca.gov.sa/20220623_Developer%20Portal%20User%20Manual_vF.pdf); [Noqta ZATCA TypeScript tutorial 2026](https://noqta.tn/en/tutorials/zatca-phase-2-einvoicing-typescript-integration-2026)

**Audit logging**
- `supa_audit` is Supabase's generic table-history extension.
  - It writes to `audit.record_version` and derives a stable `record_id` uuid from the primary key, for efficient history queries.
  - It is enabled per table. The README warns it reduces insert/update/delete throughput.
  - dbdev lists version 0.3.1, for Postgres 12+.
  
  — [Supabase blog: Postgres Auditing in 150 lines of SQL](https://supabase.com/blog/postgres-audit); [database.dev: supa_audit](https://database.dev/kiwicopple/supa_audit)
- pgAudit writes to the Postgres logs, while supa_audit writes into tables. — [pganalyze: pgAudit vs supa_audit](https://pganalyze.com/blog/5mins-postgres-auditing-pgaudit-supabase-supa-audit); [Supabase: PGAudit docs](https://supabase.com/docs/guides/database/extensions/pgaudit)

### Inferences
- **Command template** (`api.post_sale(p_idem_key uuid, p_payload jsonb)`, SECURITY DEFINER, `search_path=''`):
  1. Authorize: tenant membership, branch permission, plan status.
  2. `insert into command_log(tenant_id, idem_key, command, request_hash) … on conflict do nothing returning`. On conflict, compare `request_hash` and return the stored result. A different payload with the same key is an error.
  3. Re-price every line from server tables: price lists, promotions, VAT. Ignore client prices.
  4. Lock and update stock and serials in a deterministic order (sorted by product id).
  5. Take the per-EGS counter lock last, so it is held as briefly as possible.
  6. Write the sale, lines, payments, stock movements, journal entries and outbox events.
  7. Store the result in `command_log` and return it.
  
  Everything is one transaction, so Brandur's multi-phase recovery points are needed only around foreign side effects (ZATCA, payment gateways), not inside a pure DB command.
- **Serial/IMEI double-sell guard:**
  - Run `update serial_units set status='sold', sale_id=$s where tenant_id=$t and id=$u and status='in_stock' returning id`, and raise if zero rows come back. Postgres re-evaluates the WHERE clause after a concurrent update, so the loser sees no matching row.
  - Back it with a partial unique index such as `unique (tenant_id, serial_unit_id) where not voided` on sale lines as defense in depth.
- **Negative stock guard:** keep `stock_levels(tenant_id, branch_id, product_id, qty)` with `check (qty >= 0)`, decremented inside the command. Concurrent sales serialize on the row lock, and the CHECK aborts an oversell. If a tenant wants to allow negative stock, make it an explicit per-tenant setting, not a missing constraint.
- **Gapless per-EGS numbering:**
  - Keep a row `egs_units(tenant_id, branch_id, id, next_icv, last_hash, next_invoice_no)`, updated with `update … returning` inside the command. A rollback undoes it, which makes it gapless.
  - With one EGS per branch, the row serializes sales per branch. That is fine at phone-shop volumes but is the scaling ceiling: more registers per branch means more EGS units and sequences.
  - ZATCA's "one CSID per unique sequence" means each sequence must be onboarded as an EGS.
- **ZATCA stamping:** XML canonicalization, SHA-256 and secp256k1 ECDSA are impractical in PL/pgSQL. Build and sign the XML, hash and QR in a dedicated signer: an Edge Function or a small service holding the per-EGS private key.
  - It must process each EGS strictly in ICV order (an advisory or row lock per EGS).
  - For B2C, the QR must be on the receipt before it is handed over (§3.5.4). So POS printing waits for the stamp: commit `post_sale` first, call the signer synchronously, then print.
  - Reporting to FATOORA within 24 h can run async from an outbox, in parallel and out of order, because ZATCA allows submission order to differ from generation order.
  - B2B (standard) invoices need synchronous clearance before they are handed over.
- **Immutable ledgers:**
  - `stock_movements` and `journal_lines` are append-only: revoke UPDATE/DELETE, and add a trigger that raises on any update or delete.
  - Corrections are reversing entries. Balances are derived by sums, or cached in `stock_levels` / `account_balances` rows updated in the same transaction.
  - Enforce double-entry balance (Σdebit = Σcredit per journal entry) with a DEFERRABLE INITIALLY DEFERRED constraint trigger.
- **Audit:**
  - Business-level audit (void reason, price override, approver, drawer open without sale) should be written explicitly by commands into an append-only `audit_events` table, with actor, device, branch and reason.
  - Use supa_audit only for low-write configuration tables (products, prices, roles), given its throughput cost.
  - pgAudit lands in logs with limited retention (see section 7), so it does not fit as a business audit trail.
- **Retries:** Serializable and deadlock failures (40001/40P01) surface to the client through PostgREST. With idempotency keys, the client can simply resend the same command. Read Committed plus explicit row locks avoids most 40001 retries for these workloads.

### Gaps
- ZATCA's official text on the first-invoice PIH value and on whether ICV starts at 0 or 1 was not retrieved. Secondary sources conflict. Check the Security Features Implementation Standard and the Data Dictionary.
- No authoritative statement was found on whether the human-visible invoice number (BT-1/IRN) must be gapless in KSA, as opposed to ICV continuity.
- No published benchmarks of row-lock contention on Supabase compute tiers.
- Whether secp256k1 signing is possible inside Supabase Postgres (e.g. via an extension) was not verified.

## 4. Offline-capable POS: sync engines with Supabase in 2026, conflicts, offline numbering, outbox of idempotent commands, PWA, when offline matters in retail

### Takeaway
Maturity of the sync engines in December 2026:

| Engine | Status | Offline writes? |
|---|---|---|
| PowerSync | Sync Streams GA in 2026; documented Supabase integration | Yes: an upload queue sent to your own backend |
| ElectricSQL | 1.0 GA since March 2025 | No: read-path sync only |
| Zero | 1.0 shipped in 2026, now at 1.12 | No: explicitly unsupported |
| RxDB | Has a Supabase replication plugin with conflict handlers | Yes |

Retail incumbents keep offline narrow:
- cash and custom tenders, plus time-boxed card store-and-forward (Square: 24 h session, 72 h expiry);
- device-derived numbering, or a local hub (Toast);
- no new products created offline (Shopify).

ZATCA rules raise the bar for PIXA: an offline B2C receipt with a valid QR needs the device itself to be an onboarded EGS with its own CSID and chain. Browsers' WebCrypto does not support ZATCA's secp256k1 curve. That strongly favours staying online-first, with an idempotent command outbox, before attempting true offline sales.

### Cited Findings
**PowerSync**
- The PowerSync Service replicates Supabase Postgres into each client's SQLite according to Sync Streams. Local writes go to SQLite and into an upload queue. Your `uploadData()` sends them to Supabase through the client library (the PostgREST route).
  - Upload failures with `42501` mean a missing grant or an RLS rejection.
  - With Supabase JWT signing keys, "PowerSync configures your project's signing keys automatically."
  
  — [PowerSync: Supabase guide](https://docs.powersync.com/integrations/supabase/guide)
- "If connectivity is interrupted, the mutations stay in the upload queue until the SDK can upload them". The uploader sends to "your write endpoint", which handles authorization, validation and business logic. A "checkpoint request" waits until a write has synced back. — [PowerSync: Writing data](https://docs.powersync.com/client-sdks/writing-data)
- Sync Streams replace Sync Rules and support both on-demand and upfront (offline-first) sync.
  - The feature-status page lists them as GA. A release note says they were in beta from March 2026, and another dates GA to May 2026.
  - Some docs pages still show beta or alpha banners. The exact GA month is unclear.
  
  — [PowerSync: Sync Streams](https://docs.powersync.com/sync/streams); [PowerSync: Feature status](https://docs.powersync.com/resources/feature-status); [PowerSync changelog Feb 2026](https://powersync.com/blog/powersync-changelog-february-2026)

**ElectricSQL**
- 1.0 (March 17, 2025) moved Electric to GA, with stable APIs. — [Electric: 1.0 released](https://electric-sql.com/blog/2025/03/17/electricsql-1.0-released)
- "Electric does not do write-path sync." The documented write patterns are online writes, optimistic state, shared persistent optimistic state, and through-the-database sync. — [Electric: Writes guide](https://electric-sql.com/docs/guides/writes)

**Zero (Rocicorp)**
- Zero 1.0 shipped in 2026; the release notes call it "a very minor update to 0.26.2". Later releases reached 1.12. — [InfoQ: Zero version 1](https://infoq.com/news/2026/06/zero-version-1); [Zero release notes](https://zero.rocicorp.dev/docs/release-notes)
- Zero "does not support offline writes". In disconnected, error or needs-auth states, writes "are rejected and return an offline error". The docs advise preventing user input in those states, because "the user is online the vast majority of the time and the cost to support offline is extremely high." — [Zero: Offline](https://zero.rocicorp.dev/docs/offline)

**RxDB**
- The RxDB Supabase replication plugin uses Supabase Realtime only to detect changes, then pulls changed rows via PostgREST. Offline writes are stored locally and pushed when back online. Push conflicts go to a conflict handler. — [RxDB: Supabase replication](https://rxdb.info/replication-supabase.html)

**TanStack Query (lighter option for an online-first app)**
- `networkMode` options:
  - `online` (the default): queries and mutations don't fire without a connection.
  - `offlineFirst`.
  - `always`.
  
  — [TanStack Query: Network mode](https://tanstack.com/query/latest/docs/framework/react/guides/network-mode)
- Paused mutations resume after a reload only if a default mutation function is registered (`setMutationDefaults`) and `resumePausedMutations()` is called after the persisted cache is restored. — [TanStack Query v4 offline example](https://tanstack.com/query/v4/docs/framework/react/examples/offline)

**Incumbent POS offline behaviour**
- **Shopify POS:**
  - It needs internet to sync with the admin, email receipts and capture card payments. Cash and custom payment methods work offline.
  - Orders and inventory sync automatically on reconnect.
  - Offline card payments are optional: an admin must enable them and staff need a specific permission. Reconnecting within 24 h lowers the risk of declines.
  - New products can't be saved offline, and shipping needs a connection.
  
  — [Shopify Help: Using Shopify POS offline](https://help.shopify.com/en/manual/sell-in-person/shopify-pos/selling-offline); [Shopify Help: Offline payments](https://help.shopify.com/en/manual/sell-in-person/shopify-pos/selling-offline/offline-payments)
- **Square:**
  - An offline session on Square hardware lasts 24 h.
  - Pending offline payments "expire after 72 hours" if not uploaded, and expired ones can't be recovered. Uploading within 24 h is "highly recommended".
  - SDK sellers have per-payment and total offline limits and must opt in.
  
  — [Square: Process offline payments](https://squareup.com/help/us/en/article/7777-process-offline-payments); [Square Mobile Payments SDK: Offline payments](https://developer.squareup.com/docs/mobile-payments-sdk/ios/offline-payments)
- **Toast:**
  - "Offline mode with local sync" makes one eligible device a "local hub" that relays updates between devices on the LAN, and to the cloud once it is back.
  - The older cloud-routed offline mode can't sync between devices while offline and is being deprecated.
  - Online ordering doesn't work offline. The local hub only talks to devices on its own subnet.
  - Offline check numbers are derived from the device number.
  
  — [Toast: Offline mode with local sync](https://doc.toasttab.com/doc/platformguide/platformOfflineModeLocalSync.html); [Toast: Offline mode](https://doc.toasttab.com/doc/platformguide/platformOfflineMode.html)

**ZATCA and crypto constraints for offline devices**
- Each smart POS device that issues and sends invoices needs its own CSID (§3.5.2). If the device can't sign, the server must stamp the invoice and apply the QR "before presenting the invoice to the customers" (§3.5.4). — [ZATCA: Detailed Technical Guideline](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/E-invoicing-Detailed-Technical-Guideline.pdf)
- WebCrypto ECDSA/ECDH named curves are `P-256`, `P-384` and `P-521` only; secp256k1 is not listed. — [MDN: EcKeyGenParams](https://developer.mozilla.org/en-US/docs/Web/API/EcKeyGenParams)
- A ZATCA forum reply says the private key must be stored securely even if the EGS only sends B2B invoices. — [ZATCA forum: Private key usage and storage](https://zatca1.discourse.group/t/private-key-usage-and-storage/6380)

### Inferences
- **Phase 1 (now, online-only, but "offline-ready"):**
  - Before sending, the client mints a `command_id` (UUIDv7) and persists the pending command in an IndexedDB outbox.
  - It retries with the same key until it gets a definitive answer. The server's `command_log` makes duplicates harmless.
  - The UI blocks a new sale while the previous one is unconfirmed, as Zero recommends blocking input.
  
  This gives retry safety without a sync engine.
- **Phase 2 (offline reads):** add PowerSync for read caching of catalog, prices, customers and stock snapshots per branch via Sync Streams. Route writes not as raw table CRUD but as rows in a local `pending_commands` table, which `uploadData()` turns into `supabase.rpc('post_sale', …)`. The server stays the authority. When a command fails on replay (e.g. the IMEI was sold online meanwhile), it goes to a manager exception queue, not a silent merge.
- **Phase 3 (true offline B2C sales):** only if the business really needs it. Each register becomes its own EGS: its own CSID, ICV counter and PIH chain, which also matches Toast's device-scoped numbering.
  - Browsers can't hold a non-extractable secp256k1 key via WebCrypto. A pure web POS would have to sign with a JS library (e.g. noble-curves) and keep an extractable key in IndexedDB, which is a security trade-off.
  - Alternatively, wrap the POS in a native shell (Capacitor, Tauri or Electron) with an OS keystore.
  - Card payments typically need connectivity anyway, so offline mostly helps cash sales.
- **Conflict profile in retail:** offline writes are mostly inserts (sales, payments), which merge trivially. The real conflicts are on scarce shared state (a specific IMEI, the last unit in stock, shift and drawer state). Resolve them with server-side checks in commands, not last-write-wins.
- **When offline is essential:** small phone shops with stable fibre/5G and card-heavy payments gain little from full offline. A short "degraded mode" is valuable: queue the receipt, continue cash sales, sync within hours. That mirrors Shopify and Square's time-boxed approach.

### Gaps
- Not researched for 2026: Replicache (status after Zero), TanStack DB, LiveStore, Triplit, Jazz; PowerSync pricing and self-hosted edition; PowerSync web SDK storage details (OPFS, multi-tab).
- No source gathered on service-worker strategies (Workbox, Background Sync browser support) for POS PWAs.
- Offline acceptance rules for mada and SoftPOS in KSA were not researched. This decides whether offline card sales are even possible.

## 5. Web POS hardware: ESC/POS printing paths, Arabic on thermal printers, cash drawer, scanners, label printers, customer displays, browser limits

### Takeaway
Direct device APIs (WebUSB, Web Serial, Web Bluetooth, WebHID) exist only in Chromium browsers. WebKit, the engine behind every browser on iPad and iPhone, opposes them. A web POS that must also run on iPad therefore prints over the network:
- vendor HTTP SDKs on the LAN (Epson ePOS SDK for JavaScript, Star WebPRNT);
- cloud-polling printers (Star CloudPRNT, Epson Server Direct Print), a natural fit for a server-rendered, cloud-first POS;
- a local bridge on Windows/macOS PCs (QZ Tray, Zebra Browser Print).

Arabic is most reliable printed as a rendered raster image (ESC/POS `GS v 0`). Code-page support (CP864/CP1256) and Arabic letter shaping vary by printer model, and the new riyal sign U+20C1 won't exist in printer fonts.

### Cited Findings
- **Web Serial:**
  - Available "on all desktop platforms (ChromeOS, Linux, macOS, and Windows) in Chrome 89".
  - On Android, USB serial is possible only via WebUSB plus a Serial API polyfill.
  - `requestPort()` must run in a user gesture, and permission covers one device at a time.
  - `forget()` arrived in Chrome 103+.
  
  — [Chrome Developers: Web Serial API](https://developer.chrome.com/docs/capabilities/serial)
- **WebUSB on iOS:**
  - Web-features lists Safari iOS as opposing WebUSB on privacy, security and device-independence grounds.
  - WebUSB and WebHID aren't available in any iOS browser; Chrome on iOS is WebKit underneath.
  
  — [web-features: WebUSB](https://web-platform-dx.github.io/web-features-explorer/features/webusb); [caniuse: WebUSB](https://caniuse.com/webusb)
- **Web Bluetooth on iOS:**
  - WebKit lists it as "Not Considering". A September 2024 W3C list post says WebKit "continues to be opposed to generic peripheral access APIs".
  - caniuse shows Safari iOS unsupported through 26.5.
  - A userland Safari extension (WebBLE, iOS 26+) polyfills `navigator.bluetooth`.
  
  — [caniuse: Web Bluetooth](https://caniuse.com/web-bluetooth); [W3C public-web-bluetooth, Sept 2024](https://lists.w3.org/Archives/Public/public-web-bluetooth/2024Sep/0002.html); [Web Bluetooth implementation status](https://raw.githubusercontent.com/whatwg/bluetooth/main/implementation-status.md)
- **QZ Tray:**
  - Raw printing sends ESC/POS bytes, including the cash-drawer kick pulse and paper cut. The 2.x branch is recommended; 1.9 is deprecated.
  - Pricing: standard premium support is $549/year on a 2-year term, falling to $449/year on 4–5-year terms. Company-branded (white-label) costs $2,999 up front. The software can be demoed free, with warnings.
  - A December 2025 forum question about SDK licensing for multi-tenant SaaS had no public answer.
  
  — [QZ: Raw printing](https://qz.io/docs/raw); [QZ store: Premium Support](https://buy.qz.io/Premium-Support-_p_13.html); [QZ store: Company Branded](https://buy.qz.io/Company-Branded-Premium-Support_p_19.html); [QZ group: multi-tenant SaaS inquiry](https://groups.google.com/g/qz-print/c/R1WYSkp3TTk)
- **Arabic on thermal printers:**
  - CP864 is IBM's Arabic code page; CP1256 is Windows Arabic. Which one a printer supports depends on the model.
  - One NCR printer manual says its Arabic font "does not make sense as individual characters" because letters change shape with context. It offers a printer-specific mode that applies contextual forms to CP1256 text. That is not part of the ESC/POS standard.
  - The ESC/POS raster command `GS v 0` prints raster bit images, and developers commonly fall back to rendering a bitmap.
  
  — [Wikipedia: Code page 864](https://en.wikipedia.org/wiki/Code_page_864); [NCR 7199: Arabic font support](https://onlinehelp.ncr.com/Retail/Printers/7199/HTML/Topics/ArabicFont/Outline.htm); [Epson ESC/POS: GS v 0](https://download4.epson.biz/sec_pubs/pos/reference_en/escpos/gs_lv_0.html); [Epson: character code tables](https://download4.epson.biz/sec_pubs/pos/reference_en/charcode/index.html); [B4X forum: Arabic on ESC/POS](https://www.b4x.com/android/forum/posts/914687)
- **Star Micronics:**
  - CloudPRNT: "Cloud POS services post information using a JSON format, while the Star CloudPRNT printer pulls this information on a defined interval." Built into mC-Print2/3 and TSP100IV; "CloudPRNT Next" is the newer version.
  - WebPRNT provides driverless printing from HTML/JavaScript via the Star webPRNT Browser (iOS and Android) or a desktop plug-in.
  - ESC/POS emulation does not support Star's cloud features; use StarPRNT emulation.
  
  — [Star EMEA: What is CloudPRNT](https://star-emea.com/what-is-cloudprnt/); [Star webPRNT user's manual](https://www.star-m.jp/products/s_print/sdk_webprnt/sample/howto_scs_en.html); [Star EMEA: Star technology](https://star-emea.com/star-technology/)
- **Epson:**
  - The ePOS SDK for JavaScript controls TM printers from HTML5 web apps. Printing "can be directly done on ePOS-Print supported TM printers from a browser". v2.27.0 lists TM-m30 support.
  - Server Direct Print (the printer polls a server) is documented for TM-i models. TM-m30III firmware notes mention it, but TM-m30 (original) support is unconfirmed.
  
  — [Epson: ePOS SDK](https://download4.epson.biz/sec_pubs/pos/reference_en/technology/epson_epos_sdk.html); [Epson ePOS SDK JS v2.27.0 notes](https://download3.ebz.epson.net/dsc/f/03/00/15/16/08/912403dcd72ccb22fc13f41eec229b35e2a1ea9c/ov_ePOS_SDK_JavaScript_v2.27.0.pdf); [Odoo: Epson Server Direct Print](https://www.odoo.com/documentation/master/applications/sales/point_of_sale/configuration/epson_server_direct_print.html)
- **Zebra label printers:** Browser Print is "a set of scripts and an end-user application". The desktop app must run on the machine attached to the printer, and the web page hands it ZPL. Zebra also lists TCP/IP back-end printing, Cloud Connect and Enterprise Browser as alternatives. — [Zebra Browser Print user guide v1.3](https://www.zebra.com/content/dam/zebra_dam/en/guide/portfolio/zebra-browser-print-user-guide-v1-3-en-us.pdf); [Zebra Developer: Printing from websites pt. 3](https://developer.zebra.com/blog/printing-websites-part-3)
- **Customer displays (Window Management API):**
  - Available from Chrome 100. `getScreenDetails()` lists screens after a permission prompt; `screen.isExtended` is readable without one.
  - Windows can be placed on a chosen screen, or fullscreen requested on a specific screen.
  - Not Baseline: unsupported in some major browsers.
  
  — [Chrome Developers: Window Management API](https://developer.chrome.com/docs/capabilities/web-apis/window-management); [MDN: Window Management API](https://developer.mozilla.org/docs/Web/API/Window_Management_API)
- **Saudi riyal sign:** encoded as U+20C1 in Unicode 17.0 (September 2025), separate from U+FDFC (RIAL SIGN). Font support was still rolling out. — [Unicode blog, Mar 2025](https://blog.unicode.org/2025/03/support-for-new-saudi-riyal-currency.html); [Wikipedia: Saudi riyal sign](https://en.wikipedia.org/wiki/Saudi_riyal_sign)

### Inferences
- **Receipt pipeline for PIXA:** render the receipt server-side or in the browser as an image (HTML/canvas, then 1-bit dither at 384 or 576 dots for 58 or 80 mm paper), then wrap it in `GS v 0`. That handles Arabic shaping, RTL/LTR mixing, logos, the U+20C1 riyal sign and the ZATCA QR uniformly. Transport by priority:
  1. Cloud-polling printers (Star CloudPRNT / Epson SDP). These work from any device, including iPad, and let the server print the stamped invoice right after `post_sale`.
  2. LAN HTTP SDKs (Epson ePOS JS / Star WebPRNT).
  3. WebUSB/Web Serial on Chrome desktop.
  4. QZ Tray for legacy USB/Windows printers.
- **Cash drawer:** the drawer usually hangs off the printer's RJ11/12 port and opens via the ESC/POS pulse (`ESC p`) sent through the same transport. Log every open in `audit_events`, especially no-sale opens.
- **Barcode/IMEI scanners:**
  - USB or Bluetooth HID "keyboard wedge" scanners work in every browser, including iPad, without any device API.
  - Detect them by keystroke timing plus a configured suffix (Enter), and keep a focused capture input.
  - IMEIs are 15 digits with a Luhn check digit; validate on scan (general knowledge, not sourced here).
- **Label printers:** ZPL (Zebra) via Browser Print or raw TCP 9100 from a local bridge. TSPL (TSC, Xprinter labels) via WebUSB or QZ Tray. Generating label images server-side again avoids Arabic font issues on the printer.
- **Customer display:**
  - On a Chrome PC with a second monitor, open a popup placed on the secondary screen via the Window Management API and sync it via BroadcastChannel.
  - On iPad, or as a separate tablet, subscribe a second device to the register's private Realtime Broadcast topic.

### Gaps
- The 2026 status of Web Serial on Android Chrome: the Chrome article only mentions the WebUSB polyfill path.
- QZ Tray licensing terms for multi-tenant SaaS distribution are unconfirmed.
- Not checked: which printers common in the Saudi market (Xprinter, Sunmi built-in printers, Epson TM-m30III, Star mC-Print3) support CloudPRNT/SDP. Android POS terminals with built-in printers (e.g. Sunmi), popular in KSA, were not researched.
- No primary source was gathered on HID scanner detection or IMEI check-digit rules.

## 6. Reporting and performance: aggregates, materialized views, pg_cron, read replicas, dashboard request budgets, Arabic product search

### Takeaway
Materialized views can't carry RLS. Tenant-facing reports should therefore read tenant-keyed summary tables, maintained either inside commands (same transaction) or by Supabase Cron/pg_cron jobs (≤8 concurrent, ≤10 minutes each recommended), and exposed with normal RLS. Read replicas serve only Data API GET traffic (not Auth, Storage or Realtime) with async lag, and Supabase recommends them only after vertical scaling. For Arabic search:
- Postgres ships an Arabic Snowball stemmer, added upstream in 2018; most likely first released in PG 12.
- pg_trgm treats Arabic letters as word characters only under a UTF-8-aware LC_CTYPE. Verify with `show_trgm()`.
- App-level Arabic normalization is still needed.

### Cited Findings
- Materialized views can't use RLS, so anon and authenticated see every row (lint `materialized_view_in_api`, 0016). — [Supabase: Database Advisors](https://supabase.com/docs/guides/database/database-advisors)
- Supabase Cron is built on `pg_cron`. Jobs live in `cron.job`, with history in `cron.job_run_details`.
  - "we recommend no more than 8 Jobs run concurrently", and each Job "should run no more than 10 minutes".
  - Schedules range "anywhere from every second to once a year".
  - Jobs can be SQL snippets, database functions ("zero network latency") or HTTP requests, e.g. to Edge Functions.
  
  — [Supabase: Cron](https://supabase.com/docs/guides/cron)
- Read replicas:
  - "Replication is asynchronous". A load balancer geo-routes Data API `GET` requests, and non-GET requests go to the primary. Each replica also has dedicated endpoints.
  - Custom domains bypass the load balancer.
  - Auth, Storage and Realtime can't use replicas.
  - Supabase "recommends not scaling until CPU is sustained above 70%". Replicas are the right choice once at 16XL, unless you need isolation or geo-distribution.
  
  — [Supabase: Read Replicas](https://supabase.com/docs/guides/platform/read-replicas)
- RLS performance guidance applies to reports too: add explicit filters in queries, index the policy columns. — [Supabase: RLS performance](https://supabase.com/docs/guides/database/postgres/row-level-security-performance)
- Arabic full-text search:
  - A September 2018 PostgreSQL commit synced Snowball and added stemmers for Arabic, Indonesian, Irish, Lithuanian, Nepali and Tamil, all working in UTF8. — [pgsql-committers, 2018-09-24](https://www.postgresql.org/message-id/E1g4YQa-0003tf-Gr%40gemulon.postgresql.org)
  - PG 12's `snowball_create.sql` defines an `arabic` configuration on the `arabic_stem` dictionary. — [PostgreSQL 12 snowball_create.sql (package mirror)](https://gemfury.com/abcfy2/deb:postgresql-12/-/content/usr/share/postgresql/12/snowball_create.sql)
  - Snowball dictionaries are documented in [PostgreSQL: Dictionaries](https://www.postgresql.org/docs/current/textsearch-dictionaries.html).
- pg_trgm and locale:
  - Tom Lane: "pg_trgm uses the locale's definition of 'alpha', 'digit', etc. In C locale only basic ASCII letters and digits will be recognized as word constituents." — [pgsql-hackers, 2010](https://www.postgresql.org/message-id/14274.1274968540%40sss.pgh.pa.us)
  - Tatsuo Ishii reported the same multibyte test working under a UTF-8 locale and failing under C. — [pgsql-hackers, 2010](https://www.postgresql.org/message-id/20100528.094014.35036383.t-ishii%40sraoss.co.jp)
  - A later report on macOS shows Chinese characters dropped with `lc_ctype='C'`, attributed to libc `iswalpha()`. — [pgsql-general report](https://postgresql.org/message-id/31ad828c-7926-41d7-b54e-6d3c79cc2a03.dege.zzz%40alibaba-inc.com)

### Inferences
- **Summary tables:**
  - Maintain `daily_sales(tenant_id, branch_id, business_date, gross, vat, discounts, cogs, tx_count)` and `daily_payments(... tender ...)` with `insert … on conflict do update` inside `post_sale`/`refund`, in the same transaction. The branch-level EGS lock already serializes these, so there is little added contention.
  - Use pg_cron only for heavier, non-urgent rollups (monthly P&L, slow-movers, aging), written into tenant-keyed tables with RLS.
  - Avoid materialized views in exposed schemas. If used, keep them in `private` and serve them via SECURITY DEFINER RPCs that filter by tenant.
- **Dashboard request budget:** one RPC per screen (e.g. `api.dashboard(tenant, branch, range)` returning all KPI tiles as JSON) rather than N parallel table queries. Under RLS each query re-evaluates policies, and every request pays the API round-trip; with no in-Kingdom region, that is Mumbai or Frankfurt latency (see section 7).
- **Product search design:**
  - Exact lookups first: unique btree on `(tenant_id, barcode)` and `(tenant_id, imei)`.
  - Then a trigram GIN index on a generated, normalized `search_text`: Arabic name, English name, brand, model, SKU.
  - Normalization: unify أ/إ/آ to ا, ى to ي, ة to ه; strip tashkeel and tatweel (ـ); convert Arabic-Indic digits to ASCII; lowercase Latin.
  - Mixed queries like "ايفون 15 برو" are short and mixed-script. Trigram similarity suits them better than stemming; reserve the `arabic` FTS config for long descriptions.
  - Verify on the actual Supabase database that `select show_trgm('سامسونج')` returns trigrams before relying on pg_trgm.

### Gaps
- The LC_CTYPE/collation of new Supabase databases was not verified, and neither was whether the `unaccent` dictionary handles Arabic diacritics.
- No published dashboard latency budgets or request counts from POS vendors were found.
- Read-replica pricing and minimum compute were not captured.

## 7. Operations: environments, migrations/CI, branching, backups/PITR, regions and Saudi data residency, observability, rate limiting and bot protection, secrets

### Takeaway
A small team can run dev (local CLI), staging (a persistent branch) and prod on Supabase. Migrations carry the explicit GRANTs now required, and pgTAP runs in CI. Prod needs:
- PITR: 2-minute RPO, about $100/month for 7 days of retention;
- a separate backup of Storage objects, because database backups don't include them.

Data residency is the hard constraint:
- Supabase lists no Middle East region, and the region can't be changed after creation.
- In-Kingdom hyperscaler regions exist: Google Cloud Dammam via CNTXT, Oracle Jeddah and Riyadh. Azure Saudi Arabia East and AWS Saudi Arabia were announced for November and December 2026 respectively; neither launch was confirmed in the sources found.
- Saudi PDPL currently allows transfers with safeguards (2024 regulation and SCCs). An October 2026 SDAIA draft would expressly require storing personal data in the Kingdom.

### Cited Findings
**Environments and CI**
- Branching:
  - Preview branches are "ephemeral" and deleted on PR merge or close. Persistent branches are recommended "for staging, QA, or development".
  - "By default, new branches do not start with any data or storage objects", so use seed files or the dashboard's "Include data" option.
  - Auth secrets (OAuth, SMTP) become placeholders on new branches.
  - The merge deployment workflow is clone, pull migrations, health check (≤2 min), configure from `config.toml` (GitHub only), migrate, seed (persistent branches must opt in), then deploy Edge Functions.
  - Dashboard (git-less) branching is "currently in beta".
  
  — [Supabase: Branching](https://supabase.com/docs/guides/deployment/branching)
- CI runs pgTAP with `supabase test db` in GitHub Actions on every PR (`supabase/setup-cli@v1`, then `supabase start`). — [Supabase: Testing overview](https://supabase.com/docs/guides/local-development/testing/overview)
- Put the GRANT statements in the same migration as `ENABLE RLS` and the policies. Tables created through the SQL editor, migrations, the CLI, MCP or AI tools all need explicit grants. — [Supabase changelog #45329](https://supabase.com/changelog/45329-breaking-change-tables-not-exposed-to-data-and-graphql-api-automatically)

**Backups and PITR**
- Daily backups are kept 7 days (Pro), 14 days (Team) and up to 30 days (Enterprise). Free has no automatic backups: use `supabase db dump` and keep off-site copies.
- PITR:
  - Works with "up to seconds of granularity". WAL is backed up every 2 minutes, so the worst-case RPO is 2 minutes.
  - Prices: 7 days ≈ $100/month ($0.137/h), 14 days ≈ $200/month, 28 days ≈ $400/month.
  - Enabling PITR stops daily backups.
- Restores:
  - The project is inaccessible during a restore, and downtime grows with database size. Restore to a new project to keep the current data.
  - Custom role passwords must be reset afterwards.
  - Database backups exclude Storage objects; only their metadata is included.
- Projects on Postgres ≥15.8.1.079 use physical backups.

— [Supabase: Backups](https://supabase.com/docs/guides/platform/backups)

**Regions and residency**
- Supabase specific regions (all AWS codes): us-west-1, us-west-2, us-east-1, us-east-2, ca-central-1, eu-west-1/2/3, eu-central-1 (Frankfurt), eu-central-2 (Zurich), eu-north-1, ap-south-1 (Mumbai), ap-southeast-1, ap-northeast-1/2, ap-southeast-2, sa-east-1.
  - No UAE, Bahrain or Saudi region is listed.
  - General (multi-country) regions aren't supported for read replicas.
  - "A region can't be changed after selection".
  - Region choice is a data-location control, "not proof of regulatory compliance".
  
  — [Supabase: Regions](https://supabase.com/docs/guides/platform/regions)
- Self-hosted Supabase is documented, including the new API keys and asymmetric auth for self-hosting. — [Supabase: Self-hosted auth keys](https://supabase.com/docs/guides/self-hosting/self-hosted-auth-keys)
- **Google Cloud Dammam (me-central2):** opened November 2023. KSA-based customers must buy through the exclusive reseller CNTXT; non-Saudi organizations can deploy there under local rules. — [Google Cloud: Dammam region access](https://docs.cloud.google.com/docs/dammam-region-access); [Google Cloud press, 2023-11-15](https://www.googlecloudpresscorner.com/2023-11-15-Google-Cloud-Expands-Regional-Presence-with-Opening-of-Dammam-Cloud-Region-Forecast-to-Boost-Economy-by-USD-109-Billion-by-2030)
- **Oracle:** Jeddah region since 2020; Riyadh is a second Saudi region. — [Oracle: Riyadh region](https://www.oracle.com/sa/cloud/cloud-regions/riyadh/); [Oracle press, 2020](https://www.oracle.com/ae/news/announcement/oracle-second-generation-cloud-region-2020-07-20)
- **Microsoft Azure:**
  - February 2026: customers could run workloads in the Saudi Arabia region from Q4 2026.
  - August 2026: "Saudi Arabia East" was announced as available in November 2026, in the Eastern Province with 3 availability zones.
  - No GA confirmation was found as of 2026-12-06.
  
  — [Microsoft, Feb 2026](https://news.microsoft.com/source/emea/2026/02/microsoft-confirms-saudi-arabia-datacenter-region-available-for-customers-to-run-cloud-workloads-from-q4-2026/); [Microsoft, Aug 2026](https://news.microsoft.com/source/emea/2026/08/microsoft-announces-saudi-arabia-east-datacenter-region-will-be-available-in-november-2026/)
- **AWS:** a Saudi region with 3 AZs and more than $5.3B of investment was announced in March 2024. At LEAP 2026 it was "on track to launch in December 2026". No opening was confirmed as of 2026-12-06. — [AWS press, Mar 2024](https://press.aboutamazon.com/2024/3/aws-to-launch-an-infrastructure-region-in-the-kingdom-of-saudi-arabia); [Zawya: AWS KSA region to open in December](https://www.zawya.com/en/business/ai-shaping-digital-future/aws-cloud-infrastructure-region-in-saudi-arabia-to-open-in-december-473652)
- **PDPL:**
  - SDAIA's updated Regulation on Personal Data Transfer outside the Kingdom took effect on 1 September 2024. It requires safeguards such as standard contractual clauses (the first SCCs were issued at the same time) and risk assessments in some cases. — [Baker McKenzie](https://insightplus.bakermckenzie.com/bm/data-technology/saudi-arabia-updates-data-transfer-regulations-and-introduces-the-first-set-of-standard-contractual-clauses); [Mayer Brown, Oct 2024](https://www.mayerbrown.com/en/insights/publications/2024/10/updates-to-saudi-arabias-personal-data-protection-regulations-sccs-guidelines-and-more)
  - On 6 October 2026, SDAIA opened consultation on draft amendments, including "an express requirement in Article 23 for controllers to store personal data within the Kingdom" while still permitting transfers under the PDPL. Adoption was not confirmed. — [Clyde & Co, Oct 2026](https://www.clydeco.com/en/insights/2026/10/sdaia-publishes-draft-amendments-to-the-pdpl); [Akin Gump](https://www.akingump.com/en/insights/alerts/saudi-data-and-ai-authority-proposes-amendments-to-implementing-regulations-of-the-pdpl-10-key-proposed-changes)

**Observability**
- Log Drains are available on Pro, Team and Enterprise. Destinations include Sentry, Datadog, Loki, S3, Axiom and Last9. Drains do not reduce Logs Ingest charges. — [Supabase: Log Drains](https://supabase.com/docs/guides/telemetry/log-drains); [Supabase blog: Log Drains on Pro](https://supabase.com/blog/log-drains-now-available-on-pro)
- Log retention depends on the plan. One usage page mentions retention shrinking to 24 h (paid plans) or 1 h (Free) in a degraded-allowance context. Exact standard retention was not confirmed. — [Supabase: Manage Logs usage](https://supabase.com/docs/guides/platform/manage-your-usage/logs)
- Sentry:
  - `Sentry.instrumentSupabaseClient(client)` needs Sentry JS SDK ≥9.14.0; older SDKs use `@supabase/sentry-js-integration`.
  - Filter Supabase REST URLs out of the fetch/HTTP integrations to avoid duplicate spans.
  - Trace correlation with Supabase logs needs supabase-js ≥2.106.0.
  
  — [Supabase: Sentry integration](https://supabase.com/docs/guides/monitoring-troubleshooting/sentry-monitoring); [Sentry docs: Supabase integration](https://docs.sentry.io/platforms/javascript/guides/connect/configuration/integrations/supabase/)

**Rate limiting and bot protection**
- Supabase's official example rate-limits Edge Functions with Upstash Redis (HTTP client), optionally keyed on the Supabase Auth user id. — [Supabase: Rate limiting Edge Functions](https://supabase.com/docs/guides/functions/examples/rate-limiting)
- Auth CAPTCHA (hCaptcha or Cloudflare Turnstile) is enabled under Authentication > Bot and Abuse Protection and covers sign-up, sign-in and password-reset forms. The client passes `options: { captchaToken }`. For Turnstile local testing, add localhost to the allowlist. — [Supabase: Auth CAPTCHA](https://supabase.com/docs/guides/auth/auth-captcha)

**Secrets**
- Publishable keys go in clients. Secret keys belong to backend components only and are blocked in browsers. Legacy anon/service_role keys are deprecated in "early 2027". — [Supabase: API keys](https://supabase.com/docs/guides/api/api-keys)
- Edge Function secrets: 100 per project, 48 KiB each, names must not start with `SUPABASE_`. — [Supabase: Edge Functions limits](https://supabase.com/docs/guides/functions/limits)

### Inferences
- **Environment layout for a 2–4 person team:**
  - local `supabase start` for development;
  - a persistent "staging" branch with a seed tenant (or a separate staging project);
  - prod.
  
  Run pgTAP and type generation on every PR. Fail CI on new ERROR-level advisor lints. Add GRANTs to every migration that creates a table.
- **Prod baseline:** Pro plan, PITR 7 days, Log Drains to Sentry or S3, and a nightly job copying the Storage bucket (product images, receipts, ZATCA XML archives) off-platform, since DB backups exclude Storage objects. ZATCA XML and QR artifacts should arguably also be stored in the database or archived redundantly.
- **Residency decision tree:**
  1. If the PDPL draft's in-Kingdom storage requirement is adopted, or a customer (government, enterprise) demands it, hosted Supabase cannot comply today (no KSA region). The options are self-hosting Supabase on an in-Kingdom cloud (Oracle, Google Dammam via CNTXT, Azure or AWS once live), or waiting for Supabase to add a KSA region on AWS, which is speculative.
  2. Otherwise choose Frankfurt or Mumbai and document the transfer basis (SCCs, risk assessment).
  
  Latency matters because PIXA routes every write through a server command, and printing waits on ZATCA stamping.
- **Public storefront:**
  - Put the anonymous order path (`place_online_order`) behind an Edge Function that verifies Turnstile, rate-limits per IP and per phone via Upstash, then calls the DB command with the secret key, passing tenant/store explicitly.
  - Serve catalog reads through a storefront-safe schema or views (no cost columns).
  - If anonymous sign-ins are used for carts, policies must check the `is_anonymous` claim, because anonymous users share the `authenticated` role (lint 0012).

### Gaps
- No measured latency from Riyadh/Jeddah to Supabase's Mumbai or Frankfurt regions was found.
- Supabase branching pricing (per-branch compute billing) wasn't captured.
- Whether Supabase plans a Middle East or KSA region was not found.
- Alibaba Cloud and Huawei Cloud Saudi regions were not researched.
- Exact log retention per plan needs confirmation from the pricing page.

## 8. Front end: Arabic-first RTL i18n, ICU MessageFormat, CSS logical properties, digits/dates/Hijri, screen registry, TanStack Query, forms, accessibility

### Takeaway
The 2026 toolchain supports Arabic-first well:
- shadcn/ui gained first-class RTL in January 2026. Its CLI rewrites physical utilities to logical ones (`ml-4` to `ms-4`, `text-left` to `text-start`, `left-*` to `start-*`).
- ICU MessageFormat is native in FormatJS (react-intl) and Lingui; react-i18next needs a plugin for it.
- `Intl` handles digits and calendars, but the defaults are subtle. Under current CLDR 48, `ar-SA` defaults to Arabic-Indic digits and the Gregorian calendar, and formats SAR as "ر.س.‏" rather than the new U+20C1 riyal sign.

So set the numbering system and calendar explicitly (`ar-SA-u-nu-latn`, `calendar:'islamic-umalqura'`) and handle the riyal glyph yourself in fonts and print images.

### Cited Findings
- **shadcn/ui RTL (January 2026):**
  - Setting `rtl: true` in `components.json` makes the CLI convert physical classes to logical ones when components are added (`ml-4` to `ms-4`, `text-left` to `text-start`, `left-*/right-*` to `start-*/end-*`).
  - There is a `--rtl` flag on project creation, with setup guides for Vite, Next.js and TanStack Start.
  - Existing components need a migration command and manual review.
  - Directional icons need manual handling, e.g. `rtl:rotate-180`.
  
  — [shadcn/ui: RTL](https://ui.shadcn.com/docs/rtl); [shadcn/ui changelog: RTL (2026-01)](https://ui.shadcn.com/docs/changelog/2026-01-rtl); [shadcn/ui: RTL with Vite](https://ui.shadcn.com/docs/rtl/vite)
- **i18n libraries:**
  - react-intl (FormatJS) is ICU-first: plurals, select, rich text. It is the largest of the compared libraries, with bundle estimates around 14–20 kB.
  - Lingui compiles ICU messages via macros at build time and has the smallest runtime.
  - react-i18next uses its own key format and needs an ICU plugin.
  - Migration between Lingui and FormatJS is easy because both use ICU.
  - Bundle and download figures vary widely across sources.
  
  — [Tolgee: React i18n libraries comparison](https://tolgee.io/blog/react-i18n-libraries-comparison); [Locize: react-intl vs react-i18next](https://www.locize.com/blog/react-intl-vs-react-i18next); [FormatJS: Migrate from Lingui](https://formatjs.github.io/docs/guides/migrate-from-lingui)
- **Digits and calendars:**
  - Force Latin digits with `numberingSystem:'latn'` or the locale extension `ar-SA-u-nu-latn`. — [MDN: Intl.Locale numberingSystem](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Intl/Locale/numberingSystem)
  - Older ICU locale data for `ar_SA` set the default calendar to `islamic-umalqura` and the numbering to `arab`. — [Apple ICU-66109: ar_SA.txt](https://opensource.apple.com/source/ICU/ICU-66109/icuSources/data/locales/ar_SA.txt.auto.html)
  - The CLDR 48 Arabic delta chart records later changes. — [CLDR 48 delta: ar](https://www.unicode.org/cldr/charts/48/delta/ar.html)
- **Saudi riyal sign:**
  - Proposed by the Saudi Central Bank and encoded at U+20C1 in Unicode 17.0 (September 2025). It is not U+FDFC, and font vendors are advised not to map U+FDFC to the new sign.
  - Font coverage is still in progress. A third-party font maps U+20C1 plus a legacy private-use code point (U+E900) for pre-Unicode-17 systems.
  
  — [Unicode blog, Mar 2025](https://blog.unicode.org/2025/03/support-for-new-saudi-riyal-currency.html); [Unicode L2/25-076](https://www.unicode.org/L2/L2025/25076-sew-recommendations-saudi-riyal.pdf); [Wikipedia: Saudi riyal sign](https://en.wikipedia.org/wiki/Saudi_riyal_sign); [Saudi-Riyal-Font README](https://cdn.jsdelivr.net/npm/@emran-alhaddad/saudi-riyal-font@1.1.0/README.md)
- **TanStack Query:**
  - Default `networkMode: 'online'` pauses queries and mutations without a connection; `offlineFirst` and `always` are alternatives. — [TanStack Query: Network mode](https://tanstack.com/query/latest/docs/framework/react/guides/network-mode)
  - Persisted paused mutations need `setMutationDefaults` plus `resumePausedMutations()` after rehydration. — [TanStack Query v4 offline example](https://tanstack.com/query/v4/docs/framework/react/examples/offline)

### Inferences
- **Local empirical check** (not a web source; Node v26.0.0, ICU 78.3, CLDR 48.0, Unicode 17.0, run 2026-12-06):

  | Locale | Number output | Default calendar |
  |---|---|---|
  | `ar` | `1,234,567.89` (Latin) | — |
  | `ar-SA` | `١٬٢٣٤٬٥٦٧٫٨٩` (Arabic-Indic, `nu: arab`) | `gregory` |
  | `ar-EG` | Arabic-Indic | — |
  | `ar-AE` | Latin | — |

  Also observed:
  - `ar-SA` date formatting returned `gregory`, not `islamic-umalqura`. This contradicts the older ICU data above, so always pass `calendar` explicitly.
  - `Intl.NumberFormat('ar-SA',{style:'currency',currency:'SAR'})` produced `‏١٬٢٣٤٫٥٠ ر.س.‏`; CLDR does not yet emit U+20C1. Use a custom currency formatter that emits U+20C1 with a font that has the glyph, and fall back to "ر.س" or "SAR" where it's missing, e.g. thermal printer code pages (hence image printing).
  - Browsers ship their own ICU versions, so verify in the target Chrome/Safari builds.
- **Digits policy:** use Latin digits in the POS UI by default (`ar-SA-u-nu-latn`). IMEIs, barcodes, prices and phone numbers must be unambiguous and match scanners. Offer Arabic-Indic digits as a tenant/user preference for printed customer documents. Normalize Arabic-Indic and Persian digits typed into inputs to ASCII before validation and storage.
- **Dates:** store UTC timestamps plus a `business_date` computed server-side in `Asia/Riyadh`. Display Gregorian as primary and Hijri (umalqura) as optional secondary on invoices and reports where customers expect it.
- **Single screen registry:** one typed array of screen definitions drives routes, sidebar menus, document titles, breadcrumbs and command-palette entries. Each definition holds id, path, lazy component, title message id, icon, `requiredPermission`, `requiredFeature` (plan entitlement) and `branchScoped`. The same `permission_key` and `feature_key` catalogs are used by the server helpers (section 2), so UI gating and server enforcement can't drift.
- **Data layer:**
  - TanStack Query is for reads: keys namespaced by `tenant/branch`, invalidated by Realtime Broadcast events from commands.
  - Commands go through a thin `useCommand(name)` wrapper that mints the idempotency key once per user intent, persists it until a definitive response, and retries safely. This is the same wrapper a later offline outbox would reuse.
  - Keep `networkMode:'online'` for commands: the POS must not pretend success offline.
- **CSS:** use only logical utilities (`ms/me/ps/pe/start/end`, `text-start`) and set `dir` on `<html>` from the active locale. For LTR fragments inside Arabic text (IMEI, SKU, English model names), use `dir="ltr"` / `<bdi>` isolation.

### Gaps
- No primary sources were gathered on form validation (e.g. Zod v4 vs Valibot; React Hook Form vs TanStack Form) or on accessibility practice for RTL (Radix/shadcn ARIA behaviour, screen-reader testing in Arabic).
- Tailwind v4 logical-property utilities were confirmed only indirectly, via shadcn's RTL changelog.
- The current default numbering system and calendar for `ar-SA` in Chrome and Safari 2026 builds was not checked directly. The Node/CLDR 48 result above is a proxy.
