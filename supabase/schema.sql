create table if not exists public.trip_record_records (
  owner_id text not null,
  store_name text not null,
  record_id text not null,
  data jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (owner_id, store_name, record_id)
);

create index if not exists trip_record_records_store_idx
  on public.trip_record_records (owner_id, store_name);

create or replace function public.set_trip_record_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists set_trip_record_records_updated_at on public.trip_record_records;

create trigger set_trip_record_records_updated_at
before update on public.trip_record_records
for each row
execute function public.set_trip_record_updated_at();

create or replace function public.trip_record_request_owner_id()
returns text
language sql
stable
as $$
  select nullif(current_setting('request.headers', true)::json ->> 'x-trip-record-owner', '');
$$;

alter table public.trip_record_records enable row level security;

drop policy if exists "trip record select" on public.trip_record_records;
drop policy if exists "trip record insert" on public.trip_record_records;
drop policy if exists "trip record update" on public.trip_record_records;
drop policy if exists "trip record delete" on public.trip_record_records;

create policy "trip record select"
on public.trip_record_records
for select
to anon
using (owner_id = public.trip_record_request_owner_id());

create policy "trip record insert"
on public.trip_record_records
for insert
to anon
with check (owner_id = public.trip_record_request_owner_id());

create policy "trip record update"
on public.trip_record_records
for update
to anon
using (owner_id = public.trip_record_request_owner_id())
with check (owner_id = public.trip_record_request_owner_id());

create policy "trip record delete"
on public.trip_record_records
for delete
to anon
using (owner_id = public.trip_record_request_owner_id());

create or replace function public.trip_record_public_share(share_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  share_row public.trip_record_records%rowtype;
  owner_label text;
  trip_rows jsonb;
  group_row jsonb;
begin
  select *
  into share_row
  from public.trip_record_records
  where store_name = 'TripShare'
    and data ->> 'token' = share_token
    and coalesce((data ->> 'enabled')::boolean, true) = true
  limit 1;

  if not found then
    return null;
  end if;

  owner_label := coalesce(share_row.data ->> 'created_by', '');

  select coalesce(jsonb_agg(data - 'user_id' - 'created_by' order by data ->> 'date', data ->> 'departure_time'), '[]'::jsonb)
  into trip_rows
  from public.trip_record_records
  where owner_id = share_row.owner_id
    and store_name = 'Trip'
    and data ->> 'trip_name' = share_row.data ->> 'group_name'
    and coalesce(data ->> 'trashed_at', '') = '';

  if coalesce((share_row.data ->> 'include_details')::boolean, true) then
    select data - 'user_id' - 'created_by'
    into group_row
    from public.trip_record_records
    where owner_id = share_row.owner_id
      and store_name = 'TripGroup'
      and data ->> 'name' = share_row.data ->> 'group_name'
    order by created_at desc
    limit 1;
  else
    group_row := null;
  end if;

  return jsonb_build_object(
    'share', jsonb_build_object(
      'token', share_row.data ->> 'token',
      'group_name', share_row.data ->> 'group_name',
      'enabled', coalesce((share_row.data ->> 'enabled')::boolean, true),
      'include_details', coalesce((share_row.data ->> 'include_details')::boolean, true),
      'created_date', share_row.data ->> 'created_date',
      'updated_date', share_row.data ->> 'updated_date',
      'owner_name', owner_label
    ),
    'trips', trip_rows,
    'group', group_row
  );
end;
$$;
