-- Apply after schema.sql. SECURITY INVOKER preserves the existing owner RLS.
create or replace function public.trip_record_save_rail_journey(
  record_table text, save_request jsonb, prepared_changes jsonb, save_result jsonb
) returns jsonb language plpgsql security invoker set search_path = public as $$
declare
  owner_label text := public.trip_record_request_owner_id();
  receipt jsonb;
  current_record jsonb;
  expected jsonb;
  trip jsonb;
  journey jsonb := prepared_changes -> 'journey';
  operation jsonb := prepared_changes -> 'operation';
  expected_ids jsonb;
  current_ids jsonb;
begin
  if owner_label is null then raise exception 'Authentication required'; end if;
  if record_table is null or record_table = ''
    or to_regclass(format('public.%I', record_table)) is null then
    raise exception 'Invalid record table';
  end if;
  -- Serializes rail retries/updates for this owner, including first-time saves.
  perform pg_advisory_xact_lock(hashtextextended(owner_label || ':rail', 0));
  execute format('select data from public.%I where owner_id=$1 and store_name=''RailSaveOperation'' and data->>''operation_id''=$2 limit 1', record_table)
    into receipt using owner_label, save_request ->> 'operationId';
  if receipt is not null then
    if receipt ->> 'signature' <> operation ->> 'signature' then raise exception 'Rail operation conflict'; end if;
    return receipt -> 'result';
  end if;
  if journey ->> 'user_id' is distinct from owner_label or operation ->> 'user_id' is distinct from owner_label
    or operation ->> 'operation_id' is distinct from save_request ->> 'operationId'
    or operation -> 'result' is distinct from save_result
    or save_result -> 'journey' is distinct from journey then raise exception 'Invalid rail ownership or result'; end if;
  if save_request ->> 'journeyId' is not null then
    execute format('select data from public.%I where owner_id=$1 and store_name=''RailJourney'' and record_id=$2 for update', record_table)
      into current_record using owner_label, save_request ->> 'journeyId';
    if current_record is null or current_record ->> 'updated_date' is distinct from save_request ->> 'expectedJourneyVersion'
      or current_record ->> 'id' is distinct from journey ->> 'id' then
      raise exception using errcode='PT409', message='行程已變更，請重新載入後再預覽。';
    end if;
    select coalesce(jsonb_agg(e->>'trip_id' order by e->>'trip_id'), '[]'::jsonb) into current_ids from jsonb_array_elements(current_record -> 'entries') e;
  elsif save_request ->> 'replaceTripId' is not null then
    current_ids := jsonb_build_array(save_request ->> 'replaceTripId');
  else current_ids := '[]'::jsonb;
  end if;
  select coalesce(jsonb_agg(e->>'id' order by e->>'id'), '[]'::jsonb) into expected_ids from jsonb_array_elements(save_request -> 'expectedTrips') e;
  if current_ids is distinct from expected_ids then raise exception 'Incomplete rail versions'; end if;
  for expected in select * from jsonb_array_elements(save_request -> 'expectedTrips') loop
    execute format('select data from public.%I where owner_id=$1 and store_name=''Trip'' and record_id=$2 for update', record_table)
      into current_record using owner_label, expected ->> 'id';
    if current_record is null or coalesce(current_record ->> 'updated_date', current_record ->> 'created_date') is distinct from expected ->> 'version'
      or coalesce(current_record ->> 'trashed_at', '') <> '' then
      raise exception using errcode='PT409', message='列車已變更，請重新載入後再預覽。';
    end if;
  end loop;
  for trip in select * from jsonb_array_elements(prepared_changes -> 'trips') loop
    if trip ->> 'user_id' is distinct from owner_label then raise exception 'Invalid trip ownership'; end if;
    if not exists (select 1 from jsonb_array_elements(save_request -> 'expectedTrips') e where e ->> 'id' = trip ->> 'id') then
      execute format('select data from public.%I where owner_id=$1 and store_name=''Trip'' and record_id=$2', record_table)
        into current_record using owner_label, trip ->> 'id';
      if current_record is not null then raise exception 'Trip identity conflict'; end if;
    end if;
    execute format('insert into public.%I(owner_id,store_name,record_id,data) values($1,''Trip'',$2,$3) on conflict(owner_id,store_name,record_id) do update set data=excluded.data', record_table)
      using owner_label, trip ->> 'id', trip;
  end loop;
  execute format('insert into public.%I(owner_id,store_name,record_id,data) values($1,''RailJourney'',$2,$3) on conflict(owner_id,store_name,record_id) do update set data=excluded.data', record_table)
    using owner_label, journey ->> 'id', journey;
  execute format('insert into public.%I(owner_id,store_name,record_id,data) values($1,''RailSaveOperation'',$2,$3)', record_table)
    using owner_label, operation ->> 'id', operation;
  return save_result;
end;
$$;
