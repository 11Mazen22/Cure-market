-- The clients already subscribe to these operational tables, but tables not
-- present in supabase_realtime never emit an event. Add only missing tables;
-- this is safe to re-run and leaves existing publication membership intact.

do $migration$
declare
  table_name text;
begin
  foreach table_name in array array[
    'prescriptions',
    'inventory_state',
    'refill_requests',
    'return_requests',
    'DriverEarning'
  ]
  loop
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = table_name
    ) then
      execute format('alter publication supabase_realtime add table public.%I', table_name);
    end if;
  end loop;
end
$migration$;
