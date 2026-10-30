import test from 'node:test';
import assert from 'node:assert/strict';

import { parseTextImportLine, parseTextImportText } from '../src/lib/textImport.js';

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

test('parseTextImportText parses Eurail journey JSON into train trips and skips transfers', () => {
  const source = JSON.stringify({
    departure: '2026-08-14T05:10:00',
    price: 73.1,
    legs: [
      {
        type: 'TRAIN_TRAVEL',
        start: {
          station: 'Reading',
          country: 'United Kingdom',
          dateTimeInISO: '2026-08-14T05:10:00',
          geocoordinates: { lat: 51.456385, lon: -0.972219 },
        },
        end: {
          station: 'London Paddington',
          country: 'United Kingdom',
          dateTimeInISO: '2026-08-14T05:53:00',
          geocoordinates: { lat: 51.513889, lon: -0.175281 },
        },
        transport: {
          type: 'Train',
          code: 'T',
          operatorName: 'GWR',
          trainNumber: '1946',
          direction: 'London Paddington (United Kingdom)',
        },
        legReservationStatus: 'NO_RESERVATION',
        duration: { hours: 0, minutes: 43 },
      },
      {
        type: 'PLATFORM_CHANGE',
        start: { station: 'London Paddington', dateTimeInISO: '2026-08-14T05:53:00' },
        end: { station: 'London Paddington', dateTimeInISO: '2026-08-14T06:13:00' },
      },
      {
        type: 'TRAIN_TRAVEL',
        start: {
          station: 'London Paddington',
          country: 'United Kingdom',
          dateTimeInISO: '2026-08-14T06:13:00',
          geocoordinates: { lat: 51.5173, lon: -0.1774 },
        },
        end: {
          station: 'London Liverpool Street',
          country: 'United Kingdom',
          dateTimeInISO: '2026-08-14T06:24:00',
          geocoordinates: { lat: 51.5178, lon: -0.0823 },
        },
        transport: {
          type: 'Express',
          code: 'T',
          operatorName: 'Elizabeth line',
          trainNumber: '1160',
          direction: 'Shenfield (United Kingdom)',
        },
        legReservationStatus: 'REQUIRED',
        prices: [
          { type: 'FIRST_CLASS', amount: 46.4 },
          { type: 'SECOND_CLASS', amount: 37.1 },
        ],
        duration: { hours: 0, minutes: 11 },
      },
    ],
  });

  const trips = parseTextImportText(source);
  assert.equal(trips.length, 2);
  assert.deepEqual(trips[0], {
    date: '2026-08-14',
    category: 'Train',
    service_name: 'GWR 1946 To London Paddington',
    departure_station: 'Reading',
    departure_country: 'GB',
    departure_time: '05:10',
    arrival_station: 'London Paddington',
    arrival_country: 'GB',
    arrival_time: '05:53',
    route: 'GWR',
    vehicle_model: 'Train',
    duration_minutes: 43,
    departure_lat: 51.456385,
    departure_lng: -0.972219,
    arrival_lat: 51.513889,
    arrival_lng: -0.175281,
    fare: '0',
    fare_currency: 'EUR',
  });
  assert.equal(trips[1].category, 'Express');
  assert.equal(trips[1].service_name, 'Elizabeth line 1160 To Shenfield');
  assert.equal(trips[1].duration_minutes, 11);
  assert.equal(trips[1].fare, '46.4');
  assert.equal(trips[1].fare_currency, 'EUR');
  assert.deepEqual({
    departure_lat: trips[1].departure_lat,
    departure_lng: trips[1].departure_lng,
    arrival_lat: trips[1].arrival_lat,
    arrival_lng: trips[1].arrival_lng,
  }, {
    departure_lat: 51.5173,
    departure_lng: -0.1774,
    arrival_lat: 51.5178,
    arrival_lng: -0.0823,
  });
});

test('parseTextImportText records zero fare for optional and recommended Eurail reservations', () => {
  const makeLeg = (trainNumber, reservationStatus) => ({
    type: 'TRAIN_TRAVEL',
    start: { station: `Start ${trainNumber}`, country: 'France', dateTimeInISO: '2026-08-14T10:00:00' },
    end: { station: `End ${trainNumber}`, country: 'France', dateTimeInISO: '2026-08-14T11:00:00' },
    transport: { type: 'Train', operatorName: 'TER', trainNumber, direction: `End ${trainNumber} (France)` },
    legReservationStatus: reservationStatus,
  });
  const trips = parseTextImportText(JSON.stringify({
    departure: '2026-08-14T10:00:00',
    legs: [makeLeg('100', 'OPTIONAL'), makeLeg('101', 'RECOMMENDED')],
  }));

  assert.deepEqual(trips.map(trip => [trip.fare, trip.fare_currency]), [
    ['0', 'EUR'],
    ['0', 'EUR'],
  ]);
});

test('parseTextImportText names non-UK Eurail trains by train type', () => {
  const leg = (country, transport) => ({
    type: 'TRAIN_TRAVEL',
    start: { station: 'A', country, dateTimeInISO: '2026-08-14T10:00:00' },
    end: { station: 'B', country, dateTimeInISO: '2026-08-14T11:00:00' },
    transport,
  });
  const trips = parseTextImportText(JSON.stringify({
    departure: '2026-08-14T10:00:00',
    legs: [
      leg('Germany', { type: 'ICE', operatorName: 'DB Fernverkehr', trainNumber: '577', direction: 'München Hbf' }),
      leg('Switzerland', { type: 'Train', operatorName: 'SBB', trainNumber: '2513', direction: 'Bern' }),
      leg('United Kingdom', { type: 'Intercity', operatorName: 'LNER', trainNumber: '1S11', direction: 'Edinburgh' }),
    ],
  }));
  assert.deepEqual(trips.map(trip => trip.service_name), [
    'ICE 577 To München Hbf',
    'SBB 2513 To Bern',
    'LNER 1S11 To Edinburgh',
  ]);
});

test('parseTextImportText parses Jorudan text and merges 降車不要 segments', () => {
  const source = `ジョルダン　乗換案内
通常検索

検索条件： 飯田橋→鳥栖   2026/08/02（日） 01:35 出発
総額：24,490円

■飯田橋    2番線発
｜ 　［ＪＲ］中央・総武線各停(三鷹行)   5.3km   1～7号車
｜ 　04:48-04:58［10分］
｜ 　14,560円
◇代々木    3番線着・2番線発
｜ 　［ＪＲ］山手線内回り渋谷方面行   7.9km   6・10・11号車
｜ 　05:04-05:18［14分］
◇大崎 ≪降車不要≫     ［乗換0分+待ち1分］
｜ 　［ＪＲ］山手線内回り品川方面行   2.0km
｜ 　05:19-05:22［3分］
◇品川    1番線着・23番線発
｜ 　［新幹線］のぞみ99号（N700系）(博多行)   1168.1km   5・9・13・16号車
｜ 　06:00-10:46［286分］
｜ 　 ↓ （ 指定席 9,930円 ）
◇博多    15番線着・7番線発
｜ 　［ＪＲ］鹿児島本線区間快速(羽犬塚行)   28.6km
｜ 　10:56-11:34［38分］
■鳥栖    5番線着`;

  const trips = parseTextImportText(source);
  assert.equal(trips.length, 4);
  assert.deepEqual(trips.map(trip => [
    trip.departure_station,
    trip.arrival_station,
    trip.departure_time,
    trip.arrival_time,
    trip.distance_km,
  ]), [
    ['飯田橋', '代々木', '04:48', '04:58', 5.3],
    ['代々木', '品川', '05:04', '05:22', 9.9],
    ['品川', '博多', '06:00', '10:46', 1168.1],
    ['博多', '鳥栖', '10:56', '11:34', 28.6],
  ]);
  assert.equal(trips[1].departure_station, '代々木');
  assert.equal(trips[1].arrival_station, '品川');
  assert.equal(trips[0].service_name, '中央・総武線各停 三鷹行');
  assert.equal(trips[1].service_name, '山手線内回り 品川方面行');
  assert.equal(trips[2].vehicle_model, 'N700系');
  assert.equal(trips[2].service_name, 'のぞみ99号 博多行');
  assert.equal(trips[2].seat_class, '指定席');
  assert.equal(trips[2].fare, '9930');
  assert.equal(trips[3].service_name, '鹿児島本線区間快速 羽犬塚行');
});
