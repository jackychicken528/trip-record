import { t, categoryLabel } from '@/lib/i18n.js';
import { useLanguage } from '@/lib/LanguageContext';
import db from '@/api/localDb';
import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { Button as LegacyButton } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { CheckCircle2, MapPinned, Search, Upload, Trash2 } from 'lucide-react';

import { getCategories, getTransportTypes, getTripTransportType, isAccommodationCategory, isAttractionCategory, isSpecialCategory, calcDurationMinutes, formatDuration, parseFareCurrency } from '../lib/tripHelpers';
import { lookupStationCoordinates } from '../lib/locationLookup';
import { findReusablePlaceCoordinates, normalizePlaceName } from '../lib/placeCoordinateReuse';
import { createGeneratedRouteFileName, resolveTripDistanceKm, ROUTE_MODES } from '../lib/routeBuilder';
import { formatTimeInput, normalizeTimeInput } from '../lib/timeInput';
import {
  getTripEditableData,
  getTripFormUpdates,
  getTripStationMatchDirection,
  prepareTripFormData,
  resolveReusableTripDistanceKm,
  resolveReusableTripRoute,
  serializeTripFormData,
  validateTripForm,
} from '../lib/tripFormData';
import PlaceLocationPickerModal from './PlaceLocationPickerModal';
import RouteBuilderModal from './RouteBuilderModal';
import FormSection from './design/FormSection';
import DisclosureSection from './design/DisclosureSection';
import ResponsiveTaskSurface from './design/ResponsiveTaskSurface';
import { useUnsavedChanges } from '../lib/UnsavedChangesContext';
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

const Button = /** @type {import('react').ComponentType<any>} */ (LegacyButton);

export default function TripForm({ trip, settings, trips = [], onClose, onSave, onAutoSave, onRetrySave, inline = false }) {
  useLanguage();
  const transportTypes = getTransportTypes(settings);
  const categories = getCategories(settings);
  const subtypeOptions = transportTypes.flatMap(main => main.subtypes.map(subtype => ({ ...subtype, main_name: main.name, main_id: main.id })));
  const { setDirty } = useUnsavedChanges();

  const [form, setForm] = useState(() => {
    const data = {
      trip_name: '',
      date: '', category: categories[0]?.name || '普通', category_id: trip ? '' : categories[0]?.id || '', main_category_id: trip ? '' : categories[0]?.main_id || '', service_name: '',
      departure_station: '', departure_time: '', departure_tz_offset: '',
      departure_country: '',
      arrival_station: '', arrival_time: '', arrival_day_offset: '', arrival_tz_offset: '',
      arrival_country: '',
      seat_class: '', car_number: '', row_number: '', seat_number: '',
      route: '', vehicle_model: '', distance_km: '', fare_currency: '', fare: '', notes: '',
      booking_pdf_url: '', kml_url: '',
      booking_pdf_file_name: '', booking_pdf_stored_file_name: '',
      kml_file_name: '', kml_stored_file_name: '',
      departure_lat: '', departure_lng: '', arrival_lat: '', arrival_lng: '',
      ...getTripEditableData(trip || {}),
    };
    if (!data.fare_currency && data.fare) {
      const parsed = parseFareCurrency(data.fare);
      if (parsed.fare_currency) Object.assign(data, parsed);
    }
    Object.keys(data).forEach(key => { if (data[key] == null) data[key] = ''; });
    const type = getTripTransportType(data, settings);
    if (!data.category_id && type.subtype?.id && !type.subtype.id.startsWith('orphan-')) data.category_id = type.subtype.id;
    if (!data.main_category_id && type.main?.id && type.main.id !== 'main-unclassified') data.main_category_id = type.main.id;
    return data;
  });
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState({});
  const [uploadError, setUploadError] = useState('');
  const [uploadingPdf, setUploadingPdf] = useState(false);
  const [uploadingKml, setUploadingKml] = useState(false);
  const [autoReusedFrom, setAutoReusedFrom] = useState(null);
  const [routeBuilderOpen, setRouteBuilderOpen] = useState(false);
  const [placeLocationPickerOpen, setPlaceLocationPickerOpen] = useState(false);
  const [generatedRouteMode, setGeneratedRouteMode] = useState(null);
  const [coordLookupMsg, setCoordLookupMsg] = useState('');
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);
  const [saveError, setSaveError] = useState('');
  const placeCoordinateLookupKeyRef = useRef('');
  const initialFormSnapshotRef = useRef(JSON.stringify(form));
  const lastQueuedDataRef = useRef(prepareTripFormData(form, { isSpecial: isSpecialCategory(form, settings), isUpdate: true }));
  const saveRevisionRef = useRef(0);
  const locallyEditedFieldsRef = useRef(new Set());
  const lastReceivedDataRef = useRef({ ...lastQueuedDataRef.current });
  const mountedRef = useRef(false);

  const isSpecial = isSpecialCategory(form, settings);
  const isAccommodation = isAccommodationCategory(form, settings);
  const isAttraction = isAttractionCategory(form, settings);
  const selectedCategoryId = form.category_id || subtypeOptions.find(subtype => subtype.name === form.category)?.id;
  const unlistedCategory = form.category && !subtypeOptions.some(subtype => subtype.id === selectedCategoryId);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const matchingStationTrips = trips
    .filter(t => t.id !== trip?.id)
    .map(t => ({
      trip: t,
      direction: getTripStationMatchDirection(t, form.departure_station, form.arrival_station),
    }))
    .filter(match => match.direction);

  // Auto-reuse missing route data when both stations match an existing trip.
  useEffect(() => {
    if (isSpecial || matchingStationTrips.length === 0) return;

    const reusableKmlMatch = matchingStationTrips.find(match => match.trip.kml_url);
    const reusableRouteMatch = matchingStationTrips.find(match => String(match.trip.route || '').trim());
    if (!reusableKmlMatch && !reusableRouteMatch) return;

    setForm(previous => ({
      ...previous,
      ...(previous.kml_url || !reusableKmlMatch ? {} : {
        kml_url: reusableKmlMatch.trip.kml_url,
        kml_file_name: previous.kml_file_name || reusableKmlMatch.trip.kml_file_name || '',
        kml_stored_file_name: previous.kml_stored_file_name || reusableKmlMatch.trip.kml_stored_file_name || '',
        distance_km: resolveReusableTripDistanceKm(previous.distance_km, reusableKmlMatch.trip.distance_km),
      }),
      route: reusableRouteMatch
        ? resolveReusableTripRoute(previous.route, reusableRouteMatch.trip.route, reusableRouteMatch.direction)
        : previous.route,
    }));
    if (reusableKmlMatch) setAutoReusedFrom(reusableKmlMatch.trip);
  }, [form.departure_station, form.arrival_station]);

  const autoFillCoords = useCallback(async () => {
    const dep = lookupStationCoordinates(form.departure_station);
    const arr = lookupStationCoordinates(form.arrival_station);
    const updates = {};
    const filled = [];
    const skipped = [];

    if (dep) {
      if (!form.departure_lat) updates.departure_lat = String(dep.lat);
      if (!form.departure_lng) updates.departure_lng = String(dep.lng);
      filled.push(t("出發：{0}", { 0: dep.airport.iata }));
    } else if (form.departure_station?.trim()) {
      skipped.push(t("出發站"));
    }

    if (arr) {
      if (!form.arrival_lat) updates.arrival_lat = String(arr.lat);
      if (!form.arrival_lng) updates.arrival_lng = String(arr.lng);
      filled.push(t("到達：{0}", { 0: arr.airport.iata }));
    } else if (form.arrival_station?.trim()) {
      skipped.push(t("到達站"));
    }

    if (Object.keys(updates).length > 0) {
      setForm(prev => ({ ...prev, ...updates }));
    }

    if (filled.length === 0 && skipped.length === 0) {
      setCoordLookupMsg(t("請先填入出發站或到達站。"));
    } else if (filled.length === 0) {
      setCoordLookupMsg(t("找不到 {0} 的離線機場資料，請手動填入座標。", { 0: skipped.join('、') }));
    } else if (skipped.length > 0) {
      setCoordLookupMsg(t("已填入 {0}；{1} 未匹配。", { 0: filled.join('、'), 1: skipped.join('、') }));
    } else if (Object.keys(updates).length === 0) {
      setCoordLookupMsg(t("已找到 {0}；現有座標已保留。", { 0: filled.join('、') }));
    } else {
      setCoordLookupMsg(t("已填入 {0} 的座標。", { 0: filled.join('、') }));
    }
  }, [form.departure_station, form.arrival_station, form.departure_lat, form.departure_lng, form.arrival_lat, form.arrival_lng]);

  const trackSave = promise => {
    const revision = ++saveRevisionRef.current;
    setSaving(true);
    setSaveError('');
    promise.then(() => {
      if (mountedRef.current && revision === saveRevisionRef.current) {
        setSaving(false);
        setSaveError('');
      }
    }).catch(error => {
      if (mountedRef.current && revision === saveRevisionRef.current) {
        setSaving(false);
        setSaveError(error.message || t("儲存失敗，請稍後再試。"));
      }
    });
  };

  useEffect(() => {
    if (!trip?.id || trip._shared) return;
    const { updates, errors: nextErrors } = getTripFormUpdates(form, lastQueuedDataRef.current, { isSpecial });
    setErrors(nextErrors);
    if (!Object.keys(updates).length) return;
    Object.assign(lastQueuedDataRef.current, updates);
    Object.keys(updates).forEach(key => locallyEditedFieldsRef.current.add(key));
    trackSave(onAutoSave(trip.id, updates));
  }, [form, isSpecial, onAutoSave, trip?.id, trip?._shared]);

  // Refresh untouched fields after polling or reopening while an earlier save
  // finishes, without replacing newer local input with an older response.
  useEffect(() => {
    if (!trip?.id) return;
    const received = prepareTripFormData(trip, { isSpecial: isSpecialCategory(trip, settings), isUpdate: true });
    const current = prepareTripFormData(form, { isSpecial, isUpdate: true });
    const synced = {};
    Object.entries(received).forEach(([key, value]) => {
      if (locallyEditedFieldsRef.current.has(key)) {
        if ((value ?? null) === (lastQueuedDataRef.current[key] ?? null)) locallyEditedFieldsRef.current.delete(key);
        return;
      }
      if ((current[key] ?? null) !== (lastReceivedDataRef.current[key] ?? null)) return;
      if ((value ?? null) === (current[key] ?? null)) return;
      synced[key] = value ?? '';
      lastQueuedDataRef.current[key] = value;
    });
    lastReceivedDataRef.current = received;
    if (Object.keys(synced).length) setForm(previous => ({ ...previous, ...synced }));
  }, [trip]);

  const hasUnsavedChanges = initialFormSnapshotRef.current !== null && JSON.stringify(form) !== initialFormSnapshotRef.current;

  useEffect(() => {
    setDirty(trip?.id ? Boolean(saveError) || Object.keys(errors).length > 0 : hasUnsavedChanges);
  }, [errors, hasUnsavedChanges, saveError, setDirty, trip?.id]);

  useEffect(() => () => setDirty(false), [setDirty]);

  useEffect(() => {
    if (!isSpecial || !form.service_name?.trim()) {
      placeCoordinateLookupKeyRef.current = '';
      return;
    }

    const lookupKey = `${form.category}:${normalizePlaceName(form.service_name)}`;
    if (placeCoordinateLookupKeyRef.current === lookupKey) return;

    // A partial or complete coordinate entry may be intentional; never mix or overwrite it.
    const hasLatitude = form.departure_lat !== '' && form.departure_lat !== null && form.departure_lat !== undefined;
    const hasLongitude = form.departure_lng !== '' && form.departure_lng !== null && form.departure_lng !== undefined;
    if (hasLatitude || hasLongitude) {
      placeCoordinateLookupKeyRef.current = lookupKey;
      return;
    }

    const reusable = findReusablePlaceCoordinates(trips, {
      serviceName: form.service_name,
      category: form.category,
      categoryAliases: isSpecial ? getTripTransportType(form, settings).subtype?.legacy_names || [] : [],
      categoryId: isSpecial ? form.category_id : '',
      mainCategoryId: isSpecial ? form.main_category_id : '',
      excludeId: trip?.id,
    });
    if (!reusable) return;

    placeCoordinateLookupKeyRef.current = lookupKey;
    setForm(prev => ({
      ...prev,
      departure_lat: String(reusable.lat),
      departure_lng: String(reusable.lng),
    }));
    const sourceDate = reusable.sourceTrip.date ? `${reusable.sourceTrip.date} ` : '';
    setCoordLookupMsg(t('已沿用 {0}同名{1}的座標；名稱保持不變。', { 0: sourceDate, 1: isAccommodation ? t('住宿') : t('景點') }));
  }, [form.category, form.service_name, form.departure_lat, form.departure_lng, isAccommodation, isSpecial, trip?.id, trips]);

  const set = (key, val) => {
    setForm(prev => ({ ...prev, [key]: val }));
    if (errors[key]) setErrors(prev => ({ ...prev, [key]: null }));
    if (['departure_station', 'arrival_station', 'departure_lat', 'departure_lng', 'arrival_lat', 'arrival_lng'].includes(key)) {
      setCoordLookupMsg('');
    }
  };

  const selectCategory = subtypeId => {
    const selected = subtypeOptions.find(subtype => subtype.id === subtypeId);
    if (!selected) return;
    setForm(previous => ({
      ...previous,
      category: selected.name,
      category_id: selected.id,
      main_category_id: selected.main_id,
    }));
    if (errors.category) setErrors(previous => ({ ...previous, category: null }));
  };

  const computedDuration = useMemo(() => {
    const mins = calcDurationMinutes(
      form.departure_time, form.departure_tz_offset,
      form.arrival_time, form.arrival_day_offset, form.arrival_tz_offset
    );
    return formatDuration(mins);
  }, [form.departure_time, form.departure_tz_offset, form.arrival_time, form.arrival_day_offset, form.arrival_tz_offset]);

  const handleFileUpload = async (e, type) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const setLoading = type === 'pdf' ? setUploadingPdf : setUploadingKml;
    const urlKey = type === 'pdf' ? 'booking_pdf_url' : 'kml_url';
    const originalNameKey = type === 'pdf' ? 'booking_pdf_file_name' : 'kml_file_name';
    const storedNameKey = type === 'pdf' ? 'booking_pdf_stored_file_name' : 'kml_stored_file_name';

    setUploadError('');
    setLoading(true);
    try {
      const upload = await db.integrations.Core.UploadFile({ file });
      const updates = {
        [urlKey]: upload.file_url || '',
        [originalNameKey]: upload.file_name || file.name,
        [storedNameKey]: upload.stored_file_name || '',
      };
      if (!mountedRef.current && trip?.id) {
        await onAutoSave(trip.id, serializeTripFormData(updates, { isUpdate: true }));
        return;
      }
      setForm(prev => ({ ...prev, ...updates }));
      if (type === 'kml') {
        setAutoReusedFrom(null);
        setGeneratedRouteMode(null);
      }
    } catch (error) {
      console.error('File upload failed:', error);
      setUploadError(error.message || t("上傳失敗，請稍後再試"));
    } finally {
      setLoading(false);
      e.target.value = '';
    }
  };

  const clearUpload = (type) => {
    if (type === 'pdf') {
      setForm(prev => ({
        ...prev,
        booking_pdf_url: '',
        booking_pdf_file_name: '',
        booking_pdf_stored_file_name: '',
      }));
      return;
    }
    setForm(prev => ({
      ...prev,
      kml_url: '',
      kml_file_name: '',
      kml_stored_file_name: '',
    }));
    setAutoReusedFrom(null);
    setGeneratedRouteMode(null);
  };

  const handleGeneratedRoute = async ({ mode, geojson, distanceKm, startPoint, endPoint }) => {
    const hadExistingDistance = form.distance_km !== undefined
      && form.distance_km !== null
      && String(form.distance_km).trim() !== '';
    setUploadError('');
    setUploadingKml(true);
    try {
      const fileName = createGeneratedRouteFileName(mode);
      const file = new File([JSON.stringify(geojson)], fileName, { type: 'application/geo+json' });
      const upload = await db.integrations.Core.UploadFile({ file });
      setForm(prev => ({
        ...prev,
        kml_url: upload.file_url || '',
        kml_file_name: upload.file_name || fileName,
        kml_stored_file_name: upload.stored_file_name || '',
        departure_lat: String(startPoint[0]),
        departure_lng: String(startPoint[1]),
        arrival_lat: String(endPoint[0]),
        arrival_lng: String(endPoint[1]),
        distance_km: resolveTripDistanceKm(prev.distance_km, distanceKm),
      }));
      setAutoReusedFrom(null);
      setGeneratedRouteMode(mode);
      setCoordLookupMsg(hadExistingDistance
        ? t("已從地圖更新起點及終點座標；已保留站名及原有里程。")
        : t("已從地圖更新起點、終點座標及路線距離；已保留站名。"));
      setRouteBuilderOpen(false);
    } catch (error) {
      console.error('Generated route upload failed:', error);
      setUploadError(error.message || t("路線檔案儲存失敗，請稍後再試"));
      throw error;
    } finally {
      setUploadingKml(false);
    }
  };

  const handlePlaceLocation = ({ lat, lng }) => {
    setForm(prev => ({
      ...prev,
      departure_lat: String(lat),
      departure_lng: String(lng),
    }));
    setCoordLookupMsg(t("已從 OpenStreetMap 更新座標；名稱保持不變。"));
    setPlaceLocationPickerOpen(false);
  };

  const uploadName = (type) => {
    const name = type === 'pdf' ? form.booking_pdf_file_name : form.kml_file_name;
    if (name) return name;
    const url = type === 'pdf' ? form.booking_pdf_url : form.kml_url;
    if (!url) return '';
    const fallbackName = String(url).split('/').pop() || '';
    try {
      return decodeURIComponent(fallbackName);
    } catch {
      return fallbackName;
    }
  };

  const handleSubmit = async () => {
    if (trip?.id) return;
    const errs = validateTripForm(form, { isSpecial });
    if (Object.keys(errs).length > 0) {
      setErrors(errs);
      const firstField = Object.keys(errs)[0];
      window.requestAnimationFrame(() => document.getElementById(`trip-${firstField}`)?.focus());
      return;
    }
    setSaveError('');
    setSaving(true);
    try {
      const savedTrip = await db.entities.Trip.create(prepareTripFormData(form, { isSpecial }));
      initialFormSnapshotRef.current = JSON.stringify(form);
      setDirty(false);
      onSave(savedTrip);
    } catch (error) {
      console.error('Failed to save trip:', error);
      setSaveError(error.message || t("儲存失敗，請稍後再試。"));
    } finally {
      setSaving(false);
    }
  };

  const inputClass = 'text-app-fg';
  const inputErrorClass = 'border-app-danger/70 bg-app-danger/[0.07] text-app-fg focus-visible:ring-app-danger/25';

  const field = (label, key, type = 'text', placeholder = '', required = false) => {
    const inputId = `trip-${key}`;
    const errorId = `${inputId}-error`;
    const isTime = type === 'time';
    return (
      <div className="space-y-1.5">
        <Label htmlFor={inputId}>{t(label)}{required && <span className="ml-1 text-app-danger" aria-hidden="true">＊</span>}</Label>
        <Input
          id={inputId}
          type={isTime ? 'text' : type}
          value={form[key] ?? ''}
          onChange={event => set(key, isTime ? formatTimeInput(event.target.value) : event.target.value)}
          onBlur={isTime ? event => set(key, normalizeTimeInput(event.target.value)) : undefined}
          placeholder={isTime ? (placeholder || 'HH:MM') : placeholder}
          inputMode={isTime ? 'numeric' : undefined}
          maxLength={isTime ? 5 : undefined}
          pattern={isTime ? '(?:[01]\\d|2[0-3]):[0-5]\\d' : undefined}
          required={required}
          aria-invalid={Boolean(errors[key])}
          aria-describedby={errors[key] ? errorId : undefined}
          className={errors[key] ? inputErrorClass : inputClass}
        />
        {errors[key] && <p id={errorId} role="alert" className="text-[12px] text-app-danger">{errors[key]}</p>}
      </div>
    );
  };

  const countryField = (label, key) => {
    const inputId = `trip-${key}`;
    const errorId = `${inputId}-error`;
    return (
      <div className="space-y-1.5">
        <Label htmlFor={inputId}>{t(label)}</Label>
        <Input
          id={inputId}
          value={form[key] ?? ''}
          onChange={event => set(key, event.target.value.toUpperCase().slice(0, 2))}
          placeholder="HK"
          maxLength={2}
          autoCapitalize="characters"
          aria-invalid={Boolean(errors[key])}
          aria-describedby={errors[key] ? errorId : undefined}
          className={errors[key] ? inputErrorClass : inputClass}
        />
        {errors[key] && <p id={errorId} role="alert" className="text-[12px] text-app-danger">{errors[key]}</p>}
      </div>
    );
  };

  const fareFields = (fareLabel, farePlaceholder) => (
    <div className="grid gap-3 sm:grid-cols-[minmax(100px,0.7fr)_minmax(0,1.3fr)]">
      <div className="space-y-1.5">
        <Label htmlFor="trip-fare_currency">{t("貨幣")}</Label>
        <Input
          id="trip-fare_currency"
          value={form.fare_currency || ''}
          onChange={event => set('fare_currency', event.target.value.toUpperCase().slice(0, 3))}
          placeholder="HKD"
          maxLength={3}
          autoCapitalize="characters"
          aria-invalid={Boolean(errors.fare_currency)}
          aria-describedby={errors.fare_currency ? 'trip-fare_currency-error' : undefined}
          className={errors.fare_currency ? inputErrorClass : inputClass}
        />
        {errors.fare_currency && <p id="trip-fare_currency-error" role="alert" className="text-[12px] text-app-danger">{errors.fare_currency}</p>}
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="trip-fare">{fareLabel}</Label>
        <Input id="trip-fare" inputMode="decimal" value={form.fare || ''} onChange={event => set('fare', event.target.value)} placeholder={farePlaceholder} />
      </div>
    </div>
  );

  const closeImmediately = () => {
    setShowDiscardConfirm(false);
    setDirty(false);
    onClose();
  };
  const requestClose = () => !trip?.id && hasUnsavedChanges ? setShowDiscardConfirm(true) : closeImmediately();

  if (routeBuilderOpen) {
    return (
      <RouteBuilderModal
        initialStart={[form.departure_lat, form.departure_lng]}
        initialEnd={[form.arrival_lat, form.arrival_lng]}
        initialStartName={form.departure_station}
        initialEndName={form.arrival_station}
        onClose={() => setRouteBuilderOpen(false)}
        onUseRoute={handleGeneratedRoute}
      />
    );
  }

  if (placeLocationPickerOpen) {
    return (
      <PlaceLocationPickerModal
        placeName={form.service_name}
        category={form.category}
        isAccommodation={isAccommodation}
        initialPoint={[form.departure_lat, form.departure_lng]}
        onClose={() => setPlaceLocationPickerOpen(false)}
        onUseLocation={handlePlaceLocation}
      />
    );
  }

  const pdfAttachment = (
    <div className="flex min-h-12 flex-wrap items-center gap-3 rounded-xl bg-app-fg/[0.04] p-3">
      <span className="min-w-0 flex-1 text-[13px] font-medium text-app-fg">{t("訂位確認書")}</span>
      {form.booking_pdf_url ? (
        <>
          <span className="inline-flex min-w-0 flex-1 items-center gap-1.5 text-[12px] text-app-success" title={uploadName('pdf')}>
            <CheckCircle2 className="h-4 w-4 flex-none" aria-hidden="true" />
            <span className="truncate">{uploadName('pdf') || t("已上傳 PDF")}</span>
          </span>
          <Button type="button" size="sm" variant="ghost" className="text-app-danger" onClick={() => clearUpload('pdf')}><Trash2 aria-hidden="true" />{t("移除")}</Button>
        </>
      ) : (
        <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-xl border border-app-separator/40 bg-app-surface px-3 text-[13px] font-semibold text-app-fg hover:bg-app-fg/[0.06]">
          <input type="file" accept=".pdf" className="sr-only" onChange={event => handleFileUpload(event, 'pdf')} disabled={uploadingPdf} />
          <Upload className="h-4 w-4" aria-hidden="true" />{uploadingPdf ? t("上傳中…") : t("上傳 PDF")}
        </label>
      )}
    </div>
  );

  const footer = trip?.id ? (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p role="status" className={`text-[12px] ${saveError || Object.keys(errors).length ? 'text-app-danger' : 'text-app-secondary'}`}>
        {saveError ? t("儲存失敗，請重試") : saving ? t("儲存中…") : Object.keys(errors).length ? t("無效欄位尚未儲存，其餘修改已自動儲存") : t("所有修改已自動儲存")}
      </p>
      {saveError && <Button type="button" variant="outline" onClick={() => trackSave(onRetrySave(trip.id))}>{t("重試儲存")}</Button>}
      <Button type="button" variant="outline" onClick={requestClose}>{t("完成")}</Button>
    </div>
  ) : (
    <div className="grid grid-cols-2 gap-3">
      <Button type="button" variant="outline" onClick={requestClose}>{t("取消")}</Button>
      <Button type="submit" form="trip-editor" disabled={saving}>{saving ? t("儲存中…") : t("新增行程")}</Button>
    </div>
  );

  return (
    <>
      <ResponsiveTaskSurface
        title={trip?.id ? t("編輯行程") : t("新增行程")}
        description={trip?.id ? t("修改會即時儲存；必填欄位以＊標示") : t("必填欄位以＊標示")}
        onClose={requestClose}
        footer={footer}
        size="md"
        inline={inline}
        busy={saving}
        bodyClassName="p-4 sm:p-5"
      >
        <form id="trip-editor" onSubmit={event => { event.preventDefault(); handleSubmit(); }} className="space-y-4" noValidate>
          {saveError && <div role="alert" className="rounded-xl border border-app-danger/25 bg-app-danger/10 px-3 py-2.5 text-[13px] text-app-danger">{saveError}</div>}

          <FormSection title={t("基本資料")} description={t("先填日期、類型和主要名稱；其他細節可稍後補充。")}>
            <div className="space-y-4">
              {field(t("行程名稱（用於分組）"), 'trip_name', 'text', t("例：2026 日本春遊"))}
              <div className="grid gap-4 sm:grid-cols-2">
                {field(t("日期"), 'date', 'date', '', true)}
                <div className="space-y-1.5">
                  <Label htmlFor="trip-category">{t("類型")}<span className="ml-1 text-app-danger" aria-hidden="true">＊</span></Label>
                  <Select value={unlistedCategory ? '__current-category' : selectedCategoryId || ''} onValueChange={selectCategory}>
                    <SelectTrigger id="trip-category" aria-invalid={Boolean(errors.category)} aria-describedby={errors.category ? 'trip-category-error' : undefined} className={errors.category ? inputErrorClass : undefined}><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {unlistedCategory && <SelectItem value="__current-category">{categoryLabel(form.category)}</SelectItem>}
                      {transportTypes.map(main => (
                        <SelectGroup key={main.id}>
                          <SelectLabel className="text-app-secondary">{categoryLabel(main)}</SelectLabel>
                          {main.subtypes.map(subtype => <SelectItem key={subtype.id} value={subtype.id}>{categoryLabel(subtype)}</SelectItem>)}
                        </SelectGroup>
                      ))}
                    </SelectContent>
                  </Select>
                  {errors.category && <p id="trip-category-error" role="alert" className="text-[12px] text-app-danger">{errors.category}</p>}
                </div>
              </div>
              {field(
                isAccommodation ? t("住宿名稱") : isAttraction ? t("景點名稱") : t("航班／列車名稱"),
                'service_name',
                'text',
                isAccommodation ? t("例：東京新宿飯店") : isAttraction ? t("例：淺草寺") : t("例：MM68 或 Nozomi 12"),
                true,
              )}
              {!isSpecial && (
                <>
                  <div className="grid gap-4 sm:grid-cols-2">
                    {field(t("出發站"), 'departure_station', 'text', t("HKG 香港"), true)}
                    {field(t("到達站"), 'arrival_station', 'text', t("KIX 大阪關西"), true)}
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    {countryField(t("出發國家（2 字母）"), 'departure_country')}
                    {countryField(t("到達國家（2 字母）"), 'arrival_country')}
                  </div>
                </>
              )}
            </div>
          </FormSection>

          <FormSection title={t("時間與座位")} description={isSpecial ? t("加入參觀時間、房型或票種。") : t("時區以 UTC 偏移小時填寫，跨日抵達可設定日偏移。")}>
            <div className="space-y-4">
              {isSpecial ? (
                <>
                  {isAttraction && field(t("參觀時間"), 'departure_time', 'time')}
                  {field(isAccommodation ? t("房型") : t("票種"), 'seat_class', 'text', isAccommodation ? t("豪華雙人房") : t("成人票"))}
                </>
              ) : (
                <>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="trip-departure_time">{t("出發時間")}</Label>
                      <Input
                        id="trip-departure_time"
                        type="text"
                        value={form.departure_time || ''}
                        onChange={event => set('departure_time', formatTimeInput(event.target.value))}
                        onBlur={event => set('departure_time', normalizeTimeInput(event.target.value))}
                        placeholder="HH:MM"
                        inputMode="numeric"
                        maxLength={5}
                        pattern="(?:[01]\\d|2[0-3]):[0-5]\\d"
                        aria-invalid={Boolean(errors.departure_time)}
                        aria-describedby={errors.departure_time ? 'trip-departure_time-error' : undefined}
                        className={errors.departure_time ? inputErrorClass : inputClass}
                      />
                      {errors.departure_time && <p id="trip-departure_time-error" role="alert" className="text-[12px] text-app-danger">{errors.departure_time}</p>}
                    </div>
                    {field(t("出發 UTC 偏移"), 'departure_tz_offset', 'number', t("例：8"))}
                  </div>
                  <div className="grid gap-4 sm:grid-cols-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="trip-arrival_time">{t("到達時間")}</Label>
                      <Input
                        id="trip-arrival_time"
                        type="text"
                        value={form.arrival_time || ''}
                        onChange={event => set('arrival_time', formatTimeInput(event.target.value))}
                        onBlur={event => set('arrival_time', normalizeTimeInput(event.target.value))}
                        placeholder="HH:MM"
                        inputMode="numeric"
                        maxLength={5}
                        pattern="(?:[01]\\d|2[0-3]):[0-5]\\d"
                        aria-invalid={Boolean(errors.arrival_time)}
                        aria-describedby={errors.arrival_time ? 'trip-arrival_time-error' : undefined}
                        className={errors.arrival_time ? inputErrorClass : inputClass}
                      />
                      {errors.arrival_time && <p id="trip-arrival_time-error" role="alert" className="text-[12px] text-app-danger">{errors.arrival_time}</p>}
                    </div>
                    {field(t("抵達日偏移"), 'arrival_day_offset', 'number', t("例：1"))}
                    {field(t("到達 UTC 偏移"), 'arrival_tz_offset', 'number', t("例：9"))}
                  </div>
                  <div className="flex min-h-11 items-center justify-between gap-3 rounded-xl bg-app-fg/[0.045] px-3 py-2" role="status">
                    <span className="text-[13px] text-app-secondary">{t("計算交通時間")}</span>
                    <span className={`text-[14px] font-semibold tabular-nums ${computedDuration ? 'text-app-success' : 'text-app-tertiary'}`}>{computedDuration || t("尚未能計算")}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                    {field(t("座席等級"), 'seat_class', 'text', t("經濟艙"))}
                    {field(t("車廂"), 'car_number', 'text', '9')}
                    {field(t("行"), 'row_number', 'text', 'E')}
                    {field(t("座位"), 'seat_number', 'text', '12A')}
                  </div>
                </>
              )}
            </div>
          </FormSection>

          <FormSection title={t("費用與備註")}>
            <div className="space-y-4">
              {!isSpecial && (
                <>
                  {field(t("經由線路"), 'route', 'text', t("例：JR 關西機場線"))}
                  <div className="grid gap-4 sm:grid-cols-2">
                    {field(t("車型／機型"), 'vehicle_model', 'text', 'A320')}
                    {field(t("里程（km）"), 'distance_km', 'number', '2477.0')}
                  </div>
                </>
              )}
              {fareFields(isSpecial ? t("費用") : t("票價"), isAccommodation ? '12000' : '1287.8')}
              <div className="space-y-1.5">
                <Label htmlFor="trip-notes">{t("備註")}</Label>
                <Textarea id="trip-notes" value={form.notes || ''} onChange={event => set('notes', event.target.value)} placeholder={isAccommodation ? t("例：包含早餐、12:00 退房") : isAttraction ? t("例：需要提前購票") : t("例：轉乘提示或延誤紀錄")} className="min-h-24" />
              </div>
            </div>
          </FormSection>

          <DisclosureSection title={t("位置與路線")} description={t("用於地圖顯示；可搜尋、重用或手動輸入座標。")} defaultOpen={Boolean(form.departure_lat || form.arrival_lat)}>
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[12px] leading-relaxed text-app-secondary">{t("站名與座標分開保存，搜尋不會改寫名稱。")}</p>
                <Button type="button" variant="outline" size="sm" onClick={isSpecial ? () => setPlaceLocationPickerOpen(true) : autoFillCoords}>
                  <Search aria-hidden="true" />{isSpecial ? t("搜尋位置") : t("查詢機場座標")}
                </Button>
              </div>
              {coordLookupMsg && <p role="status" className="rounded-xl bg-app-accent/10 px-3 py-2.5 text-[12px] leading-relaxed text-app-secondary">{coordLookupMsg}</p>}
              {isSpecial && countryField(t("國家代碼（2 字母）"), 'departure_country')}
              <div className="grid gap-4 sm:grid-cols-2">
                {field(isSpecial ? t("緯度") : t("出發緯度"), 'departure_lat', 'number', isSpecial ? '35.714' : '22.308')}
                {field(isSpecial ? t("經度") : t("出發經度"), 'departure_lng', 'number', isSpecial ? '139.796' : '113.918')}
              </div>
              {!isSpecial && (
                <div className="grid gap-4 sm:grid-cols-2">
                  {field(t("到達緯度"), 'arrival_lat', 'number', '34.434')}
                  {field(t("到達經度"), 'arrival_lng', 'number', '135.244')}
                </div>
              )}
            </div>
          </DisclosureSection>

          <DisclosureSection title={t("附件")} description={isSpecial ? t("加入訂位確認 PDF。") : t("加入訂位文件，或上傳／建立地圖路線。")} defaultOpen={Boolean(form.booking_pdf_url || form.kml_url)}>
            <div className="space-y-3">
              {uploadError && <p role="alert" className="rounded-xl bg-app-danger/10 px-3 py-2.5 text-[12px] text-app-danger">{t(uploadError)}</p>}
              {pdfAttachment}
              {!isSpecial && (
                <div className="rounded-xl bg-app-fg/[0.04] p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="min-w-0 flex-1 text-[13px] font-medium text-app-fg">{t("KML／GeoJSON 路線")}</span>
                    <Button type="button" size="sm" variant="outline" onClick={() => setRouteBuilderOpen(true)} disabled={uploadingKml}><MapPinned aria-hidden="true" />{t("在地圖建立")}</Button>
                  </div>
                  {form.kml_url ? (
                    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-app-separator/25 pt-3">
                      <span className="inline-flex min-w-0 flex-1 items-center gap-1.5 text-[12px] text-app-success" title={uploadName('kml')}>
                        <CheckCircle2 className="h-4 w-4 flex-none" aria-hidden="true" />
                        <span className="truncate">{autoReusedFrom ? t("已自動重用相同行程路線") : generatedRouteMode ? t("已產生：{0}", { 0: t(ROUTE_MODES[generatedRouteMode].label) }) : uploadName('kml') || t("已有路線檔案")}</span>
                      </span>
                      <label className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-xl px-3 text-[12px] font-semibold text-app-accent hover:bg-app-accent/10">
                        <input type="file" accept=".kml,.geojson" className="sr-only" onChange={event => handleFileUpload(event, 'kml')} disabled={uploadingKml} />
                        <Upload className="h-4 w-4" aria-hidden="true" />{uploadingKml ? t("上傳中…") : t("更換")}
                      </label>
                      <Button type="button" size="sm" variant="ghost" className="text-app-danger" onClick={() => clearUpload('kml')}><Trash2 aria-hidden="true" />{t("移除")}</Button>
                    </div>
                  ) : (
                    <label className="mt-3 inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-xl border border-app-separator/40 bg-app-surface px-3 text-[13px] font-semibold text-app-fg hover:bg-app-fg/[0.06]">
                      <input type="file" accept=".kml,.geojson" className="sr-only" onChange={event => handleFileUpload(event, 'kml')} disabled={uploadingKml} />
                      <Upload className="h-4 w-4" aria-hidden="true" />{uploadingKml ? t("上傳中…") : t("上傳路線檔案")}
                    </label>
                  )}
                  {autoReusedFrom && (
                    <p className="mt-3 text-[12px] leading-relaxed text-app-secondary">{t("來源：")}{autoReusedFrom.departure_station} → {autoReusedFrom.arrival_station} · {autoReusedFrom.date}{autoReusedFrom.service_name ? ` · ${autoReusedFrom.service_name}` : ''}</p>
                  )}
                </div>
              )}
            </div>
          </DisclosureSection>
        </form>
      </ResponsiveTaskSurface>

      <AlertDialog open={showDiscardConfirm} onOpenChange={setShowDiscardConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("捨棄尚未儲存的變更？")}</AlertDialogTitle>
            <AlertDialogDescription>{t("這次在行程表單中的修改將不會保留。")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("繼續編輯")}</AlertDialogCancel>
            <AlertDialogAction onClick={closeImmediately} className="bg-app-danger text-white hover:bg-app-danger/90">{t("捨棄變更")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
