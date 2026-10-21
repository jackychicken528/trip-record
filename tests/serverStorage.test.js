import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { tripRecordStoragePlugin } from '../server/tripRecordStoragePlugin.js';

async function startStorage(t, hook) {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'trip-record-autosave-'));
  const previousDir = process.env.TRIP_RECORD_DATA_DIR;
  let plugin;
  try {
    process.env.TRIP_RECORD_DATA_DIR = dataDir;
    plugin = tripRecordStoragePlugin();
  } finally {
    if (previousDir === undefined) delete process.env.TRIP_RECORD_DATA_DIR;
    else process.env.TRIP_RECORD_DATA_DIR = previousDir;
  }
  let handler;
  plugin[hook]({ middlewares: { use: middleware => { handler = middleware; } } });
  const server = createServer((req, res) => handler(req, res, () => { res.statusCode = 404; res.end(); }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await rm(dataDir, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.address().port}/api/trip-record`;
  const registration = await fetch(`${base}/auth/register`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'autosave@example.test', password: 'test-password' }),
  });
  assert.equal(registration.status, 201);
  const cookie = registration.headers.get('set-cookie').split(';')[0];
  const request = async (resource, method = 'GET', data) => fetch(`${base}/${resource}`, {
    method, headers: { 'Content-Type': 'application/json', Cookie: cookie },
    ...(data === undefined ? {} : { body: JSON.stringify(data) }),
  });
  return Object.assign(request, { base, dataDir });
}

test('dev and preview storage preserve concurrent autosaves across trips and fields', async t => {
  for (const hook of ['configureServer', 'configurePreviewServer']) {
    await t.test(hook, async t => {
      const request = await startStorage(t, hook);
      const trips = await Promise.all(Array.from({ length: 8 }, async (_, index) => {
        const response = await request('Trip', 'POST', {
          date: '2026-10-16', category: '普通', service_name: `Train ${index}`,
          departure_station: 'A', arrival_station: 'B',
        });
        assert.equal(response.status, 201);
        return response.json();
      }));
      const saves = await Promise.all(trips.map(trip => request(`Trip/${trip.id}`, 'PATCH', { notes: `Saved ${trip.id}` })));
      saves.forEach(response => assert.equal(response.status, 200));
      const response = await request('Trip');
      const records = await response.json();
      assert.equal(records.length, 8);
      records.forEach(trip => assert.equal(trip.notes, `Saved ${trip.id}`));

      const patches = { notes: 'Latest notes', fare: '25', fare_currency: 'GBP', route: 'Main line', seat_number: '12A' };
      await Promise.all(Object.entries(patches).map(([key, value]) => request(`Trip/${trips[0].id}`, 'PATCH', { [key]: value })));
      const saved = await (await request(`Trip/${trips[0].id}`)).json();
      Object.entries(patches).forEach(([key, value]) => assert.equal(saved[key], value));
    });
  }
});

test('a failed mutation releases the storage queue for subsequent edits', async t => {
  const request = await startStorage(t, 'configurePreviewServer');
  assert.equal((await request('Trip/missing', 'PATCH', { notes: 'Cannot save' })).status, 404);
  const response = await request('Trip', 'POST', { date: '2026-10-16', category: '觀光', service_name: 'Place' });
  assert.equal(response.status, 201);
  const trip = await response.json();
  assert.equal((await request(`Trip/${trip.id}`, 'PATCH', { notes: 'Queue recovered' })).status, 200);
  assert.equal((await (await request(`Trip/${trip.id}`)).json()).notes, 'Queue recovered');
});


test('rail HTTP saves are atomic, persistent, idempotent and scoped to authenticated owners in dev and preview', async t => {
  const { request: railRequest } = await import('../test-support/railFixtures.js');
  for (const hook of ['configureServer', 'configurePreviewServer']) {
    await t.test(hook, async t => {
      const request = await startStorage(t, hook);
      const input = railRequest();
      const responses = await Promise.all([request('rail-journeys', 'POST', input), request('rail-journeys', 'POST', input)]);
      responses.forEach(response => assert.equal(response.status, 200));
      const results = await Promise.all(responses.map(response => response.json()));
      assert.deepEqual(results[0], results[1]);
      assert.equal((await (await request('Trip')).json()).length, 1);
      const saved = JSON.parse(await readFile(path.join(request.dataDir, 'trip-record.json'), 'utf8'));
      assert.equal(saved.RailJourney.length, 1); assert.equal(saved.RailSaveOperation.length, 1);
      const invalid = railRequest(); delete invalid.payload.journey.legs[0].start.geocoordinates;
      assert.equal((await request('rail-journeys', 'POST', invalid)).status, 400);
      assert.equal((await (await request('Trip')).json()).length, 1);
      const registration = await request('auth/register', 'POST', { email: 'other@example.test', password: 'test-password' });
      const otherCookie = registration.headers.get('set-cookie').split(';')[0];
      const cross = await fetch(`${request.base}/RailJourney/${results[0].journey.id}`, { headers: { Cookie: otherCookie } });
      assert.equal(cross.status, 404);
      const unauthenticated = await fetch(`${request.base}/rail-journeys`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) });
      assert.equal(unauthenticated.status, 401);
    });
  }
});
