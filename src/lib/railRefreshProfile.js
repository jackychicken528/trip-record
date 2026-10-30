// User-adjustable RTT polling schedule. Kept free of DOM/env access because the
// server applies the same profile when it refreshes trains for push updates.
export const RAIL_REFRESH_INTERVALS = [1, 2, 3, 5, 10, 15, 20, 30, 60, 120];
export const RAIL_ENQUIRY_WINDOW_MINUTES = 240;
export const RAIL_ARRIVAL_BREAK_MIN = -120;
export const RAIL_BREAK_STEP = 5;

// Breaks are minutes relative to the planned departure (before the train leaves)
// or the latest expected arrival (while travelling). Each break starts the next
// interval, so an interval list is always one longer than its break list.
export const DEFAULT_RAIL_REFRESH_PROFILE = Object.freeze({
  departure_breaks: Object.freeze([-120, -10]),
  departure_intervals: Object.freeze([120, 10, 1]),
  arrival_breaks: Object.freeze([-10]),
  arrival_intervals: Object.freeze([10, 1]),
});

export function nearestRailRefreshInterval(value) {
  const minutes = Number(value);
  if (!Number.isFinite(minutes) || minutes <= 0) return null;
  return RAIL_REFRESH_INTERVALS.reduce((best, option) => (
    Math.abs(Math.log(option / minutes)) < Math.abs(Math.log(best / minutes)) ? option : best
  ));
}

function normalizeIntervals(values, fallback) {
  return fallback.map((value, index) => nearestRailRefreshInterval(Array.isArray(values) ? values[index] : null) ?? value);
}

function normalizeBreaks(values, fallback, min, max) {
  let lower = min;
  return fallback.map((value, index) => {
    const raw = Number(Array.isArray(values) ? values[index] : NaN);
    const upper = max - (fallback.length - index - 1) * RAIL_BREAK_STEP;
    const snapped = Math.round((Number.isFinite(raw) ? raw : value) / RAIL_BREAK_STEP) * RAIL_BREAK_STEP;
    const result = Math.min(upper, Math.max(lower, snapped));
    lower = result + RAIL_BREAK_STEP;
    return result;
  });
}

export function normalizeRailRefreshProfile(value) {
  const profile = value && typeof value === 'object' ? value : {};
  const defaults = DEFAULT_RAIL_REFRESH_PROFILE;
  return {
    departure_breaks: normalizeBreaks(profile.departure_breaks, defaults.departure_breaks, -RAIL_ENQUIRY_WINDOW_MINUTES + RAIL_BREAK_STEP, 0),
    departure_intervals: normalizeIntervals(profile.departure_intervals, defaults.departure_intervals),
    arrival_breaks: normalizeBreaks(profile.arrival_breaks, defaults.arrival_breaks, RAIL_ARRIVAL_BREAK_MIN, 0),
    arrival_intervals: normalizeIntervals(profile.arrival_intervals, defaults.arrival_intervals),
  };
}

export function isDefaultRailRefreshProfile(value) {
  return JSON.stringify(normalizeRailRefreshProfile(value)) === JSON.stringify(normalizeRailRefreshProfile(null));
}

// Rough number of RTT checks for one train, used to show the cost of a profile.
export function estimateRailRefreshCount(value, journeyMinutes = 120) {
  const profile = normalizeRailRefreshProfile(value);
  const count = (bounds, intervals) => intervals.reduce((total, interval, index) => (
    total + Math.ceil(Math.max(0, bounds[index + 1] - bounds[index]) / interval)
  ), 0);
  const journey = Math.max(0, Number(journeyMinutes) || 0);
  const arrivalBreak = Math.max(-journey, profile.arrival_breaks[0]);
  return count([-RAIL_ENQUIRY_WINDOW_MINUTES, ...profile.departure_breaks, 0], profile.departure_intervals)
    + count([-journey, arrivalBreak, 0], profile.arrival_intervals);
}
