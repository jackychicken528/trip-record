import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { prepareRailSave } from '../src/lib/railSave.js';
import { request } from '../test-support/railFixtures.js';

// Execute the actual additive migration against PostgreSQL, including RLS,
// rather than checking SQL strings or substituting a simulated transaction.
test('Supabase migration executes atomic saves, retry receipts, conflicts and owner RLS in PostgreSQL', async t => {
  const db = new PGlite(); t.after(() => db.close());
  await db.exec('create role anon');
  await db.exec(await readFile(new URL('../supabase/schema.sql', import.meta.url), 'utf8'));
  await db.exec(await readFile(new URL('../supabase/migrations/20261020_rail_journeys.sql', import.meta.url), 'utf8'));
  await db.exec(`create table public."custom-rail-records" (like public.trip_record_records including all);
    alter table public."custom-rail-records" enable row level security;
    create policy "owner" on public."custom-rail-records" for all to anon
      using (owner_id=public.trip_record_request_owner_id()) with check (owner_id=public.trip_record_request_owner_id());
    grant select, insert, update, delete on public."custom-rail-records" to anon;`);
  await db.exec("grant usage on schema public to anon; grant select, insert, update, delete on public.trip_record_records to anon; set role anon; set request.headers = '{\"x-trip-record-owner\":\"alice\"}'");
  const user = { id: 'alice', email: 'local@trip-record' };
  const input = request(); const prepared = prepareRailSave({}, input, user);
  const save = async (value = input, mutation = prepared, table = 'trip_record_records') => {
    const { rows } = await db.query('select public.trip_record_save_rail_journey($1,$2::jsonb,$3::jsonb,$4::jsonb) as result',
      [table, JSON.stringify(value), JSON.stringify(mutation.changes), JSON.stringify(mutation.result)]);
    return rows[0].result;
  };
  assert.deepEqual(await save(input, prepared, 'custom-rail-records'), prepared.result);
  assert.equal((await db.query('select * from "custom-rail-records" where store_name=\'Trip\'')).rows.length, 1);
  assert.deepEqual(await save(), prepared.result);
  assert.deepEqual(await save(), prepared.result);
  assert.equal((await db.query("select * from trip_record_records where store_name='Trip'")).rows.length, 1);
  const updatedInput = { ...request(), journeyId: prepared.result.journey.id, expectedJourneyVersion: prepared.result.journey.updated_date,
    expectedTrips: prepared.result.trips.map(trip => ({ id: trip.id, version: trip.updated_date })) };
  const stores = { Trip: prepared.result.trips, RailJourney: [prepared.result.journey] };
  const updated = prepareRailSave(stores, updatedInput, user);
  await db.query("update trip_record_records set data=jsonb_set(data,'{updated_date}','\"newer\"'::jsonb) where store_name='Trip'");
  await assert.rejects(save(updatedInput, updated), /列車已變更/);
  const before = (await db.query('select * from trip_record_records order by store_name, record_id')).rows;
  const badInput = { ...request(), allowDuplicates: true };
  const bad = prepareRailSave({}, badInput, user);
  bad.changes.trips.push({ ...bad.changes.trips[0], id: crypto.randomUUID(), user_id: 'bob' });
  await assert.rejects(save(badInput, bad), /ownership/);
  assert.deepEqual((await db.query('select * from trip_record_records order by store_name, record_id')).rows, before);
  await db.exec("set request.headers = '{\"x-trip-record-owner\":\"bob\"}'");
  assert.equal((await db.query('select * from trip_record_records')).rows.length, 0);
  await assert.rejects(save(updatedInput, updated), /ownership/);
});

test('real Supabase client adapter persists via the RPC and a lost response retries without falling back or duplicating trains', async t => {
  const { loadLocalDb } = await import('../test-support/loadLocalDb.js');
  const { A, B } = await import('../test-support/railFixtures.js');
  const pg = new PGlite(); t.after(() => pg.close());
  await pg.exec('create role anon');
  await pg.exec(await readFile(new URL('../supabase/schema.sql', import.meta.url), 'utf8'));
  await pg.exec(await readFile(new URL('../supabase/migrations/20261020_rail_journeys.sql', import.meta.url), 'utf8'));
  await pg.exec("grant usage on schema public to anon; grant select, insert, update, delete on trip_record_records to anon; set role anon; set request.headers = '{\"x-trip-record-owner\":\"adapter\"}'");
  const originalFetch = globalThis.fetch; t.after(() => { globalThis.fetch = originalFetch; });
  let rpcCalls = 0; let loseResponse = true;
  globalThis.fetch = async (url, options = {}) => {
    assert.equal(options.headers['x-trip-record-owner'], 'adapter');
    const parsed = new URL(url);
    if (parsed.pathname.endsWith('/rpc/trip_record_save_rail_journey')) {
      rpcCalls++;
      const body = JSON.parse(options.body);
      const { rows } = await pg.query('select trip_record_save_rail_journey($1,$2::jsonb,$3::jsonb,$4::jsonb) as result',
        [body.record_table, JSON.stringify(body.save_request), JSON.stringify(body.prepared_changes), JSON.stringify(body.save_result)]);
      if (loseResponse) { loseResponse = false; throw new TypeError('response lost after commit'); }
      return Response.json(rows[0].result);
    }
    const store = parsed.searchParams.get('store_name')?.slice(3);
    if (options.method === 'POST') {
      const row = JSON.parse(options.body);
      await pg.query('insert into trip_record_records(owner_id,store_name,record_id,data) values ($1,$2,$3,$4::jsonb)',
        [row.owner_id,row.store_name,row.record_id,JSON.stringify(row.data)]);
      return Response.json([row]);
    }
    const { rows } = await pg.query('select data from trip_record_records where store_name=$1', [store]);
    return Response.json(rows);
  };
  const db = await loadLocalDb({ VITE_SUPABASE_URL: 'https://supabase.test', VITE_SUPABASE_ANON_KEY: 'test', VITE_SUPABASE_OWNER_ID: 'adapter' });
  const input = request();
  await assert.rejects(db.railJourneys.save(input), /response lost/);
  const result = await db.railJourneys.save(input);
  assert.equal(result.trips.length, 1); assert.equal(rpcCalls, 1);
  assert.equal((await db.entities.Trip.list()).length, 1);
  const favorite = await db.entities.RailFavoriteRoute.create({ origin: A, destination: B, vias: [] });
  assert.equal((await db.entities.RailFavoriteRoute.create({ origin: A, destination: B, vias: [] })).id, favorite.id);
});

test('server adapter never sends an uncertain rail save to IndexedDB', async t => {
  const { loadLocalDb } = await import('../test-support/loadLocalDb.js');
  const oldFetch = globalThis.fetch; const oldIndexedDb = globalThis.indexedDB;
  let localOpens = 0; let posts = 0;
  globalThis.indexedDB = { open() { localOpens++; throw new Error('unexpected fallback'); } };
  globalThis.fetch = async (_url, options) => { assert.equal(options.method, 'POST'); posts++; throw new TypeError('connection lost'); };
  t.after(() => { globalThis.fetch = oldFetch; globalThis.indexedDB = oldIndexedDb; });
  const db = await loadLocalDb();
  await assert.rejects(db.railJourneys.save(request()), /connection lost/);
  assert.equal(posts, 1); assert.equal(localOpens, 0);
});
