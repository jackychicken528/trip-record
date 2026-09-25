import test from 'node:test';
import assert from 'node:assert/strict';

import {
  getTripStationMatchDirection,
  resolveReusableTripDistanceKm,
  resolveReusableTripRoute,
  serializeTripFormData,
} from '../src/lib/tripFormData.js';

test('reusable route distance fills only an empty distance field', () => {
  assert.equal(resolveReusableTripDistanceKm('', 2477.25), 2477.25);
  assert.equal(resolveReusableTripDistanceKm(null, '12.5'), '12.5');
  assert.equal(resolveReusableTripDistanceKm(undefined, ''), undefined);
  assert.equal(resolveReusableTripDistanceKm('88', 2477.25), '88');
  assert.equal(resolveReusableTripDistanceKm(0, 2477.25), 0);
});

test('station matching identifies the same and reversed directions', () => {
  const trip = { departure_station: '東京', arrival_station: '大阪' };
  assert.equal(getTripStationMatchDirection(trip, ' 東京 ', '大阪'), 'same');
  assert.equal(getTripStationMatchDirection(trip, '大阪', '東京'), 'reversed');
  assert.equal(getTripStationMatchDirection(trip, '東京', '京都'), null);
});

test('station matching reuses a Reading to Paddington route in reverse', () => {
  const previousTrip = {
    departure_station: 'Reading',
    arrival_station: 'London Paddington',
  };

  assert.equal(
    getTripStationMatchDirection(previousTrip, 'London Paddington', 'Reading'),
    'reversed',
  );
});

test('reusable route names keep or reverse their comma-separated order', () => {
  const route = '[JR] 東海道本線, [JR] 山陽本線, [JR] 瀬戸大橋線';
  assert.equal(resolveReusableTripRoute('', route, 'same'), route);
  assert.equal(
    resolveReusableTripRoute('', route, 'reversed'),
    '[JR] 瀬戸大橋線, [JR] 山陽本線, [JR] 東海道本線',
  );
  assert.equal(resolveReusableTripRoute('手動輸入', route, 'reversed'), '手動輸入');
});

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
