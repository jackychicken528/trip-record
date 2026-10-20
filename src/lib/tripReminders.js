export const REMINDER_MINUTES = [5, 15, 30, 60];
export const REMINDER_GRACE_MS = 5 * 60 * 1000;

// Explicit trip offsets are hours east of UTC. For older trips without an
// offset, use the subscribing device's IANA zone, including its DST rules.
export function tripDepartureTimestamp(trip, timeZone = 'UTC') {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trip.date || '') || !/^\d{2}:\d{2}$/.test(trip.departure_time || '')) return null;
  const [year, month, day] = trip.date.split('-').map(Number);
  const [hour, minute] = trip.departure_time.split(':').map(Number);
  const local = Date.UTC(year, month - 1, day, hour, minute);
  if (hour > 23 || minute > 59 || new Date(local).toISOString().slice(0, 10) !== trip.date) return null;
  const offset = trip.departure_tz_offset;
  if (offset !== '' && offset !== null && offset !== undefined) {
    const hours = Number(offset);
    return Number.isFinite(hours) && Math.abs(hours) <= 14 ? local - hours * 3600000 : null;
  }
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    });
    const inZone = timestamp => {
      const parts = Object.fromEntries(formatter.formatToParts(timestamp).map(part => [part.type, part.value]));
      return Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute));
    };
    let candidate = local;
    for (let attempt = 0; attempt < 3; attempt += 1) candidate += local - inZone(candidate);
    return inZone(candidate) === local ? candidate : null;
  } catch {
    return null;
  }
}

export function getDueTripReminder(trip, device, now = Date.now()) {
  if (trip.trashed_at || trip._shared || ['住宿', '觀光'].includes(trip.category)) return null;
  if (!REMINDER_MINUTES.includes(device.reminder_minutes)) return null;
  const departure = tripDepartureTimestamp(trip, device.time_zone);
  if (departure === null || departure <= now) return null;
  const due = departure - device.reminder_minutes * 60000;
  if (due > now || now - due > REMINDER_GRACE_MS) return null;
  return {
    key: JSON.stringify([trip.id, departure, device.reminder_minutes]),
    departure,
    payload: {
      title: `${trip.service_name || trip.category || '行程'} 即將出發`,
      body: `${trip.departure_time}・${trip.departure_station || '出發地'} → ${trip.arrival_station || '目的地'}`,
      tag: `trip-${trip.id}`,
      url: `/?trip=${encodeURIComponent(trip.id)}`,
    },
  };
}
