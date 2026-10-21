import test from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import { createDeviceCache } from '../src/lib/deviceCache.js';
import { withReadTimeout } from '../src/lib/networkRead.js';
import { loadLocalDb } from '../test-support/loadLocalDb.js';

test('device snapshots survive reopening and are isolated by account and backend', async () => {
  const indexedDB = new IDBFactory();
  const cache = createDeviceCache('server-a', { indexedDB });
  const data = { trips: [{ id: 'one', service_name: 'Saved train' }], settings: { language: 'en' }, syncedAt: 123 };
  await cache.writeOwned('alice', data);
  await cache.writeShares('alice', { payloads: [], syncedAt: 124 });
  const reopened = createDeviceCache('server-a', { indexedDB });
  assert.deepEqual((await reopened.readHome('alice')).owned, data);
  assert.equal((await reopened.readHome('bob')).owned, null);
  assert.equal((await createDeviceCache('server-b', { indexedDB }).readHome('alice')).owned, null);
});

test('switching account and logout erase the old cache; late session writes cannot restore it', async () => {
  const indexedDB = new IDBFactory();
  const cache = createDeviceCache('server', { indexedDB });
  await cache.saveSession({ id: 'alice' });
  await cache.writeOwned('alice', { trips: [{ id: 'private' }], syncedAt: 123 });
  assert.equal((await cache.readHome('alice')).owned.trips[0].id, 'private');
  await cache.saveSession({ id: 'bob' });
  assert.equal((await cache.readHome('alice')).owned, null);
  assert.deepEqual(await cache.readSession(), { id: 'bob' });
  const late = cache.saveSession({ id: 'bob' });
  await cache.clear();
  await late;
  assert.equal(await cache.readSession(), null);
  await cache.writeOwned('bob', { trips: [{ id: 'late' }], syncedAt: 123 });
  assert.equal((await cache.readHome('bob')).owned, null);
});

test('expired sessions and unavailable device storage do not unlock a cached account', async () => {
  let now = 1000;
  const cache = createDeviceCache('server', { indexedDB: new IDBFactory(), now: () => now });
  await cache.saveSession({ id: 'alice' });
  now += 31 * 24 * 60 * 60 * 1000;
  assert.equal(await cache.readSession(), null);
  const unavailable = createDeviceCache('server', { indexedDB: null });
  await unavailable.saveSession({ id: 'alice' });
  assert.equal(await unavailable.readSession(), null);
  assert.deepEqual(await unavailable.readHome('alice'), { owned: null, shares: null });
});

test('read deadlines abort stalled connections and do not wait for an uncooperative response body', async () => {
  let signal;
  await assert.rejects(withReadTimeout(value => { signal = value; return new Promise(() => {}); }, 15), { name: 'TimeoutError' });
  assert.equal(signal.aborted, true);
  assert.equal(await withReadTimeout(async () => 'ready', 100), 'ready');
});

test('home refresh never substitutes local backend data for failed server reads', async t => {
  const previous = globalThis.fetch;
  t.after(() => { globalThis.fetch = previous; });
  globalThis.fetch = async () => { throw new TypeError('offline'); };
  const db = await loadLocalDb();
  await assert.rejects(db.home.listOwned(), /offline/);
  await assert.rejects(db.home.listShares(), /offline/);
});

test('cached authentication permits browsing but blocks server writes until verification', async t => {
  const previous = globalThis.fetch;
  t.after(() => { globalThis.fetch = previous; });
  let writes = 0;
  globalThis.fetch = async (_url, options = {}) => {
    if (options.method === 'POST') { writes++; return Response.json({ id: 'trip' }); }
    return Response.json({ id: 'alice' });
  };
  const db = await loadLocalDb();
  db.auth.useCachedSession({ id: 'alice' });
  await assert.rejects(db.entities.Trip.create({ service_name: 'Train' }), /驗證帳戶/);
  assert.equal(writes, 0);
  await db.auth.me();
  assert.equal((await db.entities.Trip.create({ service_name: 'Train' })).id, 'trip');
  assert.equal(writes, 1);
});

test('shared refresh surfaces failed subscriptions and removes revoked shares after a successful read', async t => {
  const previous = globalThis.fetch;
  t.after(() => { globalThis.fetch = previous; });
  const db = await loadLocalDb();
  globalThis.fetch = async url => url.endsWith('/TripShareSubscription')
    ? Response.json([{ token: 'revoked' }]) : Response.json({ error: 'not found' }, { status: 404 });
  assert.deepEqual((await db.home.listShares()).payloads, []);
  globalThis.fetch = async url => {
    if (url.endsWith('/TripShareSubscription')) return Response.json([{ token: 'slow' }]);
    throw new TypeError('offline');
  };
  await assert.rejects(db.home.listShares(), /offline/);
});
