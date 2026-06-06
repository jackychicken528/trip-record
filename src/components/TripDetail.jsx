import db from '@/api/localDb';
import { useState } from 'react';
import { Edit2, Trash2, FileText, X, MapPin, Calendar, Armchair, Route, Gauge } from 'lucide-react';
import { getCategoryColor, getCategoryIcon, daysFromNow, formatDuration, formatFare } from '../lib/tripHelpers';

import BookingViewer from './BookingViewer';
import CategoryIcon from './CategoryIcon';
import { makeTrashUpdate } from '../lib/trashTrips';

export default function TripDetail({ trip, settings, onClose, onEdit, onDelete, inline = false }) {
  const [showPdf, setShowPdf] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const color = getCategoryColor(trip.category, settings);
  const iconKey = getCategoryIcon(trip.category, settings);
  const days = daysFromNow(trip.date);
  const absDays = Math.abs(days);
  const duration = formatDuration(trip.duration_minutes);
  const fare = formatFare(trip);
  const isPast = days < 0;

  const handleDelete = async () => {
    if (!window.confirm('確定要將此行程移到垃圾桶嗎？')) return;
    setDeleting(true);
    await db.entities.Trip.update(trip.id, makeTrashUpdate());
    onDelete();
  };

  const tzLabel = (tz) =>
    tz !== undefined && tz !== null && tz !== ''
      ? ` UTC${Number(tz) >= 0 ? '+' : ''}${tz}`
      : '';

  const seatInfo = [
    trip.car_number && `${trip.car_number} 車`,
    trip.row_number && `${trip.row_number} 行`,
    trip.seat_number && `${trip.seat_number} 席`,
  ].filter(Boolean).join(' ');

  // Theme-aware color adjustments
  const isLight = document.documentElement.classList.contains('theme-light');
  const bgStyle = isLight
    ? { background: `linear-gradient(160deg, ${color}18 0%, #f8fafc 50%)`, borderColor: color + '30' }
    : { background: `linear-gradient(160deg, ${color}22 0%, #0f172a 40%)`, borderColor: color + '30' };
  const textPrimary = isLight ? 'text-slate-900' : 'text-white';
  const textSecondary = isLight ? 'text-slate-500' : 'text-white/40';
  const textMuted = isLight ? 'text-slate-400' : 'text-white/25';
  const dividerColor = isLight ? color + '40' : color + '30';
  const bgCircle = isLight ? 'bg-slate-100' : 'bg-app-bg';
  const iconColor = isLight ? color : 'white';

  const isSpecial = ['住宿', '觀光'].includes(trip.category);

  const content = (
    <div className="flex flex-col h-full overflow-y-auto" style={bgStyle}>
      {/* Header */}
      <div className="px-4 pt-3 pb-2 relative flex-shrink-0 pr-12">
        <button onClick={onClose} className={`absolute top-3 right-3 p-2 rounded-lg ${textSecondary} hover:${textPrimary} transition-colors touch-manipulation z-10`}>
          <X className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-1.5 mb-3">
          <span className="text-[10px] font-bold uppercase tracking-widest px-2 py-0.5 rounded-full"
            style={{ backgroundColor: color + '25', color }}>
            {trip.category}
          </span>
          {trip._shared && (
            <span className="text-[10px] font-bold uppercase tracking-widest px-2 py-0.5 rounded-full bg-cyan-500/15 text-cyan-400 border border-cyan-500/25">
              共享
            </span>
          )}
          <span className={`text-[11px] ${textSecondary}`}>
            {isPast ? `${absDays} 天前` : absDays === 0 ? '今天' : `${absDays} 天後`}
          </span>
        </div>

        {/* Route — big display */}
        {isSpecial ? (
          <div className="text-center py-2">
            <p className={`text-2xl font-black ${textPrimary} tracking-tight`}>{trip.service_name}</p>
          </div>
        ) : (
        <div className="flex items-center gap-1">
          <div className="text-center flex-1">
            <p className={`text-xl font-black ${textPrimary} tracking-tight leading-none`}>
              {trip.departure_station}
            </p>
            {trip.departure_time && (
              <p className={`text-xs ${textSecondary} mt-0.5 font-mono`}>
                {trip.departure_time}
                <span className={`text-[10px] ml-1 ${textMuted}`}>{tzLabel(trip.departure_tz_offset)}</span>
              </p>
            )}
          </div>

          <div className="flex flex-col items-center gap-0.5 flex-shrink-0">
            <div className="flex items-center gap-1">
              <div className="w-1.5 h-1.5 rounded-full border-2" style={{ borderColor: color }} />
              <div className="w-8 h-px" style={{ backgroundColor: color + '60' }} />
              <CategoryIcon icon={iconKey} className="w-5 h-5" style={{ color: iconColor }} />
              <div className="w-8 h-px" style={{ backgroundColor: color + '60' }} />
              <div className="w-1.5 h-1.5 rounded-full border-2" style={{ borderColor: color }} />
            </div>
            {duration && <span className={`text-[9px] ${textMuted} font-mono`}>{duration}</span>}
          </div>

          <div className="text-center flex-1">
            <p className={`text-xl font-black ${textPrimary} tracking-tight leading-none`}>
              {trip.arrival_station}
            </p>
            {trip.arrival_time && (
              <p className={`text-xs ${textSecondary} mt-0.5 font-mono`}>
                {trip.arrival_time}
                {trip.arrival_day_offset ? <span className="text-[10px] text-amber-400 ml-1">+{trip.arrival_day_offset}d</span> : null}
                <span className={`text-[10px] ml-1 ${textMuted}`}>{tzLabel(trip.arrival_tz_offset)}</span>
              </p>
            )}
          </div>
        </div>
        )}

        {!isSpecial && trip.service_name && (
          <p className={`text-center text-xs ${textSecondary} mt-1`}>{trip.service_name}</p>
        )}
      </div>

      {/* Perforated divider */}
      <div className="relative flex items-center px-2 flex-shrink-0">
        <div className={`w-4 h-4 rounded-full ${bgCircle} -ml-5 flex-shrink-0`} />
        <div className="flex-1 border-t border-dashed mx-1" style={{ borderColor: dividerColor }} />
        <div className={`w-4 h-4 rounded-full ${bgCircle} -mr-5 flex-shrink-0`} />
      </div>

      {/* Info grid */}
      <div className="px-4 py-2 grid grid-cols-2 gap-x-4">
        {trip.date && <InfoCell icon={<Calendar className="w-3 h-3" />} label="日期" value={trip.date} textPrimary={textPrimary} textMuted={textMuted} />}
        {trip.seat_class && <InfoCell icon={<Armchair className="w-3 h-3" />} label="座席" value={trip.seat_class} textPrimary={textPrimary} textMuted={textMuted} />}
        {seatInfo && <InfoCell icon={<MapPin className="w-3 h-3" />} label="座位" value={seatInfo} textPrimary={textPrimary} textMuted={textMuted} />}
        {trip.vehicle_model && <InfoCell icon={<Route className="w-3 h-3" />} label="車型/機型" value={trip.vehicle_model} textPrimary={textPrimary} textMuted={textMuted} />}
        {trip.distance_km && <InfoCell icon={<Gauge className="w-3 h-3" />} label="里程" value={`${trip.distance_km} km`} textPrimary={textPrimary} textMuted={textMuted} />}
        {fare && <InfoCell label="票價" value={fare} textPrimary={textPrimary} textMuted={textMuted} />}
        {trip.route && <div className="col-span-2"><InfoCell label="經由線路" value={trip.route} textPrimary={textPrimary} textMuted={textMuted} /></div>}
        {trip.notes && <div className="col-span-2"><InfoCell label="備注" value={trip.notes} textPrimary={textPrimary} textMuted={textMuted} /></div>}
      </div>

      {/* Bottom actions */}
      <div className={`px-5 pb-4 pt-3 flex items-center gap-2 border-t flex-shrink-0`}
        style={{ borderColor: dividerColor }}>
        {trip.booking_pdf_url && (
          <button onClick={() => setShowPdf(true)}
            className={`flex items-center gap-1.5 text-xs ${textSecondary} hover:${textPrimary} bg-black/5 hover:bg-black/10 px-3 py-2 rounded-xl transition-colors`}>
            <FileText className="w-3.5 h-3.5" /> 確認書
          </button>
        )}
        <div className="flex-1" />
        {trip._shared ? (
          <span className={`text-xs ${textSecondary}`}>共享行程為唯讀</span>
        ) : (
          <>
            <button onClick={handleDelete} disabled={deleting}
              className="flex items-center gap-1.5 text-xs text-red-500 hover:text-red-400 bg-red-500/10 hover:bg-red-500/20 px-3 py-2 rounded-xl transition-colors disabled:opacity-50">
              <Trash2 className="w-3.5 h-3.5" /> {deleting ? '移動中…' : '移到垃圾桶'}
            </button>
            <button onClick={() => onEdit(trip)}
              className="flex items-center gap-1.5 text-xs text-white font-medium px-4 py-2 rounded-xl transition-colors"
              style={{ backgroundColor: color }}>
              <Edit2 className="w-3.5 h-3.5" /> 編輯
            </button>
          </>
        )}
      </div>
    </div>
  );

  if (inline) {
    return (
      <>
        <div className="flex-1 overflow-hidden flex flex-col border border-app-fg/10 rounded-none" style={bgStyle}>
          {content}
        </div>
        {showPdf && <BookingViewer url={trip.booking_pdf_url} onClose={() => setShowPdf(false)} />}
      </>
    );
  }

  return (
    <>
      <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        onClick={e => e.target === e.currentTarget && onClose()}>
        <div className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl overflow-hidden shadow-2xl border" style={bgStyle}>
          {content}
        </div>
      </div>
      {showPdf && <BookingViewer url={trip.booking_pdf_url} onClose={() => setShowPdf(false)} />}
    </>
  );
}

function InfoCell({ icon, label, value, textPrimary, textMuted }) {
  return (
    <div>
      <p className={`text-[10px] ${textMuted} uppercase tracking-wider flex items-center gap-1 mb-0.5`}>
        {icon}{label}
      </p>
      <p className={`text-sm ${textPrimary} font-medium leading-snug opacity-80`}>{value}</p>
    </div>
  );
}
