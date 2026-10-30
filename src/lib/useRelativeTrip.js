import { useEffect, useState } from 'react';
import { daysFromNow } from './tripHelpers.js';
import { formatRelativeTrip } from './relativeDay.js';

// Re-renders every 30 s only for trips around today, where the label can be
// in hours or minutes; other trips keep the day count from the list's clock.
export function useRelativeTrip(trip) {
  const [now, setNow] = useState(() => Date.now());
  const days = daysFromNow(trip?.date);
  const near = Number.isFinite(days) && days >= -3 && days <= 1;
  useEffect(() => {
    if (!near) return undefined;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 30 * 1000);
    return () => clearInterval(timer);
  }, [near]);
  return formatRelativeTrip(trip, near ? now : Date.now());
}
