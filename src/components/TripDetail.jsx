import { t, categoryLabel } from '@/lib/i18n.js';
import { useLanguage } from '@/lib/LanguageContext';
import db from '@/api/localDb';
import { lazy, Suspense, useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { Button as LegacyButton } from './ui/button';
import { Input as LegacyInput } from './ui/input';
import { Label } from './ui/label';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from './ui/select';
import { Textarea as LegacyTextarea } from './ui/textarea';
import {
  Armchair,
  CheckCircle2,
  Clock3,
  Copy,
  FileText,
  MapPinned,
  NotebookPen,
  Route,
  Search,
  Share2,
  Ticket,
  Trash2,
  TrainFront,
  Upload,
} from 'lucide-react';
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
import { cn } from '@/lib/utils';
import BookingViewer from './BookingViewer';
import CategoryIcon from './CategoryIcon';
import ResponsiveTaskSurface from './design/ResponsiveTaskSurface';
import { EditableCard, StationStop, TileContent } from './trip-detail/DetailCards';
import RailRealtimeInfo from './RailRealtimeInfo';
import { isRailTrip } from '../lib/railMetadata.js';
import {
  getCategories,
  getCategoryColor,
  getCategoryIcon,
  getTransportTypes,
  getTripTransportType,
  isAccommodationCategory,
  isAttractionCategory,
  isSpecialCategory,
  calcDurationMinutes,
  formatDuration,
  formatFare,
  parseFareCurrency,
} from '../lib/tripHelpers';
import { makeTrashUpdate } from '../lib/trashTrips';
import { useRelativeTrip } from '../lib/useRelativeTrip';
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
import { useUnsavedChanges } from '../lib/UnsavedChangesContext';

const Button = /** @type {import('react').ComponentType<any>} */ (LegacyButton);
const Input = /** @type {import('react').ComponentType<any>} */ (LegacyInput);
const Textarea = /** @type {import('react').ComponentType<any>} */ (LegacyTextarea);
const RailTripAlternatives = lazy(() => import('./rail/RailTripAlternatives'));
const RouteBuilderModal = lazy(() => import('./RouteBuilderModal'));
const PlaceLocationPickerModal = lazy(() => import('./PlaceLocationPickerModal'));

const hasValue = value => {
  const text = String(value ?? '').trim();
  return text !== '' && !/^[/\\\-–—]+$/.test(text);
};

// Which card holds each form field, so validation errors open the right card.
const CARD_FIELDS = {
  summary: ['trip_name', 'date', 'category', 'service_name'],
  departure: ['departure_station', 'departure_time', 'departure_tz_offset', 'departure_country'],
  arrival: ['arrival_station', 'arrival_time', 'arrival_day_offset', 'arrival_tz_offset', 'arrival_country'],
  ticket: ['fare_currency', 'fare'],
  seat: ['seat_class', 'car_number', 'row_number', 'seat_number'],
  vehicle: ['vehicle_model'],
  route: ['route', 'distance_km'],
  location: ['departure_lat', 'departure_lng', 'arrival_lat', 'arrival_lng'],
  notes: ['notes'],
};

function cardForField(key, isSpecial) {
  if (isSpecial && key === 'departure_time') return 'summary';
  if (isSpecial && key === 'departure_country') return 'location';
  return Object.keys(CARD_FIELDS).find(card => CARD_FIELDS[card].includes(key)) || 'summary';
}

export default function TripDetail({
  trip = null,
  realtime = null,
  settings,
  trips = [],
  onClose,
  onCreated,
  onAutoSave,
  onRetrySave,
  onDelete,
  onCopied,
  onRailSaved,
  readOnly = false,
  inline = false,
}) {
  useLanguage();
  const isNew = !trip?.id;
  const canEdit = !readOnly && !trip?._shared;
  const transportTypes = getTransportTypes(settings);
  const categories = getCategories(settings);
  const subtypeOptions = transportTypes.flatMap(main => main.subtypes.map(subtype => ({ ...subtype, main_name: main.name, main_id: main.id })));
  const { setDirty } = useUnsavedChanges();

  const [form, setForm] = useState(() => {
    /** @type {Record<string, any>} */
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
  // New trips open with the main cards ready to fill in; existing trips start
  // as a read-only overview until a card is pressed.
  const [editing, setEditing] = useState(() => new Set(isNew ? ['summary', 'departure', 'arrival'] : []));
  const [touched, setTouched] = useState(isNew);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState(/** @type {Record<string, any>} */ ({}));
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
  const [showRailAlternatives, setShowRailAlternatives] = useState(false);
  const [showPdf, setShowPdf] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [copying, setCopying] = useState(false);
  const [copyError, setCopyError] = useState('');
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
  // Reuse helpers only run once the user is editing, so viewing a trip never writes.
  const editingActive = canEdit && (isNew || editing.size > 0);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const matchingStationTrips = trips
    .filter(item => item.id !== trip?.id)
    .map(item => ({
      trip: item,
      direction: getTripStationMatchDirection(item, form.departure_station, form.arrival_station),
    }))
    .filter(match => match.direction);

  // Auto-reuse missing route data when both stations match an existing trip.
  useEffect(() => {
    if (!editingActive || isSpecial || matchingStationTrips.length === 0) return;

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
    if (reusableKmlMatch && !form.kml_url) setAutoReusedFrom(reusableKmlMatch.trip);
  }, [form.departure_station, form.arrival_station, editingActive]);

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

  // Existing trips autosave every valid field change.
  useEffect(() => {
    if (!trip?.id || !canEdit) return;
    const { updates, errors: nextErrors } = getTripFormUpdates(form, lastQueuedDataRef.current, { isSpecial });
    setErrors(nextErrors);
    if (!Object.keys(updates).length) return;
    Object.assign(lastQueuedDataRef.current, updates);
    Object.keys(updates).forEach(key => locallyEditedFieldsRef.current.add(key));
    trackSave(onAutoSave(trip.id, updates));
  }, [form, isSpecial, onAutoSave, trip?.id, canEdit]);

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
    if (!editingActive || !isSpecial || !form.service_name?.trim()) {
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
  }, [editingActive, form.category, form.service_name, form.departure_lat, form.departure_lng, isAccommodation, isSpecial, trip?.id, trips]);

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

  const openCard = card => {
    if (!canEdit) return;
    setTouched(true);
    setEditing(previous => new Set(previous).add(card));
  };
  const closeCard = card => setEditing(previous => {
    const next = new Set(previous);
    next.delete(card);
    return next;
  });
  const cardInvalid = card => Object.entries(errors).some(([key, message]) => message && cardForField(key, isSpecial) === card);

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
      setEditing(previous => {
        const next = new Set(previous);
        Object.keys(errs).forEach(key => next.add(cardForField(key, isSpecial)));
        return next;
      });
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
      onCreated(savedTrip);
    } catch (error) {
      console.error('Failed to save trip:', error);
      setSaveError(error.message || t("儲存失敗，請稍後再試。"));
    } finally {
      setSaving(false);
    }
  };

  const handleCopy = async () => {
    if (!trip?.id || trip._shared || copying) return;
    setCopying(true);
    setCopyError('');
    try {
      const copiedTrip = await db.entities.Trip.create(getTripEditableData(trip));
      onCopied(copiedTrip, trip.id);
    } catch (error) {
      setCopyError(error.message || t("複製行程失敗，請稍後再試。"));
    } finally {
      setCopying(false);
    }
  };

  const handleDelete = async () => {
    setDeleting(true);
    setDeleteError('');
    try {
      await db.entities.Trip.update(trip.id, makeTrashUpdate());
      setShowDeleteConfirm(false);
      setDirty(false);
      onDelete();
    } catch (error) {
      console.error('Failed to move trip to trash:', error);
      setDeleteError(error.message || t("移到垃圾桶失敗，請稍後再試。"));
    } finally {
      setDeleting(false);
    }
  };

  const closeImmediately = () => {
    setShowDiscardConfirm(false);
    setDirty(false);
    onClose();
  };
  const requestClose = () => isNew && hasUnsavedChanges ? setShowDiscardConfirm(true) : closeImmediately();

  // Display values follow the live form, so edits show up as soon as a card closes.
  const view = { ...trip, ...form };
  const color = getCategoryColor(view, settings);
  const iconKey = getCategoryIcon(view, settings);
  const relativeDay = useRelativeTrip(view);
  const liveInfo = realtime || trip?._railRealtime || null;
  const hasLiveTimes = !isSpecial && liveInfo?.status === 'matched';
  const fare = formatFare(form);
  const duration = computedDuration || formatDuration(trip?.duration_minutes);
  const distance = form.distance_km !== '' && form.distance_km != null ? `${form.distance_km} km` : '';
  // Seat parts are shown as "K車16席": the value full size, its unit smaller.
  // Placeholders such as "/" count as empty.
  const seatParts = [
    ['car', form.car_number, "{0} 車"],
    ['row', form.row_number, "{0} 行"],
    ['seat', form.seat_number, "{0} 席"],
  ].filter(([, value]) => hasValue(value));
  const seatInfo = seatParts.length > 0 && (
    <span className="inline-flex flex-wrap items-baseline gap-x-1.5">
      {seatParts.map(([key, value, template]) => {
        const [before, after] = t(template, { 0: '\u0000' }).split('\u0000');
        return (
          <span key={key} className="inline-flex items-baseline gap-x-0.5">
            {before?.trim() && <span className="text-[12px] font-medium text-app-secondary">{before.trim()}</span>}
            <span>{String(value).trim()}</span>
            {after?.trim() && <span className="text-[12px] font-medium text-app-secondary">{after.trim()}</span>}
          </span>
        );
      })}
    </span>
  );
  const seatClass = hasValue(form.seat_class) ? form.seat_class : '';
  const vehicleModel = liveInfo?.vehicleModel ? `${liveInfo.vehicleModel}（RTT）` : hasValue(form.vehicle_model) ? form.vehicle_model : '';

  if (routeBuilderOpen) {
    return (
      <Suspense fallback={null}>
        <RouteBuilderModal
          initialStart={[form.departure_lat, form.departure_lng]}
          initialEnd={[form.arrival_lat, form.arrival_lng]}
          initialStartName={form.departure_station}
          initialEndName={form.arrival_station}
          onClose={() => setRouteBuilderOpen(false)}
          onUseRoute={handleGeneratedRoute}
        />
      </Suspense>
    );
  }

  if (placeLocationPickerOpen) {
    return (
      <Suspense fallback={null}>
        <PlaceLocationPickerModal
          placeName={form.service_name}
          category={form.category}
          isAccommodation={isAccommodation}
          initialPoint={[form.departure_lat, form.departure_lng]}
          onClose={() => setPlaceLocationPickerOpen(false)}
          onUseLocation={handlePlaceLocation}
        />
      </Suspense>
    );
  }

  if (showPdf) return <BookingViewer url={form.booking_pdf_url} onClose={() => setShowPdf(false)} />;
  if (showRailAlternatives) return <Suspense fallback={
    <ResponsiveTaskSurface title={t("較早／較晚列車")} description={t("正在載入替代列車…")} onClose={() => setShowRailAlternatives(false)}>
      <p role="status">{t("正在載入替代列車…")}</p>
    </ResponsiveTaskSurface>
  }>
    <RailTripAlternatives tripId={trip.id} onClose={() => setShowRailAlternatives(false)} onSaved={result => {
      setShowRailAlternatives(false);
      onRailSaved(result, trip.id);
    }} />
  </Suspense>;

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

  const durationStatus = (
    <div className="flex min-h-11 items-center justify-between gap-3 rounded-xl bg-app-fg/[0.045] px-3 py-2" role="status">
      <span className="text-[13px] text-app-secondary">{t("計算交通時間")}</span>
      <span className={`text-[14px] font-semibold tabular-nums ${computedDuration ? 'text-app-success' : 'text-app-tertiary'}`}>{computedDuration || t("尚未能計算")}</span>
    </div>
  );

  const uploadErrorNote = uploadError && <p role="alert" className="rounded-xl bg-app-danger/10 px-3 py-2.5 text-[12px] text-app-danger">{t(uploadError)}</p>;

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

  const cardProps = card => ({
    editing: editing.has(card),
    canEdit,
    onEdit: () => openCard(card),
    onDone: () => closeCard(card),
    invalid: cardInvalid(card),
  });

  // ---- Header (Flighty-style title with the trip type icon) ----
  // Stations are already shown below, so the header carries only the name.
  const headline = form.service_name;
  const headerMeta = [form.date, categoryLabel(form.category), isAttraction && form.departure_time].filter(Boolean).join(' · ');

  const summaryCard = (
    <EditableCard
      {...cardProps('summary')}
      title={t("基本資料")}
      editLabel={t("編輯基本資料")}
      editor={(
        <>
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
          {isAttraction && field(t("參觀時間"), 'departure_time', 'time')}
        </>
      )}
    >
      <div className="flex items-start gap-3">
        <span
          className="flex h-12 w-12 flex-none items-center justify-center rounded-2xl"
          style={{ backgroundColor: `color-mix(in srgb, ${color} 16%, transparent)` }}
          aria-hidden="true"
        >
          <CategoryIcon icon={iconKey} className="h-6 w-6" style={{ color }} />
        </span>
        <div className="min-w-0 flex-1 pr-4">
          <p className="break-words text-[12px] font-semibold text-app-secondary">{headerMeta || categoryLabel(form.category)}</p>
          <h3 className={cn('mt-0.5 break-words text-[22px] font-bold leading-tight tracking-[-0.02em]', headline ? 'text-app-fg' : 'text-app-tertiary')}>
            {headline || t("新增行程")}
          </h3>
          {trip?._shared && (
            <p className="mt-1 inline-flex items-center gap-1 text-[12px] text-app-secondary"><Share2 className="h-3.5 w-3.5" aria-hidden="true" />{t("共享")}</p>
          )}
        </div>
      </div>
    </EditableCard>
  );

  // ---- Status banner (relative day or live state, total time and distance) ----
  const departureLive = hasLiveTimes ? liveInfo.departure : null;
  const arrivalLive = hasLiveTimes ? liveInfo.arrival : null;
  let statusText = isNew ? '' : relativeDay.spoken;
  let statusTone = 'neutral';
  if (hasLiveTimes) {
    const delay = arrivalLive?.delayMinutes ?? departureLive?.delayMinutes;
    const late = delay > 0;
    const delayText = Math.abs(delay) < 1 ? t("少於 1") : String(Math.round(Math.abs(delay ?? 0)));
    const delayLabel = delay > 0 ? t("延誤 {0} 分", { 0: delayText }) : delay < 0 ? t("提早 {0} 分", { 0: delayText }) : t("準時");
    if (departureLive?.cancelled || arrivalLive?.cancelled) {
      statusText = t("已取消");
      statusTone = 'danger';
    } else if (arrivalLive?.actual) {
      statusText = `${t("已到達")} · ${delayLabel}`;
      statusTone = late ? 'danger' : 'success';
    } else if (departureLive?.actual) {
      statusText = `${t("已出發")} · ${delayLabel}`;
      statusTone = late ? 'danger' : 'success';
    } else if (departureLive?.time || arrivalLive?.time) {
      statusText = `${relativeDay.spoken} · ${delayLabel}`;
      statusTone = late ? 'danger' : 'success';
    }
  }
  const statusDetail = [duration && t("總時間 {0}", { 0: duration }), distance].filter(Boolean).join(' · ');
  const statusBanner = !isSpecial && (statusText || statusDetail) && (
    <div
      className={cn(
        'rounded-2xl border px-4 py-3',
        statusTone === 'danger' && 'border-app-danger/35 bg-app-danger/10',
        statusTone === 'success' && 'border-app-success/35 bg-app-success/10',
        statusTone === 'neutral' && 'border-app-separator/25 bg-app-fg/[0.035]',
      )}
      role="status"
    >
      {statusText && <p className={cn('text-[17px] font-bold leading-snug', statusTone === 'danger' ? 'text-app-danger' : statusTone === 'success' ? 'text-app-success' : 'text-app-fg')}>{statusText}</p>}
      {statusDetail && <p className="mt-0.5 text-[14px] tabular-nums text-app-secondary">{statusDetail}</p>}
    </div>
  );

  // ---- Departure / arrival (stacked vertically like Flighty) ----
  const journeyCard = !isSpecial && (
    <section className="rounded-2xl border border-app-separator/25 bg-app-fg/[0.035] p-1.5" aria-label={t("出發與到達")}>
      <EditableCard
        {...cardProps('departure')}
        bare
        hint={!departureLive?.platform}
        title={t("出發")}
        editLabel={t("編輯出發資料")}
        editor={(
          <>
            {field(t("出發站"), 'departure_station', 'text', t("HKG 香港"), true)}
            <div className="grid gap-4 sm:grid-cols-3">
              {field(t("出發時間"), 'departure_time', 'time')}
              {field(t("出發 UTC 偏移"), 'departure_tz_offset', 'number', t("例：8"))}
              {countryField(t("出發國家"), 'departure_country')}
            </div>
            {durationStatus}
          </>
        )}
      >
        <StationStop
          kind="departure"
          station={form.departure_station}
          country={form.departure_country}
          time={form.departure_time}
          tzOffset={form.departure_tz_offset}
          event={departureLive}
          date={form.date}
          color={color}
        />
      </EditableCard>
      <div className="flex items-center gap-2 py-1 pl-[22px] pr-3 text-[12px] tabular-nums text-app-tertiary" aria-hidden="true">
        <Clock3 className="h-3.5 w-3.5 flex-none" />
        <span className="flex-none">{[duration, distance].filter(Boolean).join(' · ') || '—'}</span>
        <span className="h-px flex-1 bg-app-separator/40" />
      </div>
      <EditableCard
        {...cardProps('arrival')}
        bare
        hint={!arrivalLive?.platform}
        title={t("到達")}
        editLabel={t("編輯到達資料")}
        editor={(
          <>
            {field(t("到達站"), 'arrival_station', 'text', t("KIX 大阪關西"), true)}
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              {field(t("到達時間"), 'arrival_time', 'time')}
              {field(t("抵達日偏移"), 'arrival_day_offset', 'number', t("例：1"))}
              {field(t("到達 UTC 偏移"), 'arrival_tz_offset', 'number', t("例：9"))}
              {countryField(t("到達國家"), 'arrival_country')}
            </div>
            {durationStatus}
          </>
        )}
      >
        <StationStop
          kind="arrival"
          station={form.arrival_station}
          country={form.arrival_country}
          time={form.arrival_time}
          tzOffset={form.arrival_tz_offset}
          dayOffset={form.arrival_day_offset}
          event={arrivalLive}
          date={form.date}
          color={color}
        />
      </EditableCard>
      {liveInfo?.provider === 'transitous' && (
        <p className="px-3 pb-2 pt-1 text-[11px] text-app-tertiary">
          {t("即時資料來源：")}<a className="underline underline-offset-2" href="https://transitous.org/sources/" target="_blank" rel="noreferrer">Transitous</a>
        </p>
      )}
      {liveInfo && (!hasLiveTimes || liveInfo.stale) && (
        <div className="px-3 pb-2"><RailRealtimeInfo info={liveInfo} date={form.date} compact showTiming={false} /></div>
      )}
    </section>
  );

  // ---- Detail tiles (ticket, seat, vehicle, route) ----
  const tileSpan = card => editing.has(card) ? 'col-span-2' : '';
  const ticketCard = (
    <EditableCard
      {...cardProps('ticket')}
      className={tileSpan('ticket')}
      icon={Ticket}
      title={t("票券")}
      editLabel={t("編輯票券")}
      editor={(
        <>
          {uploadErrorNote}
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
              <Label htmlFor="trip-fare">{isSpecial ? t("費用") : t("票價")}</Label>
              <Input id="trip-fare" inputMode="decimal" value={form.fare || ''} onChange={event => set('fare', event.target.value)} placeholder={isAccommodation ? '12000' : '1287.8'} />
            </div>
          </div>
          {pdfAttachment}
        </>
      )}
    >
      <TileContent
        icon={Ticket}
        label={isSpecial ? t("費用") : t("票價")}
        value={fare}
        action={form.booking_pdf_url && (
          <button
            type="button"
            onClick={() => setShowPdf(true)}
            className="pointer-events-auto relative z-[2] -my-1 inline-flex min-h-8 items-center gap-1 rounded-lg bg-app-accent/10 px-2.5 text-[12px] font-bold text-app-accent hover:bg-app-accent/20"
          >
            <FileText className="h-3.5 w-3.5" aria-hidden="true" />{t("確認書")}
          </button>
        )}
      />
    </EditableCard>
  );

  const seatLabel = isSpecial ? (isAccommodation ? t("房型") : t("票種")) : t("座位");
  const seatCard = (
    <EditableCard
      {...cardProps('seat')}
      className={tileSpan('seat')}
      icon={Armchair}
      title={seatLabel}
      editLabel={t("編輯{0}", { 0: seatLabel })}
      editor={isSpecial
        ? field(isAccommodation ? t("房型") : t("票種"), 'seat_class', 'text', isAccommodation ? t("豪華雙人房") : t("成人票"))
        : (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            {field(t("座席等級"), 'seat_class', 'text', t("經濟艙"))}
            {field(t("車廂"), 'car_number', 'text', '9')}
            {field(t("行"), 'row_number', 'text', 'E')}
            {field(t("座位"), 'seat_number', 'text', '12A')}
          </div>
        )}
    >
      <TileContent
        icon={Armchair}
        label={seatLabel}
        value={isSpecial ? seatClass : seatInfo || seatClass}
        detail={!isSpecial && seatInfo ? seatClass : ''}
      />
    </EditableCard>
  );

  const vehicleCard = !isSpecial && (
    <EditableCard
      {...cardProps('vehicle')}
      className={tileSpan('vehicle')}
      icon={TrainFront}
      title={t("車型／機型")}
      editLabel={t("編輯{0}", { 0: t("車型／機型") })}
      editor={field(t("車型／機型"), 'vehicle_model', 'text', 'A320')}
    >
      <TileContent icon={TrainFront} label={t("車型／機型")} value={vehicleModel} />
    </EditableCard>
  );

  const routeCard = !isSpecial && (
    <EditableCard
      {...cardProps('route')}
      className={tileSpan('route')}
      icon={Route}
      title={t("經由線路")}
      editLabel={t("編輯{0}", { 0: t("經由線路") })}
      editor={(
        <div className="grid gap-4 sm:grid-cols-2">
          {field(t("經由線路"), 'route', 'text', t("例：JR 關西機場線"))}
          {field(t("里程（km）"), 'distance_km', 'number', '2477.0')}
        </div>
      )}
    >
      <TileContent icon={Route} label={t("經由線路")} value={hasValue(form.route) ? form.route : ''} detail={distance} />
    </EditableCard>
  );

  // ---- Location and map route ----
  const hasCoordinates = isSpecial
    ? form.departure_lat !== '' && form.departure_lng !== ''
    : form.departure_lat !== '' && form.departure_lng !== '' && form.arrival_lat !== '' && form.arrival_lng !== '';
  const locationValue = isSpecial
    ? (hasCoordinates ? `${form.departure_lat}, ${form.departure_lng}` : '')
    : form.kml_url
      ? (autoReusedFrom ? t("已自動重用相同行程路線") : generatedRouteMode ? t("已產生：{0}", { 0: t(ROUTE_MODES[generatedRouteMode].label) }) : uploadName('kml') || t("已有路線檔案"))
      : '';
  // The card only says whether a location or route file exists; names and
  // coordinates are in its editor.
  const locationSummary = isSpecial
    ? (hasCoordinates ? t("已設定位置") : '')
    : (form.kml_url ? t("已有路線檔案") : '');
  const locationDetail = isSpecial
    ? form.departure_country
    : hasCoordinates ? t("已設定起點及終點座標") : '';
  const locationCard = (
    <EditableCard
      {...cardProps('location')}
      icon={MapPinned}
      title={t("位置與路線")}
      editLabel={t("編輯{0}", { 0: t("位置與路線") })}
      editor={(
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[12px] leading-relaxed text-app-secondary">{t("站名與座標分開保存，搜尋不會改寫名稱。")}</p>
            <Button type="button" variant="outline" size="sm" onClick={isSpecial ? () => setPlaceLocationPickerOpen(true) : autoFillCoords}>
              <Search aria-hidden="true" />{isSpecial ? t("搜尋位置") : t("查詢機場座標")}
            </Button>
          </div>
          {coordLookupMsg && <p role="status" className="rounded-xl bg-app-accent/10 px-3 py-2.5 text-[12px] leading-relaxed text-app-secondary">{coordLookupMsg}</p>}
          {isSpecial && countryField(t("國家"), 'departure_country')}
          <div className="grid gap-4 sm:grid-cols-2">
            {field(isSpecial ? t("緯度") : t("出發緯度"), 'departure_lat', 'number', isSpecial ? '35.714' : '22.308')}
            {field(isSpecial ? t("經度") : t("出發經度"), 'departure_lng', 'number', isSpecial ? '139.796' : '113.918')}
          </div>
          {!isSpecial && (
            <>
              <div className="grid gap-4 sm:grid-cols-2">
                {field(t("到達緯度"), 'arrival_lat', 'number', '34.434')}
                {field(t("到達經度"), 'arrival_lng', 'number', '135.244')}
              </div>
              {uploadErrorNote}
              <div className="rounded-xl bg-app-fg/[0.04] p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="min-w-0 flex-1 text-[13px] font-medium text-app-fg">{t("KML／GeoJSON 路線")}</span>
                  <Button type="button" size="sm" variant="outline" onClick={() => setRouteBuilderOpen(true)} disabled={uploadingKml}><MapPinned aria-hidden="true" />{t("在地圖建立")}</Button>
                </div>
                {form.kml_url ? (
                  <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-app-separator/25 pt-3">
                    <span className="inline-flex min-w-0 flex-1 items-center gap-1.5 text-[12px] text-app-success" title={uploadName('kml')}>
                      <CheckCircle2 className="h-4 w-4 flex-none" aria-hidden="true" />
                      <span className="truncate">{locationValue}</span>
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
            </>
          )}
        </>
      )}
    >
      <TileContent
        icon={MapPinned}
        label={t("位置與路線")}
        value={locationSummary}
        detail={locationDetail}
      />
    </EditableCard>
  );

  const notesCard = (
    <EditableCard
      {...cardProps('notes')}
      icon={NotebookPen}
      title={t("備註")}
      editLabel={t("編輯{0}", { 0: t("備註") })}
      editor={(
        <div className="space-y-1.5">
          <Label htmlFor="trip-notes" className="sr-only">{t("備註")}</Label>
          <Textarea id="trip-notes" value={form.notes || ''} onChange={event => set('notes', event.target.value)} placeholder={isAccommodation ? t("例：包含早餐、12:00 退房") : isAttraction ? t("例：需要提前購票") : t("例：轉乘提示或延誤紀錄")} className="min-h-24" />
        </div>
      )}
    >
      <TileContent icon={NotebookPen} label={t("備註")} value={form.notes} />
    </EditableCard>
  );

  // ---- Footer ----
  const errorCount = Object.values(errors).filter(Boolean).length;
  const saveStatus = !canEdit ? '' : saveError ? t("儲存失敗，請重試") : saving ? t("儲存中…")
    : errorCount ? t("無效欄位尚未儲存，其餘修改已自動儲存")
      : touched ? t("所有修改已自動儲存") : t("點按卡片即可編輯");
  const footer = isNew ? (
    <div className="grid grid-cols-2 gap-3">
      <Button type="button" variant="outline" onClick={requestClose}>{t("取消")}</Button>
      <Button type="submit" form="trip-editor" disabled={saving}>{saving ? t("儲存中…") : t("新增行程")}</Button>
    </div>
  ) : (
    <div className="flex flex-wrap items-center gap-2">
      {isRailTrip(trip, settings) && <Button type="button" variant="outline" disabled={readOnly} onClick={() => setShowRailAlternatives(true)}>{t("較早／較晚列車")}</Button>}
      <p role="status" className={cn('min-w-0 flex-1 text-[12px]', saveError || errorCount ? 'text-app-danger' : 'text-app-secondary')}>{saveStatus}</p>
      {saveError && <Button type="button" variant="outline" onClick={() => trackSave(onRetrySave(trip.id))}>{t("重試儲存")}</Button>}
      {trip._shared ? (
        <span className="inline-flex min-h-10 items-center gap-1.5 text-[13px] text-app-secondary"><Share2 className="h-4 w-4" aria-hidden="true" />{t("共享行程為唯讀")}</span>
      ) : (
        <>
          <Button type="button" variant="ghost" size="icon" disabled={readOnly} className="text-app-danger" onClick={() => setShowDeleteConfirm(true)} aria-label={t("移到垃圾桶")} title={t("移到垃圾桶")}><Trash2 aria-hidden="true" /></Button>
          <Button type="button" variant="outline" size="icon" onClick={handleCopy} disabled={copying || readOnly} aria-label={copying ? t("複製中") : t("複製行程")} title={copying ? t("複製中") : t("複製行程")}><Copy aria-hidden="true" /></Button>
        </>
      )}
    </div>
  );

  return (
    <>
      <ResponsiveTaskSurface
        title={isNew ? t("新增行程") : t("行程詳情")}
        description={isNew ? t("點按卡片即可編輯；必填欄位以＊標示") : form.trip_name || ''}
        onClose={requestClose}
        footer={footer}
        inline={inline}
        size="md"
        busy={saving}
        bodyClassName="p-4 sm:p-5"
      >
        <form id="trip-editor" onSubmit={event => { event.preventDefault(); handleSubmit(); }} className="space-y-3" noValidate>
          {saveError && <div role="alert" className="rounded-xl border border-app-danger/25 bg-app-danger/10 px-3 py-2.5 text-[13px] text-app-danger">{saveError}</div>}
          {summaryCard}
          {statusBanner}
          {journeyCard}
          <div className="grid grid-cols-2 gap-3">
            {ticketCard}
            {seatCard}
            {vehicleCard}
            {routeCard}
          </div>
          {locationCard}
          {notesCard}
          {deleteError && <p role="alert" className="rounded-xl bg-app-danger/10 px-3 py-2.5 text-[13px] text-app-danger">{deleteError}</p>}
          {copyError && <p role="alert" className="rounded-xl bg-app-danger/10 px-3 py-2.5 text-[13px] text-app-danger">{copyError}</p>}
        </form>
      </ResponsiveTaskSurface>

      <AlertDialog open={showDeleteConfirm} onOpenChange={setShowDeleteConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("將行程移到垃圾桶？")}</AlertDialogTitle>
            <AlertDialogDescription>{t("行程會從列表和地圖隱藏，你之後仍可在垃圾桶還原。")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>{t("取消")}</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} disabled={deleting} className="bg-app-danger text-white hover:bg-app-danger/90">{deleting ? t("移動中…") : t("移到垃圾桶")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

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
