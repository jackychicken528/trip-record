import db from '@/api/localDb';
import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { CheckCircle2, MapPinned, Search, Upload, Trash2 } from 'lucide-react';

import { getCategories, getTransportTypes, getTripTransportType, isAccommodationCategory, isAttractionCategory, isSpecialCategory, calcDurationMinutes, formatDuration, normalizeCurrencyCode, parseFareCurrency } from '../lib/tripHelpers';
import { lookupStationCoordinates } from '../lib/locationLookup';
import { normalizeCountryCode } from '../lib/countryCodes';
import { findReusablePlaceCoordinates, normalizePlaceName } from '../lib/placeCoordinateReuse';
import { createGeneratedRouteFileName, resolveTripDistanceKm, ROUTE_MODES } from '../lib/routeBuilder';
import { formatTimeInput, isValidTime, normalizeTimeInput } from '../lib/timeInput';
import {
  getTripStationMatchDirection,
  resolveReusableTripDistanceKm,
  resolveReusableTripRoute,
  serializeTripFormData,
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

export default function TripForm({ trip, settings, trips = [], onClose, onSave, inline = false }) {
  const transportTypes = getTransportTypes(settings);
  const categories = getCategories(settings);
  const subtypeOptions = transportTypes.flatMap(main => main.subtypes.map(subtype => ({ ...subtype, main_name: main.name, main_id: main.id })));
  const { setDirty } = useUnsavedChanges();

  const [form, setForm] = useState({
    trip_name: '',
    date: '', category: categories[0]?.name || '普通', category_id: categories[0]?.id || '', main_category_id: categories[0]?.main_id || '', service_name: '',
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
  const initialFormSnapshotRef = useRef(null);

  const isSpecial = isSpecialCategory(form, settings);
  const isAccommodation = isAccommodationCategory(form, settings);
  const isAttraction = isAttractionCategory(form, settings);

  useEffect(() => {
    if (!trip?.id && initialFormSnapshotRef.current === null) {
      initialFormSnapshotRef.current = JSON.stringify(form);
    }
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
      filled.push(`出發：${dep.airport.iata}`);
    } else if (form.departure_station?.trim()) {
      skipped.push('出發站');
    }

    if (arr) {
      if (!form.arrival_lat) updates.arrival_lat = String(arr.lat);
      if (!form.arrival_lng) updates.arrival_lng = String(arr.lng);
      filled.push(`到達：${arr.airport.iata}`);
    } else if (form.arrival_station?.trim()) {
      skipped.push('到達站');
    }

    if (Object.keys(updates).length > 0) {
      setForm(prev => ({ ...prev, ...updates }));
    }

    if (filled.length === 0 && skipped.length === 0) {
      setCoordLookupMsg('請先填入出發站或到達站。');
    } else if (filled.length === 0) {
      setCoordLookupMsg(`找不到 ${skipped.join('、')} 的離線機場資料，請手動填入座標。`);
    } else if (skipped.length > 0) {
      setCoordLookupMsg(`已填入 ${filled.join('、')}；${skipped.join('、')} 未匹配。`);
    } else if (Object.keys(updates).length === 0) {
      setCoordLookupMsg(`已找到 ${filled.join('、')}；現有座標已保留。`);
    } else {
      setCoordLookupMsg(`已填入 ${filled.join('、')} 的座標。`);
    }
  }, [form.departure_station, form.arrival_station, form.departure_lat, form.departure_lng, form.arrival_lat, form.arrival_lng]);

  useEffect(() => {
    if (trip) {
      const data = { ...trip };
      ['id', 'created_date', 'updated_date', 'created_by', 'duration_minutes'].forEach(k => delete data[k]);
      if (!data.fare_currency && data.fare) {
        const parsedFare = parseFareCurrency(data.fare);
        if (parsedFare.fare_currency) {
          data.fare_currency = parsedFare.fare_currency;
          data.fare = parsedFare.fare;
        }
      }
      Object.keys(data).forEach(k => { if (data[k] === null || data[k] === undefined) data[k] = ''; });
      const type = getTripTransportType(data, settings);
      if (!data.category_id && type.subtype?.id && !type.subtype.id.startsWith('orphan-')) data.category_id = type.subtype.id;
      if (!data.main_category_id && type.main?.id && type.main.id !== 'main-unclassified') data.main_category_id = type.main.id;
      initialFormSnapshotRef.current = JSON.stringify(data);
      setForm(data);
    }
  }, [settings, trip?.id]);

  const hasUnsavedChanges = initialFormSnapshotRef.current !== null && JSON.stringify(form) !== initialFormSnapshotRef.current;

  useEffect(() => {
    setDirty(hasUnsavedChanges);
  }, [hasUnsavedChanges, setDirty]);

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
    setCoordLookupMsg(`已沿用 ${sourceDate}同名${isAccommodation ? '住宿' : '景點'}的座標；名稱保持不變。`);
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

  const validate = () => {
    const errs = {};
    if (!form.date) errs.date = '請填入日期';
    if (!form.category) errs.category = '請選擇類型';
    if (!form.service_name?.trim()) errs.service_name = isSpecial ? '請填入名稱' : '請填入航班/列車名稱';
    if (!isSpecial) {
      if (!form.departure_station?.trim()) errs.departure_station = '請填入出發站';
      if (!form.arrival_station?.trim()) errs.arrival_station = '請填入到達站';
    }
    if (form.departure_country && !normalizeCountryCode(form.departure_country)) errs.departure_country = '請填入 2 字母國家代碼';
    if (form.arrival_country && !normalizeCountryCode(form.arrival_country)) errs.arrival_country = '請填入 2 字母國家代碼';
    if (form.fare_currency && !normalizeCurrencyCode(form.fare_currency)) errs.fare_currency = '請填入 3 字母貨幣代碼';
    ['departure_time', 'arrival_time'].forEach(key => {
      if (form[key] && !isValidTime(normalizeTimeInput(form[key]))) {
        errs[key] = '請使用 24 小時格式 HH:MM（例如 09:30）';
      }
    });
    return errs;
  };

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
      setForm(prev => ({
        ...prev,
        [urlKey]: upload.file_url || '',
        [originalNameKey]: upload.file_name || file.name,
        [storedNameKey]: upload.stored_file_name || '',
      }));
      if (type === 'kml') {
        setAutoReusedFrom(null);
        setGeneratedRouteMode(null);
      }
    } catch (error) {
      console.error('File upload failed:', error);
      setUploadError(error.message || '上傳失敗，請稍後再試');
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
        ? '已從地圖更新起點及終點座標；已保留站名及原有里程。'
        : '已從地圖更新起點、終點座標及路線距離；已保留站名。');
      setRouteBuilderOpen(false);
    } catch (error) {
      console.error('Generated route upload failed:', error);
      setUploadError(error.message || '路線檔案儲存失敗，請稍後再試');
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
    setCoordLookupMsg('已從 OpenStreetMap 更新座標；名稱保持不變。');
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
    const errs = validate();
    if (Object.keys(errs).length > 0) {
      setErrors(errs);
      const firstField = Object.keys(errs)[0];
      window.requestAnimationFrame(() => document.getElementById(`trip-${firstField}`)?.focus());
      return;
    }
    setSaveError('');
    setSaving(true);
    try {
      const data = /** @type {any} */ ({ ...form });
      data.departure_time = normalizeTimeInput(data.departure_time);
      data.arrival_time = normalizeTimeInput(data.arrival_time);
      // For special categories, set departure/arrival station to service_name to satisfy entity requirements
      if (isSpecial) {
        data.departure_station = form.service_name;
        data.arrival_station = form.service_name;
        if (data.departure_country && !data.arrival_country) data.arrival_country = data.departure_country;
      }
      data.departure_country = normalizeCountryCode(data.departure_country);
      data.arrival_country = normalizeCountryCode(data.arrival_country);
      data.fare_currency = normalizeCurrencyCode(data.fare_currency);
      if (!data.fare_currency && data.fare) {
        const parsedFare = parseFareCurrency(data.fare);
        if (parsedFare.fare_currency) {
          data.fare_currency = parsedFare.fare_currency;
          data.fare = parsedFare.fare;
        }
      }
      const durationMins = calcDurationMinutes(
        data.departure_time, data.departure_tz_offset,
        data.arrival_time, data.arrival_day_offset, data.arrival_tz_offset
      );
      if (durationMins) data.duration_minutes = durationMins;

      const serializedData = serializeTripFormData(data, { isUpdate: Boolean(trip?.id) });

      if (trip?.id) {
        await db.entities.Trip.update(trip.id, serializedData);
      } else {
        await db.entities.Trip.create(serializedData);
      }
      initialFormSnapshotRef.current = JSON.stringify(form);
      setDirty(false);
      onSave(serializedData.date);
    } catch (error) {
      console.error('Failed to save trip:', error);
      setSaveError(error.message || '儲存失敗，請稍後再試。');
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
        <Label htmlFor={inputId}>{label}{required && <span className="ml-1 text-app-danger" aria-hidden="true">＊</span>}</Label>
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
        <Label htmlFor={inputId}>{label}</Label>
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
        <Label htmlFor="trip-fare_currency">貨幣</Label>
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
  const requestClose = () => hasUnsavedChanges ? setShowDiscardConfirm(true) : closeImmediately();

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
      <span className="min-w-0 flex-1 text-[13px] font-medium text-app-fg">訂位確認書</span>
      {form.booking_pdf_url ? (
        <>
          <span className="inline-flex min-w-0 flex-1 items-center gap-1.5 text-[12px] text-app-success" title={uploadName('pdf')}>
            <CheckCircle2 className="h-4 w-4 flex-none" aria-hidden="true" />
            <span className="truncate">{uploadName('pdf') || '已上傳 PDF'}</span>
          </span>
          <Button type="button" size="sm" variant="ghost" className="text-app-danger" onClick={() => clearUpload('pdf')}><Trash2 aria-hidden="true" />移除</Button>
        </>
      ) : (
        <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-xl border border-app-separator/40 bg-app-surface px-3 text-[13px] font-semibold text-app-fg hover:bg-app-fg/[0.06]">
          <input type="file" accept=".pdf" className="sr-only" onChange={event => handleFileUpload(event, 'pdf')} disabled={uploadingPdf} />
          <Upload className="h-4 w-4" aria-hidden="true" />{uploadingPdf ? '上傳中…' : '上傳 PDF'}
        </label>
      )}
    </div>
  );

  const footer = (
    <div className="grid grid-cols-2 gap-3">
      <Button type="button" variant="outline" onClick={requestClose}>取消</Button>
      <Button type="submit" form="trip-editor" disabled={saving}>{saving ? '儲存中…' : (trip?.id ? '儲存變更' : '新增行程')}</Button>
    </div>
  );

  return (
    <>
      <ResponsiveTaskSurface
        title={trip?.id ? '編輯行程' : '新增行程'}
        description="必填欄位以＊標示"
        onClose={requestClose}
        footer={footer}
        size="md"
        inline={inline}
        busy={saving}
        bodyClassName="p-4 sm:p-5"
      >
        <form id="trip-editor" onSubmit={event => { event.preventDefault(); handleSubmit(); }} className="space-y-4" noValidate>
          {saveError && <div role="alert" className="rounded-xl border border-app-danger/25 bg-app-danger/10 px-3 py-2.5 text-[13px] text-app-danger">{saveError}</div>}

          <FormSection title="基本資料" description="先填日期、類型和主要名稱；其他細節可稍後補充。">
            <div className="space-y-4">
              {field('行程名稱（用於分組）', 'trip_name', 'text', '例：2026 日本春遊')}
              <div className="grid gap-4 sm:grid-cols-2">
                {field('日期', 'date', 'date', '', true)}
                <div className="space-y-1.5">
                  <Label htmlFor="trip-category">類型<span className="ml-1 text-app-danger" aria-hidden="true">＊</span></Label>
                  <Select value={form.category_id || subtypeOptions.find(subtype => subtype.name === form.category)?.id || ''} onValueChange={selectCategory}>
                    <SelectTrigger id="trip-category" aria-invalid={Boolean(errors.category)} aria-describedby={errors.category ? 'trip-category-error' : undefined} className={errors.category ? inputErrorClass : undefined}><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {transportTypes.map(main => (
                        <SelectGroup key={main.id}>
                          <SelectLabel className="text-app-secondary">{main.name}</SelectLabel>
                          {main.subtypes.map(subtype => <SelectItem key={subtype.id} value={subtype.id}>{subtype.name}</SelectItem>)}
                        </SelectGroup>
                      ))}
                    </SelectContent>
                  </Select>
                  {errors.category && <p id="trip-category-error" role="alert" className="text-[12px] text-app-danger">{errors.category}</p>}
                </div>
              </div>
              {field(
                isAccommodation ? '住宿名稱' : isAttraction ? '景點名稱' : '航班／列車名稱',
                'service_name',
                'text',
                isAccommodation ? '例：東京新宿飯店' : isAttraction ? '例：淺草寺' : '例：MM68 或 Nozomi 12',
                true,
              )}
              {!isSpecial && (
                <>
                  <div className="grid gap-4 sm:grid-cols-2">
                    {field('出發站', 'departure_station', 'text', 'HKG 香港', true)}
                    {field('到達站', 'arrival_station', 'text', 'KIX 大阪關西', true)}
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    {countryField('出發國家（2 字母）', 'departure_country')}
                    {countryField('到達國家（2 字母）', 'arrival_country')}
                  </div>
                </>
              )}
            </div>
          </FormSection>

          <FormSection title="時間與座位" description={isSpecial ? '加入參觀時間、房型或票種。' : '時區以 UTC 偏移小時填寫，跨日抵達可設定日偏移。'}>
            <div className="space-y-4">
              {isSpecial ? (
                <>
                  {isAttraction && field('參觀時間', 'departure_time', 'time')}
                  {field(isAccommodation ? '房型' : '票種', 'seat_class', 'text', isAccommodation ? '豪華雙人房' : '成人票')}
                </>
              ) : (
                <>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="trip-departure_time">出發時間</Label>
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
                    {field('出發 UTC 偏移', 'departure_tz_offset', 'number', '例：8')}
                  </div>
                  <div className="grid gap-4 sm:grid-cols-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="trip-arrival_time">到達時間</Label>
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
                    {field('抵達日偏移', 'arrival_day_offset', 'number', '例：1')}
                    {field('到達 UTC 偏移', 'arrival_tz_offset', 'number', '例：9')}
                  </div>
                  <div className="flex min-h-11 items-center justify-between gap-3 rounded-xl bg-app-fg/[0.045] px-3 py-2" role="status">
                    <span className="text-[13px] text-app-secondary">計算交通時間</span>
                    <span className={`text-[14px] font-semibold tabular-nums ${computedDuration ? 'text-app-success' : 'text-app-tertiary'}`}>{computedDuration || '尚未能計算'}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                    {field('座席等級', 'seat_class', 'text', '經濟艙')}
                    {field('車廂', 'car_number', 'text', '9')}
                    {field('行', 'row_number', 'text', 'E')}
                    {field('座位', 'seat_number', 'text', '12A')}
                  </div>
                </>
              )}
            </div>
          </FormSection>

          <FormSection title="費用與備註">
            <div className="space-y-4">
              {!isSpecial && (
                <>
                  {field('經由線路', 'route', 'text', '例：JR 關西機場線')}
                  <div className="grid gap-4 sm:grid-cols-2">
                    {field('車型／機型', 'vehicle_model', 'text', 'A320')}
                    {field('里程（km）', 'distance_km', 'number', '2477.0')}
                  </div>
                </>
              )}
              {fareFields(isSpecial ? '費用' : '票價', isAccommodation ? '12000' : '1287.8')}
              <div className="space-y-1.5">
                <Label htmlFor="trip-notes">備註</Label>
                <Textarea id="trip-notes" value={form.notes || ''} onChange={event => set('notes', event.target.value)} placeholder={isAccommodation ? '例：包含早餐、12:00 退房' : isAttraction ? '例：需要提前購票' : '例：轉乘提示或延誤紀錄'} className="min-h-24" />
              </div>
            </div>
          </FormSection>

          <DisclosureSection title="位置與路線" description="用於地圖顯示；可搜尋、重用或手動輸入座標。" defaultOpen={Boolean(form.departure_lat || form.arrival_lat)}>
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[12px] leading-relaxed text-app-secondary">站名與座標分開保存，搜尋不會改寫名稱。</p>
                <Button type="button" variant="outline" size="sm" onClick={isSpecial ? () => setPlaceLocationPickerOpen(true) : autoFillCoords}>
                  <Search aria-hidden="true" />{isSpecial ? '搜尋位置' : '查詢機場座標'}
                </Button>
              </div>
              {coordLookupMsg && <p role="status" className="rounded-xl bg-app-accent/10 px-3 py-2.5 text-[12px] leading-relaxed text-app-secondary">{coordLookupMsg}</p>}
              {isSpecial && countryField('國家代碼（2 字母）', 'departure_country')}
              <div className="grid gap-4 sm:grid-cols-2">
                {field(isSpecial ? '緯度' : '出發緯度', 'departure_lat', 'number', isSpecial ? '35.714' : '22.308')}
                {field(isSpecial ? '經度' : '出發經度', 'departure_lng', 'number', isSpecial ? '139.796' : '113.918')}
              </div>
              {!isSpecial && (
                <div className="grid gap-4 sm:grid-cols-2">
                  {field('到達緯度', 'arrival_lat', 'number', '34.434')}
                  {field('到達經度', 'arrival_lng', 'number', '135.244')}
                </div>
              )}
            </div>
          </DisclosureSection>

          <DisclosureSection title="附件" description={isSpecial ? '加入訂位確認 PDF。' : '加入訂位文件，或上傳／建立地圖路線。'} defaultOpen={Boolean(form.booking_pdf_url || form.kml_url)}>
            <div className="space-y-3">
              {uploadError && <p role="alert" className="rounded-xl bg-app-danger/10 px-3 py-2.5 text-[12px] text-app-danger">{uploadError}</p>}
              {pdfAttachment}
              {!isSpecial && (
                <div className="rounded-xl bg-app-fg/[0.04] p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="min-w-0 flex-1 text-[13px] font-medium text-app-fg">KML／GeoJSON 路線</span>
                    <Button type="button" size="sm" variant="outline" onClick={() => setRouteBuilderOpen(true)} disabled={uploadingKml}><MapPinned aria-hidden="true" />在地圖建立</Button>
                  </div>
                  {form.kml_url ? (
                    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-app-separator/25 pt-3">
                      <span className="inline-flex min-w-0 flex-1 items-center gap-1.5 text-[12px] text-app-success" title={uploadName('kml')}>
                        <CheckCircle2 className="h-4 w-4 flex-none" aria-hidden="true" />
                        <span className="truncate">{autoReusedFrom ? '已自動重用相同行程路線' : generatedRouteMode ? `已產生：${ROUTE_MODES[generatedRouteMode].label}` : uploadName('kml') || '已有路線檔案'}</span>
                      </span>
                      <label className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-xl px-3 text-[12px] font-semibold text-app-accent hover:bg-app-accent/10">
                        <input type="file" accept=".kml,.geojson" className="sr-only" onChange={event => handleFileUpload(event, 'kml')} disabled={uploadingKml} />
                        <Upload className="h-4 w-4" aria-hidden="true" />{uploadingKml ? '上傳中…' : '更換'}
                      </label>
                      <Button type="button" size="sm" variant="ghost" className="text-app-danger" onClick={() => clearUpload('kml')}><Trash2 aria-hidden="true" />移除</Button>
                    </div>
                  ) : (
                    <label className="mt-3 inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-xl border border-app-separator/40 bg-app-surface px-3 text-[13px] font-semibold text-app-fg hover:bg-app-fg/[0.06]">
                      <input type="file" accept=".kml,.geojson" className="sr-only" onChange={event => handleFileUpload(event, 'kml')} disabled={uploadingKml} />
                      <Upload className="h-4 w-4" aria-hidden="true" />{uploadingKml ? '上傳中…' : '上傳路線檔案'}
                    </label>
                  )}
                  {autoReusedFrom && (
                    <p className="mt-3 text-[12px] leading-relaxed text-app-secondary">來源：{autoReusedFrom.departure_station} → {autoReusedFrom.arrival_station} · {autoReusedFrom.date}{autoReusedFrom.service_name ? ` · ${autoReusedFrom.service_name}` : ''}</p>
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
            <AlertDialogTitle>捨棄尚未儲存的變更？</AlertDialogTitle>
            <AlertDialogDescription>這次在行程表單中的修改將不會保留。</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>繼續編輯</AlertDialogCancel>
            <AlertDialogAction onClick={closeImmediately} className="bg-app-danger text-white hover:bg-app-danger/90">捨棄變更</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
