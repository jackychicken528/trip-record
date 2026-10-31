import test from 'node:test';
import assert from 'node:assert/strict';
import { createTransitousRouting, transitousRoutingRequest } from '../server/transitousRouting.js';

const relay = query => new URL(`http://localhost/api/trip-record/routing/transit/${query}`);

test('the Transitous relay only forwards whitelisted plan and geocode parameters', () => {
  const plan = transitousRoutingRequest(relay('plan?toPlace=fr_nord&fromPlace=51.5,-0.17&time=2026-11-10T08:00:00.000Z&transitModes=HIGHSPEED_RAIL,BUS&maxTransfers=2'));
  assert.equal(plan.path, '/api/v5/plan');
  assert.equal(plan.query, 'fromPlace=51.5%2C-0.17&maxTransfers=2&time=2026-11-10T08%3A00%3A00.000Z&toPlace=fr_nord&transitModes=HIGHSPEED_RAIL%2CBUS');
  assert.equal(transitousRoutingRequest(relay('geocode?text=Paris%20Nord&type=STOP')).path, '/api/v1/geocode');
  assert.equal(transitousRoutingRequest(relay('plan?fromPlace=a&toPlace=b&time=2026-11-10T08:00:00Z&directModes=CAR')), null);
  assert.equal(transitousRoutingRequest(relay('plan?fromPlace=a&toPlace=b')), null);
  assert.equal(transitousRoutingRequest(relay('plan?fromPlace=a&toPlace=b&time=2026-11-10T08:00:00Z&transitModes=bus;drop')), null);
  assert.match(transitousRoutingRequest(relay('plan?fromPlace=a&toPlace=b&time=2026-11-10T08:00:00Z&transferTimeFactor=1.5')).query, /transferTimeFactor=1\.5/);
  assert.equal(transitousRoutingRequest(relay('plan?fromPlace=a&toPlace=b&time=2026-11-10T08:00:00Z&transferTimeFactor=1.5x')), null);
  assert.equal(transitousRoutingRequest(relay('stoptimes?stopId=a')), null);
  assert.equal(transitousRoutingRequest(new URL('http://localhost/api/trip-record/Trip')), null);
});

test('the relay identifies itself, caches answers and stops at its rate limit', async () => {
  let time = Date.parse('2026-11-01T10:00:00Z');
  const requests = [];
  const routing = createTransitousRouting({
    apiUrl: 'https://motis.test/', contact: 'mailto:owner@example.com', now: () => time,
    fetchImpl: async (url, options) => {
      requests.push({ url, options });
      if (url.includes('missing')) return new Response('{"error":"not found"}', { status: 404 });
      return new Response(`{"itineraries":[],"n":${requests.length}}`, { status: 200 });
    },
  });
  const url = relay('plan?fromPlace=a&toPlace=b&time=2026-11-10T08:00:00Z');
  const first = await routing.handle(url);
  const cached = await routing.handle(url);
  assert.equal(first.status, 200); assert.equal(cached.text, first.text); assert.equal(requests.length, 1);
  assert.match(requests[0].url, /^https:\/\/motis\.test\/api\/v5\/plan\?/);
  assert.match(requests[0].options.headers['User-Agent'], /^trip-record\/\S+ \(owner@example\.com\)$/);
  assert.equal((await routing.handle(relay('plan?fromPlace=missing&toPlace=b&time=2026-11-10T08:00:00Z'))).status, 422);
  assert.equal((await routing.handle(relay('plan?fromPlace=x'))).status, 400);
  for (let index = 0; index < 88; index++) {
    assert.equal((await routing.handle(relay(`plan?fromPlace=p${index}&toPlace=b&time=2026-11-10T08:00:00Z`))).status, 200);
  }
  const limited = await routing.handle(relay('plan?fromPlace=over&toPlace=b&time=2026-11-10T08:00:00Z'));
  assert.equal(limited.status, 429); assert.ok(limited.retryAfter > 0);
  assert.equal((await routing.handle(url)).status, 200, 'cached answers stay available while limited');
  time += 61_000;
  assert.equal((await routing.handle(relay('plan?fromPlace=later&toPlace=b&time=2026-11-10T08:00:00Z'))).status, 200);
});

test('a Transitous burst limit backs off for seconds and upstream requests are queued', async () => {
  let time = Date.parse('2026-11-01T10:00:00Z');
  let active = 0; let peak = 0; let throttle = true;
  const routing = createTransitousRouting({
    apiUrl: 'https://motis.test', now: () => time,
    fetchImpl: async () => {
      active += 1; peak = Math.max(peak, active);
      await new Promise(resolve => setTimeout(resolve, 5));
      active -= 1;
      return throttle ? new Response('', { status: 429 }) : new Response('{"itineraries":[]}', { status: 200 });
    },
  });
  const limited = await routing.handle(relay('plan?fromPlace=a&toPlace=b&time=2026-11-10T08:00:00Z'));
  assert.equal(limited.status, 429);
  assert.ok(limited.retryAfter <= 3, 'a 429 without Retry-After is a short burst backoff');
  throttle = false;
  time += 3_000;
  const results = await Promise.all([1, 2, 3, 4, 5].map(index => routing.handle(relay(`plan?fromPlace=q${index}&toPlace=b&time=2026-11-10T08:00:00Z`))));
  assert.deepEqual(results.map(result => result.status), [200, 200, 200, 200, 200]);
  assert.equal(peak, 2);
});
