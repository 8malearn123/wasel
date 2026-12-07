-- What the app's port (pixa/src/backend) needs from the database besides the
-- M0 endpoints: the clock the screens count time from, and the error the
-- demo's port reports when the database cannot start in the browser.

-- ---------------------------------------------------------------------------
-- The clock as the app sees it (contracts 1.8). Screens compute «5 minutes
-- ago», today's date and the trial countdown from private.clock_now(), not
-- from the device. In the demo the two differ by offset_by (D25), and while
-- frozen the time stands still. In production offset_ms is 0 and frozen_at
-- null. private.clock is not readable by the API roles.
-- ---------------------------------------------------------------------------
create function private.clock_state() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(
    (select jsonb_build_object(
        'offset_ms', round(extract(epoch from c.offset_by) * 1000)::bigint,
        'frozen_at', c.frozen_at)
       from private.clock c
      where c.id),
    jsonb_build_object('offset_ms', 0, 'frozen_at', null)
  )
$$;

-- ---------------------------------------------------------------------------
-- api.get_clock · query
-- ---------------------------------------------------------------------------
create function api.get_clock(p jsonb) returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  ctx private.command_ctx;
begin
  perform private.check_fields(p, '{}'::text[]);
  ctx := private.begin_query('get_clock', p, 'user');
  return private.ok(private.clock_state());
end
$$;

grant execute on function api.get_clock(jsonb) to authenticated;
grant execute on function private.clock_state() to authenticated;

-- ---------------------------------------------------------------------------
-- 2.4: the demo's port cannot open its database (no IndexedDB, no memory,
-- the engine did not download). Made by the port, never raised in SQL.
-- ---------------------------------------------------------------------------
insert into private.error_catalog (key, message_ar, hint_ar, message_en, hint_en, source) values
  ('demo_unavailable', 'تعذّر تشغيل الديمو في هذا المتصفح.',
   'أعد تحميل الصفحة. وإن تكرر، فافتحه في نافذة غير خاصة أو في متصفح آخر.',
   'The demo could not start in this browser.',
   'Reload the page. If it happens again, open it outside a private window or in another browser.', 'port');
