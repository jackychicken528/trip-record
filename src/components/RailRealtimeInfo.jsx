import { t, translate } from '@/lib/i18n.js';
import { useLanguage } from '@/lib/LanguageContext';
import { formatRailTime, railTimeDayLabel } from '../lib/ukRailRealtime';

export function getRailTimePresentation({ event, activity, date, plannedTime = '', dayOffset = 0 }) {
  // Each event is shown in its own station's zone (e.g. London → Paris).
  const zone = event?.timeZone ?? undefined;
  const planned = plannedTime || (event?.scheduled ? formatRailTime(event.scheduled, zone) : '—');
  const plannedDay = plannedTime
    ? (dayOffset ? t("（{0}{1} 日）", { 0: dayOffset > 0 ? '+' : '', 1: dayOffset }) : '') : railTimeDayLabel(event?.scheduled, date, zone);
  const live = event?.time ? formatRailTime(event.time, zone) : '';
  const liveDay = railTimeDayLabel(event?.time, date, zone);
  const delay = event?.delayMinutes;
  const changed = live && (live !== planned || liveDay !== plannedDay || (delay != null && delay !== 0));
  const cancelled = event?.cancelled;
  const color = cancelled || delay > 0 ? 'text-app-danger' : live ? 'text-app-success' : 'text-app-secondary';
  const label = activity === 'departure' ? t("出發") : t("到達");
  const delayLabel = Math.abs(delay) < 1 ? t("少於 1") : String(Math.round(Math.abs(delay)));
  const status = cancelled ? t("已取消") : !live ? t("等待即時資料")
    : delay > 0 ? t("延誤 {0} 分", { 0: delayLabel }) : delay < 0 ? t("提早 {0} 分", { 0: delayLabel }) : t("準時");
  const description = `原定${t(label)} ${planned}${plannedDay}；${event?.actual ? t("實際") : t("預計")}${t(label)} ${live}${liveDay}；${status}`;
  const platform = event?.platform != null && event.platform !== '' ? String(event.platform) : null;
  const platformDescription = platform ? `月台 ${platform}${event.platformConfirmed ? '' : t("（暫定）")}` : '';
  return { planned, plannedDay, live, liveDay, changed, cancelled, color, label, status, description, platform, platformConfirmed: Boolean(event?.platformConfirmed), platformDescription };
}

export function RailRealtimeEvent({ event, activity, date, plannedTime = '', dayOffset = 0 }) {
  useLanguage();
  if (!event && !plannedTime) return null;
  const { planned, plannedDay, live, liveDay, changed, cancelled, color, description, platform, platformDescription }
    = getRailTimePresentation({ event, activity, date, plannedTime, dayOffset });
  return (
    <span className="inline-flex flex-none items-baseline gap-x-1 whitespace-nowrap" title={description} aria-label={description}>
      <span className={changed || cancelled ? 'text-app-secondary line-through' : `${color}${live ? ' font-bold' : ''}`}>{planned}{plannedDay}</span>
      {(changed || cancelled) && <span className={`${color} font-bold`}>({cancelled ? t("已取消") : `${live}${liveDay}`})</span>}
      {platform && <span className="font-bold text-app-secondary" title={platformDescription} aria-label={platformDescription}>[P{platform}]</span>}
    </span>
  );
}

export function RailRealtimeStationTimes({ event, activity, date, plannedTime = '', dayOffset = 0 }) {
  useLanguage();
  const { planned, plannedDay, live, liveDay, changed, cancelled, color, label, description, platform, platformDescription }
    = getRailTimePresentation({ event, activity, date, plannedTime, dayOffset });
  const column = activity === 'departure' ? 'col-start-1 text-left' : 'col-start-3 text-right';
  return (
    <div className="contents" role="group" aria-label={t("{0}時間與月台", { 0: label })}>
      <p className={`${column} row-start-2 text-[12px] text-app-secondary ${changed || cancelled ? 'line-through' : ''}`} aria-label={t("原定{0} {1}{2}", { 0: label, 1: planned, 2: plannedDay })}>
        {planned}{plannedDay}
      </p>
      <p className={`${column} row-start-3 text-[14px] font-bold ${color}`} title={description} aria-label={`${event?.actual ? t("實際") : t("預計")}${t(label)} ${cancelled ? t("已取消") : live ? `${live}${liveDay}` : t("等待即時資料")}`}>
        {cancelled ? t("已取消") : live ? `${live}${liveDay}` : t("等待即時資料")}
      </p>
      {platform && <p className={`${column} row-start-4 text-[13px] font-bold text-app-secondary`} title={platformDescription} aria-label={platformDescription}>[P{platform}]</p>}
    </div>
  );
}

export function RailRealtimeTiming({ info, date, departureTime = '', arrivalTime = '', arrivalDayOffset = 0 }) {
  useLanguage();
  if (info?.status !== 'matched') return null;
  return (
    <span aria-label={t("列車時間")} className="inline-flex items-baseline gap-x-1.5 whitespace-nowrap tabular-nums">
      <RailRealtimeEvent event={info.departure} activity="departure" date={date} plannedTime={departureTime} />
      <span className="text-app-secondary" aria-hidden="true">→</span>
      <RailRealtimeEvent event={info.arrival} activity="arrival" date={date} plannedTime={arrivalTime} dayOffset={arrivalDayOffset} />
    </span>
  );
}

export default function RailRealtimeInfo({ info, date, compact = false, showTiming = true, departureTime = '', arrivalTime = '', arrivalDayOffset = 0 }) {
  useLanguage();
  if (!info) return null;
  const transitous = info.provider === 'transitous';
  if (info.status === 'loading') return <span className="block text-[12px] text-app-secondary">{transitous ? t("正在查詢 Transitous 班次…") : t("正在查詢 RTT 班次…")}</span>;
  if (compact && info.status === 'matched' && !showTiming && !info.stale) return null;
  const updated = info.updatedAt || info.checkedAt;
  // Server messages are Traditional Chinese source strings.
  const message = info.message ? translate(info.message) : '';
  return (
    <span className={`flex flex-col gap-1 text-[12px] leading-relaxed ${compact ? '' : 'rounded-xl border border-app-separator/25 bg-app-fg/[0.025] p-3'}`}>
      {info.status === 'matched' ? (
        showTiming && <span className="block max-w-full overflow-x-auto">
          <RailRealtimeTiming info={info} date={date} departureTime={departureTime} arrivalTime={arrivalTime} arrivalDayOffset={arrivalDayOffset} />
        </span>
      ) : <span role="status" className="text-app-secondary">{message || (transitous ? t("Transitous 暫無即時資料") : t("RTT 暫無即時資料"))}</span>}
      {info.stale && info.status === 'matched' && <span role="status" className="text-app-danger">{t("資料可能已過時：")}{message}</span>}
      {!compact && (
        <span className="flex flex-wrap items-center justify-between gap-2 text-app-tertiary">
          {transitous
            ? <a className="underline underline-offset-2" href="https://transitous.org/sources/" target="_blank" rel="noreferrer">Transitous</a>
            : <a className="underline underline-offset-2" href="https://www.realtimetrains.co.uk/" target="_blank" rel="noreferrer">Realtime Trains</a>}
          {updated && (transitous
            ? <span>{t("出發站當地時間 · 最後更新")} {formatRailTime(updated, info.departure?.timeZone ?? undefined)}</span>
            : <span>{t("英國當地時間 · 最後更新")} {formatRailTime(updated)}</span>)}
        </span>
      )}
    </span>
  );
}
