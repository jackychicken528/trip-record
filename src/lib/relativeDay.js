import { t } from './i18n.js';
import { daysFromNow, isSpecialCategory, tripTimeInstant } from './tripHelpers.js';

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;

export function formatRelativeDay(days) {
  const numericDays = Number(days);
  const safeDays = Number.isFinite(numericDays) ? Math.trunc(numericDays) : 0;
  if (safeDays === 0) {
    return { number: 0, label: t("今天"), spoken: t("今天") };
  }
  const number = Math.abs(safeDays);
  const label = safeDays > 0 ? t("天後") : t("天前");
  return { number, label, spoken: `${number} ${label}` };
}

function formatShortSpan(milliseconds, direction) {
  const minutes = Math.max(1, Math.ceil(milliseconds / MINUTE));
  const useMinutes = minutes < 60;
  const number = useMinutes ? minutes : Math.floor(minutes / 60);
  const labels = {
    future: useMinutes ? "分鐘後" : "小時後",
    arriving: useMinutes ? "分鐘後到達" : "小時後到達",
    past: useMinutes ? "分鐘前" : "小時前",
  };
  const label = t(labels[direction]);
  return { number, label, spoken: `${number} ${label}` };
}

function liveInstant(event, planned) {
  const live = Date.parse(event?.time || '');
  return Number.isFinite(live) ? live : planned;
}

// Within a day of departure or arrival, count hours/minutes instead of days.
export function formatRelativeTrip(trip, now = Date.now()) {
  const special = isSpecialCategory(trip) || ['main-hotel', 'main-attraction'].includes(trip?.main_category_id);
  const departure = liveInstant(trip?._railRealtime?.departure, tripTimeInstant(trip, 'departure'));
  const arrival = special ? null : liveInstant(trip?._railRealtime?.arrival, tripTimeInstant(trip, 'arrival'));
  if (departure != null && departure > now && departure - now < DAY) return formatShortSpan(departure - now, 'future');
  if (departure != null && arrival != null && departure <= now && arrival > now) return formatShortSpan(arrival - now, 'arriving');
  if (!special && arrival != null && arrival <= now && now - arrival < DAY) return formatShortSpan(now - arrival, 'past');
  return formatRelativeDay(daysFromNow(trip?.date));
}
