import db from '@/api/localDb';
import { useState } from 'react';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { fillAirportCoordinatesForTrip } from '../lib/locationLookup';
import { normalizeCountryCode } from '../lib/countryCodes';
import { findDuplicateTrips } from '../lib/importDuplicate';
import { formatFare, parseFareCurrency } from '../lib/tripHelpers';

const SPECIAL_CATEGORIES = ['住宿', '觀光'];
const WEEKDAY_RE = /^(sun|mon|tue|wed|thu|fri|sat|日|一|二|三|四|五|六)$/i;

function cleanValue(value) {
  const text = String(value || '').trim();
  return text && text !== '/' ? text : '';
}

function isPlaceholderValue(value) {
  return ['', 'N/A', 'NA', 'NIL', 'NONE', '-'].includes(String(value || '').trim().toUpperCase());
}

function parseDistanceKm(value) {
  const raw = String(value || '').trim();
  if (!raw) return undefined;
  const parsed = parseFloat(raw.replace(/\s*km$/i, '').replace(/,/g, ''));
  return Number.isNaN(parsed) ? undefined : parsed;
}

function applyFare(trip, currencyValue, fareValue) {
  const currency = String(currencyValue || '').trim().toUpperCase();
  const fare = String(fareValue || '').trim();
  if (currency && /^[A-Z]{3}$/.test(currency)) trip.fare_currency = currency;
  if (fare) trip.fare = fare;
  if (!trip.fare_currency && trip.fare) {
    const parsedFare = parseFareCurrency(trip.fare);
    if (parsedFare.fare_currency) {
      trip.fare_currency = parsedFare.fare_currency;
      trip.fare = parsedFare.fare;
    }
  }
}

function cleanTrip(trip) {
  Object.keys(trip).forEach(k => { if (trip[k] === '' || trip[k] === undefined) delete trip[k]; });
  return trip;
}

function parseSpecialTrip(parts) {
  const hasWeekday = WEEKDAY_RE.test(parts[1]?.trim() || '');
  const categoryIndex = hasWeekday ? 2 : 1;
  const category = parts[categoryIndex]?.trim();
  if (!SPECIAL_CATEGORIES.includes(category)) return null;

  const name = cleanValue(parts[categoryIndex + 1]);
  if (!parts[0]?.trim() || !name) return null;

  const trip = {
    date: parts[0].trim(),
    category,
    service_name: name,
    departure_station: name,
    arrival_station: name,
  };

  const seatClass = cleanValue(parts[categoryIndex + 2]);
  if (seatClass) trip.seat_class = seatClass;

  const distance = parseDistanceKm(parts[categoryIndex + 3]);
  if (distance !== undefined) trip.distance_km = distance;

  applyFare(trip, parts[categoryIndex + 4], parts[categoryIndex + 5]);

  const notes = parts.slice(categoryIndex + 6).map(cleanValue).filter(value => !isPlaceholderValue(value));
  if (notes.length > 0) trip.notes = notes.join(' / ');

  return cleanTrip(trip);
}

function parseTrip(line) {
  // Tab-separated format:
  // Special hotel/attraction format:
  // date  weekday  住宿/觀光  name  room/ticket  distance_km  currency  fare  notes...
  //
  // Transit format:
  // date  category  service_name  dep_station  dep_country  dep_time  →  arr_station  arr_country  arr_time  duration  seat_class
  // car_number  車  row_number  行  seat_number  席  route  vehicle_model  distance_km  accum_km  fare  notes...
  const parts = line.split('\t');
  if (parts.length < 8) return null;

  const specialTrip = parseSpecialTrip(parts);
  if (specialTrip) return specialTrip;

  const trip = {};
  let i = 0;
  trip.date = parts[i]?.trim(); i++;
  trip.category = parts[i]?.trim(); i++;
  trip.service_name = parts[i]?.trim(); i++;
  trip.departure_station = parts[i]?.trim(); i++;

  const departureCountry = normalizeCountryCode(parts[i]);
  if (departureCountry) {
    trip.departure_country = departureCountry;
    i++;
  }

  trip.departure_time = parts[i]?.trim(); i++;
  if (parts[i]?.trim() === '→') i++;

  trip.arrival_station = parts[i]?.trim(); i++;

  const arrivalCountry = normalizeCountryCode(parts[i]);
  if (arrivalCountry) {
    trip.arrival_country = arrivalCountry;
    i++;
  }

  trip.arrival_time = parts[i]?.trim(); i++;
  // duration is skipped because the app recalculates it.
  i++;

  trip.seat_class = parts[i]?.trim(); i++;

  // car_number 車 row_number 行 seat_number 席
  if (parts[i] !== undefined && parts[i + 1] === '車') { trip.car_number = parts[i]?.trim(); i += 2; }
  if (parts[i] !== undefined && parts[i + 1] === '行') { trip.row_number = parts[i]?.trim(); i += 2; }
  if (parts[i] !== undefined && parts[i + 1] === '席') { trip.seat_number = parts[i]?.trim(); i += 2; }

  trip.route = parts[i]?.trim(); i++;
  trip.vehicle_model = parts[i]?.trim(); i++;

  // distance_km: "862.5 km"
  const distance = parseDistanceKm(parts[i]); i++;
  if (distance !== undefined) trip.distance_km = distance;

  // accumulated km — skip
  i++;

  // fare
  applyFare(trip, '', parts[i]);
  i++;

  // notes: join remaining
  const notes = parts.slice(i).map(s => s.trim()).filter(Boolean).join(' / ');
  if (notes) trip.notes = notes;

  return cleanTrip(trip);
}

export default function TextImportModal({ existingTrips = [], onClose, onImported }) {
  const [text, setText] = useState('');
  const [preview, setPreview] = useState([]);
  const [duplicatePreview, setDuplicatePreview] = useState([]);
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState(null);
  const [done, setDone] = useState(false);
  const progressValue = progress?.total ? Math.round((progress.current / progress.total) * 100) : 0;

  const handleParse = async () => {
    setImporting(true);
    setProgress(null);
    const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
    const parsed = [];
    setProgress({ label: '解析行程', current: 0, total: lines.length });
    for (let i = 0; i < lines.length; i++) {
      const trip = parseTrip(lines[i]);
      if (trip) parsed.push(fillAirportCoordinatesForTrip(trip));
      setProgress({ label: '解析行程', current: i + 1, total: lines.length });
      if (i % 20 === 0) await new Promise(resolve => requestAnimationFrame(resolve));
    }
    const baselineTrips = existingTrips.length > 0 ? existingTrips : await db.entities.Trip.list('-date');
    const { unique, duplicates } = findDuplicateTrips(parsed, baselineTrips);
    setPreview(unique);
    setDuplicatePreview(duplicates);
    setProgress(null);
    setImporting(false);
  };

  const handleImport = async () => {
    if (preview.length === 0) return;
    setImporting(true);
    setProgress({ label: '匯入行程', current: 0, total: preview.length });
    for (let i = 0; i < preview.length; i++) {
      const trip = preview[i];
      await db.entities.Trip.create(trip);
      setProgress({ label: '匯入行程', current: i + 1, total: preview.length });
    }
    setImporting(false);
    setProgress(null);
    setDone(true);
    onImported();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="bg-slate-900 border border-white/10 rounded-2xl w-full max-w-2xl max-h-[85vh] overflow-y-auto flex flex-col">
        <div className="flex items-center justify-between p-4 border-b border-white/10">
          <h2 className="text-lg font-bold text-white">文字匯入行程</h2>
          <button onClick={onClose} className="text-white/40 hover:text-white"><X className="w-5 h-5" /></button>
        </div>

        {done ? (
          <div className="p-6 text-center">
            <p className="text-green-400 text-sm font-medium">成功匯入 {preview.length} 筆行程！</p>
            <Button onClick={onClose} className="mt-4 bg-blue-600 hover:bg-blue-500 text-white">關閉</Button>
          </div>
        ) : (
          <div className="p-4 space-y-4 flex flex-col flex-1">
            <p className="text-xs text-white/40">貼入以 Tab 分隔的行程記錄（每行一筆）。可匯入交通、住宿、觀光格式；住宿/觀光可使用：<br/>
              <code className="text-white/60 text-[10px]">日期 星期 住宿/觀光 名稱 房型/票種 距離km 貨幣 費用 備注</code><br/>
              交通建議在站名後加入 2 字母國家代碼，舊格式仍可使用：<br/>
              <code className="text-white/60 text-[10px]">日期 類型 服務名 出發站 出發國家 出發時間 → 到達站 到達國家 到達時間 乘車時間 座席 車廂# 車 行# 行 席# 席 路線 車型 距離km 累積km 票價(XXX nnnn) 備注</code>
            </p>
            <textarea
              value={text}
              onChange={e => { setText(e.target.value); setPreview([]); setDuplicatePreview([]); }}
              placeholder="貼上行程文字..."
              className="w-full h-32 bg-white/5 border border-white/10 rounded-lg p-3 text-xs text-white placeholder:text-white/20 resize-none focus:outline-none focus:border-white/20"
            />

            {preview.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs text-white/50">預覽（{preview.length} 筆）：</p>
                <div className="space-y-1 max-h-48 overflow-y-auto">
                  {preview.map((t, i) => (
                    <div key={i} className="bg-white/5 rounded-lg px-3 py-2 text-xs text-white/70">
                      <span className="text-white font-medium">{t.date}</span>
                      <span className="mx-1 text-white/30">|</span>
                      <span>{t.category}</span>
                      <span className="mx-1 text-white/30">|</span>
                      <span>{t.departure_station} → {t.arrival_station}</span>
                      {t.service_name && <span className="ml-1 text-white/40">({t.service_name})</span>}
                      {formatFare(t) && <span className="ml-1 text-white/40">{formatFare(t)}</span>}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {progress && (
              <div className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 space-y-2">
                <div className="flex items-center justify-between text-xs text-white/60">
                  <span>{progress.label}</span>
                  <span>{progress.current}/{progress.total}</span>
                </div>
                <Progress value={progressValue} className="bg-white/10 [&>div]:bg-blue-500" />
              </div>
            )}

            {duplicatePreview.length > 0 && (
              <div className="rounded-lg border border-amber-400/20 bg-amber-400/10 px-3 py-2">
                <p className="text-xs text-amber-200">
                  已略過 {duplicatePreview.length} 筆重複行程：
                  {duplicatePreview.slice(0, 3).map(t => `${t.date || ''} ${t.service_name || ''}`.trim()).filter(Boolean).join('、')}
                  {duplicatePreview.length > 3 ? '…' : ''}
                </p>
              </div>
            )}

            <div className="flex gap-3 mt-auto">
              <Button variant="ghost" onClick={onClose} className="flex-1 text-white/60">取消</Button>
              {preview.length === 0 ? (
                <Button onClick={handleParse} disabled={!text.trim() || importing} className="flex-1 bg-slate-700 hover:bg-slate-600 text-white">
                  {importing ? '解析中...' : '解析預覽'}
                </Button>
              ) : (
                <Button onClick={handleImport} disabled={importing} className="flex-1 bg-blue-600 hover:bg-blue-500 text-white">
                  {importing ? '匯入中...' : `匯入 ${preview.length} 筆`}
                </Button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
