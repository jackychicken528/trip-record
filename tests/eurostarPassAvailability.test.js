import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bEuropeDayDate, createBEuropePassAvailability, parseBEuropeConnections, passAvailabilityRequest,
} from '../server/bEuropePassAvailability.js';
import {
  EUROSTAR_DESTINATIONS, EUROSTAR_LONDON, buildPassAvailabilityRows, eurostarLeg, eurostarTrainsFromPlan, fetchPassAvailability,
} from '../src/lib/eurostarPassAvailability.js';

function offer(price, extra = {}) {
  return {
    price, priceLabel: `€ ${price}`, lowSeat: false, ...extra,
    getOfferDetailsResponse: { legs: [{ trainLabel: extra.trainLabel || 'EUR 9014', isWalk: false }] },
  };
}

function connection({ day = 'Friday 6 November 2026', dep, arr, train, second = [35], first = [], transfers = 0, soldOut = false }) {
  const seat = prices => (prices.length ? { pages: [{ connectionOffers: prices.map(price => offer(price, { trainLabel: train })) }] } : null);
  return {
    dayTitle: day, departureTimeLabel: dep, arrivalTimeLabel: arr, arrivalOnNextDay: false, transfers,
    isNotBookableSoldOut: soldOut, isNotBookableYet: false,
    secondClass: { seat: seat(second) }, firstClass: { seat: seat(first) },
  };
}

function payload(connections) {
  return { failure: false, errorInfos: [], trainSelectionZoneData: { trainSelectionData: { days: [{ dayLabel: 'x', connections }] } } };
}

test('pass availability requests need London at one end and a valid date and class', () => {
  const url = query => new URL(`http://local/api/trip-record/rail/eurostar-pass?${query}`);
  assert.deepEqual(passAvailabilityRequest(url('from=GBSPX&to=FRPNO&date=2026-11-06&class=2')),
    { from: 'GBSPX', to: 'FRPNO', date: '2026-11-06', travelClass: 2 });
  assert.deepEqual(passAvailabilityRequest(url('from=NLASC&to=GBSPX&date=2026-11-06&class=1')),
    { from: 'NLASC', to: 'GBSPX', date: '2026-11-06', travelClass: 1 });
  assert.equal(passAvailabilityRequest(url('from=FRPNO&to=BEBMI&date=2026-11-06&class=2')), null);
  assert.equal(passAvailabilityRequest(url('from=GBSPX&to=FRPNO&date=6/11/2026&class=2')), null);
  assert.equal(passAvailabilityRequest(url('from=GBSPX&to=FRPNO&date=2026-11-06&class=3')), null);
});

test('B-Europe day titles become ISO dates', () => {
  assert.equal(bEuropeDayDate('Tuesday 10 November 2026'), '2026-11-10');
  assert.equal(bEuropeDayDate('Monday 9 Nov 2026'), '2026-11-09');
  assert.equal(bEuropeDayDate('nonsense'), null);
});

test('B-Europe parsing keeps direct Eurostar trains on the date with the cheapest class offer', () => {
  const trains = parseBEuropeConnections(payload([
    connection({ day: 'Thursday 5 November 2026', dep: '20:01', arr: '23:21', train: 'EUR 9054' }),
    connection({ dep: '06:01', arr: '09:26', train: 'EUR 9080', second: [45, 35], first: [40] }),
    connection({ dep: '07:04', arr: '11:15', train: 'EUR 9110', transfers: 1 }),
    connection({ dep: '08:01', arr: '11:26', train: 'EUR 9008', second: [], first: [40] }),
    connection({ dep: '09:00', arr: '12:00', train: 'TGV 7026' }),
  ]), '2026-11-06', 2);
  assert.deepEqual(trains.map(train => [train.train, train.status, train.price]), [
    ['9080', 'available', 35],
    ['9008', 'sold-out', null],
  ]);
  const first = parseBEuropeConnections(payload([
    connection({ dep: '06:01', arr: '09:26', train: 'EUR 9080', first: [40] }),
  ]), '2026-11-06', 1);
  assert.equal(first[0].priceLabel, '€ 40');
});

test('a sweep opens one session, pages through the day and caches the answer', async () => {
  const calls = [];
  const responses = {
    5: [connection({ dep: '06:01', arr: '09:26', train: 'EUR 9080' }), connection({ dep: '07:04', arr: '10:29', train: 'EUR 9004' })],
    7: [connection({ dep: '07:04', arr: '10:29', train: 'EUR 9004' }), connection({ dep: '11:31', arr: '14:55', train: 'EUR 9022' })],
    11: [connection({ dep: '20:01', arr: '23:25', train: 'EUR 9054' }), connection({ day: 'Saturday 7 November 2026', dep: '06:31', arr: '09:50', train: 'EUR 9002' })],
  };
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if (!init.method) {
      return new Response('<div>{&quot;sharedCacheDossierId&quot;:&quot;11111111-2222-3333-4444-555555555555&quot;}</div>', {
        headers: { 'set-cookie': 'session=abc; Path=/; HttpOnly' },
      });
    }
    const body = JSON.parse(init.body);
    assert.equal(body.sharedCacheDossierId, '11111111-2222-3333-4444-555555555555');
    assert.equal(body.departurePreference.date, '06/11/2026');
    assert.deepEqual(body.partyMembers[0].reductCards, [{ code: 'IR2', residenceCountry: 'GB' }]);
    assert.equal(init.headers.Cookie, 'session=abc');
    return Response.json(payload(responses[body.departurePreference.time] || []));
  };
  const service = createBEuropePassAvailability({ fetchImpl });
  const url = new URL('http://local/api/trip-record/rail/eurostar-pass?from=GBSPX&to=FRPNO&date=2026-11-06&class=2');
  const result = await service.handle(url);
  assert.equal(result.status, 200);
  assert.equal(result.body.complete, true);
  assert.deepEqual(result.body.trains.map(train => train.train), ['9080', '9004', '9022', '9054']);
  const searchHours = calls.filter(call => call.init.method === 'POST').map(call => JSON.parse(call.init.body).departurePreference.time);
  assert.deepEqual(searchHours, [5, 7, 11]);
  const before = calls.length;
  await service.handle(url);
  assert.equal(calls.length, before);
});

test('B-Europe failures and invalid requests become JSON errors', async () => {
  const service = createBEuropePassAvailability({ fetchImpl: async () => new Response('<html>no dossier</html>') });
  const failed = await service.handle(new URL('http://local/x?from=GBSPX&to=BEBMI&date=2026-11-06&class=2'));
  assert.equal(failed.status, 502);
  assert.match(failed.body.error, /B-Europe/);
  const invalid = await service.handle(new URL('http://local/x?from=GBSPX&to=GBSPX&date=2026-11-06&class=2'));
  assert.equal(invalid.status, 400);
});

test('Transitous plans become direct Eurostar trains in station-local time', () => {
  const plan = {
    itineraries: [
      { legs: [{ mode: 'WALK' }, { mode: 'HIGHSPEED_RAIL', agencyName: 'Eurostar', tripShortName: '9014', displayName: 'EST 9014', startTime: '2026-11-06T09:31:00Z', endTime: '2026-11-06T11:54:00Z' }] },
      { legs: [{ mode: 'HIGHSPEED_RAIL', agencyName: 'SNCF', tripShortName: '7026', startTime: '2026-11-06T10:00:00Z', endTime: '2026-11-06T11:00:00Z' }] },
      { legs: [{ mode: 'HIGHSPEED_RAIL', agencyName: 'Eurostar', tripShortName: '9002', startTime: '2026-11-07T06:31:00Z', endTime: '2026-11-07T08:50:00Z' }] },
    ],
  };
  assert.deepEqual(eurostarTrainsFromPlan(plan, '2026-11-06', 'Europe/London', 'Europe/Paris'), [
    { train: '9014', departure: '09:31', arrival: '12:54', arrivalNextDay: false },
  ]);
});

test('rows merge terminals by train number and mark unoffered trains', () => {
  const [paris, brussels, amsterdam] = EUROSTAR_DESTINATIONS;
  assert.deepEqual(eurostarLeg('to-london', paris), { from: paris, to: EUROSTAR_LONDON });
  const rows = buildPassAvailabilityRows([
    {
      code: paris.code,
      timetable: [{ train: '9008', departure: '08:01', arrival: '11:26' }, { train: '9014', departure: '09:31', arrival: '12:54' }],
      availability: { trains: [{ train: '9014', departure: '09:31', arrival: '12:54', status: 'available', priceLabel: '€ 35', lowSeats: true }] },
    },
    {
      code: brussels.code,
      timetable: [{ train: '9114', departure: '08:16', arrival: '11:13' }],
      availability: { trains: [{ train: '9114', departure: '08:16', arrival: '11:13', status: 'available', priceLabel: '€ 35' }] },
    },
    { code: amsterdam.code, timetable: [{ train: '9114', departure: '08:16', arrival: '13:20' }], availability: null },
  ], 'from-london');
  assert.deepEqual(rows.map(row => row.train), ['9008', '9114', '9014']);
  assert.equal(rows[0].cells.FRPNO.status, 'unavailable');
  assert.equal(rows[1].cells.BEBMI.status, 'available');
  assert.equal(rows[1].cells.NLASC.status, 'pending');
  assert.equal(rows[1].cells.FRPNO, undefined);
  assert.equal(rows[2].cells.FRPNO.lowSeats, true);
});

test('the client reports relay errors and missing server mode', async () => {
  const [paris] = EUROSTAR_DESTINATIONS;
  const leg = { from: EUROSTAR_LONDON, to: paris, date: '2026-11-06', travelClass: 2 };
  await assert.rejects(fetchPassAvailability({ ...leg, fetchImpl: async () => new Response('missing', { status: 404 }) }), /內建伺服器/);
  await assert.rejects(fetchPassAvailability({ ...leg, fetchImpl: async () => Response.json({ error: 'B-Europe 查詢次數已達上限，請稍後再試。' }, { status: 429 }) }), /上限/);
  let requested = '';
  const result = await fetchPassAvailability({ ...leg, fetchImpl: async url => { requested = url; return Response.json({ trains: [] }); } });
  assert.deepEqual(result, { trains: [] });
  assert.equal(requested, '/api/trip-record/rail/eurostar-pass?from=GBSPX&to=FRPNO&date=2026-11-06&class=2');
});
