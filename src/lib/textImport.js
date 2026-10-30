import { normalizeCountryCode } from './countryCodes.js';
import { parseFareCurrency } from './tripHelpers.js';

const SPECIAL_CATEGORIES = ['住宿', '觀光'];
const WEEKDAY_RE = /^(sun|mon|tue|wed|thu|fri|sat|日|一|二|三|四|五|六)$/i;
const COUNTRY_NAME_CODES = new Map([
  ['austria', 'AT'], ['belgium', 'BE'], ['bulgaria', 'BG'], ['croatia', 'HR'],
  ['czech republic', 'CZ'], ['denmark', 'DK'], ['finland', 'FI'], ['france', 'FR'],
  ['germany', 'DE'], ['greece', 'GR'], ['hungary', 'HU'], ['ireland', 'IE'],
  ['italy', 'IT'], ['luxembourg', 'LU'], ['netherlands', 'NL'], ['norway', 'NO'],
  ['poland', 'PL'], ['portugal', 'PT'], ['romania', 'RO'], ['serbia', 'RS'],
  ['slovakia', 'SK'], ['slovenia', 'SI'], ['spain', 'ES'], ['sweden', 'SE'],
  ['switzerland', 'CH'], ['turkey', 'TR'], ['united kingdom', 'GB'],
  ['united states', 'US'], ['japan', 'JP'],
].map(([name, code]) => [name.normalize('NFKC').toLowerCase(), code]));
const EURAIL_NON_TRAVEL_LEG_TYPES = new Set([
  'PLATFORM_CHANGE',
  'STATION_CHANGE_PUBLIC_TRANSPORT',
  'STATION_CHANGE_PRIVATE_TRANSPORT',
  'CHKI',
]);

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
  Object.keys(trip).forEach(k => { if (trip[k] === '' || trip[k] === undefined || trip[k] === null) delete trip[k]; });
  return trip;
}

function normalizeImportedCountry(value) {
  const code = normalizeCountryCode(value);
  if (code) return code;
  const name = String(value || '').trim().normalize('NFKC').toLowerCase();
  return COUNTRY_NAME_CODES.get(name) || '';
}

function parseNumber(value) {
  if (value === null || value === undefined || value === '') return undefined;
  const parsed = Number.parseFloat(String(value).replace(/,/g, ''));
  return Number.isFinite(parsed) ? parsed : undefined;
}

function formatClock(hours, minutes) {
  const h = Number(hours);
  const m = Number(minutes);
  if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || h > 23 || m < 0 || m > 59) return '';
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function parseIsoOffset(value) {
  const match = String(value || '').match(/(Z|[+-]\d{2}:?\d{2})$/i);
  if (!match) return undefined;
  if (match[1].toUpperCase() === 'Z') return 0;
  const sign = match[1][0] === '-' ? -1 : 1;
  const [hours, minutes] = match[1].slice(1).split(':').map(Number);
  return sign * (hours + (minutes / 60));
}

function parseDateTimeParts(node, fallbackValue = '') {
  const iso = cleanValue(node?.dateTimeInISO) || cleanValue(fallbackValue);
  const isoMatch = iso.match(/^(\d{4})-(\d{1,2})-(\d{1,2})[T ](\d{1,2}):(\d{2})/);
  if (isoMatch) {
    return {
      date: `${isoMatch[1]}-${String(isoMatch[2]).padStart(2, '0')}-${String(isoMatch[3]).padStart(2, '0')}`,
      time: formatClock(isoMatch[4], isoMatch[5]),
      tzOffset: parseIsoOffset(iso),
    };
  }

  const dateMatch = iso.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  const timeValue = typeof node?.time === 'object'
    ? formatClock(node.time?.hours, node.time?.minutes)
    : cleanValue(node?.time);
  const timeMatch = timeValue.match(/(\d{1,2}):(\d{2})/);
  return {
    date: dateMatch
      ? `${dateMatch[1]}-${String(dateMatch[2]).padStart(2, '0')}-${String(dateMatch[3]).padStart(2, '0')}`
      : '',
    time: timeMatch ? formatClock(timeMatch[1], timeMatch[2]) : '',
    tzOffset: parseIsoOffset(iso),
  };
}

function dateDifferenceInDays(startDate, endDate) {
  if (!startDate || !endDate) return undefined;
  const start = Date.parse(`${startDate}T00:00:00Z`);
  const end = Date.parse(`${endDate}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return undefined;
  return Math.round((end - start) / 86400000);
}

function addDays(date, days) {
  const timestamp = Date.parse(`${date}T00:00:00Z`);
  if (!Number.isFinite(timestamp)) return date;
  const next = new Date(timestamp + (days * 86400000));
  return `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}-${String(next.getUTCDate()).padStart(2, '0')}`;
}

function inferRailCategory(value) {
  const text = String(value || '').normalize('NFKC');
  if (/新幹線/.test(text)) return '新幹線';
  if (/特急|TGV|Eurostar|ICE|Railjet|Frecciarossa|Italo|Thalys|AVE|express/i.test(text)) return '特急';
  if (/急行/.test(text)) return '急行';
  if (/快速/.test(text)) return '快速';
  return '普通';
}

function parseJourneyPrice(journey) {
  const rawPrice = journey?.price;
  const amount = typeof rawPrice === 'object'
    ? parseNumber(rawPrice?.amount ?? rawPrice?.value)
    : parseNumber(rawPrice);
  if (amount === undefined) return null;
  const currency = String(
    (typeof rawPrice === 'object' ? rawPrice?.currency : '')
      || journey?.currency
      || journey?.priceCurrency
      || 'EUR',
  ).trim().toUpperCase();
  return { amount, currency: /^[A-Z]{3}$/.test(currency) ? currency : 'EUR' };
}

function parseEurailReservationFare(leg, fallbackCurrency = 'EUR') {
  const status = cleanValue(leg?.legReservationStatus).toUpperCase();
  const currency = cleanValue(leg?.currency || fallbackCurrency).toUpperCase() || 'EUR';
  if (status !== 'REQUIRED') return { amount: 0, currency };

  const firstClassPrice = Array.isArray(leg?.prices)
    ? leg.prices.find(price => /^(FIRST|1ST)[_\s-]*CLASS$/i.test(cleanValue(price?.type)))
    : null;
  const amount = parseNumber(firstClassPrice?.amount ?? firstClassPrice?.value ?? firstClassPrice?.price);
  if (amount === undefined) return null;
  const priceCurrency = cleanValue(firstClassPrice?.currency || currency).toUpperCase();
  return { amount, currency: /^[A-Z]{3}$/.test(priceCurrency) ? priceCurrency : 'EUR' };
}

function isEurailTravelLeg(leg) {
  const type = String(leg?.type || '').trim().toUpperCase();
  if (!leg?.transport || !leg?.start?.station || !leg?.end?.station) return false;
  if (EURAIL_NON_TRAVEL_LEG_TYPES.has(type)) return false;
  return !type || type.endsWith('_TRAVEL') || type === 'TRAIN_TRAVEL';
}

function getEurailServiceLabel(transport, country) {
  const type = cleanValue(transport?.type);
  const operator = cleanValue(transport?.operatorName);
  const code = cleanValue(transport?.code);
  if (/eurostar/i.test(type) || /eurostar/i.test(operator)) return 'Eurostar';
  if (/\bTGV\b/i.test(type) || /^TGV\b/i.test(code)) return 'TGV';
  // UK trains are known by operator (GWR, Elizabeth line); elsewhere the
  // train type (ICE, IC, RE) identifies the service unless it is generic.
  const uk = /^(United Kingdom|GB|UK)$/i.test(cleanValue(country));
  if (!uk && type && !/^(train|express)$/i.test(type)) return type;
  if (operator) return operator;
  return type || code || 'Train';
}

function getEurailTrainNumber(transport) {
  const trainNumber = cleanValue(transport?.trainNumber);
  if (trainNumber) return trainNumber;
  const code = cleanValue(transport?.code);
  return code.match(/\d[\dA-Za-z-]*$/)?.[0] || '';
}

function formatEurailServiceName(transport, fallbackDestination, country) {
  const label = getEurailServiceLabel(transport, country);
  const trainNumber = getEurailTrainNumber(transport);
  const direction = (cleanValue(transport?.direction) || cleanValue(fallbackDestination))
    .replace(/\s*\([^()]+\)\s*$/, '')
    .trim();
  return [
    [label, trainNumber].filter(Boolean).join(' '),
    direction ? `To ${direction}` : '',
  ].filter(Boolean).join(' ');
}

function addEurailPoint(trip, prefix, point) {
  const lat = parseNumber(point?.geocoordinates?.lat);
  const lng = parseNumber(point?.geocoordinates?.lon);
  if (lat !== undefined) trip[`${prefix}_lat`] = lat;
  if (lng !== undefined) trip[`${prefix}_lng`] = lng;
}

function parseLegDuration(leg) {
  const hours = parseNumber(leg?.duration?.hours);
  const minutes = parseNumber(leg?.duration?.minutes);
  if (hours === undefined && minutes === undefined) return undefined;
  const total = (hours || 0) * 60 + (minutes || 0);
  return total > 0 ? total : undefined;
}

export function parseEurailTripJson(value) {
  const journeys = Array.isArray(value)
    ? value
    : Array.isArray(value?.journeys)
      ? value.journeys
      : value?.legs
        ? [value]
        : [];
  const trips = [];

  journeys.forEach(journey => {
    if (!Array.isArray(journey?.legs)) return;
    const journeyPrice = parseJourneyPrice(journey);
    let previousDateTime = journey?.departure || '';

    journey.legs.forEach(leg => {
      const startParts = parseDateTimeParts(leg?.start, previousDateTime || journey?.departure);
      const endParts = parseDateTimeParts(leg?.end, leg?.start?.dateTimeInISO || previousDateTime || journey?.arrival);
      previousDateTime = leg?.end?.dateTimeInISO || (endParts.date && endParts.time ? `${endParts.date}T${endParts.time}:00` : previousDateTime);
      if (!isEurailTravelLeg(leg) || !startParts.date || !startParts.time || !endParts.time) return;

      const transport = leg.transport || {};
      const trip = {
        date: startParts.date,
        category: cleanValue(transport.type) || 'Train',
        service_name: formatEurailServiceName(transport, leg.end.station, leg.start.country),
        departure_station: cleanValue(leg.start.station),
        departure_country: normalizeImportedCountry(leg.start.country),
        departure_time: startParts.time,
        arrival_station: cleanValue(leg.end.station),
        arrival_country: normalizeImportedCountry(leg.end.country),
        arrival_time: endParts.time,
        route: cleanValue(transport.operatorName) || cleanValue(transport.code),
        vehicle_model: cleanValue(transport.type),
      };

      const dayOffset = dateDifferenceInDays(startParts.date, endParts.date);
      if (dayOffset > 0) trip.arrival_day_offset = dayOffset;
      if (startParts.tzOffset !== undefined) trip.departure_tz_offset = startParts.tzOffset;
      if (endParts.tzOffset !== undefined) trip.arrival_tz_offset = endParts.tzOffset;

      const duration = parseLegDuration(leg);
      if (duration !== undefined) trip.duration_minutes = duration;
      const distance = parseNumber(leg.distance_km ?? leg.distance);
      if (distance !== undefined) trip.distance_km = distance;
      addEurailPoint(trip, 'departure', leg.start);
      addEurailPoint(trip, 'arrival', leg.end);

      const reservationFare = parseEurailReservationFare(leg, journeyPrice?.currency);
      if (reservationFare) {
        trip.fare = String(reservationFare.amount);
        trip.fare_currency = reservationFare.currency;
      }

      trips.push(cleanTrip(trip));
    });
  });

  return trips;
}

function parseJorudanDate(source) {
  const normalized = String(source || '').normalize('NFKC');
  const numericDate = normalized.match(/(\d{4})\s*[\/-]\s*(\d{1,2})\s*[\/-]\s*(\d{1,2})/);
  const JapaneseDate = normalized.match(/(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/);
  const match = numericDate || JapaneseDate;
  if (!match) return '';
  return `${match[1]}-${String(match[2]).padStart(2, '0')}-${String(match[3]).padStart(2, '0')}`;
}

function parseJorudanStationMarker(line) {
  const normalized = String(line || '').normalize('NFKC');
  const marker = normalized.match(/^\s*([■◇])\s*(.*?)\s*$/u);
  if (!marker) return null;
  const raw = marker[2].trim();
  const stationPart = raw.split(/\s{2,}/)[0].trim();
  const noAlighting = /降車不要/.test(raw);
  const station = stationPart.replace(/≪?\s*降車不要\s*≫?/g, '').trim();
  return station ? { station, noAlighting } : null;
}

function parseJorudanServiceLine(line) {
  const normalized = String(line || '').normalize('NFKC').replace(/^\s*[|]\s*/, '').trim();
  if (!normalized || normalized.startsWith('↓')) return null;
  const operatorMatch = normalized.match(/^\[([^\]]+)\]\s*(.*)$/u);
  if (!operatorMatch) return null;

  const operator = operatorMatch[1].trim();
  const body = operatorMatch[2].trim();
  const distanceMatch = body.match(/([\d,.]+)\s*km\b/i);
  const serviceText = (distanceMatch ? body.slice(0, distanceMatch.index) : body).trim();
  const trailing = distanceMatch ? body.slice(distanceMatch.index + distanceMatch[0].length).trim() : '';
  const vehicleMatch = serviceText.match(/\(([^()]*?(?:系|型)[^()]*)\)/u);
  const serviceName = formatJorudanServiceName(
    serviceText.replace(vehicleMatch?.[0] || '', '').replace(/\s{2,}/g, ' ').trim() || operator,
  );
  const carMatch = trailing.match(/([^,，;；]*?)号車/u);

  const trip = {
    category: inferRailCategory(`${operator} ${serviceName}`),
    service_name: serviceName,
    route: operator,
  };
  if (vehicleMatch) trip.vehicle_model = vehicleMatch[1].trim();
  if (carMatch) trip.car_number = carMatch[1].trim();
  const distance = parseDistanceKm(distanceMatch?.[0]);
  if (distance !== undefined) trip.distance_km = distance;
  return trip;
}

function formatJorudanServiceName(value) {
  const serviceText = cleanValue(value);
  if (!serviceText) return '';

  const parenthesizedDestination = serviceText.match(/\(([^()]*(?:行))\)$/u);
  if (parenthesizedDestination) {
    const service = serviceText.slice(0, parenthesizedDestination.index).trim();
    return [service, parenthesizedDestination[1].trim()].filter(Boolean).join(' ');
  }

  const circularLineDestination = serviceText.match(/^(.*?(?:内回り|外回り))(.+行)$/u);
  if (circularLineDestination) return `${circularLineDestination[1].trim()} ${circularLineDestination[2].trim()}`;
  return serviceText;
}

function splitJorudanServiceName(value) {
  const match = cleanValue(value).match(/^(.*?)\s+(\S+行)$/u);
  return match ? { service: match[1], destination: match[2] } : null;
}

function mergeJorudanServiceNames(left, right) {
  const leftParts = splitJorudanServiceName(left);
  const rightParts = splitJorudanServiceName(right);
  if (leftParts && rightParts && leftParts.service === rightParts.service) return right;
  return combineTextValues(left, right);
}

function parseJorudanTimingLine(line) {
  const normalized = String(line || '').normalize('NFKC');
  const match = normalized.match(/(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})/);
  if (!match) return null;
  return {
    departure_time: formatClock(match[1], match[2]),
    arrival_time: formatClock(match[3], match[4]),
  };
}

function parseJorudanFareLine(line) {
  const normalized = String(line || '').normalize('NFKC');
  const match = normalized.match(/([\d,]+)\s*円/);
  if (!match) return null;
  const amount = parseNumber(match[1]);
  if (amount === undefined) return null;
  const labelMatch = normalized.slice(0, match.index).match(/\(\s*([^()]*)$/u);
  const seatClass = labelMatch?.[1]?.trim().replace(/^↓\s*/, '');
  return { amount, seatClass };
}

function combineTextValues(left, right) {
  return [...new Set([left, right].map(value => cleanValue(value)).filter(Boolean))].join(' / ');
}

function mergeJorudanSegments(left, right) {
  const merged = {
    ...left,
    arrival_station: right.arrival_station,
    arrival_country: right.arrival_country || left.arrival_country,
    arrival_time: right.arrival_time,
    service_name: mergeJorudanServiceNames(left.service_name, right.service_name),
    route: combineTextValues(left.route, right.route),
    vehicle_model: combineTextValues(left.vehicle_model, right.vehicle_model),
    car_number: combineTextValues(left.car_number, right.car_number),
    seat_class: combineTextValues(left.seat_class, right.seat_class),
    _arrivalNoAlighting: right._arrivalNoAlighting,
  };

  if (left.distance_km !== undefined || right.distance_km !== undefined) {
    merged.distance_km = (left.distance_km || 0) + (right.distance_km || 0);
    merged.distance_km = Math.round(merged.distance_km * 1000) / 1000;
  }
  const leftFare = parseNumber(left.fare);
  const rightFare = parseNumber(right.fare);
  if (leftFare !== undefined || rightFare !== undefined) {
    merged.fare = String((leftFare || 0) + (rightFare || 0));
    merged.fare_currency = left.fare_currency || right.fare_currency;
  }
  return cleanTrip(merged);
}

function finalizeJorudanSegments(segments, baseDate, totalFare) {
  const mergedSegments = [];
  segments.forEach(segment => {
    if (!segment.departure_station || !segment.arrival_station || !segment.departure_time || !segment.arrival_time) return;
    const previous = mergedSegments[mergedSegments.length - 1];
    if (previous && (segment._startNoAlighting || previous._arrivalNoAlighting)) {
      mergedSegments[mergedSegments.length - 1] = mergeJorudanSegments(previous, segment);
    } else {
      mergedSegments.push(segment);
    }
  });

  const trips = [];
  let cursorDayOffset = 0;
  let previousAbsoluteMinutes = null;
  mergedSegments.forEach(segment => {
    const departureMatch = segment.departure_time.match(/^(\d{2}):(\d{2})$/);
    const arrivalMatch = segment.arrival_time.match(/^(\d{2}):(\d{2})$/);
    if (!departureMatch || !arrivalMatch) return;
    const departureClock = Number(departureMatch[1]) * 60 + Number(departureMatch[2]);
    const arrivalClock = Number(arrivalMatch[1]) * 60 + Number(arrivalMatch[2]);
    let departureAbsolute = cursorDayOffset * 1440 + departureClock;
    if (previousAbsoluteMinutes !== null && departureAbsolute < previousAbsoluteMinutes) {
      departureAbsolute += Math.ceil((previousAbsoluteMinutes - departureAbsolute) / 1440) * 1440;
    }
    const departureDayOffset = Math.floor(departureAbsolute / 1440);
    let arrivalAbsolute = departureDayOffset * 1440 + arrivalClock;
    while (arrivalAbsolute < departureAbsolute) arrivalAbsolute += 1440;

    const trip = {
      ...segment,
      date: addDays(baseDate, departureDayOffset),
    };
    const arrivalDayOffset = Math.floor(arrivalAbsolute / 1440) - departureDayOffset;
    if (arrivalDayOffset > 0) trip.arrival_day_offset = arrivalDayOffset;
    delete trip._startNoAlighting;
    delete trip._arrivalNoAlighting;
    trips.push(cleanTrip(trip));
    previousAbsoluteMinutes = arrivalAbsolute;
    cursorDayOffset = Math.floor(arrivalAbsolute / 1440);
  });

  if (trips.length > 0 && totalFare !== undefined && !trips.some(trip => trip.fare !== undefined)) {
    trips[0].fare = String(totalFare);
    trips[0].fare_currency = 'JPY';
  }
  return trips;
}

export function parseJorudanText(source) {
  const normalized = String(source || '').normalize('NFKC').replace(/\r/g, '');
  const baseDate = parseJorudanDate(normalized);
  if (!baseDate) return [];
  const totalFareMatch = normalized.match(/総額\s*[:：]\s*([\d,]+)\s*円/);
  const totalFare = parseNumber(totalFareMatch?.[1]);
  const routeMatch = normalized.match(/検索条件\s*[:：]\s*([^\s→]+)\s*→\s*([^\s]+)/u);
  const fallbackArrivalStation = routeMatch?.[2] || '';
  const segments = [];
  let currentStation = null;
  let pending = null;

  const closePending = marker => {
    if (!pending) return;
    pending.arrival_station = marker?.station || fallbackArrivalStation;
    pending.arrival_country = 'JP';
    pending._arrivalNoAlighting = Boolean(marker?.noAlighting);
    segments.push(pending);
    pending = null;
  };

  normalized.split('\n').forEach(line => {
    const marker = parseJorudanStationMarker(line);
    if (marker) {
      closePending(marker);
      currentStation = marker;
      return;
    }

    const service = parseJorudanServiceLine(line);
    if (service && currentStation && !pending) {
      pending = {
        ...service,
        date: baseDate,
        departure_station: currentStation.station,
        departure_country: 'JP',
        _startNoAlighting: currentStation.noAlighting,
      };
      return;
    }

    const timing = parseJorudanTimingLine(line);
    if (timing && pending) {
      pending.departure_time = timing.departure_time;
      pending.arrival_time = timing.arrival_time;
      return;
    }

    const fare = parseJorudanFareLine(line);
    if (fare && pending) {
      const existingFare = parseNumber(pending.fare);
      pending.fare = String((existingFare || 0) + fare.amount);
      pending.fare_currency = 'JPY';
      if (fare.seatClass) pending.seat_class = combineTextValues(pending.seat_class, fare.seatClass);
    }
  });

  closePending(currentStation);
  return finalizeJorudanSegments(segments, baseDate, totalFare);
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

export function parseTextImportText(text) {
  const source = String(text || '').replace(/^\uFEFF/, '').trim();
  if (!source) return [];

  const fencedJson = source.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  const jsonSource = fencedJson ? fencedJson[1].trim() : source;
  if (jsonSource.startsWith('{') || jsonSource.startsWith('[')) {
    try {
      return parseEurailTripJson(JSON.parse(jsonSource));
    } catch (error) {
      if (jsonSource.startsWith('{')) throw error;
    }
  }

  if (/ジョルダン|乗換案内|検索条件\s*[:：]|(?:^|\n)\s*[■◇]/u.test(source)) {
    return parseJorudanText(source);
  }

  return source
    .split(/\r?\n/)
    .map(line => parseTextImportLine(line.trim()))
    .filter(Boolean);
}

export const parseTextImport = parseTextImportText;
