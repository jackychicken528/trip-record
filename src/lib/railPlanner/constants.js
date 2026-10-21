export const API_BASE = 'https://api.timetable.eurail.com/v2';
export const SEAT_AVAILABILITY_API = `${API_BASE}/reservations/seat-availability`;
export const RESERVATION_PROVIDER_URLS = {
    gwr: 'https://www.gwr.com/myaccount/my-trips',
    lner: 'https://www.lner.co.uk/',
    'rail-europe': 'https://www.raileurope.com/',
};
export const READING = {
    station: 'Reading (United Kingdom)',
    id: '7031490',
    geocoordinates: { lat: 51.456385, lon: -0.972219 },
    trainStation: true,
};
export const FRANKFURT = {
    station: 'Frankfurt(Main)Hbf (Germany)',
    id: '8011068',
    geocoordinates: { lat: 50.106664, lon: 8.662779 },
    trainStation: true,
};
export const FARRINGDON = {
    station: 'Farringdon (United Kingdom)',
    id: '7005770',
    geocoordinates: { lat: 51.517503, lon: -0.104446 },
    trainStation: true,
};
export const LIVERPOOL_STREET = {
    station: 'London Liverpool Street (United Kingdom)',
    id: '7069650',
    geocoordinates: { lat: 51.517997, lon: -0.081424 },
    trainStation: true,
};
export const FARRINGDON_MIN_CONNECTION_MINUTES = 5;
export const LIVERPOOL_STREET_MIN_CONNECTION_MINUTES = 10;
export const ST_PANCRAS = {
    station: 'London St Pancras (United Kingdom)',
    id: '7015550',
    geocoordinates: { lat: 51.530277, lon: -0.124168 },
    trainStation: true,
};
export const KINGS_CROSS = {
    station: 'London Kings Cross (United Kingdom)',
    id: '7061210',
    geocoordinates: { lat: 51.531391, lon: -0.12139 },
    trainStation: true,
};
export const STATUS_ORDER = {
    NO_RESERVATION: 0,
    OPTIONAL: 1,
    RECOMMENDED: 2,
    REQUIRED: 3,
    INVALID: 4,
};
export const FACILITY_LABELS = {
    Wf: 'Wi-Fi',
    BW: '餐飲吧',
    NS: '禁菸',
    SA: '輕食服務',
    BR: '餐車',
};
// Eurail rejects timetable requests whose tripsNumber is outside 1–6.
export const MAX_SEED_TRIP_COUNT = 6;
export const MAX_TIMETABLE_BACKFILL_PAGES = 6;
