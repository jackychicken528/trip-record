export const A = { id: 'A', station: 'Berlin (Germany)', trainStation: true, geocoordinates: { lat: 52.525, lon: 13.369 } };
export const B = { id: 'B', station: 'Hamburg (Germany)', trainStation: true, geocoordinates: { lat: 53.553, lon: 10.007 } };
export const C = { id: 'C', station: 'Munich (Germany)', trainStation: true, geocoordinates: { lat: 48.14, lon: 11.558 } };
export const DAY = '2026-11-02';
export function train(origin = A, destination = B, departure = '10:00', arrival = '11:00', id = 'train-1') {
  const point = (station, clock) => ({ id: station.id, station: station.station, country: 'Germany', geocoordinates: station.geocoordinates, dateTimeInISO: clock.includes('T') ? clock : `${DAY}T${clock}:00.000Z` });
  return { id, type: 'TRAIN_TRAVEL', start: point(origin, departure), end: point(destination, arrival),
    transport: { type: 'Train', code: `IC ${id}`, trainNumber: id, operatorName: 'DB' },
    duration: { hours: 1, minutes: 0 }, legReservationStatus: 'NO_RESERVATION' };
}
export function journey(legs = [train()], id = 'journey-1') {
  return { id, departure: legs[0].start.dateTimeInISO, arrival: legs.at(-1).end.dateTimeInISO,
    duration: { hours: 1, minutes: 0 }, legs };
}
export function payload(result = journey()) {
  return { journey: result, origin: A, destination: B, vias: [], searchDate: DAY,
    settings: { minChangeTime: 1, closeStations: true, eurostarMinutes: 60, excludeOutOfPass: false, londonOptimization: true } };
}
export function request(result = journey()) {
  return { operationId: crypto.randomUUID(), payload: payload(result), tripName: '歐洲旅程', expectedTrips: [] };
}
export function searchSnapshot(extra = {}) {
  return { origin: A, destination: B, vias: [], requestedVias: [], date: DAY, time: '09:00',
    arrivalMode: false, seedTripCount: 5, minChangeTime: 1, excludeOutOfPass: false, source: 'eurail', ...extra };
}
export function workflowContext(extra = {}) {
  const state = {};
  const context = { abortRef: { current: null }, debugRequestIdRef: { current: 0 }, debugMode: false,
    londonOptimization: false, closeStations: true, eurostarMinutes: 60, lastSearch: searchSnapshot(), ...extra };
  return { state, context: new Proxy(context, { get(target, key) {
    if (key in target) return target[key];
    if (String(key).startsWith('set')) return value => { const name = String(key).slice(3); state[name] = typeof value === 'function' ? value(state[name] || []) : value; };
  } }) };
}
