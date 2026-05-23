import { AIRPORTS } from './airportData.js';

const airports = AIRPORTS.map((row) => {
  const [iata, icao, name, city, country, lat, lng, aliases = []] = row;
  return {
    iata: String(iata),
    icao: String(icao),
    name: String(name),
    city: String(city),
    country: String(country),
    lat: Number(lat),
    lng: Number(lng),
    aliases: Array.isArray(aliases) ? aliases.map(String) : [],
  };
});

const codeMap = new Map();
airports.forEach((airport) => {
  if (airport.iata) codeMap.set(airport.iata, airport);
  if (airport.icao) codeMap.set(airport.icao, airport);
});

function compact(value) {
  return String(value || '')
    .toLowerCase()
    .normalize('NFKC')
    .replace(/international|airport|機場|机场|空港|國際|国际|國際機場|国际机场/g, '')
    .replace(/[^a-z0-9\u3400-\u9fffぁ-んァ-ン一-龯]/g, '');
}

export function normalizeStationName(value) {
  return String(value || '').trim().normalize('NFKC');
}

export function findAirportForStation(station) {
  const text = normalizeStationName(station);
  if (!text) return null;

  const upper = text.toUpperCase();
  const codeTokens = upper.match(/[A-Z0-9]{3,4}/g) || [];
  for (const token of codeTokens) {
    const match = codeMap.get(token);
    if (match) return match;
  }

  const normalized = compact(text);
  if (!normalized) return null;

  return airports.find((airport) => {
    const candidates = [
      airport.iata,
      airport.icao,
      airport.name,
      airport.city,
      ...airport.aliases,
    ].map(compact).filter(Boolean);
    return candidates.some((candidate) =>
      normalized === candidate ||
      normalized.includes(candidate) ||
      candidate.includes(normalized)
    );
  }) || null;
}

export function lookupStationCoordinates(station) {
  const airport = findAirportForStation(station);
  if (!airport) return null;
  return {
    lat: airport.lat,
    lng: airport.lng,
    airport,
  };
}

export function isFlightTrip(trip) {
  const category = compact(trip?.category);
  return ['航空', '飛機', '飞机', 'flight', 'air', 'airplane', 'plane'].some((term) => category.includes(compact(term)));
}

export function fillAirportCoordinatesForTrip(trip) {
  if (!isFlightTrip(trip)) return trip;

  const next = { ...trip };
  const dep = lookupStationCoordinates(next.departure_station);
  const arr = lookupStationCoordinates(next.arrival_station);

  if (dep) {
    if (next.departure_lat === undefined || next.departure_lat === null || next.departure_lat === '') {
      next.departure_lat = dep.lat;
    }
    if (next.departure_lng === undefined || next.departure_lng === null || next.departure_lng === '') {
      next.departure_lng = dep.lng;
    }
  }

  if (arr) {
    if (next.arrival_lat === undefined || next.arrival_lat === null || next.arrival_lat === '') {
      next.arrival_lat = arr.lat;
    }
    if (next.arrival_lng === undefined || next.arrival_lng === null || next.arrival_lng === '') {
      next.arrival_lng = arr.lng;
    }
  }

  return next;
}

function toRadians(value) {
  return value * Math.PI / 180;
}

function distanceKm(aLat, aLng, bLat, bLng) {
  const earthRadiusKm = 6371;
  const dLat = toRadians(bLat - aLat);
  const dLng = toRadians(bLng - aLng);
  const lat1 = toRadians(aLat);
  const lat2 = toRadians(bLat);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * earthRadiusKm * Math.asin(Math.sqrt(h));
}

export function findNearestAirport(lat, lng, maxDistanceKm = 60) {
  const numericLat = Number(lat);
  const numericLng = Number(lng);
  if (!Number.isFinite(numericLat) || !Number.isFinite(numericLng)) return null;

  let best = null;
  airports.forEach((airport) => {
    const distance = distanceKm(numericLat, numericLng, airport.lat, airport.lng);
    if (distance <= maxDistanceKm && (!best || distance < best.distanceKm)) {
      best = { airport, distanceKm: distance };
    }
  });
  return best;
}

export function detectTripCountries(trip) {
  const countries = new Set();
  const unknownStations = new Set();

  [
    [trip.departure_station, trip.departure_lat, trip.departure_lng],
    [trip.arrival_station, trip.arrival_lat, trip.arrival_lng],
  ].forEach(([station, lat, lng]) => {
    const airport = findAirportForStation(station);
    if (airport) {
      countries.add(airport.country);
      return;
    }

    const nearest = findNearestAirport(lat, lng);
    if (nearest) {
      countries.add(nearest.airport.country);
      return;
    }

    if (station) unknownStations.add(station);
  });

  return { countries: [...countries], unknownStations: [...unknownStations] };
}

export function getAirportCount() {
  return airports.length;
}
