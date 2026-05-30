import test from 'node:test';
import assert from 'node:assert/strict';

import {
  convertTripFares,
  parseFareAmount,
} from '../src/lib/fareStats.js';

function makeCache(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      store.set(key, String(value));
    },
    store,
  };
}

test('parseFareAmount reads the first usable number from fare text', () => {
  assert.equal(parseFareAmount('1287.8'), 1287.8);
  assert.equal(parseFareAmount('12,000/晚'), 12000);
  assert.equal(parseFareAmount('TWD 1,050 + fee'), 1050);
  assert.equal(parseFareAmount('no price'), null);
  assert.equal(parseFareAmount(''), null);
});

test('convertTripFares includes same-currency fares without fetching rates', async () => {
  let fetchCount = 0;
  const result = await convertTripFares([
    { id: 'a', date: '2025-01-05', category: '航空', fare_currency: 'JPY', fare: '1,200' },
    { id: 'b', date: '2025-01-06', category: '住宿', fare_currency: 'JPY', fare: '12,000/晚' },
  ], 'JPY', {
    fetchImpl: async () => {
      fetchCount++;
      throw new Error('fetch should not be called');
    },
    cacheStorage: makeCache(),
  });

  assert.equal(fetchCount, 0);
  assert.equal(result.total, 13200);
  assert.equal(result.includedCount, 2);
  assert.equal(result.excludedCount, 0);
  assert.equal(result.byCategory[0].category, '住宿');
  assert.equal(result.byCategory[0].amount, 12000);
});

test('convertTripFares uses historical rate data and caches exchange rates', async () => {
  const cache = makeCache();
  const urls = [];
  const fetchImpl = async (url) => {
    urls.push(url);
    return {
      ok: true,
      async json() {
        return { rate: 5.5 };
      },
    };
  };

  const trips = [
    { id: 'a', date: '2025-02-03', category: '航空', fare_currency: 'USD', fare: '100' },
    { id: 'b', date: '2025-02-03', category: '巴士', fare_currency: 'USD', fare: '50' },
  ];

  const first = await convertTripFares(trips, 'HKD', { fetchImpl, cacheStorage: cache });
  const second = await convertTripFares(trips, 'HKD', { fetchImpl, cacheStorage: cache });

  assert.equal(first.total, 825);
  assert.equal(second.total, 825);
  assert.equal(urls.length, 1);
  assert.match(urls[0], /2025-02-03/);
  assert.match(urls[0], /USD/);
  assert.match(urls[0], /HKD/);
});

test('convertTripFares excludes missing or invalid fare rows', async () => {
  const result = await convertTripFares([
    { id: 'a', date: '2025-01-05', category: '航空', fare_currency: '', fare: '100' },
    { id: 'b', date: '2025-01-06', category: '住宿', fare_currency: 'JPY', fare: 'pending' },
    { id: 'c', date: '2025-01-07', category: '巴士', fare_currency: 'JPY', fare: '300' },
  ], 'JPY', { cacheStorage: makeCache() });

  assert.equal(result.total, 300);
  assert.equal(result.includedCount, 1);
  assert.equal(result.excludedCount, 2);
});
