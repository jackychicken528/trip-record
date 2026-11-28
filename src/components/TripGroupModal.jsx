import { t, categoryLabel, getLocale } from '@/lib/i18n.js';
import { useLanguage } from '@/lib/LanguageContext';
import db from '@/api/localDb';
import RailRealtimeInfo, { RailRealtimeEvent } from './RailRealtimeInfo';
import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  Download,
  Edit2,
  FileText,
  ListChecks,
  Luggage,
  Plus,
  Save,
  Share2,
  Trash2,
  UserRound,
  X,
} from 'lucide-react';
import { getCategoryColor, getCategoryIcon, isSpecialCategory, isAccommodationCategory, formatDuration, formatFare } from '../lib/tripHelpers';
import { exportGroupedTripPdf } from '../lib/groupTripPdfExport';
import { renameTripGroup } from '../lib/renameTripGroup';
import BookingViewer from './BookingViewer';
import CategoryIcon from './CategoryIcon';
import ResponsiveTaskSurface from './design/ResponsiveTaskSurface';
import SegmentedControl from './design/SegmentedControl';
import { Input } from './ui/input';
import { Button } from './ui/button';
import { Label } from './ui/label';

const TABS = [
  { value: 'itinerary', label: '行程' },
  { value: 'travellers', label: '旅客', icon: <UserRound className="h-4 w-4" aria-hidden="true" /> },
  { value: 'luggage', label: '行李', icon: <Luggage className="h-4 w-4" aria-hidden="true" /> },
  { value: 'todos', label: '待辦', icon: <ListChecks className="h-4 w-4" aria-hidden="true" /> },
];
const EMPTY_TRAVELLER = {
  name: '', name_en: '', gender: '', dob: '', nationality: '',
  passport: '', passport_expiry: '', phone: '', email: '', frequent_flyer: '', notes: '',
};
const TRAVELLER_FIELDS = [
  { key: 'name', label: '中文姓名', required: true, placeholder: '陳大文' },
  { key: 'name_en', label: '英文姓名（護照）', placeholder: 'CHAN TAI MAN' },
  { key: 'gender', label: '性別', type: 'gender' },
  { key: 'dob', label: '出生日期', type: 'date' },
  { key: 'nationality', label: '國籍', placeholder: '香港特別行政區' },
  { key: 'passport', label: '護照號碼', placeholder: 'K12345678' },
  { key: 'passport_expiry', label: '護照有效期', type: 'date' },
  { key: 'phone', label: '聯絡電話', type: 'tel', placeholder: '+852 9123 4567' },
  { key: 'email', label: '電郵地址', type: 'email', placeholder: 'name@email.com' },
  { key: 'frequent_flyer', label: '常旅客號碼', placeholder: 'CX-123456789' },
  { key: 'notes', label: '備註', placeholder: '飲食要求、特殊需要…', wide: true },
];

function getDurationDays(startDate, endDate) {
  return Math.round((new Date(`${endDate}T00:00:00`) - new Date(`${startDate}T00:00:00`)) / 86400000) + 1;
}

function formatDateHeading(value) {
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(getLocale(), { month: 'long', day: 'numeric', weekday: 'short' }).format(date);
}

function TravellerEditor({ idPrefix, value, onChange, onSave, onCancel, saving, saveLabel }) {
  useLanguage();
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        {TRAVELLER_FIELDS.map(field => {
          const id = `${idPrefix}-${field.key}`;
          return (
            <div key={field.key} className={field.wide ? 'sm:col-span-2' : undefined}>
              <Label htmlFor={id}>{t(field.label)}{field.required && <span className="ml-1 text-app-danger" aria-hidden="true">＊</span>}</Label>
              {field.type === 'gender' ? (
                <select id={id} value={value[field.key] || ''} onChange={event => onChange({ ...value, [field.key]: event.target.value })} className="mt-1.5 flex h-11 w-full rounded-xl border border-app-separator/45 bg-app-fg/[0.045] px-3 text-[15px] text-app-fg md:h-9 md:text-[14px]">
                  <option value="">{t("未設定")}</option><option value="男">{t("男")}</option><option value="女">{t("女")}</option><option value="其他">{t("其他")}</option>
                </select>
              ) : (
                <Input id={id} className="mt-1.5" type={field.type || 'text'} value={value[field.key] || ''} onChange={event => onChange({ ...value, [field.key]: event.target.value })} placeholder={t(field.placeholder)} required={field.required} />
              )}
            </div>
          );
        })}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Button type="button" variant="outline" onClick={onCancel}>{t("取消")}</Button>
        <Button type="button" onClick={onSave} disabled={saving || !value.name?.trim()}><Save aria-hidden="true" />{saveLabel}</Button>
      </div>
    </div>
  );
}

function TripCategory({ trip, settings }) {
  useLanguage();
  const color = getCategoryColor(trip, settings);
  const icon = getCategoryIcon(trip, settings);
  return (
    <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-app-secondary">
      <CategoryIcon icon={icon} className="h-4 w-4" style={{ color }} aria-hidden="true" />{categoryLabel(trip.category)}
    </span>
  );
}

export default function TripGroupModal({ groupName, trips, settings, onClose, onRenamed }) {
  useLanguage();
  const [tab, setTab] = useState('itinerary');
  const [group, setGroup] = useState(null);
  const [saving, setSaving] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [shareMsg, setShareMsg] = useState('');
  const [exportingPdf, setExportingPdf] = useState(false);
  const [exportMsg, setExportMsg] = useState('');
  const [travellers, setTravellers] = useState([]);
  const [luggage, setLuggage] = useState([]);
  const [todos, setTodos] = useState([]);
  const [expandedTraveller, setExpandedTraveller] = useState(null);
  const [editingTraveller, setEditingTraveller] = useState(null);
  const [editForm, setEditForm] = useState({});
  const [pdfUrl, setPdfUrl] = useState(null);
  const [showAddTraveller, setShowAddTraveller] = useState(false);
  const [showAddLuggage, setShowAddLuggage] = useState(false);
  const [showAddTodo, setShowAddTodo] = useState(false);
  const [newTraveller, setNewTraveller] = useState({ ...EMPTY_TRAVELLER });
  const [newLuggage, setNewLuggage] = useState({ item: '', qty: 1 });
  const [newTodo, setNewTodo] = useState('');
  const [error, setError] = useState('');
  const [renaming, setRenaming] = useState(false);
  const [nameDraft, setNameDraft] = useState(groupName);
  const [savingName, setSavingName] = useState(false);

  const groupTrips = useMemo(() => trips
    .filter(trip => trip.trip_name === groupName)
    .sort((first, second) => {
      const dateComparison = first.date.localeCompare(second.date);
      if (dateComparison !== 0) return dateComparison;
      const firstAccommodation = isAccommodationCategory(first, settings) ? 1 : 0;
      const secondAccommodation = isAccommodationCategory(second, settings) ? 1 : 0;
      if (firstAccommodation !== secondAccommodation) return firstAccommodation - secondAccommodation;
      return (first.departure_time || '99:99').localeCompare(second.departure_time || '99:99');
    }), [groupName, settings, trips]);
  const sharedTrip = groupTrips.find(trip => trip._shared);
  const isShared = Boolean(sharedTrip);
  const sharedGroup = sharedTrip?._sharedGroup || null;
  const displayGroupName = sharedTrip?._groupLabel || groupName;
  const dates = groupTrips.map(trip => trip.date).sort();
  const startDate = dates[0];
  const endDate = dates[dates.length - 1];
  const totalDays = startDate && endDate ? getDurationDays(startDate, endDate) : 0;
  const tripsByDate = useMemo(() => groupTrips.reduce((result, trip) => {
    if (!result[trip.date]) result[trip.date] = [];
    result[trip.date].push(trip);
    return result;
  }, {}), [groupTrips]);

  useEffect(() => {
    if (isShared) {
      setGroup(sharedGroup);
      setTravellers(sharedGroup?.travellers || []);
      setLuggage(sharedGroup?.luggage || []);
      setTodos(sharedGroup?.todos || []);
      return;
    }
    let cancelled = false;
    db.entities.TripGroup.filter({ name: groupName }, '-created_date', 1).then(data => {
      if (cancelled || data.length === 0) return;
      const savedGroup = data[0];
      setGroup(savedGroup);
      setTravellers(savedGroup.travellers || []);
      setLuggage(savedGroup.luggage || []);
      setTodos(savedGroup.todos || []);
    }).catch(loadError => {
      if (!cancelled) setError(loadError.message || t("讀取行程資料失敗。"));
    });
    return () => { cancelled = true; };
  }, [groupName, isShared, sharedGroup]);

  const save = async updates => {
    if (isShared) return;
    setSaving(true);
    setError('');
    try {
      const data = { name: groupName, ...updates };
      const savedGroup = group?.id
        ? await db.entities.TripGroup.update(group.id, data)
        : await db.entities.TripGroup.create(data);
      setGroup(savedGroup);
    } catch (saveError) {
      console.error('Failed to save trip group:', saveError);
      setError(saveError.message || t("儲存行程分組失敗。"));
    } finally {
      setSaving(false);
    }
  };

  const startRename = () => {
    setNameDraft(groupName);
    setError('');
    setRenaming(true);
  };
  const submitRename = async event => {
    event?.preventDefault();
    if (isShared || savingName) return;
    const nextName = nameDraft.trim();
    if (!nextName || nextName === groupName) { setRenaming(false); return; }
    setSavingName(true);
    setError('');
    try {
      const result = await renameTripGroup(db.entities, groupName, nextName);
      setRenaming(false);
      onRenamed?.(result);
    } catch (renameError) {
      console.error('Failed to rename trip group:', renameError);
      setError(renameError.message || t("重新命名行程失敗。"));
    } finally {
      setSavingName(false);
    }
  };

  const handleShare = async () => {
    setSharing(true);
    setShareMsg('');
    try {
      const share = await db.shares.createOrReuseGroupShare(groupName);
      const url = new URL(`/join?token=${share.token}`, window.location.origin).toString();
      if (navigator.clipboard) await navigator.clipboard.writeText(url);
      setShareMsg(navigator.clipboard ? t("分享連結已複製") : url);
    } catch (shareError) {
      setShareMsg(shareError.message || t("建立分享連結失敗"));
    } finally {
      setSharing(false);
    }
  };

  const handleExportPdf = async () => {
    setExportingPdf(true);
    setExportMsg('');
    try {
      await exportGroupedTripPdf({ displayGroupName, groupTrips, travellers, settings });
      setExportMsg(t("PDF 已開始下載"));
    } catch (pdfError) {
      console.error('Failed to export grouped trip PDF:', pdfError);
      setExportMsg(pdfError.message || t("匯出 PDF 失敗"));
    } finally {
      setExportingPdf(false);
    }
  };

  const addTraveller = async () => {
    if (!newTraveller.name.trim()) return;
    const next = [...travellers, { ...newTraveller }];
    setTravellers(next);
    setNewTraveller({ ...EMPTY_TRAVELLER });
    setShowAddTraveller(false);
    await save({ travellers: next, luggage, todos });
  };
  const updateTraveller = async index => {
    const next = travellers.map((traveller, travellerIndex) => travellerIndex === index ? { ...editForm } : traveller);
    setTravellers(next);
    setEditingTraveller(null);
    await save({ travellers: next, luggage, todos });
  };
  const removeTraveller = async index => {
    const next = travellers.filter((_, travellerIndex) => travellerIndex !== index);
    setTravellers(next);
    await save({ travellers: next, luggage, todos });
  };
  const addLuggage = async () => {
    if (!newLuggage.item.trim()) return;
    const next = [...luggage, { item: newLuggage.item.trim(), qty: newLuggage.qty || 1, packed: false }];
    setLuggage(next);
    setNewLuggage({ item: '', qty: 1 });
    setShowAddLuggage(false);
    await save({ travellers, luggage: next, todos });
  };
  const toggleLuggage = async index => {
    const next = luggage.map((item, itemIndex) => itemIndex === index ? { ...item, packed: !item.packed } : item);
    setLuggage(next);
    await save({ travellers, luggage: next, todos });
  };
  const removeLuggage = async index => {
    const next = luggage.filter((_, itemIndex) => itemIndex !== index);
    setLuggage(next);
    await save({ travellers, luggage: next, todos });
  };
  const addTodo = async () => {
    if (!newTodo.trim()) return;
    const next = [...todos, { task: newTodo.trim(), done: false }];
    setTodos(next);
    setNewTodo('');
    setShowAddTodo(false);
    await save({ travellers, luggage, todos: next });
  };
  const toggleTodo = async index => {
    const next = todos.map((item, itemIndex) => itemIndex === index ? { ...item, done: !item.done } : item);
    setTodos(next);
    await save({ travellers, luggage, todos: next });
  };
  const removeTodo = async index => {
    const next = todos.filter((_, itemIndex) => itemIndex !== index);
    setTodos(next);
    await save({ travellers, luggage, todos: next });
  };

  if (pdfUrl) return <BookingViewer url={pdfUrl} onClose={() => setPdfUrl(null)} />;

  return (
    <ResponsiveTaskSurface
      title={displayGroupName}
      description={startDate ? `${startDate} → ${endDate} · ${totalDays} 天 · ${groupTrips.length} 個項目${isShared ? t(" · 共享唯讀") : ''}` : t("尚未加入行程項目")}
      onClose={onClose}
      size="wide"
      busy={saving || sharing || exportingPdf || savingName}
      bodyScrollable={false}
      bodyClassName="p-4 sm:p-5"
      footer={<Button variant="outline" onClick={onClose} className="w-full">{t("關閉")}</Button>}
    >
      <div className="flex h-full min-h-0 min-w-0 flex-col gap-4">
        {renaming && !isShared && (
          <form onSubmit={submitRename} className="flex flex-none flex-wrap items-end gap-2">
            <div className="min-w-[200px] flex-1 space-y-1.5">
              <Label htmlFor="trip-group-name">{t("行程名稱")}</Label>
              <Input
                id="trip-group-name"
                autoFocus
                value={nameDraft}
                onChange={event => setNameDraft(event.target.value)}
                onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); setRenaming(false); } }}
                disabled={savingName}
              />
            </div>
            <Button type="submit" disabled={savingName || !nameDraft.trim()}><Check aria-hidden="true" />{savingName ? t("儲存中…") : t("儲存")}</Button>
            <Button type="button" variant="outline" onClick={() => setRenaming(false)} disabled={savingName}><X aria-hidden="true" />{t("取消")}</Button>
            <p className="w-full text-[12px] text-app-secondary">{t("會同時更新此行程內所有項目的行程名稱。")}</p>
          </form>
        )}
        <div className="flex flex-none flex-wrap items-center gap-2">
          {!isShared && !renaming && <Button type="button" variant="outline" onClick={startRename}><Edit2 aria-hidden="true" />{t("重新命名")}</Button>}
          <Button type="button" variant="outline" onClick={handleExportPdf} disabled={exportingPdf}><Download aria-hidden="true" />{exportingPdf ? t("匯出中…") : t("匯出 PDF")}</Button>
          {isShared
            ? <span className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-app-fg/[0.055] px-3 text-[13px] text-app-secondary"><Share2 className="h-4 w-4" aria-hidden="true" />{t("共享行程")}</span>
            : <Button type="button" variant="outline" onClick={handleShare} disabled={sharing}><Share2 aria-hidden="true" />{sharing ? t("建立中…") : t("複製分享連結")}</Button>}
          {(shareMsg || exportMsg) && <p role="status" className="min-w-[180px] flex-1 text-[12px] text-app-secondary">{shareMsg || exportMsg}</p>}
        </div>
        {error && <p role="alert" className="flex-none rounded-xl bg-app-danger/10 px-3 py-2.5 text-[13px] text-app-danger">{t(error)}</p>}

        <div className="flex-none">
          <SegmentedControl value={tab} onChange={setTab} options={TABS} label={t("行程分組內容")} />
        </div>

        {tab === 'itinerary' && (
          <section role="tabpanel" aria-label={t("行程")} className="min-h-0 min-w-0 flex-1">
            {groupTrips.length === 0 ? <p className="py-12 text-center text-[14px] text-app-secondary">{t("此分組尚無行程記錄")}</p> : (
              <>
                <div className="app-scrollbar h-full space-y-4 overflow-y-auto overscroll-contain md:hidden">
                  {Object.entries(tripsByDate).map(([date, dateTrips]) => (
                    <section key={date} className="overflow-hidden rounded-2xl border border-app-separator/25 bg-app-fg/[0.025]">
                      <h3 className="border-b border-app-separator/25 bg-app-accent/8 px-4 py-2.5 text-[13px] font-semibold text-app-fg">{formatDateHeading(date)} <span className="ml-1 font-normal tabular-nums text-app-secondary">{date}</span></h3>
                      <div className="divide-y divide-app-separator/25">
                        {dateTrips.map(trip => {
                          const special = isSpecialCategory(trip, settings);
                          const hasLiveTimes = trip._railRealtime?.status === 'matched';
                          const title = special ? trip.service_name : `${trip.departure_station} → ${trip.arrival_station}`;
                          const timing = hasLiveTimes ? formatDuration(trip.duration_minutes)
                            : [trip.departure_time, trip.arrival_time ? `→ ${trip.arrival_time}${trip.arrival_day_offset ? t(" +{0} 日", { 0: trip.arrival_day_offset }) : ''}` : null, formatDuration(trip.duration_minutes)].filter(Boolean).join(' ');
                          return (
                            <article key={trip.id} className="p-4">
                              <div className="flex items-center gap-2"><TripCategory trip={trip} settings={settings} /><span className="ml-auto text-[12px] text-app-secondary">{formatFare(trip)}</span></div>
                              <h4 className="mt-2 text-[15px] font-semibold leading-snug text-app-fg">{title}</h4>
                              <p className="mt-1 text-[12px] leading-relaxed text-app-secondary">{[trip.service_name !== title ? trip.service_name : null, timing, trip.seat_class, trip.distance_km ? `${trip.distance_km} km` : null].filter(Boolean).join(' · ')}</p>
                              <RailRealtimeInfo info={trip._railRealtime} date={trip.date} departureTime={trip.departure_time} arrivalTime={trip.arrival_time} arrivalDayOffset={trip.arrival_day_offset} compact />
                              <div className="mt-2 flex items-center gap-3">
                                {trip.booking_pdf_url && <button type="button" onClick={() => setPdfUrl(trip.booking_pdf_url)} className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-[12px] font-semibold text-app-accent hover:bg-app-accent/10"><FileText className="h-4 w-4" aria-hidden="true" />{t("確認書")}</button>}
                                {trip.notes && <p className="min-w-0 flex-1 text-[12px] text-app-secondary">{trip.notes}</p>}
                              </div>
                            </article>
                          );
                        })}
                      </div>
                    </section>
                  ))}
                </div>

                <div
                  className="app-scrollbar hidden h-full w-full max-w-full overflow-auto overscroll-contain rounded-2xl border border-app-separator/25 md:block"
                  tabIndex={0}
                  aria-label={t("行程表格，可上下及左右捲動")}
                >
                  <table className="w-full min-w-[1800px] border-collapse text-[12px]">
                    <thead className="sticky top-0 z-10 bg-app-elevated text-app-secondary shadow-[0_1px_0_rgb(var(--app-separator)/0.3)]">
                      <tr>{['日期', '類型', '航班／班次', '起點', '出發', '終點', '到達', '時間', '路線', '座席／房型', '里程', '費用', '確認書', '備註'].map(label => <th key={t(label)} className="whitespace-nowrap px-3 py-2.5 text-left font-semibold">{t(label)}</th>)}</tr>
                    </thead>
                    <tbody className="divide-y divide-app-separator/25">
                      {groupTrips.map(trip => {
                        const special = isSpecialCategory(trip, settings);
                        return (
                          <tr key={trip.id} className="hover:bg-app-fg/[0.035]">
                            <td className="whitespace-nowrap px-3 py-3 tabular-nums text-app-secondary">{trip.date}</td>
                            <td className="whitespace-nowrap px-3 py-3"><TripCategory trip={trip} settings={settings} /></td>
                            <td className="whitespace-nowrap px-3 py-3 font-medium text-app-fg">{trip.service_name}</td>
                            <td className="whitespace-nowrap px-3 py-3 text-app-fg">{special ? '—' : trip.departure_station}</td>
                            <td className="px-3 py-3 tabular-nums text-app-secondary">
                              {trip._railRealtime?.status === 'matched'
                                ? <RailRealtimeEvent event={trip._railRealtime.departure} activity="departure" date={trip.date} plannedTime={trip.departure_time} />
                                : <span className="block whitespace-nowrap">{trip.departure_time || '—'}</span>}
                              {trip._railRealtime && trip._railRealtime.status !== 'matched' && <RailRealtimeInfo info={trip._railRealtime} date={trip.date} compact />}
                              {trip._railRealtime?.stale && <span className="block text-app-danger">{t("即時資料可能已過時")}</span>}
                            </td>
                            <td className="whitespace-nowrap px-3 py-3 text-app-fg">{special ? '—' : trip.arrival_station}</td>
                            <td className="px-3 py-3 tabular-nums text-app-secondary">
                              {trip._railRealtime?.status === 'matched'
                                ? <RailRealtimeEvent event={trip._railRealtime.arrival} activity="arrival" date={trip.date} plannedTime={trip.arrival_time} dayOffset={trip.arrival_day_offset} />
                                : <span className="block whitespace-nowrap">{trip.arrival_time || '—'}{trip.arrival_day_offset ? ` +${trip.arrival_day_offset}` : ''}</span>}
                            </td>
                            <td className="whitespace-nowrap px-3 py-3 tabular-nums text-app-secondary">{formatDuration(trip.duration_minutes) || '—'}</td>
                            <td className="min-w-72 whitespace-normal px-3 py-3 leading-relaxed text-app-secondary">{trip.route || '—'}</td>
                            <td className="whitespace-nowrap px-3 py-3 text-app-fg">{trip.seat_class || '—'}</td>
                            <td className="whitespace-nowrap px-3 py-3 text-app-secondary">{trip.distance_km ? `${trip.distance_km} km` : '—'}</td>
                            <td className="whitespace-nowrap px-3 py-3 font-medium text-app-fg">{formatFare(trip) || '—'}</td>
                            <td className="whitespace-nowrap px-3 py-3">{trip.booking_pdf_url ? <button type="button" onClick={() => setPdfUrl(trip.booking_pdf_url)} className="inline-flex min-h-8 items-center gap-1 text-app-accent"><FileText className="h-4 w-4" aria-hidden="true" />PDF</button> : '—'}</td>
                            <td className="min-w-64 max-w-[420px] whitespace-normal break-words px-3 py-3 leading-relaxed text-app-secondary">{trip.notes || ''}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>
        )}

        {tab === 'travellers' && (
          <section role="tabpanel" aria-label={t("旅客")} className="app-scrollbar min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain">
            {travellers.length === 0 && !showAddTraveller && <p className="py-10 text-center text-[14px] text-app-secondary">{t("尚未新增旅客")}</p>}
            {travellers.map((traveller, index) => {
              const expanded = expandedTraveller === index;
              return (
                <article key={`${traveller.name}-${index}`} className="overflow-hidden rounded-2xl border border-app-separator/25 bg-app-fg/[0.025]">
                  <div className="flex items-center gap-2 px-3 py-2">
                    <button type="button" onClick={() => setExpandedTraveller(expanded ? null : index)} aria-expanded={expanded} className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-xl px-1 text-left">
                      <span className="flex h-9 w-9 flex-none items-center justify-center rounded-full bg-app-accent/12 text-[13px] font-bold text-app-accent">{traveller.name?.[0]?.toUpperCase() || '?'}</span>
                      <span className="min-w-0 flex-1"><span className="block truncate text-[14px] font-semibold text-app-fg">{traveller.name}</span>{traveller.name_en && <span className="block truncate text-[12px] text-app-secondary">{traveller.name_en}</span>}</span>
                      <ChevronDown className={`h-4 w-4 flex-none text-app-tertiary transition-transform ${expanded ? 'rotate-180' : ''}`} aria-hidden="true" />
                    </button>
                    {!isShared && <Button type="button" variant="ghost" size="icon" className="text-app-danger" onClick={() => removeTraveller(index)} aria-label={t("刪除旅客{0}", { 0: traveller.name })} title={t("刪除旅客{0}", { 0: traveller.name })}><Trash2 aria-hidden="true" /></Button>}
                  </div>
                  {expanded && (
                    <div className="border-t border-app-separator/25 p-4">
                      {editingTraveller === index ? (
                        <TravellerEditor idPrefix={`edit-traveller-${index}`} value={editForm} onChange={setEditForm} onSave={() => updateTraveller(index)} onCancel={() => setEditingTraveller(null)} saving={saving} saveLabel={t("儲存旅客")} />
                      ) : (
                        <>
                          <dl className="grid gap-3 sm:grid-cols-3">
                            {TRAVELLER_FIELDS.filter(field => field.key !== 'name').map(field => <div key={field.key} className={field.wide ? 'sm:col-span-3' : undefined}><dt className="text-[12px] text-app-secondary">{t(field.label)}</dt><dd className="mt-0.5 break-words text-[13px] font-medium text-app-fg">{(field.type === 'gender' ? t(traveller[field.key]) : traveller[field.key]) || '—'}</dd></div>)}
                          </dl>
                          {!isShared && <Button type="button" variant="outline" size="sm" className="mt-4" onClick={() => { setEditingTraveller(index); setEditForm({ ...traveller }); }}><Edit2 aria-hidden="true" />{t("編輯資料")}</Button>}
                        </>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
            {!isShared && (showAddTraveller ? (
              <div className="rounded-2xl border border-app-separator/30 bg-app-fg/[0.025] p-4">
                <h3 className="mb-4 text-[15px] font-semibold text-app-fg">{t("新增旅客")}</h3>
                <TravellerEditor idPrefix="new-traveller" value={newTraveller} onChange={setNewTraveller} onSave={addTraveller} onCancel={() => setShowAddTraveller(false)} saving={saving} saveLabel={t("新增旅客")} />
              </div>
            ) : <Button type="button" variant="outline" onClick={() => setShowAddTraveller(true)} className="w-full border-dashed"><Plus aria-hidden="true" />{t("新增旅客")}</Button>)}
          </section>
        )}

        {tab === 'luggage' && (
          <section role="tabpanel" aria-label={t("行李")} className="app-scrollbar min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain">
            {luggage.length === 0 && !showAddLuggage && <p className="py-10 text-center text-[14px] text-app-secondary">{t("尚未新增行李物品")}</p>}
            {luggage.map((item, index) => (
              <div key={`${item.item}-${index}`} className="flex min-h-14 items-center gap-2 rounded-2xl border border-app-separator/25 bg-app-fg/[0.025] px-3 py-2">
                <button type="button" onClick={() => !isShared && toggleLuggage(index)} disabled={isShared} aria-pressed={item.packed} aria-label={item.packed ? t("標示{0}為未收拾", { 0: item.item }) : t("標示{0}為已收拾", { 0: item.item })} className={`app-control flex-none ${item.packed ? 'bg-app-success text-white' : 'border border-app-separator/40 text-app-secondary'}`}>{item.packed && <Check className="h-4 w-4" aria-hidden="true" />}</button>
                <span className={`min-w-0 flex-1 text-[14px] ${item.packed ? 'text-app-secondary line-through' : 'text-app-fg'}`}>{item.item}</span>
                {item.qty > 1 && <span className="rounded-lg bg-app-fg/[0.06] px-2 py-1 text-[12px] text-app-secondary">×{item.qty}</span>}
                {!isShared && <Button type="button" variant="ghost" size="icon" className="text-app-danger" onClick={() => removeLuggage(index)} aria-label={t("刪除{0}", { 0: item.item })} title={t("刪除{0}", { 0: item.item })}><Trash2 aria-hidden="true" /></Button>}
              </div>
            ))}
            {!isShared && (showAddLuggage ? (
              <div className="rounded-2xl border border-app-separator/30 p-4">
                <h3 className="mb-3 text-[15px] font-semibold text-app-fg">{t("新增物品")}</h3>
                <div className="grid grid-cols-[minmax(0,1fr)_80px] gap-2"><Input value={newLuggage.item} onChange={event => setNewLuggage(previous => ({ ...previous, item: event.target.value }))} placeholder={t("物品名稱")} aria-label={t("物品名稱")} onKeyDown={event => event.key === 'Enter' && addLuggage()} /><Input type="number" min={1} value={newLuggage.qty} onChange={event => setNewLuggage(previous => ({ ...previous, qty: parseInt(event.target.value) || 1 }))} aria-label={t("數量")} /></div>
                <div className="mt-3 grid grid-cols-2 gap-3"><Button variant="outline" onClick={() => setShowAddLuggage(false)}>{t("取消")}</Button><Button onClick={addLuggage} disabled={saving || !newLuggage.item.trim()}><Plus aria-hidden="true" />{t("新增")}</Button></div>
              </div>
            ) : <Button type="button" variant="outline" onClick={() => setShowAddLuggage(true)} className="w-full border-dashed"><Plus aria-hidden="true" />{t("新增物品")}</Button>)}
          </section>
        )}

        {tab === 'todos' && (
          <section role="tabpanel" aria-label={t("待辦")} className="app-scrollbar min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain">
            {todos.length === 0 && !showAddTodo && <p className="py-10 text-center text-[14px] text-app-secondary">{t("尚未新增待辦事項")}</p>}
            {todos.map((item, index) => (
              <div key={`${item.task}-${index}`} className="flex min-h-14 items-center gap-2 rounded-2xl border border-app-separator/25 bg-app-fg/[0.025] px-3 py-2">
                <button type="button" onClick={() => !isShared && toggleTodo(index)} disabled={isShared} aria-pressed={item.done} aria-label={item.done ? t("標示{0}為未完成", { 0: item.task }) : t("完成{0}", { 0: item.task })} className={`app-control flex-none ${item.done ? 'bg-app-accent-fill text-white' : 'border border-app-separator/40 text-app-secondary'}`}>{item.done && <Check className="h-4 w-4" aria-hidden="true" />}</button>
                <span className={`min-w-0 flex-1 text-[14px] ${item.done ? 'text-app-secondary line-through' : 'text-app-fg'}`}>{item.task}</span>
                {!isShared && <Button type="button" variant="ghost" size="icon" className="text-app-danger" onClick={() => removeTodo(index)} aria-label={t("刪除{0}", { 0: item.task })} title={t("刪除{0}", { 0: item.task })}><Trash2 aria-hidden="true" /></Button>}
              </div>
            ))}
            {!isShared && (showAddTodo ? (
              <div className="rounded-2xl border border-app-separator/30 p-4">
                <h3 className="mb-3 text-[15px] font-semibold text-app-fg">{t("新增待辦")}</h3>
                <Input value={newTodo} onChange={event => setNewTodo(event.target.value)} placeholder={t("待辦事項")} aria-label={t("待辦事項")} onKeyDown={event => event.key === 'Enter' && addTodo()} />
                <div className="mt-3 grid grid-cols-2 gap-3"><Button variant="outline" onClick={() => setShowAddTodo(false)}>{t("取消")}</Button><Button onClick={addTodo} disabled={saving || !newTodo.trim()}><Plus aria-hidden="true" />{t("新增")}</Button></div>
              </div>
            ) : <Button type="button" variant="outline" onClick={() => setShowAddTodo(true)} className="w-full border-dashed"><Plus aria-hidden="true" />{t("新增待辦")}</Button>)}
          </section>
        )}
      </div>
    </ResponsiveTaskSurface>
  );
}
