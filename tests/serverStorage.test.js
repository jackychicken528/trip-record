import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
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
  return async (resource, method = 'GET', data) => fetch(`${base}/${resource}`, {
    method, headers: { 'Content-Type': 'application/json', Cookie: cookie },
    ...(data === undefined ? {} : { body: JSON.stringify(data) }),
  });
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
