import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import db from '../api/localDb';
import { getTripTransportType } from './tripHelpers.js';
import { isRealtimeRailTrip, railRealtimeProvider, railTripKey, railEnquiryStartsAt, isRailEnquiryInWindow, nextRailRefreshAt, railLookupErrorMessage } from './ukRailRealtime.js';

export function useUkRailRealtime(trips, settings) {
  const [results, setResults] = useState({});
  // Minute clock so live results disappear once their window has passed,
  // even when no new lookup changes `results`.
  const [clock, setClock] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const cache = useRef(new Map());
  const warned = useRef(new Set());
  const requestRunning = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const eligible = useMemo(() => trips.map(trip => {
    const type = getTripTransportType(trip, settings);
    return { ...trip, _nationalRail: ['train', 'train-fast'].includes(type.main.icon) };
  }).filter(isRealtimeRailTrip), [trips, settings]);
  const profileKey = JSON.stringify(settings?.rtt_refresh_profile || null);

  useEffect(() => {
    const refresh = async () => {
      if (requestRunning.current || document.hidden || !eligible.length) return;
      const now = Date.now();
      const profile = JSON.parse(profileKey);
      const due = eligible.filter(trip => {
        const startsAt = railEnquiryStartsAt(trip);
        const item = cache.current.get(railTripKey(trip));
        if (!isRailEnquiryInWindow(trip, item, now)) return false;
        // Re-plan fresh matches so a changed refresh profile applies at once.
        const nextRefreshAt = item?.status === 'matched' && !item.stale ? nextRailRefreshAt(trip, item, now, profile) : item?.nextRefreshAt;
        return !item || (item.checkedAt && Date.parse(item.checkedAt) < startsAt)
          || (nextRefreshAt != null && nextRefreshAt <= now);
      }).sort((a, b) => `${a.date} ${a.departure_time}`.localeCompare(`${b.date} ${b.departure_time}`)).slice(0, 100);
      if (!due.length) return;
      requestRunning.current = true;
      // Also reveal loading state when a train enters its four-hour window.
      setResults(Object.fromEntries(cache.current));
      try {
        const data = await db.railRealtime.lookup(due.map(trip => ({
          id: trip.id, date: trip.date, category: trip.category, main_category_id: trip.main_category_id,
          _nationalRail: trip._nationalRail, service_name: trip.service_name,
          departure_country: trip.departure_country, arrival_country: trip.arrival_country,
          departure_station: trip.departure_station, arrival_station: trip.arrival_station,
          departure_time: trip.departure_time, arrival_time: trip.arrival_time, arrival_day_offset: trip.arrival_day_offset,
          // Transitous matching and non-UK station time zones.
          departure_lat: trip.departure_lat, departure_lng: trip.departure_lng, arrival_lat: trip.arrival_lat, arrival_lng: trip.arrival_lng,
          departure_tz_offset: trip.departure_tz_offset, arrival_tz_offset: trip.arrival_tz_offset,
        })), profile);
        for (const trip of due) {
          const key = railTripKey(trip);
          const item = data[trip.id];
          if (!item) continue;
          cache.current.set(key, item);
        }
      } catch (error) {
        for (const trip of due) {
          const key = railTripKey(trip);
          const previous = cache.current.get(key);
          cache.current.set(key, { ...previous, status: previous?.status === 'matched' ? 'matched' : 'error', stale: true,
            message: railLookupErrorMessage(error, railRealtimeProvider(trip)),
            nextRefreshAt: Date.now() + 60_000,
          });
        }
      } finally {
        requestRunning.current = false;
        if (mounted.current) setResults(Object.fromEntries(cache.current));
      }
    };
    // Reconcile cached results when edits change the timetable identity.
    setResults(Object.fromEntries(cache.current));
    refresh();
    const interval = window.setInterval(refresh, 1000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [eligible, profileKey]);

  useEffect(() => {
    for (const trip of eligible) {
      const key = railTripKey(trip);
      const item = results[key];
      if (!isRailEnquiryInWindow(trip, item)) continue;
      if (['not_found', 'station_not_found', 'ambiguous'].includes(item?.status) && !warned.current.has(key)) {
        warned.current.add(key);
        toast.warning(`${trip.departure_station} → ${trip.arrival_station}：${item.message}`, { duration: 12_000 });
      }
    }
  }, [eligible, results]);

  // Live data is shown only from 4 hours before departure until 6 hours after
  // the (expected) arrival; afterwards the trip falls back to planned times.
  return useMemo(() => Object.fromEntries(eligible
    .filter(trip => isRailEnquiryInWindow(trip, results[railTripKey(trip)], Math.max(clock, Date.now())))
    .map(trip => [trip.id, results[railTripKey(trip)] || { status: 'loading' }])), [eligible, results, clock]);
}
