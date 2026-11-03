import test from 'node:test';
import assert from 'node:assert/strict';
import { createTripAutoSaver } from '../src/lib/tripAutoSave.js';

function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

test('autosave serializes a trip and coalesces newer pending field values', async () => {
  const gate = deferred();
  const calls = [];
  const saver = createTripAutoSaver(async (id, updates) => {
    calls.push({ id, updates });
    if (calls.length === 1) await gate.promise;
    return { id, ...updates };
  });
  const first = saver.enqueue('a', { notes: 'first' });
  const second = saver.enqueue('a', { notes: 'second', fare: '10' });
  const third = saver.enqueue('a', { notes: 'latest' });
  assert.equal(calls.length, 1);
  assert.equal(saver.isPending(), true);
  gate.resolve();
  const results = await Promise.all([first, second, third]);
  assert.deepEqual(calls, [
    { id: 'a', updates: { notes: 'first' } },
    { id: 'a', updates: { notes: 'latest', fare: '10' } },
  ]);
  assert.equal(results[2].notes, 'latest');
  assert.equal(saver.isPending(), false);
});

test('switching trips allows both to save without changing the original target', async () => {
  const gate = deferred();
  const saved = [];
  const saver = createTripAutoSaver(async (id, updates) => {
    if (id === 'a') await gate.promise;
    return { id, ...updates };
  }, { onSaved: trip => saved.push(trip) });
  const first = saver.enqueue('a', { service_name: 'First trip' });
  const second = saver.enqueue('b', { service_name: 'Second trip' });
  await second;
  assert.deepEqual(saved, [{ id: 'b', service_name: 'Second trip' }]);
  gate.resolve();
  await first;
  assert.deepEqual(saved[1], { id: 'a', service_name: 'First trip' });
});

test('failed edits remain available for retry after the editor closes', async () => {
  let offline = true;
  const failures = [];
  const saver = createTripAutoSaver(async (id, updates) => {
    if (offline) throw new Error('Offline');
    return { id, ...updates };
  }, { onError: (error, id) => failures.push({ message: error.message, id }) });
  await assert.rejects(saver.enqueue('a', { notes: 'Keep this', kml_url: null }), /Offline/);
  assert.deepEqual(failures, [{ message: 'Offline', id: 'a' }]);
  offline = false;
  assert.deepEqual(await saver.retry('a'), { id: 'a', notes: 'Keep this', kml_url: null });
  assert.equal(await saver.retry('a'), undefined);
});

test('a new edit retries failed fields and preserves the latest value for overlapping fields', async () => {
  let offline = true;
  const saver = createTripAutoSaver(async (id, updates) => {
    if (offline) throw new Error('Offline');
    return { id, ...updates };
  });
  await assert.rejects(saver.enqueue('a', { notes: 'old', fare: '20' }));
  offline = false;
  assert.deepEqual(await saver.enqueue('a', { notes: 'new' }), { id: 'a', notes: 'new', fare: '20' });
});

test('pending newer edits also recover fields from a failed in-flight request', async () => {
  const gate = deferred();
  let first = true;
  const saver = createTripAutoSaver(async (id, updates) => {
    if (first) {
      first = false;
      await gate.promise;
      throw new Error('Temporary failure');
    }
    return { id, ...updates };
  });
  const failed = assert.rejects(saver.enqueue('a', { notes: 'old', fare: '20' }));
  const next = saver.enqueue('a', { notes: 'new' });
  gate.resolve();
  await failed;
  assert.deepEqual(await next, { id: 'a', notes: 'new', fare: '20' });
});

test('delayed autosave waits for a pause and merges edits into one request', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const calls = [];
  const saver = createTripAutoSaver(async (id, updates) => {
    calls.push(updates);
    return { id, ...updates };
  }, { delay: 1000, maxWait: 3000 });
  const first = saver.enqueue('a', { notes: 'T' });
  t.mock.timers.tick(600);
  const second = saver.enqueue('a', { notes: 'To', fare: '5' });
  t.mock.timers.tick(600);
  assert.equal(calls.length, 0);
  assert.equal(saver.isPending(), true);
  t.mock.timers.tick(400);
  const results = await Promise.all([first, second]);
  assert.deepEqual(calls, [{ notes: 'To', fare: '5' }]);
  assert.equal(results[0].notes, 'To');
  assert.equal(saver.isPending(), false);
});

test('delayed autosave still saves during continuous typing after maxWait', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const calls = [];
  const saver = createTripAutoSaver(async (id, updates) => {
    calls.push(updates);
    return { id, ...updates };
  }, { delay: 1000, maxWait: 3000 });
  const pending = [];
  for (let i = 1; i <= 6; i += 1) {
    pending.push(saver.enqueue('a', { notes: 'x'.repeat(i) }));
    t.mock.timers.tick(500);
  }
  await Promise.resolve();
  assert.equal(calls.length, 1);
  t.mock.timers.tick(1000);
  await Promise.all(pending);
  assert.equal(calls.at(-1).notes, 'xxxxxx');
});
