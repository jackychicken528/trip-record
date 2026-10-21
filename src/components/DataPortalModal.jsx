import { t } from '@/lib/i18n.js';
import { useLanguage } from '@/lib/LanguageContext';
import db from '@/api/localDb';
import { useState } from 'react';
import { CheckCircle2, Download, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import FormSection from './design/FormSection';
import ResponsiveTaskSurface from './design/ResponsiveTaskSurface';
import { fillAirportCoordinatesForTrip, isFlightTrip } from '../lib/locationLookup';
import { normalizeCountryCode } from '../lib/countryCodes';
import { findDuplicateTrips } from '../lib/importDuplicate';
import { parseFareCurrency } from '../lib/tripHelpers';
import { filterActiveTrips } from '../lib/trashTrips';

const FIELDS = [
  'date','category','main_category_id','category_id','service_name','departure_station','departure_country','departure_time','departure_tz_offset',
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
  useLanguage();
  const [importing, setImporting] = useState(false);
  const [exportMsg, setExportMsg] = useState('');
  const [importMsg, setImportMsg] = useState('');
  const [importWarn, setImportWarn] = useState('');
  const [error, setError] = useState('');
  const [progress, setProgress] = useState(null);
  const progressValue = progress?.total ? Math.round((progress.current / progress.total) * 100) : 0;

  const handleExport = async () => {
    setError('');
    try {
      const trips = filterActiveTrips(await db.entities.Trip.list('-date'));
      const csv = tripsToCSV(trips);
      const blob = new Blob([UTF8_BOM, csv], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `trips_export_${new Date().toISOString().slice(0, 10)}.csv`;
      anchor.click();
      URL.revokeObjectURL(url);
      setExportMsg(t("已匯出 {0} 筆行程", { 0: trips.length }));
    } catch (exportError) {
      console.error('Failed to export trips:', exportError);
      setError(exportError.message || t("匯出失敗，請稍後再試。"));
    }
  };

  const handleImportFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImporting(true);
    setImportMsg('');
    setImportWarn('');
    setError('');
    setProgress(null);
    try {
      const text = await file.text();
      const trips = parseCSV(text).map(cleanImportedTrip);
      const baselineTrips = existingTrips.length > 0 ? existingTrips : filterActiveTrips(await db.entities.Trip.list('-date'));
      const { unique, duplicates } = findDuplicateTrips(trips, baselineTrips);
      let count = 0;
      let coordinateCount = 0;
      setProgress({ label: t("匯入行程"), current: 0, total: unique.length });
      for (let i = 0; i < unique.length; i++) {
        const trip = unique[i];
        const filled = fillAirportCoordinatesForTrip(trip);
        if (isFlightTrip(trip) && (
          filled.departure_lat !== trip.departure_lat ||
          filled.departure_lng !== trip.departure_lng ||
          filled.arrival_lat !== trip.arrival_lat ||
          filled.arrival_lng !== trip.arrival_lng
        )) coordinateCount++;
        await db.entities.Trip.create(filled);
        count++;
        setProgress({ label: t("匯入行程"), current: i + 1, total: unique.length });
      }
      setImportMsg(`成功匯入 ${count} 筆行程${coordinateCount ? t("，已補上 {0} 筆航空座標", { 0: coordinateCount }) : ''}`);
      if (duplicates.length > 0) {
        const examples = duplicates.slice(0, 3).map(trip => `${trip.date || ''} ${trip.service_name || ''}`.trim()).filter(Boolean).join('、');
        setImportWarn(t("已略過 {0} 筆重複行程{1}", { 0: duplicates.length, 1: examples ? `：${examples}` : '' }));
      }
      onImported();
    } catch (importError) {
      console.error('Failed to import trips:', importError);
      setError(importError.message || t("匯入失敗，請檢查檔案格式後再試。"));
    } finally {
      setImporting(false);
      setProgress(null);
      e.target.value = '';
    }
  };

  return (
    <ResponsiveTaskSurface
      title={t("CSV 資料")}
      description={t("匯出備份，或把其他裝置的行程加入目前帳戶。")}
      onClose={onClose}
      size="sm"
      busy={importing}
      bodyClassName="p-4 sm:p-5"
      footer={<Button variant="outline" onClick={onClose} className="w-full">{t("關閉")}</Button>}
    >
      <div className="space-y-4">
        {error && <p role="alert" className="rounded-xl bg-app-danger/10 px-3 py-2.5 text-[13px] text-app-danger">{t(error)}</p>}
        <FormSection title={t("匯出行程")} description={t("下載所有未放入垃圾桶的行程，格式為 UTF-8 CSV。")}>
          <Button onClick={handleExport} variant="outline" className="w-full"><Download aria-hidden="true" />{t("下載 CSV")}</Button>
          {exportMsg && <p role="status" className="mt-3 inline-flex items-center gap-1.5 text-[12px] text-app-success"><CheckCircle2 className="h-4 w-4" aria-hidden="true" />{exportMsg}</p>}
        </FormSection>

        <FormSection title={t("匯入行程")} description={t("新增 CSV 內的資料；已存在的相同行程會自動略過。")}>
          <label className="flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-app-accent-fill px-4 text-[14px] font-semibold text-white shadow-sm hover:bg-app-accent-fill/90 aria-disabled:opacity-50">
            <input type="file" accept=".csv,text/csv" className="sr-only" onChange={handleImportFile} disabled={importing} />
            <Upload className="h-4 w-4" aria-hidden="true" />{importing ? t("匯入中…") : t("選擇 CSV 檔案")}
          </label>
          {progress && (
            <div className="mt-3 space-y-2 rounded-xl bg-app-fg/[0.045] p-3" role="status">
              <div className="flex items-center justify-between text-[12px] text-app-secondary"><span>{t(progress.label)}</span><span className="tabular-nums">{progress.current}/{progress.total}</span></div>
              <Progress value={progressValue} className="bg-app-fg/10 [&>div]:bg-app-accent" />
            </div>
          )}
          {importMsg && <p role="status" className="mt-3 text-[12px] leading-relaxed text-app-success">{importMsg}</p>}
          {importWarn && <p role="status" className="mt-2 rounded-xl bg-app-warning/10 px-3 py-2.5 text-[12px] leading-relaxed text-app-warning">{importWarn}</p>}
        </FormSection>
      </div>
    </ResponsiveTaskSurface>
  );
}
