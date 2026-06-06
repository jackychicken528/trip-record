import db from '@/api/localDb';
import { useState } from 'react';
import { X, Download, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { fillAirportCoordinatesForTrip, isFlightTrip } from '../lib/locationLookup';
import { normalizeCountryCode } from '../lib/countryCodes';
import { findDuplicateTrips } from '../lib/importDuplicate';
import { parseFareCurrency } from '../lib/tripHelpers';
import { filterActiveTrips } from '../lib/trashTrips';

const FIELDS = [
  'date','category','service_name','departure_station','departure_country','departure_time','departure_tz_offset',
  'arrival_station','arrival_country','arrival_time','arrival_day_offset','arrival_tz_offset','duration_minutes',
  'seat_class','car_number','row_number','seat_number','route','vehicle_model','distance_km',
  'fare_currency','fare','notes','booking_pdf_url','booking_pdf_file_name','booking_pdf_stored_file_name',
  'kml_url','kml_file_name','kml_stored_file_name','departure_lat','departure_lng','arrival_lat','arrival_lng',
];
const UTF8_BOM = '\uFEFF';

function tripsToCSV(trips) {
  const escape = v => {
    if (v === null || v === undefined) return '';
    const s = String(v);
    if (s.includes(',') || s.includes('"') || s.includes('\n') || s.includes('\r')) return `"${s.replace(/"/g, '""')}"`;
    return s;
  };
  const header = FIELDS.join(',');
  const rows = trips.map(t => FIELDS.map(f => escape(t[f])).join(','));
  return [header, ...rows].join('\r\n');
}

function parseCSV(text) {
  const rows = [];
  let row = [];
  let cur = '';
  let inQ = false;
  const input = String(text || '').replace(/^\uFEFF/, '');

  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (c === '"') {
      if (inQ && input[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQ = !inQ;
      }
    } else if (c === ',' && !inQ) {
      row.push(cur);
      cur = '';
    } else if ((c === '\n' || c === '\r') && !inQ) {
      if (c === '\r' && input[i + 1] === '\n') i++;
      row.push(cur);
      if (row.some(value => value.trim() !== '')) rows.push(row);
      row = [];
      cur = '';
    } else {
      cur += c;
    }
  }
  row.push(cur);
  if (row.some(value => value.trim() !== '')) rows.push(row);

  if (rows.length < 2) return [];
  const headers = rows[0].map(h => h.trim());
  return rows.slice(1).map(values => {
    const obj = {};
    headers.forEach((h, i) => { if (values[i] !== undefined && values[i] !== '') obj[h] = values[i]; });
    return obj;
  });
}

function cleanImportedTrip(trip) {
  const rest = { ...trip };
  ['id', 'created_date', 'updated_date', 'created_by'].forEach(key => delete rest[key]);
  const next = {
    ...rest,
    departure_country: normalizeCountryCode(rest.departure_country),
    arrival_country: normalizeCountryCode(rest.arrival_country),
  };
  if (!next.fare_currency && next.fare) {
    const parsedFare = parseFareCurrency(next.fare);
    if (parsedFare.fare_currency) {
      next.fare_currency = parsedFare.fare_currency;
      next.fare = parsedFare.fare;
    }
  }
  Object.keys(next).forEach(k => {
    if (next[k] === '') delete next[k];
  });
  return next;
}

export default function DataPortalModal({ existingTrips = [], onClose, onImported }) {
  const [importing, setImporting] = useState(false);
  const [exportMsg, setExportMsg] = useState('');
  const [importMsg, setImportMsg] = useState('');
  const [importWarn, setImportWarn] = useState('');
  const [progress, setProgress] = useState(null);
  const progressValue = progress?.total ? Math.round((progress.current / progress.total) * 100) : 0;

  const handleExport = async () => {
    const trips = filterActiveTrips(await db.entities.Trip.list('-date'));
    const csv = tripsToCSV(trips);
    const blob = new Blob([UTF8_BOM, csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `trips_export_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    setExportMsg(`已匯出 ${trips.length} 筆行程`);
  };

  const handleImportFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImporting(true);
    setImportMsg('');
    setImportWarn('');
    setProgress(null);
    const text = await file.text();
    const trips = parseCSV(text).map(cleanImportedTrip);
    const baselineTrips = existingTrips.length > 0 ? existingTrips : filterActiveTrips(await db.entities.Trip.list('-date'));
    const { unique, duplicates } = findDuplicateTrips(trips, baselineTrips);
    let count = 0;
    let coordinateCount = 0;
    setProgress({ label: '匯入行程', current: 0, total: unique.length });
    for (let i = 0; i < unique.length; i++) {
      const trip = unique[i];
      const filled = fillAirportCoordinatesForTrip(trip);
      if (isFlightTrip(trip) && (
        filled.departure_lat !== trip.departure_lat ||
        filled.departure_lng !== trip.departure_lng ||
        filled.arrival_lat !== trip.arrival_lat ||
        filled.arrival_lng !== trip.arrival_lng
      )) {
        coordinateCount++;
      }
      await db.entities.Trip.create(filled);
      count++;
      setProgress({ label: '匯入行程', current: i + 1, total: unique.length });
    }
    setImporting(false);
    setProgress(null);
    setImportMsg(`成功匯入 ${count} 筆行程${coordinateCount ? `，已補上 ${coordinateCount} 筆航空座標` : ''}`);
    if (duplicates.length > 0) {
      const examples = duplicates.slice(0, 3).map(t => `${t.date || ''} ${t.service_name || ''}`.trim()).filter(Boolean).join('、');
      setImportWarn(`已略過 ${duplicates.length} 筆重複行程${examples ? `：${examples}` : ''}`);
    }
    onImported();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="bg-slate-900 border border-white/10 rounded-2xl w-full max-w-sm">
        <div className="flex items-center justify-between p-4 border-b border-white/10">
          <h2 className="text-lg font-bold text-white">匯出 / 匯入資料</h2>
          <button onClick={onClose} className="text-white/40 hover:text-white p-1"><X className="w-5 h-5" /></button>
        </div>

        <div className="p-4 space-y-4">
          <div className="bg-white/5 border border-white/10 rounded-xl p-4 space-y-2">
            <p className="text-sm font-medium text-white">匯出行程 (CSV)</p>
            <p className="text-xs text-white/40">將所有行程記錄下載為 CSV 檔案</p>
            <Button onClick={handleExport} className="w-full bg-slate-700 hover:bg-slate-600 text-white text-sm">
              <Download className="w-4 h-4 mr-2" /> 下載 CSV
            </Button>
            {exportMsg && <p className="text-xs text-green-400">{exportMsg}</p>}
          </div>

          <div className="bg-white/5 border border-white/10 rounded-xl p-4 space-y-2">
            <p className="text-sm font-medium text-white">匯入行程 (CSV)</p>
            <p className="text-xs text-white/40">從 CSV 檔案匯入行程（不覆蓋現有資料）</p>
            <label className="block">
              <input type="file" accept=".csv" className="hidden" onChange={handleImportFile} disabled={importing} />
              <span className={`flex items-center justify-center gap-2 w-full py-2 px-4 rounded-md text-sm cursor-pointer transition-colors ${importing ? 'bg-slate-800 text-white/40' : 'bg-slate-700 hover:bg-slate-600 text-white'}`}>
                <Upload className="w-4 h-4" /> {importing ? '匯入中...' : '選擇 CSV 檔案'}
              </span>
            </label>
            {progress && (
              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between text-xs text-white/50">
                  <span>{progress.label}</span>
                  <span>{progress.current}/{progress.total}</span>
                </div>
                <Progress value={progressValue} className="bg-white/10 [&>div]:bg-blue-500" />
              </div>
            )}
            {importMsg && <p className="text-xs text-green-400">{importMsg}</p>}
            {importWarn && <p className="text-xs text-amber-300">{importWarn}</p>}
          </div>
        </div>

        <div className="p-4 border-t border-white/10">
          <Button variant="ghost" onClick={onClose} className="w-full text-white/60">關閉</Button>
        </div>
      </div>
    </div>
  );
}
