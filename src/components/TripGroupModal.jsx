import db from '@/api/localDb';
import { useState, useEffect } from 'react';
import { FileText, X, Plus, Trash2, Check, Edit2, Save, Share2, Download } from 'lucide-react';
const CheckIcon = Check;

import { getCategoryColor, getCategoryIcon, formatDuration, formatFare } from '../lib/tripHelpers';
import { exportGroupedTripPdf } from '../lib/groupTripPdfExport';
import CategoryIcon from './CategoryIcon';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import PdfPreview from './PdfPreview';

const TABS = [
  { key: 'itinerary', label: '行程' },
  { key: 'travellers', label: '旅客' },
  { key: 'luggage', label: '行李' },
  { key: 'todos', label: '待辦' },
];

const DAY_NAMES = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const SPECIAL = ['住宿', '觀光'];

function getDayName(dateStr) {
  return DAY_NAMES[new Date(dateStr).getDay()];
}

function getDurationDays(startDate, endDate) {
  return Math.round((new Date(endDate) - new Date(startDate)) / (1000 * 60 * 60 * 24)) + 1;
}

const EMPTY_TRAVELLER = {
  name: '', name_en: '', gender: '', dob: '', nationality: '',
  passport: '', passport_expiry: '', phone: '', email: '', frequent_flyer: '', notes: ''
};

export default function TripGroupModal({ groupName, trips, settings, onClose }) {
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
  const [editingTraveller, setEditingTraveller] = useState(null); // index being edited
  const [editForm, setEditForm] = useState({});

  const [pdfUrl, setPdfUrl] = useState(null);

  // Add form visibility toggles
  const [showAddTraveller, setShowAddTraveller] = useState(false);
  const [showAddLuggage, setShowAddLuggage] = useState(false);
  const [showAddTodo, setShowAddTodo] = useState(false);

  const [newTraveller, setNewTraveller] = useState({ ...EMPTY_TRAVELLER });
  const [newLuggage, setNewLuggage] = useState({ item: '', qty: 1 });
  const [newTodo, setNewTodo] = useState('');

  const isLight = document.documentElement.classList.contains('theme-light');

  const groupTrips = trips
    .filter(t => t.trip_name === groupName)
    .sort((a, b) => {
      const dc = a.date.localeCompare(b.date);
      if (dc !== 0) return dc;
      // accommodation always last within a date
      const aIsAccom = a.category === '住宿' ? 1 : 0;
      const bIsAccom = b.category === '住宿' ? 1 : 0;
      if (aIsAccom !== bIsAccom) return aIsAccom - bIsAccom;
      return (a.departure_time || '99:99').localeCompare(b.departure_time || '99:99');
    });
  const sharedTrip = groupTrips.find(t => t._shared);
  const isShared = Boolean(sharedTrip);
  const sharedGroup = sharedTrip?._sharedGroup || null;
  const displayGroupName = sharedTrip?._groupLabel || groupName;

  const dates = groupTrips.map(t => t.date).sort();
  const startDate = dates[0];
  const endDate = dates[dates.length - 1];
  const totalDays = startDate && endDate ? getDurationDays(startDate, endDate) : 0;

  useEffect(() => {
    if (isShared) {
      setGroup(sharedGroup);
      setTravellers(sharedGroup?.travellers || []);
      setLuggage(sharedGroup?.luggage || []);
      setTodos(sharedGroup?.todos || []);
      return;
    }

    db.entities.TripGroup.filter({ name: groupName }, '-created_date', 1).then(data => {
      if (data.length > 0) {
        const g = data[0];
        setGroup(g);
        setTravellers(g.travellers || []);
        setLuggage(g.luggage || []);
        setTodos(g.todos || []);
      }
    });
  }, [groupName, isShared, sharedGroup]);

  const save = async (updates) => {
    if (isShared) return;
    setSaving(true);
    const data = { name: groupName, ...updates };
    if (group?.id) {
      const updated = await db.entities.TripGroup.update(group.id, data);
      setGroup(updated);
    } else {
      const created = await db.entities.TripGroup.create(data);
      setGroup(created);
    }
    setSaving(false);
  };

  const handleShare = async () => {
    setSharing(true);
    setShareMsg('');
    try {
      const share = await db.shares.createOrReuseGroupShare(groupName);
      const url = new URL(`/join?token=${share.token}`, window.location.origin).toString();
      await navigator.clipboard?.writeText(url);
      setShareMsg(navigator.clipboard ? '分享連結已複製' : url);
    } catch (error) {
      setShareMsg(error.message || '建立分享連結失敗');
    } finally {
      setSharing(false);
    }
  };

  const handleExportPdf = async () => {
    setExportingPdf(true);
    setExportMsg('');
    try {
      await exportGroupedTripPdf({
        displayGroupName,
        groupTrips,
        travellers,
        settings,
      });
      setExportMsg('PDF 已開始下載');
    } catch (error) {
      console.error('Failed to export grouped trip PDF:', error);
      setExportMsg(error.message || '匯出 PDF 失敗');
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

  const updateTraveller = async (i) => {
    const next = travellers.map((t, idx) => idx === i ? { ...editForm } : t);
    setTravellers(next);
    setEditingTraveller(null);
    await save({ travellers: next, luggage, todos });
  };

  const removeTraveller = async (i) => {
    const next = travellers.filter((_, idx) => idx !== i);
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

  const toggleLuggage = async (i) => {
    const next = luggage.map((l, idx) => idx === i ? { ...l, packed: !l.packed } : l);
    setLuggage(next);
    await save({ travellers, luggage: next, todos });
  };

  const removeLuggage = async (i) => {
    const next = luggage.filter((_, idx) => idx !== i);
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

  const toggleTodo = async (i) => {
    const next = todos.map((t, idx) => idx === i ? { ...t, done: !t.done } : t);
    setTodos(next);
    await save({ travellers, luggage, todos: next });
  };

  const removeTodo = async (i) => {
    const next = todos.filter((_, idx) => idx !== i);
    setTodos(next);
    await save({ travellers, luggage, todos: next });
  };

  // Theme-aware styles
  const bg = isLight ? 'bg-white' : 'bg-slate-900';
  const border = isLight ? 'border-black/10' : 'border-white/10';
  const textPrimary = isLight ? 'text-slate-900' : 'text-white';
  const textSecondary = isLight ? 'text-slate-500' : 'text-white/50';
  const rowHover = isLight ? 'hover:bg-slate-50' : 'hover:bg-white/5';
  const cellBg = isLight ? 'bg-slate-50' : 'bg-white/5';
  const dateSepBg = isLight ? 'bg-blue-50' : 'bg-blue-900/30';
  const dateSepBorder = isLight ? 'border-blue-300' : 'border-blue-500/60';
  const dateSepText = isLight ? 'text-blue-700' : 'text-blue-300';
  const inputCls = isLight
    ? 'bg-black/5 border-black/10 text-slate-900 placeholder:text-slate-400 h-8 text-xs'
    : 'bg-white/5 border-white/10 text-white placeholder:text-white/20 h-8 text-xs';
  const labelCls = isLight ? 'text-slate-500 text-[10px]' : 'text-white/40 text-[10px]';

  // Group trips by date for separator rows
  const itineraryRows = [];
  let lastDate = null;
  groupTrips.forEach(trip => {
    if (trip.date !== lastDate) {
      itineraryRows.push({ type: 'sep', date: trip.date });
      lastDate = trip.date;
    }
    itineraryRows.push({ type: 'trip', trip });
  });

  return (
    <>
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center"
      style={{ background: 'rgba(0,0,0,0.6)' }}
      onClick={e => e.target === e.currentTarget && onClose()}>
      <div className={`w-full ${bg} border ${border} rounded-t-2xl sm:rounded-2xl flex flex-col`}
        style={{ maxHeight: '92vh', maxWidth: 'min(100vw, 1400px)', margin: '0 auto' }}>

        {/* Header */}
        <div className={`flex items-start justify-between px-5 pt-4 pb-3 border-b ${border} flex-shrink-0`}>
          <div>
            <h2 className={`text-base font-bold ${textPrimary}`}>{displayGroupName}</h2>
            {startDate && (
              <div className={`flex items-center gap-3 mt-1 text-xs ${textSecondary}`}>
                <span>{startDate} → {endDate}</span>
                <span>·</span>
                <span>{totalDays} 天</span>
                <span>·</span>
                <span>{groupTrips.length} 個行程項目</span>
                {isShared && (
                  <>
                    <span>·</span>
                    <span>共享唯讀</span>
                  </>
                )}
              </div>
            )}
            {shareMsg && <p className="text-xs text-blue-400 mt-1">{shareMsg}</p>}
            {exportMsg && <p className="text-xs text-blue-400 mt-1">{exportMsg}</p>}
          </div>
          <div className="flex items-center gap-2 mt-0.5">
            <button onClick={handleExportPdf} disabled={exportingPdf} title="匯出完整行程及旅客名單 PDF"
              className={`inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg border ${border} ${textSecondary} hover:text-emerald-400 hover:border-emerald-500/50 transition-colors disabled:opacity-50`}>
              <Download className="w-3 h-3" /> {exportingPdf ? '匯出中...' : '匯出 PDF'}
            </button>
            {isShared ? (
              <span className={`inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg border ${border} ${textSecondary}`}>
                共享行程
              </span>
            ) : (
              <button onClick={handleShare} disabled={sharing} title="建立可同步的唯讀分享連結"
                className={`inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg border ${border} ${textSecondary} hover:text-blue-400 hover:border-blue-500/50 transition-colors disabled:opacity-50`}>
                <Share2 className="w-3 h-3" /> {sharing ? '建立中...' : '分享'}
              </button>
            )}
            <button onClick={onClose} className={`${textSecondary} p-1`}><X className="w-5 h-5" /></button>
          </div>
        </div>

        {/* Tabs */}
        <div className={`flex px-5 border-b ${border} flex-shrink-0`}>
          {TABS.map(t => (
            <button key={t.key} onClick={() => setTab(t.key)}
              className={`px-4 py-2.5 text-sm font-medium transition-colors border-b-2 -mb-px ${
                tab === t.key
                  ? `border-blue-500 ${isLight ? 'text-blue-600' : 'text-white'}`
                  : `border-transparent ${textSecondary}`
              }`}>
              {t.label}
            </button>
          ))}
        </div>

        {/* Content */}
        <div className="flex-1 overflow-auto">

          {/* ── Itinerary Table ── */}
          {tab === 'itinerary' && (
            groupTrips.length === 0
              ? <p className={`text-sm ${textSecondary} text-center py-12`}>此行程尚無記錄</p>
              : (
                <div className="overflow-x-auto">
                  <table className="text-xs border-collapse" style={{ minWidth: 1100, width: '100%' }}>
                    <thead>
                      <tr className={`${cellBg} border-b ${border}`}>
                        {['項目', '航班/班次', '起始站', '發時', '', '終點站', '到時', '乘坐時間', '經由路線', '坐席/房型', '里程', '費用', '訂位確認', '備注'].map((h, i) => (
                          <th key={i} className={`px-2.5 py-2 text-left font-semibold ${textSecondary} whitespace-nowrap`}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {itineraryRows.map((row, idx) => {
                        if (row.type === 'sep') {
                          return (
                            <tr key={`sep-${row.date}`} className={`border-t-2 ${dateSepBorder} border-b ${border} ${dateSepBg}`}>
                              <td colSpan={15} className={`px-2.5 py-1.5 font-bold text-[11px] uppercase tracking-widest ${dateSepText}`}>
                                {row.date} &nbsp; {getDayName(row.date)}
                              </td>
                            </tr>
                          );
                        }
                        const { trip } = row;
                        const color = getCategoryColor(trip.category, settings);
                        const icon = getCategoryIcon(trip.category, settings);
                        const isSpecial = SPECIAL.includes(trip.category);
                        const dur = formatDuration(trip.duration_minutes);
                        return (
                          <tr key={trip.id} className={`border-b ${border} ${rowHover} transition-colors`}>
                            <td className="px-2.5 py-2 whitespace-nowrap">
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold"
                                style={{ backgroundColor: color + '25', color }}>
                                <CategoryIcon icon={icon} className="w-3 h-3" />
                                {trip.category}
                              </span>
                            </td>
                            <td className={`px-2.5 py-2 whitespace-nowrap ${textPrimary}`}>
                              <span className="block truncate">{trip.service_name}</span>
                            </td>
                            <td className={`px-2.5 py-2 whitespace-nowrap ${textPrimary}`}>
                              {isSpecial ? <span className={textSecondary}>—</span> : trip.departure_station}
                            </td>
                            <td className={`px-2.5 py-2 whitespace-nowrap font-mono ${textPrimary}`}>
                              {trip.departure_time || (isSpecial ? '' : '—')}
                            </td>
                            <td className={`px-1 py-2 whitespace-nowrap ${textSecondary}`}>
                              {!isSpecial && trip.departure_time && trip.arrival_time && '→'}
                            </td>
                            <td className={`px-2.5 py-2 whitespace-nowrap ${textPrimary}`}>
                              {isSpecial ? <span className={textSecondary}>—</span> : trip.arrival_station}
                            </td>
                            <td className={`px-2.5 py-2 whitespace-nowrap font-mono ${textPrimary}`}>
                              {trip.arrival_time
                                ? <>{trip.arrival_time}{trip.arrival_day_offset ? <span className="text-amber-400 ml-0.5">+{trip.arrival_day_offset}</span> : null}</>
                                : (isSpecial ? '' : '—')}
                            </td>
                            <td className={`px-2.5 py-2 whitespace-nowrap font-mono ${textPrimary}`}>{dur || '—'}</td>
                            <td className={`px-2.5 py-2 whitespace-nowrap ${textSecondary}`}>
                              <span className="block truncate">{trip.route || '—'}</span>
                            </td>
                            <td className={`px-2.5 py-2 whitespace-nowrap ${textPrimary}`}>{trip.seat_class || '—'}</td>
                            <td className={`px-2.5 py-2 whitespace-nowrap ${textSecondary}`}>
                              {trip.distance_km ? `${trip.distance_km} km` : '—'}
                            </td>
                            <td className={`px-2.5 py-2 whitespace-nowrap ${textPrimary} font-medium`}>{formatFare(trip) || '—'}</td>
                            <td className="px-2.5 py-2 whitespace-nowrap">
                              {trip.booking_pdf_url
                                ? <button onClick={() => setPdfUrl(trip.booking_pdf_url)}
                                    className="inline-flex items-center gap-1 text-blue-400 hover:text-blue-300 transition-colors text-xs font-medium">
                                    <FileText className="w-3 h-3" /> PDF
                                  </button>
                                : <span className={`text-xs ${textSecondary}`}>N/A</span>}
                            </td>
                            <td className={`px-2.5 py-2 whitespace-nowrap ${textSecondary}`}>
                              <span className="block truncate">{trip.notes || ''}</span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )
          )}

          {/* ── Travellers ── */}
          {tab === 'travellers' && (
            <div className="p-4 space-y-3">
              {travellers.length === 0 && !showAddTraveller && (
                <p className={`text-sm ${textSecondary} text-center py-6`}>尚未新增旅客</p>
              )}
              {travellers.map((t, i) => (
                <div key={i} className={`${cellBg} border ${border} rounded-xl overflow-hidden`}>
                  <button onClick={() => setExpandedTraveller(expandedTraveller === i ? null : i)}
                    className={`w-full flex items-center justify-between px-4 py-3 ${rowHover} transition-colors`}>
                    <div className="flex items-center gap-3">
                      <div className="w-7 h-7 rounded-full bg-blue-500/20 flex items-center justify-center text-xs font-bold text-blue-400">
                        {t.name?.[0]?.toUpperCase() || '?'}
                      </div>
                      <div className="text-left">
                        <p className={`text-sm font-semibold ${textPrimary}`}>{t.name}</p>
                        {t.name_en && <p className={`text-[11px] ${textSecondary}`}>{t.name_en}</p>}
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      {t.passport && <span className={`text-xs font-mono ${textSecondary}`}>{t.passport}</span>}
                      {!isShared && (
                        <button onClick={e => { e.stopPropagation(); removeTraveller(i); }}
                          className="text-red-400/60 hover:text-red-400 p-1"><Trash2 className="w-3.5 h-3.5" /></button>
                      )}
                    </div>
                  </button>
                  {expandedTraveller === i && (
                    <div className={`px-4 pb-3 border-t ${border} pt-3`} onClick={e => e.stopPropagation()}>
                      {editingTraveller === i ? (
                        <div className="space-y-3">
                          <div className="grid grid-cols-2 gap-2">
                            <div><Label className={labelCls}>中文姓名 *</Label><Input value={editForm.name||''} onChange={e => setEditForm(p=>({...p,name:e.target.value}))} className={inputCls} /></div>
                            <div><Label className={labelCls}>英文姓名（護照）</Label><Input value={editForm.name_en||''} onChange={e => setEditForm(p=>({...p,name_en:e.target.value}))} className={inputCls} /></div>
                            <div><Label className={labelCls}>性別</Label>
                              <select value={editForm.gender||''} onChange={e => setEditForm(p=>({...p,gender:e.target.value}))}
                                className={`w-full rounded-md border px-2 h-8 text-xs ${isLight ? 'bg-black/5 border-black/10 text-slate-900' : 'bg-white/5 border-white/10 text-white'}`}>
                                <option value="">選擇</option><option value="男">男</option><option value="女">女</option>
                              </select>
                            </div>
                            <div><Label className={labelCls}>出生日期</Label><Input type="date" value={editForm.dob||''} onChange={e => setEditForm(p=>({...p,dob:e.target.value}))} className={inputCls} /></div>
                            <div><Label className={labelCls}>國籍</Label><Input value={editForm.nationality||''} onChange={e => setEditForm(p=>({...p,nationality:e.target.value}))} className={inputCls} /></div>
                            <div><Label className={labelCls}>護照號碼</Label><Input value={editForm.passport||''} onChange={e => setEditForm(p=>({...p,passport:e.target.value}))} className={inputCls} /></div>
                            <div><Label className={labelCls}>護照有效期</Label><Input type="date" value={editForm.passport_expiry||''} onChange={e => setEditForm(p=>({...p,passport_expiry:e.target.value}))} className={inputCls} /></div>
                            <div><Label className={labelCls}>聯絡電話</Label><Input value={editForm.phone||''} onChange={e => setEditForm(p=>({...p,phone:e.target.value}))} className={inputCls} /></div>
                            <div><Label className={labelCls}>電郵地址</Label><Input value={editForm.email||''} onChange={e => setEditForm(p=>({...p,email:e.target.value}))} className={inputCls} /></div>
                            <div><Label className={labelCls}>常旅客號碼</Label><Input value={editForm.frequent_flyer||''} onChange={e => setEditForm(p=>({...p,frequent_flyer:e.target.value}))} className={inputCls} /></div>
                            <div className="col-span-2"><Label className={labelCls}>備注</Label><Input value={editForm.notes||''} onChange={e => setEditForm(p=>({...p,notes:e.target.value}))} className={inputCls} /></div>
                          </div>
                          <div className="flex gap-2">
                            <Button onClick={() => updateTraveller(i)} disabled={saving} className="flex-1 bg-blue-600 hover:bg-blue-500 text-white h-8 text-xs"><Save className="w-3 h-3 mr-1" /> 儲存</Button>
                            <Button variant="ghost" onClick={() => setEditingTraveller(null)} className={`flex-1 h-8 text-xs ${textSecondary}`}>取消</Button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                            {[
                              ['性別', t.gender], ['出生日期', t.dob], ['國籍', t.nationality],
                              ['護照號碼', t.passport], ['護照有效期', t.passport_expiry],
                              ['電話', t.phone], ['電郵', t.email], ['常旅客號碼', t.frequent_flyer],
                              ['備注', t.notes],
                            ].map(([label, val]) => (
                              <div key={label}>
                                <p className={`text-[10px] ${textSecondary} uppercase tracking-wider`}>{label}</p>
                                <p className={`text-xs ${textPrimary} mt-0.5`}>{val || <span className={textSecondary}>—</span>}</p>
                              </div>
                            ))}
                          </div>
                          {!isShared && (
                            <button onClick={e => { e.stopPropagation(); setEditingTraveller(i); setEditForm({...t}); }}
                              className={`mt-3 inline-flex items-center gap-1 text-xs ${textSecondary} hover:text-blue-400 transition-colors`}>
                              <Edit2 className="w-3 h-3" /> 編輯資料
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </div>
              ))}

              {!isShared && (showAddTraveller ? (
                <div className={`border ${border} rounded-xl p-4 space-y-3`}>
                  <div className="flex items-center justify-between">
                    <p className={`text-xs font-semibold ${textSecondary} uppercase tracking-wider`}>新增旅客</p>
                    <button onClick={() => setShowAddTraveller(false)} className={`${textSecondary}`}><X className="w-4 h-4" /></button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div><Label className={labelCls}>中文姓名 *</Label><Input value={newTraveller.name} onChange={e => setNewTraveller(p => ({ ...p, name: e.target.value }))} placeholder="陳大文" className={inputCls} /></div>
                    <div><Label className={labelCls}>英文姓名（護照）</Label><Input value={newTraveller.name_en} onChange={e => setNewTraveller(p => ({ ...p, name_en: e.target.value }))} placeholder="CHAN TAI MAN" className={inputCls} /></div>
                    <div><Label className={labelCls}>性別</Label>
                      <select value={newTraveller.gender} onChange={e => setNewTraveller(p => ({ ...p, gender: e.target.value }))}
                        className={`w-full rounded-md border px-2 h-8 text-xs ${isLight ? 'bg-black/5 border-black/10 text-slate-900' : 'bg-white/5 border-white/10 text-white'}`}>
                        <option value="">選擇</option><option value="男">男</option><option value="女">女</option>
                      </select>
                    </div>
                    <div><Label className={labelCls}>出生日期</Label><Input type="date" value={newTraveller.dob} onChange={e => setNewTraveller(p => ({ ...p, dob: e.target.value }))} className={inputCls} /></div>
                    <div><Label className={labelCls}>國籍</Label><Input value={newTraveller.nationality} onChange={e => setNewTraveller(p => ({ ...p, nationality: e.target.value }))} placeholder="香港特別行政區" className={inputCls} /></div>
                    <div><Label className={labelCls}>護照號碼</Label><Input value={newTraveller.passport} onChange={e => setNewTraveller(p => ({ ...p, passport: e.target.value }))} placeholder="K12345678" className={inputCls} /></div>
                    <div><Label className={labelCls}>護照有效期</Label><Input type="date" value={newTraveller.passport_expiry} onChange={e => setNewTraveller(p => ({ ...p, passport_expiry: e.target.value }))} className={inputCls} /></div>
                    <div><Label className={labelCls}>聯絡電話</Label><Input value={newTraveller.phone} onChange={e => setNewTraveller(p => ({ ...p, phone: e.target.value }))} placeholder="+852 9123 4567" className={inputCls} /></div>
                    <div><Label className={labelCls}>電郵地址</Label><Input value={newTraveller.email} onChange={e => setNewTraveller(p => ({ ...p, email: e.target.value }))} placeholder="name@email.com" className={inputCls} /></div>
                    <div><Label className={labelCls}>常旅客號碼</Label><Input value={newTraveller.frequent_flyer} onChange={e => setNewTraveller(p => ({ ...p, frequent_flyer: e.target.value }))} placeholder="CX-123456789" className={inputCls} /></div>
                    <div className="col-span-2"><Label className={labelCls}>備注</Label><Input value={newTraveller.notes} onChange={e => setNewTraveller(p => ({ ...p, notes: e.target.value }))} placeholder="飲食要求、特殊需要..." className={inputCls} /></div>
                  </div>
                  <Button onClick={addTraveller} disabled={saving || !newTraveller.name.trim()} className="w-full bg-blue-600 hover:bg-blue-500 text-white h-9 text-sm">
                    <Plus className="w-4 h-4 mr-1" /> 新增旅客
                  </Button>
                </div>
              ) : (
                <button onClick={() => setShowAddTraveller(true)}
                  className={`w-full flex items-center justify-center gap-2 py-2.5 rounded-xl border border-dashed ${border} ${textSecondary} transition-colors text-sm`}>
                  <Plus className="w-4 h-4" /> 新增旅客
                </button>
              ))}
            </div>
          )}

          {/* ── Luggage ── */}
          {tab === 'luggage' && (
            <div className="p-4 space-y-2">
              {luggage.length === 0 && !showAddLuggage && (
                <p className={`text-sm ${textSecondary} text-center py-6`}>尚未新增行李物品</p>
              )}
              {luggage.map((l, i) => (
                <div key={i} className={`flex items-center gap-3 px-3 py-2 rounded-xl ${cellBg} border ${border}`}>
                  <button onClick={() => !isShared && toggleLuggage(i)}
                    disabled={isShared}
                    className={`w-5 h-5 rounded border flex items-center justify-center flex-shrink-0 transition-colors ${l.packed ? 'bg-green-500 border-green-500' : isLight ? 'border-slate-300' : 'border-white/20'}`}>
                    {l.packed && <Check className="w-3 h-3 text-white" />}
                  </button>
                  <span className={`flex-1 text-sm ${l.packed ? `line-through ${textSecondary}` : textPrimary}`}>{l.item}</span>
                  {l.qty > 1 && <span className={`text-xs px-1.5 py-0.5 rounded ${cellBg} border ${border} ${textSecondary} flex-shrink-0`}>×{l.qty}</span>}
                  {!isShared && <button onClick={() => removeLuggage(i)} className="text-red-400/60 hover:text-red-400"><Trash2 className="w-3.5 h-3.5" /></button>}
                </div>
              ))}
              {!isShared && (showAddLuggage ? (
                <div className={`border ${border} rounded-xl p-3 space-y-2`}>
                  <div className="flex items-center justify-between">
                    <p className={`text-xs font-semibold ${textSecondary} uppercase tracking-wider`}>新增物品</p>
                    <button onClick={() => setShowAddLuggage(false)} className={`${textSecondary}`}><X className="w-4 h-4" /></button>
                  </div>
                  <div className="flex gap-2">
                    <Input value={newLuggage.item} onChange={e => setNewLuggage(p => ({ ...p, item: e.target.value }))}
                      placeholder="物品名稱" className={inputCls + ' flex-1 h-9'}
                      onKeyDown={e => e.key === 'Enter' && addLuggage()} />
                    <div className="flex items-center gap-1 flex-shrink-0">
                      <span className={`text-xs ${textSecondary}`}>×</span>
                      <Input type="number" min={1} value={newLuggage.qty} onChange={e => setNewLuggage(p => ({ ...p, qty: parseInt(e.target.value) || 1 }))}
                        className={inputCls + ' w-16 h-9'} />
                    </div>
                    <Button onClick={addLuggage} disabled={saving || !newLuggage.item.trim()} className="bg-blue-600 hover:bg-blue-500 text-white h-9 px-3"><Plus className="w-4 h-4" /></Button>
                  </div>
                </div>
              ) : (
                <button onClick={() => setShowAddLuggage(true)}
                  className={`w-full flex items-center justify-center gap-2 py-2.5 rounded-xl border border-dashed ${border} ${textSecondary} transition-colors text-sm`}>
                  <Plus className="w-4 h-4" /> 新增物品
                </button>
              ))}
            </div>
          )}

          {/* ── Todos ── */}
          {tab === 'todos' && (
            <div className="p-4 space-y-2">
              {todos.length === 0 && !showAddTodo && (
                <p className={`text-sm ${textSecondary} text-center py-6`}>尚未新增待辦事項</p>
              )}
              {todos.map((t, i) => (
                <div key={i} className={`flex items-center gap-3 px-3 py-2 rounded-xl ${cellBg} border ${border}`}>
                  <button onClick={() => !isShared && toggleTodo(i)}
                    disabled={isShared}
                    className={`w-5 h-5 rounded border flex items-center justify-center flex-shrink-0 transition-colors ${t.done ? 'bg-blue-500 border-blue-500' : isLight ? 'border-slate-300' : 'border-white/20'}`}>
                    {t.done && <Check className="w-3 h-3 text-white" />}
                  </button>
                  <span className={`flex-1 text-sm ${t.done ? `line-through ${textSecondary}` : textPrimary}`}>{t.task}</span>
                  {!isShared && <button onClick={() => removeTodo(i)} className="text-red-400/60 hover:text-red-400"><Trash2 className="w-3.5 h-3.5" /></button>}
                </div>
              ))}
              {!isShared && (showAddTodo ? (
                <div className={`border ${border} rounded-xl p-3 space-y-2`}>
                  <div className="flex items-center justify-between">
                    <p className={`text-xs font-semibold ${textSecondary} uppercase tracking-wider`}>新增待辦</p>
                    <button onClick={() => setShowAddTodo(false)} className={`${textSecondary}`}><X className="w-4 h-4" /></button>
                  </div>
                  <div className="flex gap-2">
                    <Input value={newTodo} onChange={e => setNewTodo(e.target.value)}
                      placeholder="待辦事項" className={inputCls + ' flex-1 h-9'}
                      onKeyDown={e => e.key === 'Enter' && addTodo()} />
                    <Button onClick={addTodo} disabled={saving || !newTodo.trim()} className="bg-blue-600 hover:bg-blue-500 text-white h-9 px-3"><Plus className="w-4 h-4" /></Button>
                  </div>
                </div>
              ) : (
                <button onClick={() => setShowAddTodo(true)}
                  className={`w-full flex items-center justify-center gap-2 py-2.5 rounded-xl border border-dashed ${border} ${textSecondary} transition-colors text-sm`}>
                  <Plus className="w-4 h-4" /> 新增待辦
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>

    {/* PDF popup */}
    {pdfUrl && (
      <div className="fixed inset-0 z-[60] bg-black/80 flex items-center justify-center p-4"
        onClick={e => e.target === e.currentTarget && setPdfUrl(null)}>
        <div className="w-full max-w-4xl bg-white rounded-2xl overflow-hidden flex flex-col" style={{ height: '90vh' }}>
          <div className="flex items-center justify-between px-4 py-2 bg-slate-800 flex-shrink-0">
            <span className="text-white/70 text-sm">訂位確認書</span>
            <button onClick={() => setPdfUrl(null)} className="text-white/50 hover:text-white p-1"><X className="w-5 h-5" /></button>
          </div>
          <div className="flex-1 overflow-hidden">
            <PdfPreview url={pdfUrl} />
          </div>
        </div>
      </div>
    )}
    </>
  );
}
