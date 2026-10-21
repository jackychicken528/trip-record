import { t, categoryLabel } from '@/lib/i18n.js';
import { useLanguage } from '@/lib/LanguageContext';
import { memo } from 'react';
import { CheckCircle2, MapPinned, Route, Share2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { getCategoryColor, getCategoryIcon, isSpecialCategory, daysFromNow, formatDuration, formatFare } from '../lib/tripHelpers';
import CategoryIcon from './CategoryIcon';
import { formatRelativeDay } from '../lib/relativeDay';
import RailRealtimeInfo, { RailRealtimeTiming } from './RailRealtimeInfo';

const MemoTripCard = memo(function TripCard(/** @type {any} */ props) {
  useLanguage();
  const { trip, settings, onClick, selected = false } = props;
  const advancedMode = settings?.advance_mode || false;
  const color = getCategoryColor(trip, settings);
  const iconKey = getCategoryIcon(trip, settings);
  const days = daysFromNow(trip.date);
  const relativeDay = formatRelativeDay(days);
  const dayNumberLength = String(relativeDay.number).length;
  const dayNumberClass = dayNumberLength >= 4
    ? 'text-[24px] tracking-[-0.07em] md:text-[22px]'
    : dayNumberLength === 3
      ? 'text-[30px] tracking-[-0.06em] md:text-[28px]'
      : 'text-[38px] tracking-[-0.045em] md:text-[36px]';
  const duration = formatDuration(trip.duration_minutes);
  const hasLiveTimes = trip._railRealtime?.status === 'matched';
  const isSpecial = isSpecialCategory(trip, settings);
  const fare = formatFare(trip);
  const title = isSpecial
    ? trip.service_name
    : `${trip.departure_station} → ${trip.arrival_station}`;
  const timing = isSpecial
    ? [trip.departure_time, trip.seat_class].filter(Boolean).join(' · ')
    : [
        trip.departure_time,
        trip.arrival_time ? `→ ${trip.arrival_time}${trip.arrival_day_offset ? t("（+{0} 日）", { 0: trip.arrival_day_offset }) : ''}` : null,
        duration,
      ].filter(Boolean).join('  ');
  const metrics = isSpecial
    ? fare
    : [trip.distance_km ? `${trip.distance_km} km` : null, fare].filter(Boolean).join(' · ');

  return (
    <button
      type="button"
      onClick={() => onClick(trip)}
      aria-current={selected ? 'true' : undefined}
      aria-label={`${relativeDay.spoken}，${title}`}
      className={cn(
        'group relative flex min-h-[88px] w-full items-stretch overflow-hidden border-b border-app-separator/25 text-left transition-colors duration-150 md:min-h-[78px]',
        selected ? 'bg-app-accent/12' : 'hover:bg-app-fg/[0.045] active:bg-app-fg/[0.075]',
      )}
    >
      <span
        className="absolute inset-y-3 left-0 w-[3px] rounded-r-full opacity-80"
        style={{ backgroundColor: color }}
        aria-hidden="true"
      />

      <span className="flex w-[72px] min-w-[72px] flex-col items-center justify-center px-2 tabular-nums md:w-16 md:min-w-16">
        <span className={`whitespace-nowrap text-center font-semibold leading-[0.9] text-app-fg ${dayNumberClass}`}>
          {relativeDay.number}
        </span>
        <span className="mt-1 text-[12px] font-medium leading-none text-app-secondary">
          {t(relativeDay.label)}
        </span>
      </span>

      <span className="flex min-w-0 flex-1 flex-col justify-center gap-1.5 py-3 pl-1 pr-4 md:py-2.5">
        <span className="flex min-w-0 items-center gap-2">
          <span className="inline-flex min-w-0 items-center gap-1.5 text-[12px] font-semibold text-app-secondary">
            <CategoryIcon icon={iconKey} className="h-4 w-4 flex-none" style={{ color }} aria-hidden="true" />
            <span className="truncate">{categoryLabel(trip.category)}</span>
          </span>
          {!isSpecial && trip.service_name && (
            <span className="min-w-0 flex-1 truncate text-[12px] text-app-tertiary">{trip.service_name}</span>
          )}
          <span className="ml-auto flex flex-none items-center gap-2 text-[12px] text-app-secondary">
            {trip._shared && (
              <span className="inline-flex items-center gap-1" title={t("共享行程")}>
                <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t("共享")}</span>
              </span>
            )}
            {advancedMode && !isSpecial && (
              <span
                className={cn('inline-flex items-center gap-1', trip.kml_url ? 'text-app-success' : 'text-app-tertiary')}
                title={trip.kml_url ? t("已有路線檔案") : t("未有路線檔案")}
              >
                {trip.kml_url
                  ? <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  : <Route className="h-3.5 w-3.5" aria-hidden="true" />}
                <span>{trip.kml_url ? t("路線") : t("無路線")}</span>
              </span>
            )}
          </span>
        </span>

        <span className="line-clamp-2 block text-[15px] font-semibold leading-tight tracking-[-0.01em] text-app-fg md:text-[14px]">
          {title}
        </span>

        <span className={`flex min-w-0 items-baseline gap-x-2 gap-y-1 text-[12px] leading-relaxed text-app-secondary ${hasLiveTimes ? 'flex-wrap' : ''}`}>
          <span className={hasLiveTimes ? 'block max-w-full overflow-x-auto' : 'min-w-0 flex-1 truncate'}>
            {hasLiveTimes
              ? <RailRealtimeTiming info={trip._railRealtime} date={trip.date} departureTime={trip.departure_time} arrivalTime={trip.arrival_time} arrivalDayOffset={trip.arrival_day_offset} />
              : timing || t("未設定時間")}
          </span>
          {metrics && <span className="ml-auto flex-none whitespace-nowrap">{metrics}</span>}
          {isSpecial && trip.departure_lat && trip.departure_lng && (
            <MapPinned className="h-3.5 w-3.5 flex-none text-app-tertiary" aria-label={t("已有位置")} />
          )}
        </span>
        <RailRealtimeInfo info={trip._railRealtime} date={trip.date} compact showTiming={!hasLiveTimes} />
      </span>
    </button>
  );
});

/** @type {import('react').ComponentType<any>} */
export default MemoTripCard;
