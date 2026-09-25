export function shouldFitAllTrips({
  focusedTrip,
  previousFocusedTripId,
  resetSignalChanged,
  hasFittedInitialView = false,
  hasUserInteracted = false,
}) {
  if (focusedTrip) return false;
  if (resetSignalChanged) return true;
  if (hasFittedInitialView || hasUserInteracted) return false;
  return !previousFocusedTripId;
}
