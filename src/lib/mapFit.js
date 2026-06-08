export function shouldFitAllTrips({ focusedTrip, previousFocusedTripId, resetSignalChanged }) {
  if (focusedTrip) return false;
  if (resetSignalChanged) return true;
  return !previousFocusedTripId;
}
