import db from '@/api/localDb';
import { memo, useMemo, useState } from 'react';
import {
  CheckSquare,
  Database,
  FileInput,
  MoreHorizontal,
  Pencil,
  Plus,
  SlidersHorizontal,
  Square,
  Trash2,
} from 'lucide-react';
import TripCard from './TripCard';
import TripListFilter from './TripListFilter';
import TripGroupList from './TripGroupList';
import BatchTripEditModal from './BatchTripEditModal';
import { getTransportFilterGroups, isFutureTrip, isTripVisibleByTransportFilters } from '../lib/tripHelpers';
import { makeTrashUpdate } from '../lib/trashTrips';
import { Progress } from '@/components/ui/progress';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import IconButton from './design/IconButton';
import SegmentedControl from './design/SegmentedControl';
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

const DEFAULT_HIDDEN_CATEGORIES = ['住宿', '觀光'];
const createDefaultFilters = () => ({
  hiddenCategories: new Set(DEFAULT_HIDDEN_CATEGORIES),
  dateFrom: '',
  dateTo: '',
});
const createEmptyFilters = () => ({ hiddenCategories: new Set(), dateFrom: '', dateTo: '' });
const ACCOMMODATION = '住宿';

function sortTripItem(trip) {
  if (trip.category === ACCOMMODATION) return '99:99';
  return trip.departure_time || '00:00';
}

function sortByDateAndTime(first, second, ascending) {
  const dateComparison = String(first.date || '').localeCompare(String(second.date || ''));
  if (dateComparison !== 0) return ascending ? dateComparison : -dateComparison;
  const firstTime = sortTripItem(first);
  const secondTime = sortTripItem(second);
  return ascending ? firstTime.localeCompare(secondTime) : secondTime.localeCompare(firstTime);
}

function buildTimelineRows(trips) {
  const rows = [];
  let lastDate = null;
  trips.forEach(trip => {
    if (trip.date !== lastDate) {
      rows.push({ type: 'date', date: trip.date, key: `date-${trip.date}` });
      lastDate = trip.date;
    }
    rows.push({ type: 'trip', trip, key: trip.id });
  });
  return rows;
}

function formatDateHeading(value) {
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('zh-HK', {
    month: 'long',
    day: 'numeric',
    weekday: 'short',
  }).format(date);
}

function TripList({
  trips,
  settings,
  onTripClick,
  onAddTrip,
  showFuture,
  onToggle,
  onDeleted,
  onGroupClick,
  trashedCount = 0,
  onOpenTrash,
  onOpenTextImport,
  onOpenDataPortal,
  focusedTripId = null,
  syncError = '',
  onRetry,
}) {
  const [activeMainTab, setActiveMainTab] = useState('trips');
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState(new Set());
  const [deleting, setDeleting] = useState(false);
  const [deleteProgress, setDeleteProgress] = useState(null);
  const [showBatchEdit, setShowBatchEdit] = useState(false);
  const [showFilter, setShowFilter] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [filters, setFilters] = useState(createDefaultFilters);
  const transportTypes = useMemo(() => getTransportFilterGroups(settings, trips), [settings, trips]);

  const applyFilters = list => list.filter(trip => {
    if (!isTripVisibleByTransportFilters(trip, filters.hiddenCategories, settings)) return false;
    if (filters.dateFrom && trip.date < filters.dateFrom) return false;
    if (filters.dateTo && trip.date > filters.dateTo) return false;
    return true;
  });

  const { allFuture, allPast, futureTrips, pastTrips } = useMemo(() => {
    const allFuture = [];
    const allPast = [];
    trips.forEach(trip => {
      (isFutureTrip(trip) ? allFuture : allPast).push(trip);
    });
    return {
      allFuture,
      allPast,
      futureTrips: applyFilters(allFuture).sort((a, b) => sortByDateAndTime(a, b, true)),
      pastTrips: applyFilters(allPast).sort((a, b) => sortByDateAndTime(a, b, false)),
    };
  }, [filters, settings, trips]);
  const displayTrips = showFuture ? futureTrips : pastTrips;
  const timelineRows = useMemo(() => buildTimelineRows(displayTrips), [displayTrips]);
  const selectableDisplayTrips = displayTrips.filter(trip => !trip._shared);
  const selectedTrips = useMemo(() => Array.from(selected)
    .map(id => trips.find(trip => trip.id === id))
    .filter(trip => trip && !trip._shared), [selected, trips]);
  const hasActiveCategoryFilters = useMemo(() => trips.some(trip => !isTripVisibleByTransportFilters(trip, filters.hiddenCategories, settings)), [filters.hiddenCategories, settings, trips]);
  const hasActiveFilters = Boolean(hasActiveCategoryFilters || filters.dateFrom || filters.dateTo);

  const toggleSelect = id => {
    const trip = trips.find(row => row.id === id);
    if (trip?._shared) return;
    setSelected(previous => {
      const next = new Set(previous);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (selected.size === selectableDisplayTrips.length) setSelected(new Set());
    else setSelected(new Set(selectableDisplayTrips.map(trip => trip.id)));
  };

  const handleDeleteSelected = async () => {
    setShowDeleteConfirm(false);
    setDeleting(true);
    const ids = Array.from(selected).filter(id => !trips.find(trip => trip.id === id)?._shared);
    setDeleteProgress({ current: 0, total: ids.length });
    for (let index = 0; index < ids.length; index += 1) {
      await db.entities.Trip.update(ids[index], makeTrashUpdate());
      setDeleteProgress({ current: index + 1, total: ids.length });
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

  const cancelSelectMode = () => {
    setSelectMode(false);
    setSelected(new Set());
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-app-panel">
      <header className="flex-shrink-0 border-b border-app-separator/30 px-4 pb-4 pt-3 md:pt-4">
        <div className="mb-4 flex min-h-11 items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="truncate text-[24px] font-bold tracking-[-0.025em] text-app-fg">我的行程</h1>
            <p className="text-[13px] text-app-secondary">{trips.length} 個行程項目</p>
          </div>

          {selectMode ? (
            <button type="button" onClick={cancelSelectMode} className="app-control px-3 text-sm font-semibold text-app-accent">完成</button>
          ) : (
            <div className="flex items-center gap-1">
              <IconButton
                label="篩選行程"
                active={showFilter || hasActiveFilters}
                onClick={() => setShowFilter(open => !open)}
              >
                <SlidersHorizontal className="h-[18px] w-[18px]" aria-hidden="true" />
              </IconButton>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <IconButton label="更多行程操作">
                    <MoreHorizontal className="h-5 w-5" aria-hidden="true" />
                  </IconButton>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="min-w-52 border-app-separator/40 bg-app-elevated p-1.5 text-app-fg">
                  <DropdownMenuItem onSelect={() => setSelectMode(true)} className="min-h-11 rounded-lg focus:bg-app-fg/[0.08] md:min-h-10">
                    <CheckSquare />批量選取
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={onOpenTextImport} className="min-h-11 rounded-lg focus:bg-app-fg/[0.08] md:min-h-10">
                    <FileInput />文字匯入
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={onOpenDataPortal} className="min-h-11 rounded-lg focus:bg-app-fg/[0.08] md:min-h-10">
                    <Database />CSV 匯出／匯入
                  </DropdownMenuItem>
                  <DropdownMenuSeparator className="bg-app-separator/30" />
                  <DropdownMenuItem onSelect={onOpenTrash} className="min-h-11 rounded-lg focus:bg-app-fg/[0.08] md:min-h-10">
                    <Trash2 />
                    <span className="flex-1">垃圾桶</span>
                    {trashedCount > 0 && <span className="rounded-full bg-app-danger/12 px-2 py-0.5 text-xs font-semibold text-app-danger">{trashedCount > 99 ? '99+' : trashedCount}</span>}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              <IconButton label="新增行程" variant="primary" onClick={onAddTrip}>
                <Plus className="h-5 w-5" aria-hidden="true" />
              </IconButton>
            </div>
          )}
        </div>

        {selectMode && (
          <div className="mb-3 rounded-2xl border border-app-accent/20 bg-app-accent/10 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={toggleSelectAll} className="min-h-11 rounded-lg px-2 text-sm font-medium text-app-accent md:min-h-10">
                {selectableDisplayTrips.length > 0 && selected.size === selectableDisplayTrips.length ? '取消全選' : '全選'}
              </button>
              <span className="flex-1 text-[13px] text-app-secondary">已選 {selectedTrips.length} 筆</span>
              <button
                type="button"
                onClick={() => setShowBatchEdit(true)}
                disabled={deleting || selectedTrips.length === 0}
                className="app-control min-w-0 gap-1.5 px-3 text-[13px] font-semibold text-app-accent disabled:opacity-40"
              >
                <Pencil className="h-4 w-4" aria-hidden="true" />編輯
              </button>
              <button
                type="button"
                onClick={() => setShowDeleteConfirm(true)}
                disabled={deleting || selectedTrips.length === 0}
                className="app-control min-w-0 gap-1.5 px-3 text-[13px] font-semibold text-app-danger disabled:opacity-40"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />{deleting ? '移動中…' : '移到垃圾桶'}
              </button>
            </div>
          </div>
        )}

        {syncError && (
          <div role="alert" className="mb-3 flex items-center gap-3 rounded-xl border border-app-danger/20 bg-app-danger/10 px-3 py-2.5 text-[12px] text-app-danger">
            <span className="min-w-0 flex-1">{syncError}</span>
            <button type="button" onClick={onRetry} className="min-h-11 flex-none rounded-lg px-2 font-semibold hover:bg-app-danger/10 md:min-h-9">重試</button>
          </div>
        )}

        {showFilter && (
          <TripListFilter trips={trips} filters={filters} onChange={setFilters} onClose={() => setShowFilter(false)} settings={settings} transportTypes={transportTypes} />
        )}

        {deleteProgress && (
          <div className="mb-3 space-y-2 rounded-xl border border-app-separator/30 bg-app-fg/[0.04] px-3 py-2.5" role="status">
            <div className="flex items-center justify-between text-[13px] text-app-secondary">
              <span>移到垃圾桶</span>
              <span>{deleteProgress.current}/{deleteProgress.total}</span>
            </div>
            <Progress value={deleteProgress.total ? Math.round((deleteProgress.current / deleteProgress.total) * 100) : 0} className="bg-app-fg/10 [&>div]:bg-app-danger" />
          </div>
        )}

        <SegmentedControl
          label="行程檢視方式"
          value={activeMainTab}
          onChange={setActiveMainTab}
          options={[
            { value: 'trips', label: '行程列表' },
            { value: 'groups', label: '行程分組' },
          ]}
          className="mb-3"
        />

        {activeMainTab === 'trips' && (
          <SegmentedControl
            label="行程時間"
            value={showFuture ? 'future' : 'past'}
            onChange={value => onToggle(value === 'future')}
            options={[
              { value: 'future', label: `未來 ${futureTrips.length}${futureTrips.length !== allFuture.length ? `/${allFuture.length}` : ''}` },
              { value: 'past', label: `過去 ${pastTrips.length}${pastTrips.length !== allPast.length ? `/${allPast.length}` : ''}` },
            ]}
          />
        )}
      </header>

      {activeMainTab === 'groups' && (
        <div className="app-scrollbar min-h-0 flex-1 overflow-y-auto">
          <TripGroupList trips={trips} onGroupClick={onGroupClick} />
        </div>
      )}

      {activeMainTab === 'trips' && (
        <div className="app-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {displayTrips.length === 0 ? (
            <div className="flex min-h-56 flex-col items-center justify-center px-6 text-center">
              <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-app-fg/[0.06] text-app-tertiary">
                <Plus className="h-5 w-5" aria-hidden="true" />
              </div>
              <p className="text-[15px] font-semibold text-app-fg">{showFuture ? '沒有未來行程' : '沒有過去行程'}</p>
              <p className="mt-1 max-w-60 text-[13px] text-app-secondary">{hasActiveFilters ? '目前的篩選條件沒有符合項目。' : '新增一段旅程後，它會顯示在這裡。'}</p>
              <button
                type="button"
                onClick={hasActiveFilters ? () => setFilters(createEmptyFilters()) : onAddTrip}
                className="mt-3 min-h-11 rounded-xl px-4 text-sm font-semibold text-app-accent hover:bg-app-accent/10"
              >
                {hasActiveFilters ? '清除篩選' : '新增行程'}
              </button>
            </div>
          ) : (
            timelineRows.map(row => {
              if (row.type === 'date') {
                return (
                  <div key={row.key} className="sticky top-0 z-10 border-b border-app-separator/25 bg-app-panel px-4 py-2">
                    <span className="text-[12px] font-semibold text-app-secondary">{formatDateHeading(row.date)}</span>
                    <span className="ml-2 text-[12px] tabular-nums text-app-tertiary">{row.date}</span>
                  </div>
                );
              }
              const trip = row.trip;
              const selectable = selectMode && !trip._shared;
              return (
                <div key={trip.id} className="trip-list-item flex items-stretch">
                  {selectable && (
                    <button
                      type="button"
                      onClick={() => toggleSelect(trip.id)}
                      className="flex min-w-11 items-center justify-center text-app-tertiary hover:text-app-fg"
                      aria-label={selected.has(trip.id) ? '取消選取行程' : '選取行程'}
                    >
                      {selected.has(trip.id) ? <CheckSquare className="h-5 w-5 text-app-accent" /> : <Square className="h-5 w-5" />}
                    </button>
                  )}
                  <div className="min-w-0 flex-1">
                    <TripCard
                      trip={trip}
                      settings={settings}
                      selected={selected.has(trip.id) || trip.id === focusedTripId}
                      onClick={selectable ? () => toggleSelect(trip.id) : onTripClick}
                    />
                  </div>
                </div>
              );
            })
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

      <AlertDialog open={showDeleteConfirm} onOpenChange={setShowDeleteConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>將 {selectedTrips.length} 筆行程移到垃圾桶？</AlertDialogTitle>
            <AlertDialogDescription>這些行程會從列表、地圖與統計隱藏，之後仍可在垃圾桶還原。</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction onClick={handleDeleteSelected} className="bg-app-danger text-white hover:bg-app-danger/90">移到垃圾桶</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** @type {import('react').ComponentType<any>} */
const MemoTripList = memo(TripList);
export default MemoTripList;
