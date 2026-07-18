import test from 'node:test';
import assert from 'node:assert/strict';

import { serializeTripFormData } from '../src/lib/tripFormData.js';

test('editing a trip explicitly clears removed route files and coordinates', () => {
  const data = serializeTripFormData({
    date: '2026-07-15',
    kml_url: '',
    kml_file_name: '',
    kml_stored_file_name: '',
    departure_lat: '',
    departure_lng: '',
    arrival_lat: '',
    arrival_lng: '',
  }, { isUpdate: true });

  assert.equal(data.kml_url, null);
  assert.equal(data.kml_file_name, null);
  assert.equal(data.kml_stored_file_name, null);
  assert.equal(data.departure_lat, null);
  assert.equal(data.departure_lng, null);
  assert.equal(data.arrival_lat, null);
  assert.equal(data.arrival_lng, null);
});

test('creating a trip still omits empty optional values', () => {
  const data = serializeTripFormData({
    date: '2026-07-15',
    kml_url: '',
    departure_lat: '',
    arrival_lng: '',
  });

  assert.deepEqual(data, { date: '2026-07-15' });
});

test('trip form numeric values remain numbers when present', () => {
  const data = serializeTripFormData({
    departure_lat: '22.308',
    departure_lng: '113.918',
    arrival_lat: 34.434,
    arrival_lng: '135.244',
  }, { isUpdate: true });

  assert.deepEqual(data, {
    departure_lat: 22.308,
    departure_lng: 113.918,
    arrival_lat: 34.434,
    arrival_lng: 135.244,
  });
});
