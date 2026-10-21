import { t, getLocale } from '@/lib/i18n.js';
import { useLanguage } from '@/lib/LanguageContext';
import db from '@/api/localDb';
import { useState } from 'react';
import { CheckSquare, RotateCcw, Square, Trash2 } from 'lucide-react';
import { Button } from './ui/button';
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
import CategoryIcon from './CategoryIcon';
import ResponsiveTaskSurface from './design/ResponsiveTaskSurface';
import { getCategoryColor, getCategoryIcon, isSpecialCategory, formatDuration, formatFare } from '../lib/tripHelpers';
import { areAllTripsSelected, getSelectedTrips, makeRestoreUpdate } from '../lib/trashTrips';

function getTripTitle(trip, settings) {
  if (isSpecialCategory(trip, settings)) return trip.service_name || trip.departure_station || t("未命名行程");
  return `${trip.departure_station || t("未填出發")} → ${trip.arrival_station || t("未填到達")}`;
}

function getTripMeta(trip) {
  return [
    trip.date,
    trip.service_name,
    trip.departure_time && trip.arrival_time ? `${trip.departure_time} → ${trip.arrival_time}` : trip.departure_time || trip.arrival_time,
    formatDuration(trip.duration_minutes),
    trip.distance_km ? `${trip.distance_km} km` : '',
    formatFare(trip),
  ].filter(Boolean).join(' · ');
}

export default function TrashBinModal({ trips = [], settings, onClose, onChanged }) {
  useLanguage();
  const [workingId, setWorkingId] = useState('');
  const [selected, setSelected] = useState(new Set());
  const [batchWorking, setBatchWorking] = useState(false);
  const [deleteTargets, setDeleteTargets] = useState([]);
  const [error, setError] = useState('');
  const selectedTrips = getSelectedTrips(trips, selected);
  const allSelected = areAllTripsSelected(trips, selected);

  const toggleSelect = id => {
    setSelected(previous => {
      const next = new Set(previous);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => setSelected(allSelected ? new Set() : new Set(trips.map(trip => trip.id)));

  const handleRestore = async trip => {
    setWorkingId(trip.id);
    setError('');
    try {
      await db.entities.Trip.update(trip.id, makeRestoreUpdate());
      await onChanged();
      setSelected(previous => {
        const next = new Set(previous);
        next.delete(trip.id);
        return next;
      });
    } catch (restoreError) {
      console.error('Failed to restore trip:', restoreError);
      setError(restoreError.message || t("還原失敗，請稍後再試。"));
    } finally {
      setWorkingId('');
    }
  };

  const handleRestoreSelected = async () => {
    if (selectedTrips.length === 0) return;
    setBatchWorking(true);
    setError('');
    try {
      for (const trip of selectedTrips) await db.entities.Trip.update(trip.id, makeRestoreUpdate());
      setSelected(new Set());
      await onChanged();
    } catch (restoreError) {
      console.error('Failed to restore trips:', restoreError);
      setError(restoreError.message || t("批量還原失敗，請稍後再試。"));
    } finally {
      setBatchWorking(false);
    }
  };

  const handleConfirmPermanentDelete = async () => {
    if (deleteTargets.length === 0) return;
    setBatchWorking(deleteTargets.length > 1);
    if (deleteTargets.length === 1) setWorkingId(deleteTargets[0].id);
    setError('');
    try {
      for (const trip of deleteTargets) await db.entities.Trip.delete(trip.id);
      const deletedIds = new Set(deleteTargets.map(trip => trip.id));
      setSelected(previous => new Set([...previous].filter(id => !deletedIds.has(id))));
      setDeleteTargets([]);
      await onChanged();
    } catch (deleteError) {
      console.error('Failed to permanently delete trips:', deleteError);
      setError(deleteError.message || t("永久刪除失敗，請稍後再試。"));
    } finally {
      setBatchWorking(false);
      setWorkingId('');
    }
  };

  return (
    <>
      <ResponsiveTaskSurface
        title={t("垃圾桶")}
        description={t("這裡的行程不會顯示在地圖、分組與統計。")}
        onClose={onClose}
        size="md"
        busy={batchWorking || Boolean(workingId)}
        footer={<Button variant="outline" onClick={onClose} className="w-full" disabled={batchWorking}>{t("關閉")}</Button>}
      >
        {trips.length === 0 ? (
          <div className="flex min-h-72 flex-col items-center justify-center px-6 text-center">
            <span className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-app-fg/[0.055] text-app-tertiary"><Trash2 className="h-6 w-6" aria-hidden="true" /></span>
            <h3 className="text-[17px] font-semibold text-app-fg">{t("垃圾桶是空的")}</h3>
            <p className="mt-1 text-[13px] text-app-secondary">{t("移除的行程會保留在這裡，直到你永久刪除。")}</p>
          </div>
        ) : (
          <div>
            <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 border-b border-app-separator/30 bg-app-panel px-4 py-3">
              <Button type="button" variant="ghost" size="sm" onClick={toggleSelectAll} disabled={batchWorking}>
                {allSelected ? <CheckSquare className="text-app-accent" aria-hidden="true" /> : <Square aria-hidden="true" />}{allSelected ? t("取消全選") : t("全選")}
              </Button>
              <span className="flex-1 text-[12px] text-app-secondary">{t("已選")} {selectedTrips.length}／{trips.length} {t("筆")}</span>
              <Button type="button" variant="outline" size="sm" onClick={handleRestoreSelected} disabled={batchWorking || selectedTrips.length === 0}><RotateCcw aria-hidden="true" />{t("還原")}</Button>
              <Button type="button" variant="ghost" size="sm" className="text-app-danger" onClick={() => setDeleteTargets(selectedTrips)} disabled={batchWorking || selectedTrips.length === 0}><Trash2 aria-hidden="true" />{t("永久刪除")}</Button>
            </div>
            {error && <p role="alert" className="m-4 rounded-xl bg-app-danger/10 px-3 py-2.5 text-[13px] text-app-danger">{t(error)}</p>}
            <div className="divide-y divide-app-separator/25">
              {trips.map(trip => {
                const color = getCategoryColor(trip, settings);
                const icon = getCategoryIcon(trip, settings);
                const working = workingId === trip.id;
                const checked = selected.has(trip.id);
                return (
                  <article key={trip.id} className="flex flex-wrap items-center gap-3 px-4 py-3 sm:flex-nowrap">
                    <button type="button" onClick={() => toggleSelect(trip.id)} disabled={batchWorking} className="app-control flex-none text-app-secondary" aria-label={checked ? t("取消選取{0}", { 0: getTripTitle(trip, settings) }) : t("選取{0}", { 0: getTripTitle(trip, settings) })}>
                      {checked ? <CheckSquare className="h-5 w-5 text-app-accent" aria-hidden="true" /> : <Square className="h-5 w-5" aria-hidden="true" />}
                    </button>
                    <div className="min-w-0 flex-1 basis-[220px]">
                      <div className="mb-1 flex items-center gap-2 text-[12px] text-app-secondary">
                        <CategoryIcon icon={icon} className="h-4 w-4" style={{ color }} aria-hidden="true" />
                        <span className="font-medium">{trip.category || t("未分類")}</span>
                        {trip.trashed_at && <span className="truncate">{t("移入於")} {new Date(trip.trashed_at).toLocaleDateString(getLocale())}</span>}
                      </div>
                      <h3 className="truncate text-[14px] font-semibold text-app-fg">{getTripTitle(trip, settings)}</h3>
                      <p className="mt-0.5 truncate text-[12px] text-app-secondary">{getTripMeta(trip)}</p>
                    </div>
                    <div className="ml-auto flex flex-none items-center gap-1">
                      <Button type="button" variant="ghost" size="sm" onClick={() => handleRestore(trip)} disabled={working || batchWorking}><RotateCcw aria-hidden="true" />{t("還原")}</Button>
                      <Button type="button" variant="ghost" size="sm" className="text-app-danger" onClick={() => setDeleteTargets([trip])} disabled={working || batchWorking}><Trash2 aria-hidden="true" />{t("永久刪除")}</Button>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        )}
      </ResponsiveTaskSurface>

      <AlertDialog open={deleteTargets.length > 0} onOpenChange={open => { if (!open && !batchWorking) setDeleteTargets([]); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("永久刪除")}{deleteTargets.length > 1 ? t(" {0} 筆行程", { 0: deleteTargets.length }) : t("此行程")}？</AlertDialogTitle>
            <AlertDialogDescription>{t("此操作無法復原，相關附件與行程資料也會一併移除。")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={batchWorking || Boolean(workingId)}>{t("取消")}</AlertDialogCancel>
            <AlertDialogAction onClick={handleConfirmPermanentDelete} disabled={batchWorking || Boolean(workingId)} className="bg-app-danger text-white hover:bg-app-danger/90">{batchWorking || workingId ? t("刪除中…") : t("永久刪除")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
