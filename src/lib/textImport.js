import { normalizeCountryCode } from './countryCodes.js';
import { parseFareCurrency } from './tripHelpers.js';

const SPECIAL_CATEGORIES = ['住宿', '觀光'];
const WEEKDAY_RE = /^(sun|mon|tue|wed|thu|fri|sat|日|一|二|三|四|五|六)$/i;

function cleanValue(value) {
  const text = String(value || '').trim();
  return text && text !== '/' ? text : '';
}

function isPlaceholderValue(value) {
  return ['', 'N/A', 'NA', 'NIL', 'NONE', '-'].includes(String(value || '').trim().toUpperCase());
}

function parseDistanceKm(value) {
  const raw = String(value || '').trim();
  if (!raw) return undefined;
  const parsed = parseFloat(raw.replace(/\s*km$/i, '').replace(/,/g, ''));
  return Number.isNaN(parsed) ? undefined : parsed;
}

function applyFare(trip, currencyValue, fareValue) {
  const currency = String(currencyValue || '').trim().toUpperCase();
  const fare = String(fareValue || '').trim();
  if (currency && /^[A-Z]{3}$/.test(currency)) trip.fare_currency = currency;
  if (fare) trip.fare = fare;
  if (!trip.fare_currency && trip.fare) {
    const parsedFare = parseFareCurrency(trip.fare);
    if (parsedFare.fare_currency) {
      trip.fare_currency = parsedFare.fare_currency;
      trip.fare = parsedFare.fare;
    }
  }
}

function cleanTrip(trip) {
  Object.keys(trip).forEach(k => { if (trip[k] === '' || trip[k] === undefined) delete trip[k]; });
  return trip;
}

function parseSpecialTrip(parts) {
  const hasWeekday = WEEKDAY_RE.test(parts[1]?.trim() || '');
  const categoryIndex = hasWeekday ? 2 : 1;
  const category = parts[categoryIndex]?.trim();
  if (!SPECIAL_CATEGORIES.includes(category)) return null;

  const name = cleanValue(parts[categoryIndex + 1]);
  if (!parts[0]?.trim() || !name) return null;

  const trip = {
    date: parts[0].trim(),
    category,
    service_name: name,
    departure_station: name,
    arrival_station: name,
  };

  const seatClass = cleanValue(parts[categoryIndex + 2]);
  if (seatClass) trip.seat_class = seatClass;

  const distance = parseDistanceKm(parts[categoryIndex + 3]);
  if (distance !== undefined) trip.distance_km = distance;

  applyFare(trip, parts[categoryIndex + 4], parts[categoryIndex + 5]);

  const notes = parts.slice(categoryIndex + 6).map(cleanValue).filter(value => !isPlaceholderValue(value));
  if (notes.length > 0) trip.notes = notes.join(' / ');

  return cleanTrip(trip);
}

function parseExcelPlanTrip(parts) {
  if (!WEEKDAY_RE.test(parts[1]?.trim() || '')) return null;
  if (parts.length < 12 && parts[6]?.trim() !== '→') return null;

  const category = cleanValue(parts[2]);
  const serviceName = cleanValue(parts[3]);
  if (!parts[0]?.trim() || !category || !serviceName) return null;

  if (SPECIAL_CATEGORIES.includes(category)) {
    const trip = {
      date: parts[0].trim(),
      category,
      service_name: serviceName,
      departure_station: serviceName,
      arrival_station: serviceName,
    };

    const seatClass = cleanValue(parts[11]);
    if (seatClass) trip.seat_class = seatClass;

    const distance = parseDistanceKm(parts[12]);
    if (distance !== undefined) trip.distance_km = distance;

    applyFare(trip, parts[13], parts[14]);

    const notes = parts.slice(15).map(cleanValue).filter(value => !isPlaceholderValue(value));
    if (notes.length > 0) trip.notes = notes.join(' / ');

    return cleanTrip(trip);
  }

  const trip = {
    date: parts[0].trim(),
    category,
    service_name: serviceName,
    departure_station: cleanValue(parts[4]),
    departure_time: cleanValue(parts[5]),
    arrival_station: cleanValue(parts[7]),
    arrival_time: cleanValue(parts[8]),
    route: cleanValue(parts[10]),
    seat_class: cleanValue(parts[11]),
  };

  const distance = parseDistanceKm(parts[12]);
  if (distance !== undefined) trip.distance_km = distance;

  applyFare(trip, parts[13], parts[14]);

  const notes = parts.slice(15).map(cleanValue).filter(value => !isPlaceholderValue(value));
  if (notes.length > 0) trip.notes = notes.join(' / ');

  return cleanTrip(trip);
}

function parseLegacyTrip(parts) {
  const trip = {};
  let i = 0;
  trip.date = parts[i]?.trim(); i++;
  trip.category = parts[i]?.trim(); i++;
  trip.service_name = parts[i]?.trim(); i++;
  trip.departure_station = parts[i]?.trim(); i++;

  const departureCountry = normalizeCountryCode(parts[i]);
  if (departureCountry) {
    trip.departure_country = departureCountry;
    i++;
  }

  trip.departure_time = parts[i]?.trim(); i++;
  if (parts[i]?.trim() === '→') i++;

  trip.arrival_station = parts[i]?.trim(); i++;

  const arrivalCountry = normalizeCountryCode(parts[i]);
  if (arrivalCountry) {
    trip.arrival_country = arrivalCountry;
    i++;
  }

  trip.arrival_time = parts[i]?.trim(); i++;
  // Duration is skipped because the app recalculates it.
  i++;

  trip.seat_class = parts[i]?.trim(); i++;

  if (parts[i] !== undefined && parts[i + 1] === '車') { trip.car_number = parts[i]?.trim(); i += 2; }
  if (parts[i] !== undefined && parts[i + 1] === '行') { trip.row_number = parts[i]?.trim(); i += 2; }
  if (parts[i] !== undefined && parts[i + 1] === '席') { trip.seat_number = parts[i]?.trim(); i += 2; }

  trip.route = parts[i]?.trim(); i++;
  trip.vehicle_model = parts[i]?.trim(); i++;

  const distance = parseDistanceKm(parts[i]); i++;
  if (distance !== undefined) trip.distance_km = distance;

  i++;

  applyFare(trip, '', parts[i]);
  i++;

  const notes = parts.slice(i).map(s => s.trim()).filter(Boolean).join(' / ');
  if (notes) trip.notes = notes;

  return cleanTrip(trip);
}

export function parseTextImportLine(line) {
  const parts = String(line || '').split('\t');
  if (parts.length < 8) return null;

  return parseExcelPlanTrip(parts) || parseSpecialTrip(parts) || parseLegacyTrip(parts);
}
