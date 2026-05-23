import { getCategoryColor, getCategoryIcon, daysFromNow, formatDuration, formatFare } from '../lib/tripHelpers';
import CategoryIcon from './CategoryIcon';

const SPECIAL_CATEGORIES = ['住宿', '觀光'];

export default function TripCard({ trip, settings, onClick }) {
  const advanceMode = settings?.advance_mode || false;
  const color = getCategoryColor(trip.category, settings);
  const iconKey = getCategoryIcon(trip.category, settings);
  const days = daysFromNow(trip.date);
  const absDays = Math.abs(days);
  const duration = formatDuration(trip.duration_minutes);
  const isSpecial = SPECIAL_CATEGORIES.includes(trip.category);
  const fare = formatFare(trip);

  return (
    <button
      onClick={() => onClick(trip)}
      className="w-full text-left p-4 hover:bg-app-fg/5 transition-colors border-b border-app-fg/5">
      
      <div className="flex items-start gap-3">
        <div className="flex flex-col items-center min-w-[48px]">
          <span className="text-2xl font-bold text-app-fg leading-none">{absDays}</span>
          <span className="text-[10px] uppercase tracking-wider text-app-fg/40">
            {days >= 0 ? '天後' : '天前'}
          </span>
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1">
            <span
              className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded"
              style={{ backgroundColor: color + '30', color: color, border: `1px solid ${color}40` }}>
              <CategoryIcon icon={iconKey} className="w-3 h-3" />
              {trip.category}
            </span>
            {!isSpecial && (
              <span className="text-[11px] text-app-fg/60 truncate flex-1">
                {trip.service_name}
              </span>
            )}
            {isSpecial && <span className="flex-1" />}
            {advanceMode && !isSpecial && (
              trip.kml_url
                ? <span className="text-[9px] font-bold px-1 py-0.5 rounded bg-green-500/20 text-green-400 border border-green-500/30 flex-shrink-0">KML ✓</span>
                : <span className="text-[9px] font-bold px-1 py-0.5 rounded bg-red-500/20 text-red-400 border border-red-500/30 flex-shrink-0">KML ✗</span>
            )}
            {trip._shared && (
              <span className="text-[9px] font-bold px-1 py-0.5 rounded bg-cyan-500/15 text-cyan-400 border border-cyan-500/30 flex-shrink-0">
                共享
              </span>
            )}
            <span className="text-[11px] text-app-fg/60 whitespace-nowrap">
              {trip.date}
            </span>
          </div>

        <h3 className="text-sm font-semibold text-app-fg truncate">
          {isSpecial ? trip.service_name : `${trip.departure_station} → ${trip.arrival_station}`}
        </h3>

          <div className="flex items-center mt-1 text-[11px] gap-2">
            <span className="truncate flex-1 text-app-fg/60">
              {isSpecial
                ? [trip.departure_time && `${trip.departure_time}`, trip.seat_class].filter(Boolean).join('  ')
                : [trip.departure_time, trip.arrival_time ? `→ ${trip.arrival_time}${trip.arrival_day_offset ? ` (+${trip.arrival_day_offset})` : ''}` : null, duration ? `• ${duration}` : null].filter(Boolean).join('  ')}
            </span>
            <span className="whitespace-nowrap flex-shrink-0 text-app-fg/60">
              {isSpecial
                ? [fare].filter(Boolean).join('  ')
                : [trip.distance_km ? `${trip.distance_km} km` : null, fare].filter(Boolean).join(' • ')}
            </span>
          </div>
        </div>
      </div>
    </button>);

}
