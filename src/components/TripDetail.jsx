import db from '@/api/localDb';
import { useState } from 'react';
import {
  Armchair,
  CalendarDays,
  Clock3,
  Copy,
  Edit2,
  FileText,
  Gauge,
  MapPin,
  Route,
  Share2,
  Trash2,
} from 'lucide-react';
import { Button as LegacyButton } from './ui/button';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from './ui/alert-dialog';
import BookingViewer from './BookingViewer';
import CategoryIcon from './CategoryIcon';
import ResponsiveTaskSurface from './design/ResponsiveTaskSurface';
import { getCategoryColor, getCategoryIcon, isSpecialCategory, isAccommodationCategory, daysFromNow, formatDuration, formatFare } from '../lib/tripHelpers';
import { makeTrashUpdate } from '../lib/trashTrips';
import { formatRelativeDay } from '../lib/relativeDay';
import { getTripEditableData } from '../lib/tripFormData';
import RailRealtimeInfo, { RailRealtimeStationTimes } from './RailRealtimeInfo';

const Button = /** @type {import('react').ComponentType<any>} */ (LegacyButton);

function InfoRow({ icon: Icon, label, value, wide = false }) {
  if (!value) return null;
  return (
    <div className={wide ? 'sm:col-span-2' : undefined}>
      <dt className="flex items-center gap-1.5 text-[12px] font-medium text-app-secondary">
        {Icon && <Icon className="h-3.5 w-3.5" aria-hidden="true" />}{label}
      </dt>
      <dd className="mt-1 whitespace-pre-wrap text-[14px] font-medium leading-relaxed text-app-fg">{value}</dd>
    </div>
  );
}

export default function TripDetail({ trip, settings, onClose, onEdit, onDelete, onCopied, inline = false }) {
  const [showPdf, setShowPdf] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [copying, setCopying] = useState(false);
  const [copyError, setCopyError] = useState('');
  const color = getCategoryColor(trip, settings);
  const iconKey = getCategoryIcon(trip, settings);
  const days = daysFromNow(trip.date);
  const relativeDay = formatRelativeDay(days);
  const duration = formatDuration(trip.duration_minutes);
  const hasLiveTimes = trip._railRealtime?.status === 'matched';
  const fare = formatFare(trip);
  const isSpecial = isSpecialCategory(trip, settings);

  const handleCopy = async () => {
    if (trip._shared || copying) return;
    setCopying(true);
    setCopyError('');
    try {
      const copiedTrip = await db.entities.Trip.create(getTripEditableData(trip));
      onCopied(copiedTrip, trip.id);
    } catch (error) {
      setCopyError(error.message || '複製行程失敗，請稍後再試。');
    } finally {
      setCopying(false);
    }
  };

  const handleDelete = async () => {
    setDeleting(true);
    setDeleteError('');
    try {
      await db.entities.Trip.update(trip.id, makeTrashUpdate());
      setShowDeleteConfirm(false);
      onDelete();
    } catch (error) {
      console.error('Failed to move trip to trash:', error);
      setDeleteError(error.message || '移到垃圾桶失敗，請稍後再試。');
    } finally {
      setDeleting(false);
    }
  };

  const timezoneLabel = timezone => timezone !== undefined && timezone !== null && timezone !== ''
    ? `UTC${Number(timezone) >= 0 ? '+' : ''}${timezone}`
    : '';
  const seatInfo = [
    trip.car_number && `${trip.car_number} 車`,
    trip.row_number && `${trip.row_number} 行`,
    trip.seat_number && `${trip.seat_number} 席`,
  ].filter(Boolean).join(' · ');
  const startTime = [trip.departure_time, timezoneLabel(trip.departure_tz_offset)].filter(Boolean).join(' ');
  const endTime = [
    trip.arrival_time,
    trip.arrival_day_offset ? `+${trip.arrival_day_offset} 日` : null,
    timezoneLabel(trip.arrival_tz_offset),
  ].filter(Boolean).join(' ');

  if (showPdf) return <BookingViewer url={trip.booking_pdf_url} onClose={() => setShowPdf(false)} />;

  const footer = (
    <div className="flex flex-wrap items-center gap-2">
      {trip.booking_pdf_url && <Button type="button" variant="outline" onClick={() => setShowPdf(true)}><FileText aria-hidden="true" />確認書</Button>}
      <div className="flex-1" />
      {trip._shared ? (
        <span className="inline-flex min-h-10 items-center gap-1.5 text-[13px] text-app-secondary"><Share2 className="h-4 w-4" aria-hidden="true" />共享行程為唯讀</span>
      ) : (
        <>
          <Button type="button" variant="ghost" size="icon" className="text-app-danger" onClick={() => setShowDeleteConfirm(true)} aria-label="移到垃圾桶" title="移到垃圾桶"><Trash2 aria-hidden="true" /></Button>
          <Button type="button" variant="outline" size="icon" onClick={handleCopy} disabled={copying} aria-label={copying ? '複製中' : '複製行程'} title={copying ? '複製中' : '複製行程'}><Copy aria-hidden="true" /></Button>
          <Button type="button" size="icon" onClick={() => onEdit(trip)} aria-label="編輯" title="編輯"><Edit2 aria-hidden="true" /></Button>
        </>
      )}
    </div>
  );

  return (
    <>
      <ResponsiveTaskSurface
        title="行程詳情"
        description={`${trip.date} · ${relativeDay.spoken}`}
        onClose={onClose}
        footer={footer}
        inline={inline}
        size="sm"
        bodyClassName="p-4 sm:p-5"
      >
        <div className="space-y-4">
          <section className="relative overflow-hidden rounded-2xl border border-app-separator/25 bg-app-fg/[0.035] p-4 sm:p-5">
            <span className="absolute inset-y-0 left-0 w-1" style={{ backgroundColor: color }} aria-hidden="true" />
            <div className="mb-5 flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-app-secondary">
                <CategoryIcon icon={iconKey} className="h-4 w-4" style={{ color }} aria-hidden="true" />{trip.category}
              </span>
              {trip._shared && <span className="inline-flex items-center gap-1 text-[12px] text-app-secondary"><Share2 className="h-3.5 w-3.5" aria-hidden="true" />共享</span>}
              <span className="ml-auto text-[12px] font-medium text-app-secondary">{relativeDay.spoken}</span>
            </div>

            {isSpecial ? (
              <div>
                <h3 className="text-[24px] font-bold leading-tight tracking-[-0.025em] text-app-fg">{trip.service_name}</h3>
                {startTime && <p className="mt-2 inline-flex items-center gap-1.5 text-[14px] text-app-secondary"><Clock3 className="h-4 w-4" aria-hidden="true" />{startTime}</p>}
              </div>
            ) : (
              <div className={`grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] ${hasLiveTimes ? 'items-center gap-x-2 gap-y-1 tabular-nums sm:gap-x-3' : 'items-center gap-3'}`}>
                <div className={hasLiveTimes ? 'contents' : 'min-w-0'}>
                  <p className={`break-words font-bold leading-tight tracking-[-0.02em] text-app-fg ${hasLiveTimes ? 'col-start-1 row-start-1 min-w-0 text-[18px] sm:text-[20px]' : 'text-[20px]'}`}>{trip.departure_station}</p>
                  {hasLiveTimes
                    ? <RailRealtimeStationTimes event={trip._railRealtime.departure} activity="departure" date={trip.date} plannedTime={trip.departure_time} />
                    : startTime && <p className="mt-1 text-[12px] tabular-nums text-app-secondary">{startTime}</p>}
                </div>
                <div className={`flex flex-col items-center gap-1 text-app-secondary ${hasLiveTimes ? 'col-start-2 row-start-1 self-center' : ''}`} aria-hidden="true">
                  <div className="flex items-center">
                    <span className="h-2 w-2 rounded-full border-2" style={{ borderColor: color }} />
                    <span className={`h-px ${hasLiveTimes ? 'w-3 sm:w-5' : 'w-5'}`} style={{ backgroundColor: color }} />
                    <CategoryIcon icon={iconKey} className="h-5 w-5" style={{ color }} />
                    <span className={`h-px ${hasLiveTimes ? 'w-3 sm:w-5' : 'w-5'}`} style={{ backgroundColor: color }} />
                    <span className="h-2 w-2 rounded-full border-2" style={{ borderColor: color }} />
                  </div>
                  {!hasLiveTimes && duration && <span className="text-[12px] tabular-nums">{duration}</span>}
                </div>
                <div className={hasLiveTimes ? 'contents' : 'min-w-0 text-right'}>
                  <p className={`break-words font-bold leading-tight tracking-[-0.02em] text-app-fg ${hasLiveTimes ? 'col-start-3 row-start-1 min-w-0 text-right text-[18px] sm:text-[20px]' : 'text-[20px]'}`}>{trip.arrival_station}</p>
                  {hasLiveTimes
                    ? <RailRealtimeStationTimes event={trip._railRealtime.arrival} activity="arrival" date={trip.date} plannedTime={trip.arrival_time} dayOffset={trip.arrival_day_offset} />
                    : endTime && <p className="mt-1 text-[12px] tabular-nums text-app-secondary">{endTime}</p>}
                </div>
                {hasLiveTimes && duration && <span className="col-start-2 row-start-2 text-center text-[12px] tabular-nums text-app-secondary">{duration}</span>}
              </div>
            )}
            {!isSpecial && trip.service_name && <p className="mt-4 text-center text-[13px] font-medium text-app-secondary">{trip.service_name}</p>}
            {trip._railRealtime && (!hasLiveTimes || trip._railRealtime.stale) && (
              <div className="mt-3"><RailRealtimeInfo info={trip._railRealtime} date={trip.date} compact showTiming={false} /></div>
            )}
          </section>

          <section className="rounded-2xl border border-app-separator/25 bg-app-fg/[0.025] p-4">
            <h3 className="mb-4 text-[15px] font-semibold text-app-fg">行程資料</h3>
            <dl className="grid gap-x-5 gap-y-4 sm:grid-cols-2">
              <InfoRow icon={CalendarDays} label="日期" value={trip.date} />
              <InfoRow icon={Armchair} label={isSpecial ? (isAccommodationCategory(trip, settings) ? '房型' : '票種') : '座席等級'} value={trip.seat_class} />
              <InfoRow icon={MapPin} label="座位" value={seatInfo} />
              <InfoRow icon={Route} label="車型／機型" value={trip._railRealtime?.vehicleModel ? `${trip._railRealtime.vehicleModel}（RTT）` : trip.vehicle_model} />
              <InfoRow icon={Gauge} label="里程" value={trip.distance_km ? `${trip.distance_km} km` : ''} />
              <InfoRow label={isSpecial ? '費用' : '票價'} value={fare} />
              <InfoRow icon={Route} label="經由線路" value={trip.route} wide />
              <InfoRow label="備註" value={trip.notes} wide />
            </dl>
          </section>
          {deleteError && <p role="alert" className="rounded-xl bg-app-danger/10 px-3 py-2.5 text-[13px] text-app-danger">{deleteError}</p>}
          {copyError && <p role="alert" className="rounded-xl bg-app-danger/10 px-3 py-2.5 text-[13px] text-app-danger">{copyError}</p>}
        </div>
      </ResponsiveTaskSurface>

      <AlertDialog open={showDeleteConfirm} onOpenChange={setShowDeleteConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>將行程移到垃圾桶？</AlertDialogTitle>
            <AlertDialogDescription>行程會從列表和地圖隱藏，你之後仍可在垃圾桶還原。</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>取消</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} disabled={deleting} className="bg-app-danger text-white hover:bg-app-danger/90">{deleting ? '移動中…' : '移到垃圾桶'}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
