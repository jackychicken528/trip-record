function normalizeText(value) {
  return String(value || '').trim().normalize('NFKC').toLowerCase();
}

export function getTripDuplicateKey(trip) {
  return [
    trip?.date,
    trip?.category,
    trip?.service_name,
    trip?.departure_station,
    trip?.departure_time,
    trip?.arrival_station,
    trip?.arrival_time,
  ].map(normalizeText).join('|');
}

export function findDuplicateTrips(importTrips, existingTrips = []) {
  const seen = new Set(existingTrips.map(getTripDuplicateKey).filter(Boolean));
  const unique = [];
  const duplicates = [];

  importTrips.forEach((trip) => {
    const key = getTripDuplicateKey(trip);
    if (seen.has(key)) {
      duplicates.push(trip);
      return;
    }
    seen.add(key);
    unique.push(trip);
  });

  return { unique, duplicates };
}
