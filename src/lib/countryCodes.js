export function normalizeCountryCode(value) {
  const code = String(value || '').trim().toUpperCase();
  return /^[A-Z]{2}$/.test(code) ? code : '';
}

export function getTripCountryCodes(trip) {
  return [
    normalizeCountryCode(trip?.departure_country),
    normalizeCountryCode(trip?.arrival_country),
  ].filter(Boolean);
}
