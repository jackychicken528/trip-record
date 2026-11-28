import test from 'node:test';
import assert from 'node:assert/strict';
import { renameTripGroup } from '../src/lib/renameTripGroup.js';

function memoryStore(records) {
  const rows = records.map(record => ({ ...record }));
  return {
    rows,
    async filter(criteria) { return rows.filter(row => Object.entries(criteria).every(([key, value]) => row[key] === value)); },
    async update(id, data) { const row = rows.find(item => item.id === id); Object.assign(row, data); return { ...row }; },
  };
}

function entities() {
  return {
    Trip: memoryStore([
      { id: 't1', trip_name: 'Japan' },
      { id: 't2', trip_name: 'Japan', trashed_at: '2026-01-01' },
      { id: 't3', trip_name: 'Korea' },
    ]),
    TripGroup: memoryStore([{ id: 'g1', name: 'Japan', travellers: [{ name: 'A' }] }]),
    TripShare: memoryStore([{ id: 's1', group_name: 'Japan', token: 'abc' }]),
  };
}

test('renames every trip, the group metadata and its share links', async () => {
  const store = entities();
  const result = await renameTripGroup(store, 'Japan', '  Japan 2027 ');
  assert.equal(result.name, 'Japan 2027');
  assert.deepEqual(result.trips.map(trip => trip.id), ['t1', 't2']);
  assert.deepEqual(store.Trip.rows.map(trip => trip.trip_name), ['Japan 2027', 'Japan 2027', 'Korea']);
  assert.equal(store.TripGroup.rows[0].name, 'Japan 2027');
  assert.deepEqual(store.TripGroup.rows[0].travellers, [{ name: 'A' }]);
  assert.equal(store.TripShare.rows[0].group_name, 'Japan 2027');
});

test('rejects empty names and names already in use without changing anything', async () => {
  const store = entities();
  await assert.rejects(renameTripGroup(store, 'Japan', '   '), /不可為空白/);
  await assert.rejects(renameTripGroup(store, 'Japan', 'Korea'), /同名/);
  assert.deepEqual(store.Trip.rows.map(trip => trip.trip_name), ['Japan', 'Japan', 'Korea']);
});

test('unchanged name is a no-op', async () => {
  const store = entities();
  assert.deepEqual(await renameTripGroup(store, 'Japan', 'Japan'), { name: 'Japan', trips: [] });
});
