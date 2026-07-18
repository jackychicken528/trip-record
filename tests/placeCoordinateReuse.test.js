import test from 'node:test';
import assert from 'node:assert/strict';

import { findReusablePlaceCoordinates, normalizePlaceName } from '../src/lib/placeCoordinateReuse.js';

test('normalizePlaceName ignores casing, surrounding whitespace, and full-width characters', () => {
  assert.equal(normalizePlaceName('  ＡＰＡ  Hotel  '), 'apa hotel');
});

test('same-name special places inherit the newest valid coordinate pair', () => {
  const trips = [
    { id: 'old', date: '2025-01-01', category: '住宿', service_name: 'APA Hotel', departure_lat: 35.1, departure_lng: 139.1 },
    { id: 'new', date: '2026-05-01', category: '住宿', service_name: '  apa   hotel ', departure_lat: '35.2', departure_lng: '139.2' },
    { id: 'attraction', date: '2026-06-01', category: '觀光', service_name: 'APA Hotel', departure_lat: 35.3, departure_lng: 139.3 },
  ];

  const match = findReusablePlaceCoordinates(trips, { serviceName: 'ＡＰＡ HOTEL', category: '住宿' });

  assert.equal(match.lat, 35.2);
  assert.equal(match.lng, 139.2);
  assert.equal(match.sourceTrip.id, 'new');
});

test('coordinate reuse excludes the edited record, shared trips, trash, and invalid pairs', () => {
  const trips = [
    { id: 'editing', date: '2026-06-01', category: '觀光', service_name: '淺草寺', departure_lat: 35.7, departure_lng: 139.7 },
    { id: 'shared', date: '2026-05-01', category: '觀光', service_name: '淺草寺', departure_lat: 35.6, departure_lng: 139.6, _shared: true },
    { id: 'trash', date: '2026-04-01', category: '觀光', service_name: '淺草寺', departure_lat: 35.5, departure_lng: 139.5, trashed_at: '2026-07-01' },
    { id: 'invalid', date: '2026-03-01', category: '觀光', service_name: '淺草寺', departure_lat: 100, departure_lng: 139.4 },
    { id: 'empty', date: '2026-02-01', category: '觀光', service_name: '淺草寺', departure_lat: null, departure_lng: null },
  ];

  assert.equal(findReusablePlaceCoordinates(trips, {
    serviceName: '淺草寺',
    category: '觀光',
    excludeId: 'editing',
  }), null);
});
