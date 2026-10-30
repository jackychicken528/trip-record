import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createWebPushService, validatePushSubscription } from '../server/webPush.js';
import { tripRecordStoragePlugin } from '../server/tripRecordStoragePlugin.js';

function subscription(endpoint = 'https://web.push.apple.com/test-device') {
  const key = crypto.createECDH('prime256v1');
  key.generateKeys();
  return { endpoint, keys: { p256dh: key.getPublicKey().toString('base64url'), auth: crypto.randomBytes(16).toString('base64url') } };
}

async function fixture(t, sendNotification) {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'trip-push-'));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  let clock = Date.parse('2026-10-20T10:00:00Z');
  const data = {
    Session: [
      { id: 's1', user_id: 'u1', expires_at: '2026-10-21T10:00:00Z' },
      { id: 's2', user_id: 'u2', expires_at: '2026-10-21T10:00:00Z' },
    ],
    Trip: [{ id: 't1', user_id: 'u1', date: '2026-10-20', departure_time: '10:30', departure_tz_offset: 0, category: '普通', service_name: 'Train', departure_station: 'A', arrival_station: 'B' }],
  };
  const sent = [];
  const options = { dataDir, readData: async () => data, now: () => clock, sendNotification: sendNotification || (async (target, payload, opts) => { sent.push({ target, payload: JSON.parse(payload), opts }); }) };
  const service = createWebPushService(options);
  const device = subscription();
  await service.subscribe('u1', 's1', { subscription: device, reminder_minutes: 30, time_zone: 'Europe/London' });
  return { dataDir, data, service, device, sent, options, advance: ms => { clock += ms; } };
}

test('push endpoint validation rejects local/arbitrary endpoints, bad keys and impersonated vendor names', () => {
  for (const endpoint of [
    'http://web.push.apple.com/device', 'https://127.0.0.1/private', 'https://example.com/',
    'https://web.push.apple.com.attacker.test/device', 'https://user:pass@web.push.apple.com/device',
    'https://web.push.apple.com:8443/device',
  ]) assert.throws(() => validatePushSubscription(subscription(endpoint)), /Invalid push/);
  assert.throws(() => validatePushSubscription({ ...subscription(), keys: { p256dh: 'bad', auth: 'bad' } }), /Invalid push/);
  assert.throws(() => validatePushSubscription(null), /Invalid push/);
  for (const endpoint of ['https://web.push.apple.com/device', 'https://fcm.googleapis.com/fcm/send/device', 'https://updates.push.services.mozilla.com/wpush/v2/device']) {
    assert.equal(validatePushSubscription(subscription(endpoint)).endpoint, endpoint);
  }
});

test('reminders are owner-scoped and deduplicated across concurrent checks and restarts', async t => {
  const f = await fixture(t);
  f.data.Trip.push({ ...f.data.Trip[0], id: 'another-owner', user_id: 'u2' });
  await Promise.all([f.service.tick(), f.service.tick()]);
  assert.equal(f.sent.length, 1);
  assert.equal(f.sent[0].payload.url, '/?trip=t1');
  assert.ok(f.sent[0].opts.vapidDetails.privateKey);
  assert.equal(f.sent[0].opts.TTL, 300);
  const restarted = createWebPushService(f.options);
  await restarted.tick();
  assert.equal(f.sent.length, 1);
  assert.deepEqual(await f.service.config(), await restarted.config());
  assert.deepEqual(Object.keys(await f.service.config()).sort(), ['publicKey', 'supported']);
  assert.equal((await stat(path.join(f.dataDir, 'web-push-vapid.json'))).mode & 0o777, 0o600);
});

test('switching accounts, unsubscribe and logout prevent former account deliveries', async t => {
  const f = await fixture(t);
  assert.equal((await f.service.status('u2', 's2', f.device.endpoint)).enabled, false);
  await f.service.unsubscribe('u2', 's2', f.device.endpoint);
  assert.equal((await f.service.status('u1', 's1', f.device.endpoint)).enabled, true);
  await f.service.subscribe('u2', 's2', { subscription: f.device, reminder_minutes: 15, time_zone: 'Asia/Taipei' });
  assert.equal((await f.service.status('u1', 's1', f.device.endpoint)).enabled, false);
  await f.service.tick();
  assert.equal(f.sent.length, 0);
  await f.service.removeSession('s2');
  assert.equal((await f.service.status('u2', 's2', f.device.endpoint)).enabled, false);
});

test('expired sessions and dead subscriptions are removed; transient failures can retry', async t => {
  await t.test('expired session', async t => {
    const f = await fixture(t);
    f.data.Session = [];
    await f.service.tick();
    assert.equal(f.sent.length, 0);
    assert.equal((await f.service.status('u1', 's1', f.device.endpoint)).enabled, false);
  });
  await t.test('gone subscription', async t => {
    const f = await fixture(t, async () => { throw Object.assign(new Error('Gone'), { statusCode: 410 }); });
    await f.service.tick();
    assert.equal((await f.service.status('u1', 's1', f.device.endpoint)).enabled, false);
  });
  await t.test('retry', async t => {
    let attempts = 0;
    const f = await fixture(t, async () => { attempts += 1; if (attempts === 1) throw Object.assign(new Error('Temporary'), { statusCode: 503 }); });
    await f.service.tick();
    f.advance(30000);
    await f.service.tick();
    await f.service.tick();
    assert.equal(attempts, 2);
  });
});

test('test notifications are device-scoped, rate-limited and removed when expired', async t => {
  const f = await fixture(t);
  await assert.rejects(f.service.test('u2', 's2', f.device.endpoint), error => error.statusCode === 404);
  await f.service.test('u1', 's1', f.device.endpoint);
  assert.equal(f.sent[0].payload.url, '/settings');
  await assert.rejects(f.service.test('u1', 's1', f.device.endpoint), error => error.statusCode === 429);
  f.advance(60000);
  await f.service.test('u1', 's1', f.device.endpoint);
  assert.equal(f.sent.length, 2);
  await assert.rejects(async () => f.service.subscribe('u1', 's1', { subscription: f.device, reminder_minutes: 99, time_zone: 'UTC' }), /interval/);
  await assert.rejects(async () => f.service.subscribe('u1', 's1', { subscription: f.device, reminder_minutes: 30, time_zone: 'invalid' }), /time zone/);
});

test('notification HTTP routes enforce auth, origins, payload limits and logout cleanup', async t => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'trip-push-http-'));
  const previous = process.env.TRIP_RECORD_DATA_DIR;
  process.env.TRIP_RECORD_DATA_DIR = dataDir;
  let plugin;
  try { plugin = tripRecordStoragePlugin({ pushSendNotification: async () => {} }); }
  finally { if (previous === undefined) delete process.env.TRIP_RECORD_DATA_DIR; else process.env.TRIP_RECORD_DATA_DIR = previous; }
  let handler;
  plugin.configurePreviewServer({ middlewares: { use: fn => { handler = fn; } } });
  const server = createServer((req, res) => handler(req, res, () => { res.statusCode = 404; res.end(); }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise(resolve => server.close(resolve)); await rm(dataDir, { recursive: true, force: true }); });
  const origin = `http://127.0.0.1:${server.address().port}`;
  const base = `${origin}/api/trip-record`;
  assert.equal((await fetch(`${base}/notifications/config`)).status, 401);
  const registration = await fetch(`${base}/auth/register`, { method: 'POST', body: JSON.stringify({ email: 'push@example.test', password: 'password' }) });
  const cookie = registration.headers.get('set-cookie').split(';')[0];
  const request = (operation, body, extraHeaders = {}) => fetch(`${base}/notifications/${operation}`, {
    method: 'POST', headers: { Cookie: cookie, Origin: origin, 'Content-Type': 'application/json', ...extraHeaders }, body: JSON.stringify(body),
  });
  const info = await (await fetch(`${base}/notifications/config`, { headers: { Cookie: cookie } })).json();
  assert.equal(info.supported, true);
  assert.equal('privateKey' in info, false);
  const device = subscription();
  const body = { subscription: device, reminder_minutes: 30, time_zone: 'Europe/London' };
  assert.equal((await request('subscribe', body, { Origin: 'https://attacker.test' })).status, 403);
  assert.equal((await request('subscribe', body, { Origin: 'null' })).status, 403);
  assert.equal((await request('subscribe', { ...body, padding: 'a'.repeat(17000) })).status, 413);
  assert.equal((await request('subscribe', body)).status, 200);
  assert.equal((await (await request('status', { endpoint: device.endpoint })).json()).enabled, true);
  assert.equal((await request('test', { endpoint: device.endpoint })).status, 200);
  assert.equal((await request('test', { endpoint: device.endpoint })).status, 429);
  assert.equal((await fetch(`${base}/auth/logout`, { method: 'POST', headers: { Cookie: cookie } })).status, 200);
  const state = JSON.parse(await readFile(path.join(dataDir, 'web-push.json'), 'utf8'));
  assert.equal(state.devices.length, 0);
  const login = await fetch(`${base}/auth/login`, {
    method: 'POST', headers: { 'X-Forwarded-Proto': 'https' },
    body: JSON.stringify({ email: 'push@example.test', password: 'password' }),
  });
  assert.match(login.headers.get('set-cookie'), /; Secure/);
  const nextCookie = login.headers.get('set-cookie').split(';')[0];
  await writeFile(path.join(dataDir, 'web-push.json'), 'invalid push state');
  assert.equal((await fetch(`${base}/auth/logout`, { method: 'POST', headers: { Cookie: nextCookie } })).status, 200);
  assert.equal((await fetch(`${base}/auth/me`, { headers: { Cookie: nextCookie } })).status, 401);
});

test('UK train changes are pushed once per device with train, station, times and platform', async t => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'trip-push-rail-'));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  const clock = Date.parse('2026-10-16T10:30:00Z');
  const rail = {
    id: 'r1', user_id: 'u1', date: '2026-10-16', category: '普通', main_category_id: 'main-rail', service_name: 'VT 9S23',
    departure_country: 'GB', arrival_country: 'GB', departure_station: 'London Euston', arrival_station: 'Milton Keynes Central',
    departure_time: '12:00', arrival_time: '12:35',
  };
  const data = {
    Session: [{ id: 's1', user_id: 'u1', expires_at: '2026-10-21T10:00:00Z' }],
    Trip: [rail, { ...rail, id: 'trashed', trashed_at: '2026-10-01' }, { ...rail, id: 'other', user_id: 'u2' }],
    TripSettings: [{ user_id: 'u1', language: 'en', rtt_refresh_profile: { arrival_intervals: [5, 2] }, created_date: '2026-10-01' }],
  };
  let result = {
    status: 'matched', operator: 'Avanti West Coast', trainId: '1A23',
    departure: { scheduled: '2026-10-16T11:00:00.000Z', time: '2026-10-16T11:00:00.000Z', delayMinutes: 0, platform: '4', platformConfirmed: false },
    arrival: { scheduled: '2026-10-16T11:35:00.000Z', time: '2026-10-16T11:35:00.000Z', delayMinutes: 0, platform: null },
  };
  const lookups = [];
  const sent = [];
  const service = createWebPushService({
    dataDir, readData: async () => data, now: () => clock,
    railLookup: async (trips, profile) => { lookups.push({ ids: trips.map(item => item.id), profile }); return { r1: result }; },
    sendNotification: async (target, payload, opts) => { sent.push({ payload: JSON.parse(payload), opts }); },
  });
  await service.subscribe('u1', 's1', { subscription: subscription(), reminder_minutes: 5, time_zone: 'Europe/London' });

  await service.tick();
  assert.deepEqual(lookups[0], { ids: ['r1'], profile: { arrival_intervals: [5, 2] } });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].payload.title, 'VT 9S23 · Platform update');
  assert.match(sent[0].payload.body, /London Euston: planned 12:00 · expected 12:00 \(On time\) · Platform 4/);
  assert.equal(sent[0].payload.renotify, true);
  assert.equal(sent[0].opts.urgency, 'high');

  await service.tick();
  assert.equal(sent.length, 1, 'unchanged data is not repeated');

  result = { ...result, departure: { ...result.departure, time: '2026-10-16T11:07:00.000Z', delayMinutes: 7, platform: '5', platformConfirmed: true } };
  await service.tick();
  assert.equal(sent.length, 2);
  assert.match(sent[1].payload.title, /Time update, Platform update$/);
  assert.match(sent[1].payload.body, /expected 12:07 \(7 min late\) · Platform 5 \(was 4\)/);

  const restarted = createWebPushService({
    dataDir, readData: async () => data, now: () => clock, railLookup: async () => ({ r1: result }),
    sendNotification: async (target, payload) => { sent.push({ payload: JSON.parse(payload) }); },
  });
  await restarted.tick();
  assert.equal(sent.length, 2, 'delivered state survives restarts');

  const device = subscription('https://web.push.apple.com/rail-off');
  await service.subscribe('u1', 's1', { subscription: device, reminder_minutes: 5, time_zone: 'Europe/London', rail_updates: false });
  assert.equal((await service.status('u1', 's1', device.endpoint)).rail_updates, false);
  result = { ...result, arrival: { ...result.arrival, platform: '2' } };
  await service.tick();
  assert.equal(sent.length, 3, 'only the device with train updates enabled is notified');
  await assert.rejects(async () => service.subscribe('u1', 's1', { subscription: device, reminder_minutes: 5, time_zone: 'UTC', rail_updates: 'yes' }), /train update/);
});
