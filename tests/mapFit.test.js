import test from 'node:test';
import assert from 'node:assert/strict';

import { shouldFitAllTrips } from '../src/lib/mapFit.js';

test('shouldFitAllTrips skips the transition from a focused trip back to the list', () => {
  assert.equal(
    shouldFitAllTrips({
      focusedTrip: null,
      previousFocusedTripId: 'trip-1',
      resetSignalChanged: false,
    }),
    false,
  );
});

test('shouldFitAllTrips allows explicit reset even after leaving a focused trip', () => {
  assert.equal(
    shouldFitAllTrips({
      focusedTrip: null,
      previousFocusedTripId: 'trip-1',
      resetSignalChanged: true,
    }),
    true,
  );
});

test('shouldFitAllTrips allows initial and unfocused data-driven fits', () => {
  assert.equal(
    shouldFitAllTrips({
      focusedTrip: null,
      previousFocusedTripId: null,
      resetSignalChanged: false,
    }),
    true,
  );
});

test('shouldFitAllTrips does not refit after the initial view has been established', () => {
  assert.equal(
    shouldFitAllTrips({
      focusedTrip: null,
      previousFocusedTripId: null,
      resetSignalChanged: false,
      hasFittedInitialView: true,
    }),
    false,
  );
});

test('shouldFitAllTrips preserves a map position chosen before route data loads', () => {
  assert.equal(
    shouldFitAllTrips({
      focusedTrip: null,
      previousFocusedTripId: null,
      resetSignalChanged: false,
      hasUserInteracted: true,
    }),
    false,
  );
});

test('shouldFitAllTrips never fits all trips while a trip is focused', () => {
  assert.equal(
    shouldFitAllTrips({
      focusedTrip: { id: 'trip-1' },
      previousFocusedTripId: null,
      resetSignalChanged: false,
    }),
    false,
  );
});
