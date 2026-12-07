-- Test helpers, on both engines: the global setup runs this after the
-- migrations, as the schema owner. Never part of a migration, so production
-- has no way to move its clock (contracts 1.8).

-- Sets the clock: frozen at a moment, or real time shifted by an offset. With
-- no arguments, back to real time (harness.ts calls this after every test).
create function private.set_clock(p_frozen_at timestamptz default null, p_offset interval default interval '0')
returns timestamptz
language plpgsql security definer set search_path = ''
as $$
begin
  update private.clock c set frozen_at = p_frozen_at, offset_by = p_offset where c.id;
  return private.clock_now();
end
$$;
