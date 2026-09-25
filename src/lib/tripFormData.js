const NUMERIC_FIELDS = [
  'distance_km',
  'departure_lat',
  'departure_lng',
  'arrival_lat',
  'arrival_lng',
  'departure_tz_offset',
  'arrival_tz_offset',
  'arrival_day_offset',
];

export function resolveReusableTripDistanceKm(existingDistance, reusableDistance) {
  const hasExistingDistance = existingDistance !== undefined
    && existingDistance !== null
    && String(existingDistance).trim() !== '';
  if (hasExistingDistance) return existingDistance;

  const hasReusableDistance = reusableDistance !== undefined
    && reusableDistance !== null
    && String(reusableDistance).trim() !== '';
  return hasReusableDistance ? reusableDistance : existingDistance;
}

export function getTripStationMatchDirection(trip, departureStation, arrivalStation) {
  const departure = String(departureStation || '').trim().toLocaleLowerCase();
  const arrival = String(arrivalStation || '').trim().toLocaleLowerCase();
  if (!departure || !arrival) return null;

  const tripDeparture = String(trip?.departure_station || '').trim().toLocaleLowerCase();
  const tripArrival = String(trip?.arrival_station || '').trim().toLocaleLowerCase();
  if (tripDeparture === departure && tripArrival === arrival) return 'same';
  if (tripDeparture === arrival && tripArrival === departure) return 'reversed';
  return null;
}

export function resolveReusableTripRoute(existingRoute, reusableRoute, direction = 'same') {
  if (String(existingRoute || '').trim()) return existingRoute;

  const routeNames = String(reusableRoute || '')
    .split(/[,，]/)
    .map(routeName => routeName.trim())
    .filter(Boolean);
  if (routeNames.length === 0) return existingRoute;
  if (direction === 'reversed') routeNames.reverse();
  return routeNames.join(', ');
}

export function serializeTripFormData(formData, { isUpdate = false } = {}) {
  const data = { ...formData };

  NUMERIC_FIELDS.forEach(key => {
    const value = data[key];
    if (value !== '' && value !== null && value !== undefined) {
      const parsedValue = Number.parseFloat(value);
      if (Number.isFinite(parsedValue)) {
        data[key] = parsedValue;
      } else {
        delete data[key];
      }
      return;
    }

    if (isUpdate && Object.hasOwn(data, key)) {
      data[key] = null;
    } else {
      delete data[key];
    }
  });

  Object.keys(data).forEach(key => {
    if (data[key] !== '') return;
    if (isUpdate) {
      // Update backends merge payloads, so null explicitly clears an existing value.
      data[key] = null;
    } else {
      delete data[key];
    }
  });

  return data;
}
