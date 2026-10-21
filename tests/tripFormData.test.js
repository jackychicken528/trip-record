import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  getTripEditableData,
  getTripFormUpdates,
  getTripStationMatchDirection,
  prepareTripFormData,
  resolveReusableTripDistanceKm,
  resolveReusableTripRoute,
  serializeTripFormData,
} from '../src/lib/tripFormData.js';

test('copy preserves every trip content field without copying identity, ownership, trash or share metadata', () => {
  const schema = JSON.parse(readFileSync(new URL('../entities/Trip', import.meta.url), 'utf8'));
  const content = Object.fromEntries(Object.keys(schema.properties)
    .filter(key => !['trashed_at', 'rail_journey_id', 'rail_leg_key', 'departure_station_id', 'arrival_station_id'].includes(key)).map(key => [key, `original-${key}`]));
  assert.deepEqual(getTripEditableData({
    ...content, id: 'original', user_id: 'owner', created_by: 'owner@example.com',
    created_date: 'yesterday', updated_date: 'today', trashed_at: 'today',
    _shared: true, _shareToken: 'token', _sourceId: 'source',
    rail_journey_id: 'journey', rail_leg_key: 'leg', departure_station_id: 'dep', arrival_station_id: 'arr',
  }), content);
});

const editableTrip = {
  date: '2026-10-16', category: '普通', service_name: 'Train',
  departure_station: 'A', arrival_station: 'B',
  departure_time: '09:00', arrival_time: '10:00',
  departure_tz_offset: 0, arrival_tz_offset: 0, arrival_day_offset: 0,
  notes: 'original',
};

test('autosave sends only changed fields while clearing stale derived duration', () => {
  const previous = prepareTripFormData(editableTrip, { isUpdate: true });
  assert.deepEqual(getTripFormUpdates({ ...editableTrip, notes: 'new' }, previous), {
    updates: { notes: 'new' }, errors: {},
  });
  const { updates } = getTripFormUpdates({ ...editableTrip, arrival_time: '' }, previous);
  assert.deepEqual(updates, { arrival_time: null, duration_minutes: null });
});

test('invalid required fields and partial times do not prevent unrelated valid edits from saving', () => {
  const previous = prepareTripFormData(editableTrip, { isUpdate: true });
  const { updates, errors } = getTripFormUpdates({
    ...editableTrip, service_name: '', departure_time: '1', departure_country: 'H', fare_currency: 'US', notes: 'save me',
  }, previous);
  assert.deepEqual(updates, { notes: 'save me' });
  assert.deepEqual(Object.keys(errors).sort(), ['departure_country', 'departure_time', 'fare_currency', 'service_name']);
});

test('autosave normalizes country, currency and time values and recalculates timezone-aware duration', () => {
  const previous = prepareTripFormData(editableTrip, { isUpdate: true });
  const { updates, errors } = getTripFormUpdates({
    ...editableTrip, departure_time: '9:5', departure_country: 'hk', fare_currency: 'hkd',
    arrival_time: '12:00', arrival_tz_offset: '1',
  }, previous);
  assert.deepEqual(errors, {});
  assert.equal(updates.departure_time, '09:05');
  assert.equal(updates.departure_country, 'HK');
  assert.equal(updates.fare_currency, 'HKD');
  assert.equal(updates.duration_minutes, 115);
});

test('special place edits mirror the name into both stations and preserve point coordinates', () => {
  const form = { ...editableTrip, category: '住宿', service_name: 'Hotel', departure_lat: '22.3', departure_lng: '114.2' };
  const previous = prepareTripFormData(form, { isSpecial: true, isUpdate: true });
  const { updates } = getTripFormUpdates({ ...form, service_name: 'New hotel' }, previous, { isSpecial: true });
  assert.deepEqual(updates, { service_name: 'New hotel', departure_station: 'New hotel', arrival_station: 'New hotel' });
  assert.equal(previous.departure_lat, 22.3);
  assert.equal(previous.departure_lng, 114.2);
});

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
