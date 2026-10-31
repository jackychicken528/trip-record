import { t } from '@/lib/i18n.js';
import { useLanguage } from '@/lib/LanguageContext';
import { useEffect, useRef, useState } from 'react';
import db from '@/api/localDb';
import { linkedJourneyIsCurrent, standaloneJourney } from '../../lib/railJourney.js';
import { resolveRailStation } from '../../lib/railStations.js';
import { adjustRailTrain, loadRailAlternatives, savedJourneySource } from '../../lib/railPlanner/workflow.js';
import { useUnsavedChanges } from '../../lib/UnsavedChangesContext';
import ResponsiveTaskSurface from '../design/ResponsiveTaskSurface';
import { Button as LegacyButton } from '../ui/button';
import { StationField } from './StationField';
import { TrainPickerModal } from './JourneyRows';
import RailSaveDialog from './RailSaveDialog';
import '../../pages/RailPlanner.css';

const Button = /** @type {import('react').ComponentType<any>} */ (LegacyButton);
const DEFAULT_SETTINGS = { minChangeTime: 1, closeStations: true, eurostarMinutes: 60,
  excludeOutOfPass: false, londonOptimization: true };

export default function RailTripAlternatives({ tripId, onClose, onSaved }) {
  useLanguage();
  const [stage, setStage] = useState('loading');
  const [editor, setEditor] = useState(null);
  const [picker, setPicker] = useState(null);
  const [replacement, setReplacement] = useState(null);
  const [error, setError] = useState('');
  const [resolutionMessage, setResolutionMessage] = useState('');
  const [originalTrip, setOriginalTrip] = useState(null);
  const [origin, setOrigin] = useState(null);
  const [destination, setDestination] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);
  const abortRef = useRef(null);
  const { setDirty } = useUnsavedChanges();

  useEffect(() => {
    setDirty(stage === 'preview' || stage === 'adjusting');
    return () => setDirty(false);
  }, [stage, setDirty]);

  function showAlternatives(nextEditor) {
    setEditor(nextEditor);
    setError('');
    setStage('picker');
    void loadRailAlternatives(nextEditor.payload.journey, nextEditor.index, {
      abortRef, lastSearch: nextEditor.lastSearch, setTrainPicker: setPicker, setError,
    });
  }

  function standaloneEditor(trip, start, end, trips, settings) {
    const journey = standaloneJourney(trip, start, end);
    const payload = { journey, origin: start, destination: end, vias: [], searchDate: trip.date, settings: DEFAULT_SETTINGS };
    return { payload, index: 0, trips, settings,
      context: { replaceTripId: trip.id, originalTrips: [trips.find(item => item.id === trip.id)] },
      lastSearch: { origin: start, destination: end, vias: [], requestedVias: [], date: trip.date,
        time: trip.departure_time, ...DEFAULT_SETTINGS } };
  }

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    abortRef.current = controller;
    setStage('loading');
    setPicker(null);
    setError('');
    async function load() {
      const [trips, preferences] = await Promise.all([
        db.entities.Trip.list('-date'), db.entities.TripSettings.list('-created_date', 1),
      ]);
      if (!active) return;
      const trip = trips.find(item => item.id === tripId && !item.trashed_at && !item._shared);
      if (!trip) throw new Error(t("找不到可編輯的列車行程。"));
      const settings = preferences[0] || null;
      const record = trip.rail_journey_id ? await db.entities.RailJourney.get(trip.rail_journey_id) : null;
      if (!active) return;
      const entry = record?.entries?.find(item => item.trip_id === tripId);
      const leg = record?.journey?.legs?.[entry?.leg_index];
      if (record && linkedJourneyIsCurrent(record, trips) && leg?.start?.id && leg?.end?.id) {
        const prefs = { ...DEFAULT_SETTINGS, ...record.settings, source: savedJourneySource(record.settings, record.journey) };
        showAlternatives({ payload: { ...record, settings: prefs }, index: entry.leg_index, trips, settings,
          context: { record, originalTrips: record.entries.map(item => trips.find(trip => trip.id === item.trip_id)) },
          lastSearch: { origin: record.origin, destination: record.destination, vias: record.vias || [],
            requestedVias: record.vias || [], date: record.searchDate, ...prefs } });
        return;
      }
      setOriginalTrip({ ...trip });
      setEditor({ trips, settings });
      const [start, end] = await Promise.all([
        resolveRailStation(trip, 'departure', { signal: controller.signal }),
        resolveRailStation(trip, 'arrival', { signal: controller.signal }),
      ]);
      if (!active) return;
      setOrigin(start);
      setDestination(end);
      if (!trip.rail_journey_id && start && end) {
        try {
          showAlternatives(standaloneEditor(trip, start, end, trips, settings));
          return;
        } catch (validationError) { setError(validationError.message); }
      }
      setResolutionMessage(trip.rail_journey_id
        ? t("原路線有列車已修改、移除或缺少連結資料；請確認車站及時間，以單一列車調整。")
        : t("未能唯一配對原車站或時間不完整，請在此確認後搜尋。"));
      setStage('resolve');
    }
    load().catch(loadError => {
      if (active && loadError.name !== 'AbortError') {
        setError(loadError.message || t("無法載入替代列車。"));
        setStage('error');
      }
    });
    return () => { active = false; abortRef.current?.abort(); };
  }, [tripId, reloadKey]);

  async function choose(alternative, direction) {
    setStage('adjusting');
    setError('');
    let adjusted;
    const success = await adjustRailTrain(editor.payload.journey, editor.index, alternative, direction, undefined, {
      abortRef, lastSearch: editor.lastSearch, ...editor.payload.settings, setError,
      setEditingJourney: journey => { adjusted = journey; },
    });
    if (abortRef.current?.signal.aborted) return;
    if (success) { setReplacement(adjusted); setStage('preview'); }
    else setStage('picker');
  }

  if (stage === 'preview') return <RailSaveDialog payload={{ ...editor.payload, journey: replacement }}
    context={editor.context} trips={editor.trips} settings={editor.settings}
    onClose={() => setStage('picker')} onSaved={result => { setDirty(false); onSaved(result); }}
    onReload={() => setReloadKey(key => key + 1)} />;

  if (stage === 'picker' && picker) return <TrainPickerModal picker={{ ...picker, error: error || picker.error }}
    eurostarMinutes={editor.payload.settings.eurostarMinutes} searchDate={editor.lastSearch.date}
    onClose={onClose} onSelect={choose} />;

  return <ResponsiveTaskSurface title={t("較早／較晚列車")} onClose={onClose} className="rail-planner-page"
    bodyClassName="p-4 sm:p-5" size={stage === 'resolve' ? 'md' : 'wide'}
    description={stage === 'resolve' ? resolutionMessage : t("使用原列車的出發站及到達站搜尋直達班次。")}>
    {stage === 'resolve' ? <form className="grid gap-4" onSubmit={event => {
      event.preventDefault();
      try { showAlternatives(standaloneEditor(originalTrip, origin, destination, editor.trips, editor.settings)); }
      catch (validationError) { setError(validationError.message); }
    }}>
      <StationField label={t("出發站")} inputId="alternative-origin" initialQuery={originalTrip.departure_station} selected={origin} onSelect={setOrigin} />
      <StationField label={t("到達站")} inputId="alternative-destination" initialQuery={originalTrip.arrival_station} selected={destination} onSelect={setDestination} />
      {[['出發日期', 'date', 'date'], ['原出發時間', 'departure_time', 'time'], ['原到達時間', 'arrival_time', 'time'],
        ['到達日偏移', 'arrival_day_offset', 'number']].map(([label, field, type]) => <label key={field} className="field">
        <span>{t(label)}</span><input type={type} aria-label={t(label)} required min={type === 'number' ? '0' : undefined}
          value={originalTrip[field] || (type === 'number' ? 0 : '')}
          onChange={event => setOriginalTrip(trip => ({ ...trip, [field]: event.target.value }))} />
      </label>)}
      <Button type="submit" disabled={!origin || !destination}>{t("搜尋此列車的較早／較晚班次")}</Button>
    </form> : stage !== 'error' && <p role="status">{stage === 'adjusting' ? t("正在重建受影響的連接…") : t("正在載入替代列車…")}</p>}
    {error && <p role="alert" className="mt-3 text-app-danger">{t(error)}</p>}
    {stage === 'error' && <Button onClick={() => setReloadKey(key => key + 1)}>{t("重試")}</Button>}
  </ResponsiveTaskSurface>;
}
