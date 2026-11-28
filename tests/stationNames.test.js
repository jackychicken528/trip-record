import test from 'node:test';
import assert from 'node:assert/strict';
import { stationNameResolver, unifyStationNames } from '../src/lib/stationNames.js';
import { convertRailJourney, withExistingStationNames } from '../src/lib/railJourney.js';
import { currencyForCountry } from '../src/lib/countryCurrency.js';
import { A, B, train, journey } from '../test-support/railFixtures.js';

const rail = (departure, arrival, extra = {}) => ({ category: 'Train', main_category_id: 'main-rail', departure_country: 'BE', arrival_country: 'BE',
  departure_station: departure.name, departure_lat: departure.lat, departure_lng: departure.lng,
  arrival_station: arrival.name, arrival_lat: arrival.lat, arrival_lng: arrival.lng, ...extra });
const ANVERS = { name: 'Anvers-Central', lat: 51.217216, lng: 4.421113 };
const ANTWERPEN = { name: 'Antwerpen Centraal', lat: 51.216022, lng: 4.421016 };
const MIDI = { name: 'Bruxelles-Midi', lat: 50.835833, lng: 4.336667 };
const MIDI_FEED = { name: 'Bruxelles Midi', lat: 50.83571, lng: 4.33653 };
const KX = { name: 'London Kings Cross', lat: 51.5308, lng: -0.1238 };
const KX_TUBE = { name: 'Kings Cross St Pancras', lat: 51.530167, lng: -0.123355 };

test('station variants from different feeds take the most used name', () => {
  const trips = unifyStationNames([rail(ANVERS, MIDI), rail(ANVERS, MIDI), rail(ANTWERPEN, MIDI_FEED),
    rail(MIDI_FEED, ANVERS, { main_category_id: 'main-custom-1' })]);
  assert.deepEqual(trips.map(trip => [trip.departure_station, trip.arrival_station]),
    [['Anvers-Central', 'Bruxelles-Midi'], ['Anvers-Central', 'Bruxelles-Midi'], ['Anvers-Central', 'Bruxelles-Midi'], ['Bruxelles-Midi', 'Anvers-Central']]);
});

test('nearby but different stations and other transport keep their names', () => {
  const kx = { ...KX, name: 'London Kings Cross' };
  const trips = unifyStationNames([rail(kx, ANVERS, { departure_country: 'GB' }), rail(KX_TUBE, ANVERS, { departure_country: 'GB' }),
    rail({ ...ANTWERPEN }, MIDI, { main_category_id: 'main-bus', category: 'Bus' })]);
  assert.equal(trips[1].departure_station, 'Kings Cross St Pancras');
  assert.equal(trips[2].departure_station, 'Antwerpen Centraal');
});

test('a new station name resolves by station ID or a London prefix', () => {
  const resolve = stationNameResolver([rail(ANVERS, MIDI, { departure_station_id: 'be-1' }),
    rail({ name: 'London Paddington', lat: 51.5165, lng: -0.1767 }, MIDI, { departure_country: 'GB' })]);
  assert.equal(resolve({ ...rail({ name: 'Antwerp', lat: 51.3, lng: 4.5 }, MIDI), departure_station_id: 'be-1' }, 'departure'), 'Anvers-Central');
  assert.equal(resolve(rail({ name: 'Paddington', lat: 51.5172, lng: -0.1773 }, MIDI, { departure_country: 'GB' }), 'departure'), 'London Paddington');
  assert.equal(resolve(rail({ name: 'Somewhere', lat: 50, lng: 4 }, MIDI), 'departure'), 'Somewhere');
});

test('saved rail trips reuse existing names and the departure country currency', () => {
  const [entry] = convertRailJourney(journey([train(A, B)]));
  assert.equal(entry.trip.fare_currency, 'EUR');
  const existing = { ...entry.trip, id: 'old', departure_station: 'Berlin Hbf' };
  const [renamed] = withExistingStationNames([entry], [existing]);
  assert.equal(renamed.trip.departure_station, 'Berlin Hbf');
  assert.equal(currencyForCountry('GB'), 'GBP');
  assert.equal(currencyForCountry('ch'), 'CHF');
});

test('a Eurail reservation fee keeps its amount in the departure country currency', () => {
  const leg = train(A, B);
  leg.start = { ...leg.start, country: 'United Kingdom', geocoordinates: { lat: 51.53, lon: -0.126 } };
  leg.end = { ...leg.end, country: 'United Kingdom', geocoordinates: { lat: 51.46, lon: -0.97 } };
  leg.legReservationStatus = 'REQUIRED';
  leg.prices = [{ type: 'FIRST_CLASS', amount: 30, currency: 'EUR' }];
  const [{ trip }] = convertRailJourney(journey([leg]));
  assert.equal(trip.fare, '30');
  assert.equal(trip.fare_currency, 'GBP');
});
