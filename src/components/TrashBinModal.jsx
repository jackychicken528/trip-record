import db from '@/api/localDb';
import { useState } from 'react';
import { CheckSquare, RotateCcw, Square, Trash2, X } from 'lucide-react';
import { getCategoryColor, getCategoryIcon, formatDuration, formatFare } from '../lib/tripHelpers';
import { areAllTripsSelected, getSelectedTrips, makeRestoreUpdate } from '../lib/trashTrips';
import CategoryIcon from './CategoryIcon';

const SPECIAL_CATEGORIES = ['住宿', '觀光'];

function getTripTitle(trip) {
  if (SPECIAL_CATEGORIES.includes(trip.category)) return trip.service_name || trip.departure_station || '未命名行程';
  return `${trip.departure_station || '未填出發'} → ${trip.arrival_station || '未填到達'}`;
}

function getTripMeta(trip) {
  const duration = formatDuration(trip.duration_minutes);
  return [
    trip.date,
    trip.service_name,
    trip.departure_time && trip.arrival_time ? `${trip.departure_time} → ${trip.arrival_time}` : trip.departure_time || trip.arrival_time,
    duration,
    trip.distance_km ? `${trip.distance_km} km` : '',
    formatFare(trip),
  ].filter(Boolean).join(' · ');
}

export default function TrashBinModal({ trips = [], settings, onClose, onChanged }) {
  const [workingId, setWorkingId] = useState('');
  const [selected, setSelected] = useState(new Set());
  const [batchWorking, setBatchWorking] = useState(false);
  const selectedTrips = getSelectedTrips(trips, selected);
  const allSelected = areAllTripsSelected(trips, selected);

  const toggleSelect = (id) => {
    setSelected(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    setSelected(allSelected ? new Set() : new Set(trips.map(trip => trip.id)));
  };

  const handleRestore = async (trip) => {
    setWorkingId(trip.id);
    try {
      await db.entities.Trip.update(trip.id, makeRestoreUpdate());
      await onChanged();
      setSelected(prev => {
        const next = new Set(prev);
        next.delete(trip.id);
        return next;
      });
    } finally {
      setWorkingId('');
    }
  };

  const handlePermanentDelete = async (trip) => {
    if (!window.confirm('確定永久刪除此行程嗎？此操作無法復原。')) return;
    setWorkingId(trip.id);
    try {
      await db.entities.Trip.delete(trip.id);
      await onChanged();
      setSelected(prev => {
        const next = new Set(prev);
        next.delete(trip.id);
        return next;
      });
    } finally {
      setWorkingId('');
    }
  };

  const handleRestoreSelected = async () => {
    if (selectedTrips.length === 0) return;
    setBatchWorking(true);
    try {
      for (const trip of selectedTrips) {
        await db.entities.Trip.update(trip.id, makeRestoreUpdate());
      }
      setSelected(new Set());
      await onChanged();
    } finally {
      setBatchWorking(false);
    }
  };

  const handlePermanentDeleteSelected = async () => {
    if (selectedTrips.length === 0) return;
    if (!window.confirm(`確定永久刪除 ${selectedTrips.length} 筆行程嗎？此操作無法復原。`)) return;
    setBatchWorking(true);
    try {
      for (const trip of selectedTrips) {
        await db.entities.Trip.delete(trip.id);
      }
      setSelected(new Set());
      await onChanged();
    } finally {
      setBatchWorking(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="bg-app-panel border border-app-fg/10 rounded-2xl w-full max-w-2xl max-h-[85vh] overflow-hidden flex flex-col shadow-2xl">
        <div className="flex items-center justify-between gap-3 p-4 border-b border-app-fg/10 flex-shrink-0">
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-app-fg">垃圾桶</h2>
            <p className="text-xs text-app-fg/45 mt-0.5">垃圾桶內的行程不會顯示在地圖、分組與統計。</p>
          </div>
          <button onClick={onClose} className="text-app-fg/45 hover:text-app-fg p-1 flex-shrink-0">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto">
          {trips.length === 0 ? (
            <div className="py-14 px-6 text-center">
              <Trash2 className="w-8 h-8 text-app-fg/20 mx-auto mb-3" />
              <p className="text-sm text-app-fg/50">垃圾桶是空的</p>
            </div>
          ) : (
            <>
              <div className="sticky top-0 z-10 flex flex-col gap-2 border-b border-app-fg/10 bg-app-panel/95 px-4 py-3 backdrop-blur sm:flex-row sm:items-center sm:justify-between">
                <button
                  type="button"
                  onClick={toggleSelectAll}
                  disabled={batchWorking}
                  className="inline-flex items-center gap-2 text-xs text-app-fg/55 hover:text-app-fg disabled:opacity-50"
                >
                  {allSelected ? <CheckSquare className="w-4 h-4 text-blue-400" /> : <Square className="w-4 h-4" />}
                  {allSelected ? '取消全選' : `全選 ${trips.length} 筆`}
                </button>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-app-fg/35">{selectedTrips.length} 筆已選</span>
                  <button
                    type="button"
                    onClick={handleRestoreSelected}
                    disabled={batchWorking || selectedTrips.length === 0}
                    className="inline-flex h-8 items-center rounded-md bg-blue-500/10 px-3 text-xs text-blue-400 hover:bg-blue-500/15 hover:text-blue-300 disabled:opacity-50"
                  >
                    <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
                    批量復原
                  </button>
                  <button
                    type="button"
                    onClick={handlePermanentDeleteSelected}
                    disabled={batchWorking || selectedTrips.length === 0}
                    className="inline-flex h-8 items-center rounded-md bg-red-500/10 px-3 text-xs text-red-500 hover:bg-red-500/15 hover:text-red-400 disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5 mr-1.5" />
                    批量永久刪除
                  </button>
                </div>
              </div>
              <div className="divide-y divide-app-fg/10">
              {trips.map((trip) => {
                const color = getCategoryColor(trip.category, settings);
                const icon = getCategoryIcon(trip.category, settings);
                const working = workingId === trip.id;
                const checked = selected.has(trip.id);
                return (
                  <div key={trip.id} className="p-4 flex flex-col gap-3 sm:flex-row sm:items-center">
                    <button
                      type="button"
                      onClick={() => toggleSelect(trip.id)}
                      disabled={batchWorking}
                      className="self-start text-app-fg/40 hover:text-app-fg/70 disabled:opacity-50 sm:self-center"
                      title={checked ? '取消選取' : '選取'}
                    >
                      {checked ? <CheckSquare className="w-4 h-4 text-blue-400" /> : <Square className="w-4 h-4" />}
                    </button>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1">
                        <span
                          className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded"
                          style={{ backgroundColor: color + '25', color, border: `1px solid ${color}40` }}
                        >
                          <CategoryIcon icon={icon} className="w-3 h-3" style={{ color }} />
                          {trip.category || '未分類'}
                        </span>
                        {trip.trashed_at && (
                          <span className="text-[11px] text-app-fg/35 truncate">
                            已移入 {new Date(trip.trashed_at).toLocaleDateString()}
                          </span>
                        )}
                      </div>
                      <p className="text-sm font-semibold text-app-fg truncate">{getTripTitle(trip)}</p>
                      <p className="text-xs text-app-fg/45 truncate mt-0.5">{getTripMeta(trip)}</p>
                    </div>

                    <div className="flex items-center gap-2 flex-shrink-0">
                      <button
                        type="button"
                        onClick={() => handleRestore(trip)}
                        disabled={working || batchWorking}
                        className="inline-flex h-8 items-center rounded-md px-3 text-xs text-app-fg/60 hover:text-app-fg hover:bg-app-fg/10 disabled:opacity-50"
                      >
                        <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
                        復原
                      </button>
                      <button
                        type="button"
                        onClick={() => handlePermanentDelete(trip)}
                        disabled={working || batchWorking}
                        className="inline-flex h-8 items-center rounded-md px-3 text-xs text-red-500 hover:text-red-400 hover:bg-red-500/10 disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5 mr-1.5" />
                        永久刪除
                      </button>
                    </div>
                  </div>
                );
              })}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
