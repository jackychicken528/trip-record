import db from '@/api/localDb';
import { useState } from 'react';
import { Plus, Trash2, CheckSquare, Square, SlidersHorizontal, Pencil } from 'lucide-react';
import TripCard from './TripCard';
import TripListFilter from './TripListFilter';
import TripGroupList from './TripGroupList';
import BatchTripEditModal from './BatchTripEditModal';
import { isFutureTrip } from '../lib/tripHelpers';
import { makeTrashUpdate } from '../lib/trashTrips';
import { Progress } from '@/components/ui/progress';

const DEFAULT_HIDDEN_CATEGORIES = ['住宿', '觀光'];
const createDefaultFilters = () => ({
  hiddenCategories: new Set(DEFAULT_HIDDEN_CATEGORIES),
  dateFrom: '',
  dateTo: '',
});
const createEmptyFilters = () => ({ hiddenCategories: new Set(), dateFrom: '', dateTo: '' });
const ACCOMMODATION = '住宿';

function sortTripItem(t) {
  if (t.category === ACCOMMODATION) return '99:99';
  return t.departure_time || '00:00';
}

function sortByDateAndTime(a, b, asc) {
  const dc = new Date(a.date) - new Date(b.date);
  if (dc !== 0) return asc ? dc : -dc;
  const ta = sortTripItem(a);
  const tb = sortTripItem(b);
  return asc ? ta.localeCompare(tb) : tb.localeCompare(ta);
}

export default function TripList({ trips, settings, onTripClick, onAddTrip, showFuture, onToggle, onDeleted, onGroupClick }) {
  const [activeMainTab, setActiveMainTab] = useState('trips');
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState(new Set());
  const [deleting, setDeleting] = useState(false);
  const [deleteProgress, setDeleteProgress] = useState(null);
  const [showBatchEdit, setShowBatchEdit] = useState(false);
  const [showFilter, setShowFilter] = useState(false);
  const [filters, setFilters] = useState(createDefaultFilters);

  const applyFilters = (list) => list.filter(t => {
    if (filters.hiddenCategories.has(t.category)) return false;
    if (filters.dateFrom && t.date < filters.dateFrom) return false;
    if (filters.dateTo && t.date > filters.dateTo) return false;
    return true;
  });

  const allFuture = trips.filter(t => isFutureTrip(t));
  const allPast = trips.filter(t => !isFutureTrip(t));
  const futureTrips = applyFilters(allFuture).sort((a, b) => sortByDateAndTime(a, b, true));
  const pastTrips = applyFilters(allPast).sort((a, b) => sortByDateAndTime(a, b, false));
  const displayTrips = showFuture ? futureTrips : pastTrips;
  const selectableDisplayTrips = displayTrips.filter(t => !t._shared);
  const selectedTrips = Array.from(selected)
    .map(id => trips.find(t => t.id === id))
    .filter(t => t && !t._shared);
  const hasActiveCategoryFilters = trips.some(t => filters.hiddenCategories.has(t.category));
  const hasActiveFilters = hasActiveCategoryFilters || filters.dateFrom || filters.dateTo;

  const toggleSelect = (id) => {
    const trip = trips.find(t => t.id === id);
    if (trip?._shared) return;
    setSelected(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (selected.size === selectableDisplayTrips.length) setSelected(new Set());
    else setSelected(new Set(selectableDisplayTrips.map(t => t.id)));
  };

  const handleDeleteSelected = async () => {
    if (!window.confirm(`確定將 ${selected.size} 筆行程移到垃圾桶？`)) return;
    setDeleting(true);
    const ids = Array.from(selected).filter(id => !trips.find(t => t.id === id)?._shared);
    setDeleteProgress({ current: 0, total: ids.length });
    for (let i = 0; i < ids.length; i++) {
      await db.entities.Trip.update(ids[i], makeTrashUpdate());
      setDeleteProgress({ current: i + 1, total: ids.length });
    }
    setSelected(new Set());
    setSelectMode(false);
    setDeleting(false);
    setDeleteProgress(null);
    onDeleted();
  };

  const handleBatchSaved = () => {
    setShowBatchEdit(false);
    setSelected(new Set());
    setSelectMode(false);
    onDeleted();
  };

  const cancelSelectMode = () => { setSelectMode(false); setSelected(new Set()); };

  return (
    <div className="flex flex-col h-full">
      <div className="p-4 border-b border-app-fg/10">
        <div className="flex items-center justify-between mb-3">
          <h1 className="text-xl font-bold text-app-fg">我的行程</h1>
          <div className="flex items-center gap-2">
            {selectMode ? (
              <>
                <button onClick={toggleSelectAll} className="text-xs text-app-fg/50 hover:text-app-fg/80 transition-colors">
                  {selectableDisplayTrips.length > 0 && selected.size === selectableDisplayTrips.length ? '取消全選' : '全選'}
                </button>
                {selectedTrips.length > 0 && (
                  <>
                    <button onClick={() => setShowBatchEdit(true)} disabled={deleting}
                      className="flex items-center gap-1 text-xs text-blue-400 hover:text-blue-300 bg-blue-500/10 px-2 py-1 rounded-lg disabled:opacity-50">
                      <Pencil className="w-3 h-3" />
                      編輯 {selectedTrips.length}
                    </button>
                    <button onClick={handleDeleteSelected} disabled={deleting}
                      className="flex items-center gap-1 text-xs text-red-400 hover:text-red-300 bg-red-500/10 px-2 py-1 rounded-lg">
                      <Trash2 className="w-3 h-3" />
                      {deleting ? '移動中...' : `移到垃圾桶 ${selected.size}`}
                    </button>
                  </>
                )}
                <button onClick={cancelSelectMode} className="text-xs text-app-fg/40 hover:text-app-fg/70 px-2 py-1">取消</button>
              </>
            ) : (
              <>
                <button
                  onClick={() => setShowFilter(v => !v)}
                  className={`transition-colors p-1 rounded ${showFilter || hasActiveFilters ? 'text-blue-400' : 'text-app-fg/40 hover:text-app-fg/70'}`}
                  title="篩選">
                  <SlidersHorizontal className="w-4 h-4" />
                </button>
                <button onClick={() => setSelectMode(true)} className="text-app-fg/40 hover:text-app-fg/70 transition-colors p-1">
                  <CheckSquare className="w-4 h-4" />
                </button>
                <button onClick={onAddTrip} className="bg-blue-600 hover:bg-blue-500 text-white rounded-full p-1.5 transition-colors">
                  <Plus className="w-4 h-4" />
                </button>
              </>
            )}
          </div>
        </div>

        {showFilter && (
          <TripListFilter trips={trips} filters={filters} onChange={setFilters} onClose={() => setShowFilter(false)} settings={settings} />
        )}

        {deleteProgress && (
          <div className="mb-3 rounded-lg border border-app-fg/10 bg-app-fg/5 px-3 py-2 space-y-2">
            <div className="flex items-center justify-between text-xs text-app-fg/50">
              <span>移到垃圾桶</span>
              <span>{deleteProgress.current}/{deleteProgress.total}</span>
            </div>
            <Progress value={deleteProgress.total ? Math.round((deleteProgress.current / deleteProgress.total) * 100) : 0} className="bg-app-fg/10 [&>div]:bg-red-500" />
          </div>
        )}

        {/* Main tab: 行程列表 vs 行程分組 */}
        <div className="flex bg-app-fg/10 rounded-lg p-0.5 mb-3">
          <button onClick={() => setActiveMainTab('trips')}
            className={`flex-1 text-xs font-medium py-2 rounded-md transition-colors ${activeMainTab === 'trips' ? 'bg-blue-600 text-white' : 'text-app-fg/60 hover:text-app-fg/80'}`}>
            行程列表
          </button>
          <button onClick={() => setActiveMainTab('groups')}
            className={`flex-1 text-xs font-medium py-2 rounded-md transition-colors ${activeMainTab === 'groups' ? 'bg-blue-600 text-white' : 'text-app-fg/60 hover:text-app-fg/80'}`}>
            行程分組
          </button>
        </div>

        {/* Future/Past sub-tabs — only in trips tab */}
        {activeMainTab === 'trips' && (
          <div className="flex bg-app-fg/10 rounded-lg p-0.5">
            <button onClick={() => onToggle(true)}
              className={`flex-1 text-xs font-medium py-2 rounded-md transition-colors ${showFuture ? 'bg-blue-600 text-white' : 'text-app-fg/60 hover:text-app-fg/80'}`}>
              未來行程 ({futureTrips.length}{futureTrips.length !== allFuture.length ? `/${allFuture.length}` : ''})
            </button>
            <button onClick={() => onToggle(false)}
              className={`flex-1 text-xs font-medium py-2 rounded-md transition-colors ${!showFuture ? 'bg-blue-600 text-white' : 'text-app-fg/60 hover:text-app-fg/80'}`}>
              過去行程 ({pastTrips.length}{pastTrips.length !== allPast.length ? `/${allPast.length}` : ''})
            </button>
          </div>
        )}
      </div>

      {/* Groups tab */}
      {activeMainTab === 'groups' && (
        <div className="flex-1 overflow-y-auto">
          <TripGroupList trips={trips} onGroupClick={onGroupClick} />
        </div>
      )}

      {/* Trips tab */}
      {activeMainTab === 'trips' && (
        <div className="flex-1 overflow-y-auto">
          {displayTrips.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-40 text-app-fg/30">
              <p className="text-sm text-app-fg/40">{showFuture ? '沒有未來行程' : '沒有過去行程'}</p>
              {!hasActiveFilters && <button onClick={onAddTrip} className="text-xs text-blue-500 mt-2 hover:text-blue-400">新增行程</button>}
              {hasActiveFilters && <button onClick={() => setFilters(createEmptyFilters())} className="text-xs text-blue-500 mt-2 hover:text-blue-400">清除篩選</button>}
            </div>
          ) : showFuture ? (
            (() => {
              const groups = [];
              let lastDate = null;
              displayTrips.forEach(trip => {
                if (trip.date !== lastDate) {
                  groups.push({ type: 'separator', date: trip.date, key: 'sep-' + trip.date });
                  lastDate = trip.date;
                }
                groups.push({ type: 'trip', trip, key: trip.id });
              });
              return groups.map(item => {
                if (item.type === 'separator') {
                  return (
                    <div key={item.key} className="px-4 py-1.5 bg-app-fg/5 border-b border-app-fg/5">
                      <span className="text-[11px] font-semibold text-app-fg/50 tracking-wider">{item.date}</span>
                    </div>
                  );
                }
                const { trip } = item;
                return (
                  <div key={trip.id} className="flex items-center">
                    {selectMode && !trip._shared && (
                      <button onClick={() => toggleSelect(trip.id)} className="pl-3 text-app-fg/40 hover:text-app-fg/70 flex-shrink-0">
                        {selected.has(trip.id) ? <CheckSquare className="w-4 h-4 text-blue-400" /> : <Square className="w-4 h-4" />}
                      </button>
                    )}
                    <div className="flex-1 min-w-0">
                      <TripCard trip={trip} settings={settings} onClick={selectMode ? () => toggleSelect(trip.id) : onTripClick} />
                    </div>
                  </div>
                );
              });
            })()
          ) : (
            displayTrips.map(trip => (
              <div key={trip.id} className="flex items-center">
                {selectMode && !trip._shared && (
                  <button onClick={() => toggleSelect(trip.id)} className="pl-3 text-app-fg/40 hover:text-app-fg/70 flex-shrink-0">
                    {selected.has(trip.id) ? <CheckSquare className="w-4 h-4 text-blue-400" /> : <Square className="w-4 h-4" />}
                  </button>
                )}
                <div className="flex-1 min-w-0">
                  <TripCard trip={trip} settings={settings} onClick={selectMode ? () => toggleSelect(trip.id) : onTripClick} />
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {showBatchEdit && (
        <BatchTripEditModal
          trips={selectedTrips}
          settings={settings}
          onClose={() => setShowBatchEdit(false)}
          onSaved={handleBatchSaved}
        />
      )}
    </div>
  );
}
