import { t } from '@/lib/i18n.js';
import { useLanguage } from '@/lib/LanguageContext';
import { useMemo, useRef, useState } from 'react';
import db from '@/api/localDb';
import ResponsiveTaskSurface from '../design/ResponsiveTaskSurface';
import { Button as LegacyButton } from '../ui/button';
import { convertRailJourney, tripScheduleKey, withExistingStationNames } from '../../lib/railJourney.js';
import { findDuplicateTrips } from '../../lib/importDuplicate.js';
import { generateRailRouteFiles } from '../../lib/railTripRoutes.js';
import { eurailOnlyOption } from '../../lib/railPlanner/workflow.js';
import { JourneyCard } from './JourneyCard';

const Button = /** @type {import('react').ComponentType<any>} */ (LegacyButton);

export default function RailSaveDialog({ payload, context, trips, settings, onClose, onSaved, onReload }) {
  useLanguage();
  const [title, setTitle] = useState(context?.originalTrips?.[0]?.trip_name ?? context?.record?.title ?? '');
  const [overrides, setOverrides] = useState({});
  const [allowDuplicates, setAllowDuplicates] = useState(false);
  const [saving, setSaving] = useState(false);
  const [routing, setRouting] = useState(false);
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState(false);
  const [locked, setLocked] = useState(false);
  const requestRef = useRef(null);
  const preview = useMemo(() => {
    try { return { entries: withExistingStationNames(convertRailJourney(payload.journey, settings, overrides), trips, context?.record, settings), error: '' }; }
    catch (conversionError) { return { entries: [], error: conversionError.message }; }
  }, [payload, settings, overrides, trips, context]);
  const [offsetFields] = useState(() => preview.entries.flatMap(entry => entry.issues));
  const originals = context?.originalTrips || [];
  const originalIds = new Set(originals.map(trip => trip.id));
  const duplicateCount = findDuplicateTrips(preview.entries.map(entry => entry.trip), trips.filter(trip => !trip.trashed_at && !originalIds.has(trip.id))).duplicates.length;
  const isRetained = entry => context?.record?.entries.some(previous => previous.leg_key === entry.legKey && previous.schedule_key === tripScheduleKey(entry.trip));
  const retained = preview.entries.filter(isRetained).length;
  const issues = preview.entries.flatMap(entry => entry.issues);
  const groupNames = [...new Set(trips.filter(trip => !trip.trashed_at && !trip._shared).map(trip => trip.trip_name).filter(Boolean))];

  const save = async () => {
    setLocked(true);
    setSaving(true);
    setError('');
    if (!requestRef.current) {
      // New trips reuse a previous trip's route between the same stops, else get
      // a generated road or rail route; retained trips keep their own route file.
      setRouting(true);
      const newEntries = preview.entries.filter(entry => !isRetained(entry));
      const routeFiles = await generateRailRouteFiles(payload.journey, newEntries.map(entry => entry.legKey), {
        uploadFile: file => db.integrations.Core.UploadFile({ file }), previousTrips: trips, settings,
        stationNames: Object.fromEntries(newEntries.map(entry => [entry.legKey,
          { departure: entry.trip.departure_station, arrival: entry.trip.arrival_station }])),
      }).finally(() => setRouting(false));
      requestRef.current = {
        operationId: crypto.randomUUID(), payload, tripName: title, timezoneOverrides: overrides, allowDuplicates, routeFiles,
        ...(context?.record ? { journeyId: context.record.id, expectedJourneyVersion: context.record.updated_date } : {}),
        ...(context?.replaceTripId ? { replaceTripId: context.replaceTripId } : {}),
        expectedTrips: originals.map(trip => ({ id: trip.id, version: trip.updated_date || trip.created_date })),
      };
    }
    try {
      const result = await db.railJourneys.save(requestRef.current);
      onSaved(result);
    } catch (saveError) {
      setError(saveError.message || t("儲存失敗，請使用相同操作重試。"));
      setConflict(saveError.status === 409 || saveError.statusCode === 409);
      if (saveError.status === 400 || saveError.statusCode === 400) { requestRef.current = null; setLocked(false); }
    } finally { setSaving(false); }
  };

  return (
    <ResponsiveTaskSurface title={context ? t("預覽列車變更") : t("加入行程")}
      description={t("確認完整路線及時區後儲存。取消不會更改已儲存的行程。")}
      onClose={() => { if (!saving) onClose(); }} size="wide" busy={saving}
      className="rail-planner-page" bodyClassName="p-4 sm:p-5"
      footer={<div className="flex flex-wrap justify-end gap-2">
        <Button variant="outline" onClick={onClose} disabled={saving}>{t("取消")}</Button>
        {conflict ? <Button onClick={onReload}>{t("重新載入行程")}</Button> : <Button onClick={save}
          disabled={saving || !preview.entries.length || Boolean(preview.error) || issues.length > 0 || (duplicateCount > 0 && !allowDuplicates)}>
          {routing ? t("產生路線中…") : saving ? t("儲存中…") : locked ? t("重試相同儲存操作") : context ? t("套用變更") : t("加入行程")}
        </Button>}
      </div>}
    >
      <div className="space-y-4">
        <label className="block text-sm font-semibold">{t("行程名稱（選填）")}
          <input className="mt-2 min-h-11 w-full rounded-lg border border-app-separator/40 bg-app-bg px-3 text-app-fg"
            list="rail-group-names" value={title} maxLength={80} disabled={locked} onChange={event => setTitle(event.target.value)} />
          <datalist id="rail-group-names">{groupNames.map(name => <option key={name} value={name} />)}</datalist>
        </label>
        <p className="text-sm text-app-secondary">{t("保留")} {retained} {t("筆 · 新增")} {preview.entries.length - retained} {t("筆 · 移至垃圾桶")} {originals.length - retained} {t("筆")}</p>
        {originals.length > retained && <p className="rounded-lg bg-app-fg/5 p-3 text-sm text-app-secondary">{t("替換的列車會建立新項目；原有座位、訂位確認書及路線檔案保留在垃圾桶的原項目。")}</p>}
        {preview.entries.map(entry => <div key={entry.legIndex} className="rounded-lg border border-app-separator/30 p-3 text-sm">
          <strong>{entry.trip.service_name}</strong>
          <span className="ml-2 text-app-secondary">{entry.trip.category}</span>
          <p>{entry.trip.date} {entry.trip.departure_time} → {entry.trip.arrival_time}{entry.trip.arrival_day_offset ? t("（+{0} 日）", { 0: entry.trip.arrival_day_offset }) : ''}</p>
          <p className="text-app-secondary">{entry.trip.departure_station}（UTC{entry.trip.departure_tz_offset ?? '？'}） → {entry.trip.arrival_station}（UTC{entry.trip.arrival_tz_offset ?? '？'}）</p>
          {offsetFields.filter(issue => issue.key.startsWith(`${entry.legIndex}:`)).map(issue => <label key={issue.key} className="mt-2 block text-app-danger">{issue.station}：{issue.reason}
            <input className="ml-2 w-24 rounded border border-app-separator bg-app-bg p-2 text-app-fg" type="number" min="-14" max="14" step="0.25"
              aria-label={`${issue.station} ${issue.side === 'departure' ? t("出發") : t("到達")} UTC 偏移`}
              value={overrides[issue.key] ?? ''} disabled={locked} onChange={event => setOverrides(previous => ({ ...previous, [issue.key]: event.target.value }))} />
            {issue.options.length > 1 && <span>{t("可用偏移：")}{issue.options.join(' / ')}</span>}
          </label>)}
        </div>)}
        {duplicateCount > 0 && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={allowDuplicates} disabled={locked} onChange={event => setAllowDuplicates(event.target.checked)} />{t("已有")} {duplicateCount} {t("筆相同列車，仍然加入完整路線")}</label>}
        {(error || preview.error) && <p role="alert" className="text-sm text-app-danger">{error || preview.error}</p>}
        <JourneyCard journey={payload.journey} index={0} closeStations={eurailOnlyOption(payload.settings, payload.settings.closeStations)}
          eurostarMinutes={payload.settings.eurostarMinutes} searchDate={payload.searchDate} expandedByDefault />
      </div>
    </ResponsiveTaskSurface>
  );
}
