import test from 'node:test';
import assert from 'node:assert/strict';

import { parseTextImportLine } from '../src/lib/textImport.js';

test('parseTextImportLine parses Excel trip plan transport rows', () => {
  const row = '2026-06-08\tMON\t地鐵\t港鐵 屯馬線 屯門方向\t紅磡\t07:30\t→\t柯士甸\t07:35\t00:05\t[MTR] 屯馬線\t普通車\t2.9 km\tHKD\t3';

  assert.deepEqual(parseTextImportLine(row), {
    date: '2026-06-08',
    category: '地鐵',
    service_name: '港鐵 屯馬線 屯門方向',
    departure_station: '紅磡',
    departure_time: '07:30',
    arrival_station: '柯士甸',
    arrival_time: '07:35',
    route: '[MTR] 屯馬線',
    seat_class: '普通車',
    distance_km: 2.9,
    fare_currency: 'HKD',
    fare: '3',
  });
});

test('parseTextImportLine parses Excel trip plan lodging rows with missing cells', () => {
  const row = '2026-06-08\tMON\t住宿\t貴港\t\t\t\t\t\t\t\t單人房\t0.0 km\tCNY\t200';

  assert.deepEqual(parseTextImportLine(row), {
    date: '2026-06-08',
    category: '住宿',
    service_name: '貴港',
    departure_station: '貴港',
    arrival_station: '貴港',
    seat_class: '單人房',
    distance_km: 0,
    fare_currency: 'CNY',
    fare: '200',
  });
});

test('parseTextImportLine parses Excel transport rows with omitted trailing cells', () => {
  const row = '2026-06-08\tMON\t地鐵\t港鐵 屯馬線 屯門方向\t紅磡\t07:30\t→\t柯士甸\t07:35\t00:05\t[MTR] 屯馬線';

  assert.deepEqual(parseTextImportLine(row), {
    date: '2026-06-08',
    category: '地鐵',
    service_name: '港鐵 屯馬線 屯門方向',
    departure_station: '紅磡',
    departure_time: '07:30',
    arrival_station: '柯士甸',
    arrival_time: '07:35',
    route: '[MTR] 屯馬線',
  });
});

test('parseTextImportLine keeps legacy text import rows working', () => {
  const row = '2026-06-08\t地鐵\t港鐵 屯馬線 屯門方向\t紅磡\tHK\t07:30\t→\t柯士甸\tHK\t07:35\t00:05\t普通車\t1\t車\t2\t行\t3\t席\t[MTR] 屯馬線\t普通車\t2.9 km\t2.9\tHKD 3\t備注';

  assert.deepEqual(parseTextImportLine(row), {
    date: '2026-06-08',
    category: '地鐵',
    service_name: '港鐵 屯馬線 屯門方向',
    departure_station: '紅磡',
    departure_country: 'HK',
    departure_time: '07:30',
    arrival_station: '柯士甸',
    arrival_country: 'HK',
    arrival_time: '07:35',
    seat_class: '普通車',
    car_number: '1',
    row_number: '2',
    seat_number: '3',
    route: '[MTR] 屯馬線',
    vehicle_model: '普通車',
    distance_km: 2.9,
    fare_currency: 'HKD',
    fare: '3',
    notes: '備注',
  });
});

test('parseTextImportLine keeps compact weekday lodging rows working', () => {
  const row = '2026-06-08\tMON\t住宿\t貴港\t單人房\t0.0 km\tCNY\t200';

  assert.deepEqual(parseTextImportLine(row), {
    date: '2026-06-08',
    category: '住宿',
    service_name: '貴港',
    departure_station: '貴港',
    arrival_station: '貴港',
    seat_class: '單人房',
    distance_km: 0,
    fare_currency: 'CNY',
    fare: '200',
  });
});
