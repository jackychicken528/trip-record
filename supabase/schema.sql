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
