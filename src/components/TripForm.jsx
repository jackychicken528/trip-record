import db from '@/api/localDb';
import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { MapPinned, Search, X, Upload, Trash2 } from 'lucide-react';

import { getCategories, calcDurationMinutes, formatDuration, normalizeCurrencyCode, parseFareCurrency } from '../lib/tripHelpers';
import { lookupStationCoordinates } from '../lib/locationLookup';
import { normalizeCountryCode } from '../lib/countryCodes';
import { findReusablePlaceCoordinates, normalizePlaceName } from '../lib/placeCoordinateReuse';
import { createGeneratedRouteFileName, resolveTripDistanceKm, ROUTE_MODES } from '../lib/routeBuilder';
import { serializeTripFormData } from '../lib/tripFormData';
import PlaceLocationPickerModal from './PlaceLocationPickerModal';
import RouteBuilderModal from './RouteBuilderModal';

const SPECIAL_CATEGORIES = ['住宿', '觀光'];

export default function TripForm({ trip, settings, trips = [], onClose, onSave, inline = false }) {
  const categories = getCategories(settings);

  const [form, setForm] = useState({
    trip_name: '',
    date: '', category: categories[0]?.name || '普通', service_name: '',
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
  const placeCoordinateLookupKeyRef = useRef('');

  const isSpecial = SPECIAL_CATEGORIES.includes(form.category);
  const isAccommodation = form.category === '住宿';
  const isAttraction = form.category === '觀光';

  // Find existing trips with same route that have a KML
  const similarKmlTrips = trips.filter(t => {
    if (!t.kml_url || t.id === trip?.id) return false;
    const dep = form.departure_station?.trim().toLowerCase();
    const arr = form.arrival_station?.trim().toLowerCase();
    if (!dep || !arr) return false;
    const tDep = t.departure_station?.trim().toLowerCase();
    const tArr = t.arrival_station?.trim().toLowerCase();
    return (tDep === dep && tArr === arr) || (tDep === arr && tArr === dep);
  });

  // Auto-reuse KML when stations match and no KML set yet
  useEffect(() => {
    if (!isSpecial && !form.kml_url && similarKmlTrips.length > 0) {
      set('kml_url', similarKmlTrips[0].kml_url);
      setAutoReusedFrom(similarKmlTrips[0]);
    }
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
      setForm(data);
    }
  }, [trip?.id]);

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
      return;
    }
    setSaving(true);
    try {
      const data = { ...form };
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
      onSave(serializedData.date);
    } finally {
      setSaving(false);
    }
  };

  const isDark = !document.documentElement.classList.contains('theme-light');
  const inputCls = isDark
    ? 'bg-white/5 border-white/10 text-white placeholder:text-white/20 h-9 text-sm'
    : 'bg-black/5 border-black/10 text-slate-900 placeholder:text-slate-400 h-9 text-sm';
  const inputErrCls = isDark
    ? 'bg-red-500/10 border-red-500/50 text-white placeholder:text-white/20 h-9 text-sm'
    : 'bg-red-50 border-red-400 text-slate-900 placeholder:text-slate-400 h-9 text-sm';
  const labelCls = isDark ? 'text-white/50 text-xs' : 'text-slate-500 text-xs';

  const field = (label, key, type = 'text', placeholder = '') => (
    <div>
      <Label className={labelCls}>{label}</Label>
      <Input
        type={type}
        value={form[key] ?? ''}
        onChange={e => set(key, e.target.value)}
        placeholder={placeholder}
        className={errors[key] ? inputErrCls : inputCls}
      />
      {errors[key] && <p className="text-red-400 text-[11px] mt-0.5">{errors[key]}</p>}
    </div>
  );

  const countryField = (label, key) => (
    <div>
      <Label className={labelCls}>{label}</Label>
      <Input
        value={form[key] ?? ''}
        onChange={e => set(key, e.target.value.toUpperCase().slice(0, 2))}
        placeholder="HK"
        maxLength={2}
        className={errors[key] ? inputErrCls : inputCls}
      />
      {errors[key] && <p className="text-red-400 text-[11px] mt-0.5">{errors[key]}</p>}
    </div>
  );

  const fareFields = (fareLabel, farePlaceholder) => (
    <div className="grid grid-cols-3 gap-3">
      <div>
        <Label className={labelCls}>貨幣</Label>
        <Input
          value={form.fare_currency || ''}
          onChange={e => set('fare_currency', e.target.value.toUpperCase().slice(0, 3))}
          placeholder="HKD"
          maxLength={3}
          className={errors.fare_currency ? inputErrCls : inputCls}
        />
        {errors.fare_currency && <p className="text-red-400 text-[11px] mt-0.5">{errors.fare_currency}</p>}
      </div>
      <div className="col-span-2">
        <Label className={labelCls}>{fareLabel}</Label>
        <Input
          value={form.fare || ''}
          onChange={e => set('fare', e.target.value)}
          placeholder={farePlaceholder}
          className={inputCls}
        />
      </div>
    </div>
  );

  const containerCls = inline
    ? 'flex flex-col h-full'
    : 'fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4';
  const panelCls = inline
    ? 'flex flex-col h-full bg-app-panel'
    : 'bg-slate-900 border border-white/10 rounded-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto';

  return (
    <div className={containerCls} onClick={!inline ? (e => e.target === e.currentTarget && onClose()) : undefined}>
      <div className={panelCls}>
        <div className="flex items-center justify-between p-4 border-b border-app-fg/10 sticky top-0 bg-app-panel z-10">
          <h2 className="text-lg font-bold text-app-fg">{trip?.id ? '編輯行程' : '新增行程'}</h2>
          <button onClick={onClose} className="text-app-fg/40 hover:text-app-fg transition-colors p-3 -mr-2 rounded-xl touch-manipulation min-h-[44px] min-w-[44px] flex items-center justify-center">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 space-y-4 overflow-y-auto flex-1">
          {/* Trip Name */}
          <div>
            <Label className={labelCls}>行程名稱（選填，用於分組）</Label>
            <Input
              value={form.trip_name || ''}
              onChange={e => set('trip_name', e.target.value)}
              placeholder="例：2025 日本春遊"
              className={inputCls}
            />
          </div>

          {/* Date + Category — always shown */}
          <div className="grid grid-cols-2 gap-3">
            {field('日期', 'date', 'date')}
            <div>
              <Label className={labelCls}>類型</Label>
              <Select value={form.category} onValueChange={v => { set('category', v); }}>
                <SelectTrigger className={(errors.category ? inputErrCls : inputCls) + ' flex items-center'}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {categories.map(c => <SelectItem key={c.name} value={c.name}>{c.name}</SelectItem>)}
                </SelectContent>
              </Select>
              {errors.category && <p className="text-red-400 text-[11px] mt-0.5">{errors.category}</p>}
            </div>
          </div>

          {/* Name field — label changes by category */}
          <div>
            <Label className={labelCls}>
              {isAccommodation ? '住宿名稱' : isAttraction ? '景點名稱' : '航空名/列車名'}
            </Label>
            <Input
              value={form.service_name || ''}
              onChange={e => set('service_name', e.target.value)}
              placeholder={isAccommodation ? '例：東京新宿 APA 飯店' : isAttraction ? '例：淺草寺' : '例：樂桃航空 MM68 大阪関西行'}
              className={errors.service_name ? inputErrCls : inputCls}
            />
            {errors.service_name && <p className="text-red-400 text-[11px] mt-0.5">{errors.service_name}</p>}
          </div>

          {/* Special category fields (住宿 / 觀光) */}
          {isSpecial && (
            <>
              {isAttraction && (
                <div>
                  <Label className={labelCls + ' mb-1 block'}>參觀時間</Label>
                  <Input value={form.departure_time || ''} onChange={e => set('departure_time', e.target.value)}
                    placeholder="HH:MM" className={inputCls} />
                </div>
              )}
              {field(isAccommodation ? '房型' : '票種', 'seat_class', 'text', isAccommodation ? '豪華雙人房' : '成人票')}
              {fareFields('費用', isAccommodation ? '12,000/晚' : '500')}
              <div>
                <Label className={labelCls}>備注</Label>
                <Textarea value={form.notes || ''} onChange={e => set('notes', e.target.value)}
                  className={`${inputCls} min-h-[56px]`}
                  placeholder={isAccommodation ? '早餐含、退房12:00' : '需提前購票'} />
              </div>
              <div className="border-t border-app-fg/10 pt-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-medium text-app-fg/40 uppercase tracking-wider">座標（用於地圖）</h3>
                  <button
                    type="button"
                    onClick={() => setPlaceLocationPickerOpen(true)}
                    className="flex items-center gap-1 text-xs text-blue-500 hover:text-blue-400 bg-blue-500/10 px-2 py-1 rounded-lg transition-colors"
                    title={`使用 OpenStreetMap 搜尋${isAccommodation ? '住宿' : '景點'}位置`}
                  >
                    <Search className="w-3 h-3" /> OSM 搜尋位置
                  </button>
                </div>
                {coordLookupMsg && (
                  <p className="text-[11px] text-app-fg/40">{coordLookupMsg}</p>
                )}
                <div>
                  {countryField('國家代碼（選填）', 'departure_country')}
                </div>
                <div className="grid grid-cols-2 gap-3">
                  {field('緯度', 'departure_lat', 'number', '35.714')}
                  {field('經度', 'departure_lng', 'number', '139.796')}
                </div>
              </div>
              <div className="border-t border-app-fg/10 pt-4 space-y-3">
                <h3 className="text-xs font-medium text-app-fg/40 uppercase tracking-wider">附件</h3>
                {uploadError && <p className="text-red-400 text-[11px]">{uploadError}</p>}
                <div className="flex items-center gap-3">
                  <span className="text-xs text-app-fg/40 w-20">訂位確認書</span>
                  {form.booking_pdf_url ? (
                    <div className="flex items-center gap-2 flex-1 min-w-0">
                      <span className="text-xs text-green-400 flex-1 truncate" title={uploadName('pdf')}>已上傳{uploadName('pdf') ? `：${uploadName('pdf')}` : ''}</span>
                      <Button size="sm" variant="ghost" className="text-red-400 hover:text-red-300 h-7" onClick={() => clearUpload('pdf')}><Trash2 className="w-3 h-3" /></Button>
                    </div>
                  ) : (
                    <label className="cursor-pointer">
                      <input type="file" accept=".pdf" className="hidden" onChange={e => handleFileUpload(e, 'pdf')} />
                      <span className="inline-flex items-center gap-1 text-xs text-app-fg/40 hover:text-app-fg/70 bg-app-fg/5 px-3 py-1.5 rounded-lg border border-app-fg/10">
                        {uploadingPdf ? '上傳中...' : <><Upload className="w-3 h-3" /> 上傳 PDF</>}
                      </span>
                    </label>
                  )}
                </div>
              </div>
            </>
          )}

          {/* Transit-only fields */}
          {!isSpecial && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label className={labelCls}>出發站</Label>
                  <Input value={form.departure_station || ''} onChange={e => set('departure_station', e.target.value)}
                    placeholder="HKG 香港" className={errors.departure_station ? inputErrCls : inputCls} />
                  {errors.departure_station && <p className="text-red-400 text-[11px] mt-0.5">{errors.departure_station}</p>}
                </div>
                <div>
                  <Label className={labelCls}>到達站</Label>
                  <Input value={form.arrival_station || ''} onChange={e => set('arrival_station', e.target.value)}
                    placeholder="KIX 大阪関西" className={errors.arrival_station ? inputErrCls : inputCls} />
                  {errors.arrival_station && <p className="text-red-400 text-[11px] mt-0.5">{errors.arrival_station}</p>}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                {countryField('出發國家（2 字母）', 'departure_country')}
                {countryField('到達國家（2 字母）', 'arrival_country')}
              </div>

              <div>
                <Label className={labelCls + ' mb-1 block'}>出發時間</Label>
                <div className="grid grid-cols-2 gap-3">
                  <Input value={form.departure_time || ''} onChange={e => set('departure_time', e.target.value)}
                    placeholder="HH:MM" className={inputCls} />
                  <Input type="number" value={form.departure_tz_offset ?? ''} onChange={e => set('departure_tz_offset', e.target.value)}
                    placeholder="時區 (如 8)" className={inputCls} />
                </div>
              </div>

              <div>
                <Label className={labelCls + ' mb-1 block'}>到達時間</Label>
                <div className="grid grid-cols-3 gap-3">
                  <Input value={form.arrival_time || ''} onChange={e => set('arrival_time', e.target.value)}
                    placeholder="HH:MM" className={inputCls} />
                  <Input type="number" value={form.arrival_day_offset ?? ''} onChange={e => set('arrival_day_offset', e.target.value)}
                    placeholder="日偏移 (如 1)" className={inputCls} />
                  <Input type="number" value={form.arrival_tz_offset ?? ''} onChange={e => set('arrival_tz_offset', e.target.value)}
                    placeholder="時區 (如 9)" className={inputCls} />
                </div>
              </div>

              <div className="flex items-center gap-2 px-3 py-2 bg-app-fg/5 rounded-lg border border-app-fg/10">
                <span className="text-xs text-app-fg/40">計算乘車時間：</span>
                <span className={`text-sm font-mono font-medium ${computedDuration ? 'text-green-400' : 'text-app-fg/20'}`}>
                  {computedDuration || '— 請填入時間'}
                </span>
              </div>

              <div className="grid grid-cols-4 gap-3">
                {field('座席等級', 'seat_class', 'text', '經濟艙')}
                {field('車廂', 'car_number', 'text', '9')}
                {field('行', 'row_number', 'text', 'E')}
                {field('席', 'seat_number', 'text', '/')}
              </div>

              {field('經由線路', 'route', 'text', '[JR] 関西空港線')}

              <div className="grid grid-cols-2 gap-3">
                {field('車型/機型', 'vehicle_model', 'text', 'A320')}
                {field('里程 (km)', 'distance_km', 'number', '2477.0')}
              </div>

              {fareFields('票價', '1,287.8')}

              <div>
                <Label className={labelCls}>備注</Label>
                <Textarea value={form.notes || ''} onChange={e => set('notes', e.target.value)}
                  className={`${inputCls} min-h-[56px]`}
                  placeholder="延遲30分鐘" />
              </div>

              <div className="border-t border-app-fg/10 pt-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-medium text-app-fg/40 uppercase tracking-wider">座標（用於地圖）</h3>
                  <button
                    type="button"
                    onClick={autoFillCoords}
                    className="flex items-center gap-1 text-xs text-blue-500 hover:text-blue-400 bg-blue-500/10 px-2 py-1 rounded-lg transition-colors"
                    title="使用離線機場資料查詢座標"
                  >
                    <Search className="w-3 h-3" /> 查詢座標
                  </button>
                </div>
                {coordLookupMsg && (
                  <p className="text-[11px] text-app-fg/40">{coordLookupMsg}</p>
                )}
                <div className="grid grid-cols-2 gap-3">
                  {field('出發緯度', 'departure_lat', 'number', '22.308')}
                  {field('出發經度', 'departure_lng', 'number', '113.918')}
                </div>
                <div className="grid grid-cols-2 gap-3">
                  {field('到達緯度', 'arrival_lat', 'number', '34.434')}
                  {field('到達經度', 'arrival_lng', 'number', '135.244')}
                </div>
              </div>

              <div className="border-t border-app-fg/10 pt-4 space-y-3">
                <h3 className="text-xs font-medium text-app-fg/40 uppercase tracking-wider">附件</h3>
                {uploadError && <p className="text-red-400 text-[11px]">{uploadError}</p>}
                <div className="flex items-center gap-3">
                  <span className="text-xs text-app-fg/40 w-20">訂位確認書</span>
                  {form.booking_pdf_url ? (
                    <div className="flex items-center gap-2 flex-1 min-w-0">
                      <span className="text-xs text-green-400 flex-1 truncate" title={uploadName('pdf')}>已上傳{uploadName('pdf') ? `：${uploadName('pdf')}` : ''}</span>
                      <Button size="sm" variant="ghost" className="text-red-400 hover:text-red-300 h-7" onClick={() => clearUpload('pdf')}><Trash2 className="w-3 h-3" /></Button>
                    </div>
                  ) : (
                    <label className="cursor-pointer">
                      <input type="file" accept=".pdf" className="hidden" onChange={e => handleFileUpload(e, 'pdf')} />
                      <span className="inline-flex items-center gap-1 text-xs text-app-fg/40 hover:text-app-fg/70 bg-app-fg/5 px-3 py-1.5 rounded-lg border border-app-fg/10">
                        {uploadingPdf ? '上傳中...' : <><Upload className="w-3 h-3" /> 上傳 PDF</>}
                      </span>
                    </label>
                  )}
                </div>
                <div className="flex flex-col gap-2">
                  <div className="flex items-center gap-3">
                    <span className="text-xs text-app-fg/40 w-20">路線檔案</span>
                    {form.kml_url ? (
                      <div className="flex items-center gap-2 flex-1 min-w-0">
                        <span className={`text-xs flex-1 truncate ${isDark ? 'text-green-400' : 'text-green-700'}`} title={uploadName('kml')}>
                          {autoReusedFrom
                            ? '自動重用'
                            : generatedRouteMode
                              ? `已產生：${ROUTE_MODES[generatedRouteMode].label}`
                              : `已上傳${uploadName('kml') ? `：${uploadName('kml')}` : ''}`}
                        </span>
                        <label className="cursor-pointer">
                          <input type="file" accept=".kml,.geojson" className="hidden" onChange={e => handleFileUpload(e, 'kml')} />
                          <span className="inline-flex items-center gap-1 text-xs text-app-fg/40 hover:text-app-fg/70 bg-app-fg/5 px-2 py-1 rounded-lg border border-app-fg/10">
                            {uploadingKml ? '上傳中...' : <><Upload className="w-3 h-3" /> 更換</>}
                          </span>
                        </label>
                        <Button size="sm" variant="ghost" className="text-red-400 hover:text-red-300 h-7" onClick={() => clearUpload('kml')}><Trash2 className="w-3 h-3" /></Button>
                      </div>
                    ) : (
                      <label className="cursor-pointer">
                        <input type="file" accept=".kml,.geojson" className="hidden" onChange={e => handleFileUpload(e, 'kml')} />
                        <span className="inline-flex items-center gap-1 text-xs text-app-fg/40 hover:text-app-fg/70 bg-app-fg/5 px-3 py-1.5 rounded-lg border border-app-fg/10">
                          {uploadingKml ? '上傳中...' : <><Upload className="w-3 h-3" /> 上傳 KML/GeoJSON</>}
                        </span>
                      </label>
                    )}
                    <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-xs flex-shrink-0 border-app-fg/15 bg-app-fg/5 text-app-fg/70 hover:bg-app-fg/10 hover:text-app-fg" onClick={() => setRouteBuilderOpen(true)} disabled={uploadingKml}>
                      <MapPinned className="w-3.5 h-3.5 mr-1" /> 地圖建立
                    </Button>
                  </div>
                  {autoReusedFrom && (
                    <div className="ml-0 flex items-center gap-2 bg-blue-500/10 border border-blue-500/20 rounded-lg px-3 py-2">
                      <span className="text-[10px] text-blue-400/70 uppercase tracking-wider flex-shrink-0">重用來源</span>
                      <div className="flex-1 min-w-0">
                        <span className="text-xs text-blue-300 font-medium">{autoReusedFrom.departure_station} → {autoReusedFrom.arrival_station}</span>
                        <span className="text-[10px] text-blue-400/60 ml-2">{autoReusedFrom.date}{autoReusedFrom.service_name ? ` · ${autoReusedFrom.service_name}` : ''}</span>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </div>

        <div className="flex gap-3 p-4 border-t border-app-fg/10 sticky bottom-0 bg-app-panel">
          <Button variant="ghost" onClick={onClose} className="flex-1 text-app-fg/60">取消</Button>
          <Button onClick={handleSubmit} disabled={saving} className="flex-1 bg-blue-600 hover:bg-blue-500 text-white">
            {saving ? '儲存中...' : '儲存'}
          </Button>
        </div>
      </div>
      {routeBuilderOpen && (
        <RouteBuilderModal
          initialStart={[form.departure_lat, form.departure_lng]}
          initialEnd={[form.arrival_lat, form.arrival_lng]}
          initialStartName={form.departure_station}
          initialEndName={form.arrival_station}
          onClose={() => setRouteBuilderOpen(false)}
          onUseRoute={handleGeneratedRoute}
        />
      )}
      {placeLocationPickerOpen && (
        <PlaceLocationPickerModal
          placeName={form.service_name}
          category={form.category}
          initialPoint={[form.departure_lat, form.departure_lng]}
          onClose={() => setPlaceLocationPickerOpen(false)}
          onUseLocation={handlePlaceLocation}
        />
      )}
    </div>
  );
}
