import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = await readFile(new URL('../public/sw.js', import.meta.url), 'utf8');
function worker(overrides = {}, runtime = {}) {
  const events = {};
  const displayed = [];
  const opened = [];
  const self = {
    location: { origin: 'https://trip.example' },
    addEventListener: (name, callback) => { events[name] = callback; },
    registration: { showNotification: async (title, options) => { displayed.push({ title, ...options }); } },
    clients: { matchAll: async () => [], openWindow: async url => opened.push(url) },
    ...overrides,
  };
  vm.runInNewContext(source, { self, URL, setTimeout, clearTimeout, caches: { match: async () => 'offline response' }, fetch: async () => { throw new Error('offline'); }, ...runtime });
  return { events, displayed, opened };
}

test('every push, including malformed data, displays a notification', async () => {
  const { events, displayed } = worker();
  for (const data of [null, { json: () => { throw new Error('invalid'); } }, { json: () => ({ title: 'Train', body: 'Soon', url: '/?trip=1' }) }]) {
    let pending;
    events.push({ data, waitUntil: promise => { pending = promise; } });
    await pending;
  }
  assert.equal(displayed.length, 3);
  assert.equal(displayed[0].title, 'Trip Record');
  assert.equal(displayed[2].data.url, '/?trip=1');
});

test('notification taps open trip URLs and reject foreign origins', async () => {
  const { events, opened } = worker();
  for (const url of ['/?trip=1', 'https://attacker.test/', 'javascript:alert(1)']) {
    let pending;
    events.notificationclick({ notification: { data: { url }, close() {} }, waitUntil: promise => { pending = promise; } });
    await pending;
  }
  assert.deepEqual(opened, ['https://trip.example/?trip=1', 'https://trip.example/', 'https://trip.example/']);
});

test('existing app windows are navigated and focused on notification taps', async () => {
  let destination;
  let focused = false;
  const client = { url: 'https://trip.example/settings', navigate: async url => { destination = url; return { focus: async () => { focused = true; } }; } };
  const { events } = worker({ clients: { matchAll: async () => [client] } });
  let pending;
  events.notificationclick({ notification: { data: { url: '/?trip=2' }, close() {} }, waitUntil: promise => { pending = promise; } });
  await pending;
  assert.equal(destination, 'https://trip.example/?trip=2');
  assert.equal(focused, true);
});

test('offline fallback handles navigation without intercepting private APIs or booking files', async () => {
  const { events } = worker();
  for (const url of ['/api/trip-record/Trip', '/api/trip-record/files/u/booking.pdf']) {
    let intercepted = false;
    events.fetch({ request: { method: 'GET', mode: 'navigate', url: `https://trip.example${url}` }, respondWith: () => { intercepted = true; } });
    assert.equal(intercepted, false);
  }
  let response;
  events.fetch({ request: { method: 'GET', mode: 'navigate', url: 'https://trip.example/' }, waitUntil() {}, respondWith: promise => { response = promise; } });
  assert.equal(await response, 'offline response');
});

test('offline navigation reuses the public app shell and assets are cached without private data', async () => {
  const stored = new Map([['/', 'app shell']]);
  const cache = {
    match: async request => stored.get(typeof request === 'string' ? request : request.url),
    put: async (request, response) => stored.set(typeof request === 'string' ? request : request.url, response),
  };
  const { events } = worker({}, { caches: { match: cache.match, open: async () => cache }, fetch: async request => {
    if (request.url?.includes('/assets/')) return new Response('app code');
    throw new Error('offline');
  } });
  let response;
  events.fetch({ request: { method: 'GET', mode: 'navigate', url: 'https://trip.example/?trip=private-id' }, waitUntil() {}, respondWith: promise => { response = promise; } });
  assert.equal(await response, 'app shell');
  events.fetch({ request: { method: 'GET', mode: 'cors', url: 'https://trip.example/assets/home-hash.js' }, respondWith: promise => { response = promise; } });
  assert.equal(await (await response).text(), 'app code');
  assert.ok(stored.has('https://trip.example/assets/home-hash.js'));
  assert.equal(stored.has('https://trip.example/?trip=private-id'), false);
});
