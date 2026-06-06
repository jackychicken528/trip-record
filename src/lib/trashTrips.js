export const TRASHED_AT_FIELD = 'trashed_at';

export function isTripTrashed(trip) {
  return Boolean(trip?.[TRASHED_AT_FIELD]);
}

export function filterActiveTrips(trips = []) {
  return trips.filter((trip) => !isTripTrashed(trip));
}

export function filterTrashedTrips(trips = []) {
  return trips.filter(isTripTrashed);
}

export function makeTrashUpdate(date = new Date()) {
  return { [TRASHED_AT_FIELD]: date.toISOString() };
}

export function makeRestoreUpdate() {
  return { [TRASHED_AT_FIELD]: '' };
}

export function getSelectedTrips(trips = [], selectedIds = new Set()) {
  return trips.filter((trip) => selectedIds.has(trip.id));
}

export function areAllTripsSelected(trips = [], selectedIds = new Set()) {
  return trips.length > 0 && trips.every((trip) => selectedIds.has(trip.id));
}
