import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';

import { tripRecordStoragePlugin } from '../server/tripRecordStoragePlugin.js';

async function startRelay(t, hook = 'configurePreviewServer') {
  let handler;
  tripRecordStoragePlugin()[hook]({ middlewares: { use: middleware => { handler = middleware; } } });
  const server = createServer((req, res) => handler(req, res, () => {
    res.statusCode = 404;
    res.end();
  }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  return `http://127.0.0.1:${server.address().port}/api/trip-record/routing/rail/brouter`;
}

test('dev and preview rail relays preserve waypoints and force the BRouter rail profile', async t => {
  const request = globalThis.fetch;
  const payload = { type: 'FeatureCollection', features: [{
    geometry: { type: 'LineString', coordinates: [[-0.97229, 51.459409, 43.5], [-1.899154, 52.477697]] },
    properties: { 'track-length': '158512', 'total-time': '12681' },
  }] };
  const upstreamUrls = [];
  t.mock.method(globalThis, 'fetch', async url => {
    upstreamUrls.push(new URL(url));
    return new Response(JSON.stringify(payload), { status: 200 });
  });
  for (const hook of ['configureServer', 'configurePreviewServer']) {
    const baseUrl = await startRelay(t, hook);
    const params = new URLSearchParams({
      lonlats: '-0.97229,51.459409|-1.52298,52.38737|-1.899154,52.477697',
      profile: 'trekking', format: 'gpx', alternativeidx: '3', url: 'https://example.com',
    });
    const response = await request(`${baseUrl}?${params}`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), payload);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const upstream = upstreamUrls.at(-1);
    assert.equal(upstream.origin + upstream.pathname, 'https://brouter.de/brouter');
    assert.equal(upstream.searchParams.get('lonlats'), params.get('lonlats'));
    assert.equal(upstream.searchParams.get('profile'), 'rail');
    assert.equal(upstream.searchParams.get('format'), 'geojson');
    assert.equal(upstream.searchParams.get('alternativeidx'), '0');
    assert.equal(upstream.searchParams.has('url'), false);
  }
  assert.equal(upstreamUrls.length, 2);
});

test('rail relay rejects invalid waypoints, unsupported paths, and non-GET methods', async t => {
  const request = globalThis.fetch;
  const upstream = t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('Invalid requests must never reach the upstream');
  });
  const baseUrl = await startRelay(t);
  for (const lonlats of ['', '1,51', '1,51|181,52', '1,91|2,52', '1,51|not-a-point', '1,51;2,52', Array(51).fill('1,51').join('|')]) {
    const response = await request(`${baseUrl}?${new URLSearchParams({ lonlats })}`);
    assert.equal(response.status, 400, lonlats);
  }
  const invalidPath = await request(`${baseUrl}/other?lonlats=1,51%7C2,52`);
  assert.equal(invalidPath.status, 400);
  const invalidMethod = await request(`${baseUrl}?lonlats=1,51%7C2,52`, { method: 'POST' });
  assert.equal(invalidMethod.status, 405);
  assert.equal(upstream.mock.callCount(), 0);
});

test('rail relay preserves upstream errors and handles connection failures', async t => {
  const request = globalThis.fetch;
  const baseUrl = await startRelay(t);
  t.mock.method(globalThis, 'fetch', async () => new Response('no track found', { status: 400 }));
  const response = await request(`${baseUrl}?lonlats=1,51%7C2,52`);
  assert.equal(response.status, 400);
  assert.equal(await response.text(), 'no track found');
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('Connection unavailable'); });
  const failure = await request(`${baseUrl}?lonlats=1,51%7C2,52`);
  assert.equal(failure.status, 502);
  assert.deepEqual(await failure.json(), { error: 'Connection unavailable' });
});
