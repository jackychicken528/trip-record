import { t, categoryLabel } from '@/lib/i18n.js';
import { useLanguage } from '@/lib/LanguageContext';
import db from '@/api/localDb';
import { useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Textarea } from '@/components/ui/textarea';
import ResponsiveTaskSurface from './design/ResponsiveTaskSurface';
import { fillAirportCoordinatesForTrip } from '../lib/locationLookup';
import { findDuplicateTrips } from '../lib/importDuplicate';
import { parseTextImportText } from '../lib/textImport';
import { formatFare } from '../lib/tripHelpers';
import { filterActiveTrips } from '../lib/trashTrips';

function hasRouteCoordinates(trip) {
  return ['departure_lat', 'departure_lng', 'arrival_lat', 'arrival_lng']
    .every(field => trip?.[field] !== '' && trip?.[field] !== null
      && trip?.[field] !== undefined && Number.isFinite(Number(trip[field])));
}

export default function TextImportModal({ existingTrips = [], onClose, onImported }) {
  useLanguage();
  const [text, setText] = useState('');
  const [preview, setPreview] = useState([]);
  const [duplicatePreview, setDuplicatePreview] = useState([]);
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState(null);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  const progressValue = progress?.total ? Math.round((progress.current / progress.total) * 100) : 0;

  const handleParse = async () => {
    setImporting(true);
    setError('');
    setProgress(null);
    try {
      setProgress({ label: t("解析行程"), current: 0, total: 1 });
      const parsed = parseTextImportText(text).map(trip => (
        hasRouteCoordinates(trip) ? trip : fillAirportCoordinatesForTrip(trip)
      ));
      setProgress({ label: t("解析行程"), current: 1, total: 1 });
      const baselineTrips = existingTrips.length > 0 ? existingTrips : filterActiveTrips(await db.entities.Trip.list('-date'));
      const { unique, duplicates } = findDuplicateTrips(parsed, baselineTrips);
      setPreview(unique);
      setDuplicatePreview(duplicates);
      if (parsed.length === 0) setError(t("沒有找到可匯入的行程，請檢查欄位次序與 Tab 分隔。"));
    } catch (parseError) {
      console.error('Failed to parse trip text:', parseError);
      setError(parseError.message || t("解析失敗，請檢查文字格式。"));
    } finally {
      setProgress(null);
      setImporting(false);
    }
  };

  const handleImport = async () => {
    if (preview.length === 0) return;
    setImporting(true);
    setError('');
    setProgress({ label: t("匯入行程"), current: 0, total: preview.length });
    try {
      for (let i = 0; i < preview.length; i++) {
        await db.entities.Trip.create(preview[i]);
        setProgress({ label: t("匯入行程"), current: i + 1, total: preview.length });
      }
      setDone(true);
      onImported();
    } catch (importError) {
      console.error('Failed to import parsed trips:', importError);
      setError(importError.message || t("匯入失敗，請稍後再試。"));
    } finally {
      setImporting(false);
      setProgress(null);
    }
  };

  const footer = done ? (
    <Button onClick={onClose} className="w-full">{t("完成")}</Button>
  ) : (
    <div className="grid grid-cols-2 gap-3">
      <Button variant="outline" onClick={onClose}>{t("取消")}</Button>
      {preview.length === 0
        ? <Button onClick={handleParse} disabled={!text.trim() || importing}>{importing ? t("解析中…") : t("解析預覽")}</Button>
        : <Button onClick={handleImport} disabled={importing}>{importing ? t("匯入中…") : t("匯入 {0} 筆", { 0: preview.length })}</Button>}
    </div>
  );

  return (
    <ResponsiveTaskSurface title={t("文字匯入")} description={t("貼上試算表、舊版格式、Eurail JSON 或 Jorudan 轉乘結果。")} onClose={onClose} size="md" busy={importing} footer={footer} bodyClassName="p-4 sm:p-5">
      {done ? (
        <div className="flex min-h-64 flex-col items-center justify-center px-6 text-center">
          <span className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-app-success/12 text-app-success"><CheckCircle2 className="h-6 w-6" aria-hidden="true" /></span>
          <h3 className="text-[17px] font-semibold text-app-fg">{t("匯入完成")}</h3>
          <p className="mt-2 text-[14px] text-app-secondary">{t("已成功加入")} {preview.length} {t("筆行程。")}</p>
        </div>
      ) : (
        <div className="space-y-4">
          {error && <p role="alert" className="rounded-xl bg-app-danger/10 px-3 py-2.5 text-[13px] leading-relaxed text-app-danger">{t(error)}</p>}
          <div className="rounded-2xl bg-app-fg/[0.045] p-4 text-[12px] leading-relaxed text-app-secondary">
            <p>{t("支援交通、住宿與觀光格式。欄位以 Tab 分隔；也可直接貼上 Eurail timetable JSON 或 Jorudan 轉乘文字。Jorudan 的「降車不要」連續路段會合併為一筆行程。")}</p>
            <details className="mt-2">
              <summary className="min-h-9 cursor-pointer font-semibold text-app-accent">{t("查看格式範例")}</summary>
              <div className="mt-2 space-y-2 overflow-x-auto">
                <code className="block min-w-max rounded-lg bg-app-bg/60 p-2 text-[12px] text-app-secondary">{t("日期　星期　住宿/觀光　名稱　房型/票種　距離km　貨幣　費用　備註")}</code>
                <code className="block min-w-max rounded-lg bg-app-bg/60 p-2 text-[12px] text-app-secondary">{t("日期　星期　類型　服務名　出發站　出發時間　→　到達站　到達時間　乘車時間　路線　座席　距離km　貨幣　費用　備註")}</code>
              </div>
            </details>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="text-import-source" className="text-[13px] font-medium text-app-secondary">{t("行程文字")}</label>
            <Textarea id="text-import-source" value={text} onChange={event => { setText(event.target.value); setPreview([]); setDuplicatePreview([]); }} placeholder={t("在這裡貼上行程文字…")} className="min-h-40 font-mono text-[13px]" />
          </div>

          {preview.length > 0 && (
            <section aria-labelledby="import-preview-title">
              <h3 id="import-preview-title" className="mb-2 text-[13px] font-semibold text-app-secondary">{t("預覽（")}{preview.length} {t("筆）")}</h3>
              <div className="app-scrollbar max-h-56 space-y-1.5 overflow-y-auto rounded-2xl border border-app-separator/25 p-2">
                {preview.map((trip, index) => (
                  <div key={`${trip.date}-${trip.service_name}-${index}`} className="rounded-xl bg-app-fg/[0.045] px-3 py-2.5 text-[12px] text-app-secondary">
                    <span className="font-semibold text-app-fg">{trip.date}</span><span className="mx-1.5 text-app-tertiary">·</span>{categoryLabel(trip.category)}<span className="mx-1.5 text-app-tertiary">·</span>{trip.departure_station} → {trip.arrival_station}
                    {trip.service_name && <span className="ml-1">（{trip.service_name}）</span>}{formatFare(trip) && <span className="ml-1">{formatFare(trip)}</span>}
                  </div>
                ))}
              </div>
            </section>
          )}

          {progress && (
            <div className="space-y-2 rounded-xl bg-app-fg/[0.045] p-3" role="status">
              <div className="flex items-center justify-between text-[12px] text-app-secondary"><span>{t(progress.label)}</span><span className="tabular-nums">{progress.current}/{progress.total}</span></div>
              <Progress value={progressValue} className="bg-app-fg/10 [&>div]:bg-app-accent" />
            </div>
          )}
          {duplicatePreview.length > 0 && <p role="status" className="rounded-xl bg-app-warning/10 px-3 py-2.5 text-[12px] leading-relaxed text-app-warning">{t("已略過")} {duplicatePreview.length} {t("筆重複行程：")}{duplicatePreview.slice(0, 3).map(trip => `${trip.date || ''} ${trip.service_name || ''}`.trim()).filter(Boolean).join('、')}{duplicatePreview.length > 3 ? '…' : ''}</p>}
        </div>
      )}
    </ResponsiveTaskSurface>
  );
}
