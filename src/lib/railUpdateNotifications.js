import { translate } from './i18n.js';
import { formatRailTime } from './ukRailRealtime.js';

// Push notifications compare a compact per-device snapshot of the last train
// state that device was told about. Shared with server/webPush.js: keep Node-safe.
const minute = value => (value && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString().slice(0, 16) : null);
const platformOf = event => (event?.platform != null && event.platform !== '' ? String(event.platform) : null);

function eventSnapshot(event, planned = false) {
  return {
    time: event?.cancelled && !planned ? 'cancelled' : minute(planned ? event?.scheduled : event?.time || event?.scheduled),
    platform: planned ? null : platformOf(event),
  };
}

export function railUpdateSnapshot(result) {
  if (result?.status !== 'matched') return null;
  return { departure: eventSnapshot(result.departure), arrival: eventSnapshot(result.arrival) };
}

// Baseline before a device has seen live data: the advertised timetable with an
// unannounced platform, so the first forecast platform or delay is reported.
export function railPlannedSnapshot(result) {
  if (result?.status !== 'matched') return null;
  return { departure: eventSnapshot(result.departure, true), arrival: eventSnapshot(result.arrival, true) };
}

export function railUpdateChanges(previous, next) {
  if (!next) return [];
  const changes = [];
  for (const activity of ['departure', 'arrival']) {
    for (const field of ['time', 'platform']) {
      const before = previous?.[activity]?.[field] ?? null;
      const after = next[activity]?.[field] ?? null;
      if (before !== after && !(field === 'platform' && after == null)) changes.push({ activity, field, before, after });
    }
  }
  return changes;
}

export function railUpdateNotification(trip, result, changes, language) {
  const t = (message, values) => translate(message, values, language);
  // The trip's own item name is the train number the user knows it by.
  const train = String(trip.service_name || '').trim() || t("列車");
  const cancelled = changes.some(change => change.field === 'time' && change.after === 'cancelled');
  const labels = cancelled ? [t("列車已取消")] : [
    ...(changes.some(change => change.field === 'time') ? [t("時間更新")] : []),
    ...(changes.some(change => change.field === 'platform') ? [t("月台更新")] : []),
  ];
  const line = activity => {
    const event = result[activity] || {};
    const station = activity === 'departure' ? trip.departure_station : trip.arrival_station;
    const zone = event.timeZone ?? undefined;
    const plannedTime = event.scheduled ? formatRailTime(event.scheduled, zone)
      : (activity === 'departure' ? trip.departure_time : trip.arrival_time) || '—';
    const delay = event.delayMinutes;
    const delayLabel = Math.abs(delay) < 1 ? t("少於 1") : String(Math.round(Math.abs(delay)));
    const status = event.cancelled ? t("已取消")
      : !event.time ? t("等待即時資料")
        : delay > 0 ? t("延誤 {0} 分", { 0: delayLabel }) : delay < 0 ? t("提早 {0} 分", { 0: delayLabel }) : t("準時");
    const live = event.time && !event.cancelled
      ? t("{0}（{1}）", { 0: event.actual ? t("實際 {0}", { 0: formatRailTime(event.time, zone) }) : t("預計 {0}", { 0: formatRailTime(event.time, zone) }), 1: status })
      : status;
    const platform = platformOf(event);
    const platformChange = changes.find(change => change.activity === activity && change.field === 'platform' && change.before);
    const platformText = platform
      ? `${t("月台 {0}{1}", { 0: platform, 1: event.platformConfirmed ? '' : t("（暫定）") })}${platformChange ? t("（原為 {0}）", { 0: platformChange.before }) : ''}`
      : t("月台待定");
    return t("{0} {1}：{2}・{3}・{4}", {
      0: activity === 'departure' ? t("出發") : t("到達"), 1: station, 2: t("原定 {0}", { 0: plannedTime }), 3: live, 4: platformText,
    });
  };
  return {
    title: t("{0}・{1}", { 0: train, 1: labels.join(t("、")) }),
    body: [line('departure'), line('arrival')].join('\n'),
    tag: `rail-${trip.id}`,
    renotify: true,
    url: `/?trip=${encodeURIComponent(trip.id)}`,
  };
}
