import { t, categoryLabel } from '@/lib/i18n.js';
import { useLanguage } from '@/lib/LanguageContext';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button as LegacyButton } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { calcDurationMinutes, getTransportTypes, isSpecialCategory, normalizeCurrencyCode, parseFareCurrency } from '../lib/tripHelpers';
import { normalizeCountryCode } from '../lib/countryCodes';
import { formatTimeInput, isValidTime, normalizeTimeInput } from '../lib/timeInput';
import ResponsiveTaskSurface from './design/ResponsiveTaskSurface';

const Button = /** @type {import('react').ComponentType<any>} */ (LegacyButton);

const UNCHANGED = '__unchanged__';
const INITIAL_FORM = {
  trip_name: '',
  date: '',
  category: UNCHANGED,
  service_name: '',
  departure_station: '',
  departure_time: '',
  departure_tz_offset: '',
  departure_country: '',
  arrival_station: '',
  arrival_time: '',
  arrival_day_offset: '',
  arrival_tz_offset: '',
  arrival_country: '',
  seat_class: '',
  car_number: '',
  row_number: '',
  seat_number: '',
  route: '',
  vehicle_model: '',
  distance_km: '',
  fare_currency: '',
  fare: '',
  notes: '',
  booking_pdf_url: '',
  kml_url: '',
  departure_lat: '',
  departure_lng: '',
  arrival_lat: '',
  arrival_lng: '',
};

const TEXT_FIELDS = [
  'trip_name',
  'date',
  'service_name',
  'departure_station',
  'departure_time',
  'arrival_station',
  'arrival_time',
  'seat_class',
  'car_number',
  'row_number',
  'seat_number',
  'route',
  'vehicle_model',
  'fare',
  'notes',
  'booking_pdf_url',
  'kml_url',
];

const COUNTRY_FIELDS = ['departure_country', 'arrival_country'];
const NUMERIC_FIELDS = [
  'departure_tz_offset',
  'arrival_tz_offset',
  'arrival_day_offset',
  'distance_km',
  'departure_lat',
  'departure_lng',
  'arrival_lat',
  'arrival_lng',
];
const DURATION_FIELDS = ['departure_time', 'departure_tz_offset', 'arrival_time', 'arrival_day_offset', 'arrival_tz_offset'];
const TIME_FIELDS = ['departure_time', 'arrival_time'];

function isFilled(value) {
  return String(value ?? '').trim() !== '';
}

export default function BatchTripEditModal({ trips, settings, onClose, onAutoSave, onRetrySave }) {
  useLanguage();
  const transportTypes = getTransportTypes(settings);
  const subtypeOptions = transportTypes.flatMap(main => main.subtypes.map(subtype => ({ ...subtype, main_id: main.id })));
  const [form, setForm] = useState(INITIAL_FORM);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const lastQueuedUpdatesRef = useRef({});
  const lastQueuedTripsRef = useRef(new Map(trips.map(trip => [trip.id, trip])));
  const saveRevisionRef = useRef(0);
  const mountedRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const inputCls = 'text-app-fg';
  const inputErrCls = 'border-app-danger/70 bg-app-danger/[0.07] text-app-fg';
  const labelCls = 'text-[13px] text-app-secondary';

  const selectedNames = useMemo(() => trips.map(t => t.service_name || `${t.departure_station || ''} → ${t.arrival_station || ''}`).filter(Boolean).slice(0, 3), [trips]);

  const set = (key, value) => {
    setForm(prev => ({ ...prev, [key]: value }));
    if (errors[key]) setErrors(prev => ({ ...prev, [key]: null }));
  };

  const field = (label, key, type = 'text', placeholder = t("留空不變")) => (
    <div>
      <Label className={labelCls}>{t(label)}</Label>
      <Input
        type={type}
        value={form[key] ?? ''}
        onChange={e => set(key, TIME_FIELDS.includes(key) ? formatTimeInput(e.target.value) : e.target.value)}
        onBlur={TIME_FIELDS.includes(key) ? e => set(key, normalizeTimeInput(e.target.value)) : undefined}
        placeholder={TIME_FIELDS.includes(key) ? (placeholder || 'HH:MM') : placeholder}
        inputMode={TIME_FIELDS.includes(key) ? 'numeric' : undefined}
        maxLength={TIME_FIELDS.includes(key) ? 5 : undefined}
        pattern={TIME_FIELDS.includes(key) ? '(?:[01]\\d|2[0-3]):[0-5]\\d' : undefined}
        className={errors[key] ? inputErrCls : inputCls}
      />
      {errors[key] && <p className="mt-1 text-[12px] text-app-danger">{errors[key]}</p>}
    </div>
  );

  const countryField = (label, key) => (
    <div>
      <Label className={labelCls}>{t(label)}</Label>
      <Input
        value={form[key] ?? ''}
        onChange={e => set(key, e.target.value.toUpperCase().slice(0, 2))}
        placeholder={t("留空不變")}
        maxLength={2}
        className={errors[key] ? inputErrCls : inputCls}
      />
      {errors[key] && <p className="mt-1 text-[12px] text-app-danger">{errors[key]}</p>}
    </div>
  );

  const buildUpdates = () => {
    const nextErrors = {};
    const updates = {};

    TEXT_FIELDS.filter(key => !TIME_FIELDS.includes(key)).forEach(key => {
      if (isFilled(form[key])) updates[key] = form[key];
    });

    TIME_FIELDS.forEach(key => {
      if (!isFilled(form[key])) return;
      const value = normalizeTimeInput(form[key]);
      if (!isValidTime(value)) nextErrors[key] = t("請使用 24 小時格式 HH:MM（例如 09:30）");
      else updates[key] = value;
    });

    if (form.category !== UNCHANGED) {
      const selected = subtypeOptions.find(subtype => subtype.id === form.category);
      updates.category = selected?.name || form.category;
      if (selected) {
        updates.category_id = selected.id;
        updates.main_category_id = selected.main_id;
      }
    }

    COUNTRY_FIELDS.forEach(key => {
      if (!isFilled(form[key])) return;
      const normalized = normalizeCountryCode(form[key]);
      if (!normalized) nextErrors[key] = t("請填入 2 字母國家代碼");
      updates[key] = normalized;
    });

    if (isFilled(form.fare_currency)) {
      const normalized = normalizeCurrencyCode(form.fare_currency);
      if (!normalized) nextErrors.fare_currency = t("請填入 3 字母貨幣代碼");
      updates.fare_currency = normalized;
    }

    if (!updates.fare_currency && updates.fare) {
      const parsedFare = parseFareCurrency(updates.fare);
      if (parsedFare.fare_currency) {
        updates.fare_currency = parsedFare.fare_currency;
        updates.fare = parsedFare.fare;
      }
    }

    NUMERIC_FIELDS.forEach(key => {
      if (!isFilled(form[key])) return;
      const value = parseFloat(form[key]);
      if (!Number.isFinite(value)) nextErrors[key] = t("請填入數字");
      else updates[key] = value;
    });

    return { updates, nextErrors };
  };

  const trackSave = promises => {
    const revision = ++saveRevisionRef.current;
    setSaving(true);
    setSaveError('');
    Promise.all(promises).then(() => {
      if (mountedRef.current && revision === saveRevisionRef.current) setSaving(false);
    }).catch(error => {
      if (mountedRef.current && revision === saveRevisionRef.current) {
        setSaving(false);
        setSaveError(error.message || t("部分行程未能儲存，請重試。"));
      }
    });
  };

  useEffect(() => {
    const { updates, nextErrors } = buildUpdates();
    setErrors(nextErrors);
    const changed = Object.fromEntries(Object.entries(updates).filter(([key, value]) =>
      !nextErrors[key] && lastQueuedUpdatesRef.current[key] !== value));
    if (!Object.keys(changed).length) return;
    Object.assign(lastQueuedUpdatesRef.current, changed);
    trackSave([...lastQueuedTripsRef.current.values()].filter(trip => !trip._shared).map(trip => {
      const data = /** @type {any} */ ({ ...changed });
      const merged = { ...trip, ...data };
      const isSpecial = isSpecialCategory(merged, settings);

      if (isSpecial && (data.service_name || data.category) && merged.service_name) {
        data.departure_station = merged.service_name;
        data.arrival_station = merged.service_name;
        merged.departure_station = merged.service_name;
        merged.arrival_station = merged.service_name;
      }
      if (isSpecial && data.departure_country && !merged.arrival_country) {
        data.arrival_country = data.departure_country;
        merged.arrival_country = data.departure_country;
      }

      if (DURATION_FIELDS.some(key => Object.prototype.hasOwnProperty.call(data, key))) {
        const durationMins = calcDurationMinutes(
          merged.departure_time,
          merged.departure_tz_offset,
          merged.arrival_time,
          merged.arrival_day_offset,
          merged.arrival_tz_offset
        );
        data.duration_minutes = durationMins;
      }
      lastQueuedTripsRef.current.set(trip.id, { ...trip, ...data });
      return onAutoSave(trip.id, data);
    }));
  }, [form, onAutoSave, settings]);

  const footer = (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p role="status" className={`text-[12px] ${saveError || Object.keys(errors).length ? 'text-app-danger' : 'text-app-secondary'}`}>
        {saveError ? t("部分行程未能儲存") : saving ? t("儲存中…") : Object.keys(errors).length ? t("無效欄位尚未儲存，其餘修改已自動儲存") : t("修改會即時套用至所有選取行程")}
      </p>
      {saveError && <Button variant="outline" onClick={() => trackSave([...lastQueuedTripsRef.current.keys()].map(id => onRetrySave(id)))}>{t("重試儲存")}</Button>}
      <Button variant="outline" onClick={onClose}>{t("完成")}</Button>
    </div>
  );

  return (
    <ResponsiveTaskSurface
      title={t("批次編輯行程")}
      description={t("即時儲存至 {0} 筆；留空欄位保持不變{1}", { 0: trips.length, 1: selectedNames.length ? ` · ${selectedNames.join('、')}${trips.length > selectedNames.length ? '…' : ''}` : '' })}
      onClose={onClose}
      size="md"
      busy={saving}
      footer={footer}
      bodyClassName="p-4 sm:p-5"
    >
        <div className="space-y-4">
          {errors.form && <p role="alert" className="rounded-xl border border-app-danger/20 bg-app-danger/10 px-3 py-2.5 text-[12px] text-app-danger">{errors.form}</p>}
          {saveError && <p role="alert" className="rounded-xl bg-app-danger/10 px-3 py-2.5 text-[12px] text-app-danger">{saveError}</p>}

          <section className="space-y-3 rounded-2xl border border-app-separator/25 bg-app-fg/[0.025] p-4">
            <h3 className="text-[15px] font-semibold text-app-fg">{t("基本資料")}</h3>
            {field(t("行程名稱"), 'trip_name', 'text', t("留空不變"))}
            <div className="grid gap-3 sm:grid-cols-2">
              {field(t("日期"), 'date', 'date')}
              <div>
                <Label className={labelCls}>{t("類型")}</Label>
                <Select value={form.category} onValueChange={value => set('category', value)}>
                  <SelectTrigger className={inputCls + ' flex items-center'}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={UNCHANGED}>{t("不變")}</SelectItem>
                    {transportTypes.map(main => (
                      <SelectGroup key={main.id}>
                        <SelectLabel className="text-app-secondary">{categoryLabel(main)}</SelectLabel>
                        {main.subtypes.map(subtype => <SelectItem key={subtype.id} value={subtype.id}>{categoryLabel(subtype)}</SelectItem>)}
                      </SelectGroup>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            {field(t("航空名/列車名/住宿或景點名稱"), 'service_name')}
          </section>

          <section className="space-y-3 rounded-2xl border border-app-separator/25 bg-app-fg/[0.025] p-4">
            <h3 className="text-[15px] font-semibold text-app-fg">{t("站點與時間")}</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              {field(t("出發站"), 'departure_station')}
              {field(t("到達站"), 'arrival_station')}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {countryField(t("出發國家"), 'departure_country')}
              {countryField(t("到達國家"), 'arrival_country')}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {field(t("出發時間"), 'departure_time', 'text', t("HH:MM；留空不變"))}
              {field(t("出發時區"), 'departure_tz_offset', 'number', t("例如 8；留空不變"))}
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              {field(t("到達時間"), 'arrival_time', 'text', 'HH:MM')}
              {field(t("日偏移"), 'arrival_day_offset', 'number', t("例如 1"))}
              {field(t("到達時區"), 'arrival_tz_offset', 'number', t("例如 9"))}
            </div>
          </section>

          <section className="space-y-3 rounded-2xl border border-app-separator/25 bg-app-fg/[0.025] p-4">
            <h3 className="text-[15px] font-semibold text-app-fg">{t("座位、費用與備註")}</h3>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {field(t("座席等級"), 'seat_class')}
              {field(t("車廂"), 'car_number')}
              {field(t("行"), 'row_number')}
              {field(t("席"), 'seat_number')}
            </div>
            {field(t("經由線路"), 'route')}
            <div className="grid gap-3 sm:grid-cols-2">
              {field(t("車型/機型"), 'vehicle_model')}
              {field(t("里程 (km)"), 'distance_km', 'number')}
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <Label className={labelCls}>{t("貨幣")}</Label>
                <Input
                  value={form.fare_currency}
                  onChange={e => set('fare_currency', e.target.value.toUpperCase().slice(0, 3))}
                  placeholder={t("HKD；留空不變")}
                  maxLength={3}
                  className={errors.fare_currency ? inputErrCls : inputCls}
                />
                {errors.fare_currency && <p className="mt-1 text-[12px] text-app-danger">{errors.fare_currency}</p>}
              </div>
              <div className="col-span-2">
                {field(t("票價/費用"), 'fare')}
              </div>
            </div>
            <div>
              <Label className={labelCls}>{t("備注")}</Label>
              <Textarea
                value={form.notes}
                onChange={e => set('notes', e.target.value)}
                className={`${inputCls} min-h-[64px]`}
                placeholder={t("留空不變；填寫後會覆蓋所有選取行程的備注")}
              />
            </div>
          </section>

          <section className="space-y-3 rounded-2xl border border-app-separator/25 bg-app-fg/[0.025] p-4">
            <h3 className="text-[15px] font-semibold text-app-fg">{t("座標與附件網址")}</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              {field(t("出發緯度"), 'departure_lat', 'number')}
              {field(t("出發經度"), 'departure_lng', 'number')}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {field(t("到達緯度"), 'arrival_lat', 'number')}
              {field(t("到達經度"), 'arrival_lng', 'number')}
            </div>
            {field(t("訂位確認書 URL"), 'booking_pdf_url')}
            {field('KML/GeoJSON URL', 'kml_url')}
          </section>

        </div>
    </ResponsiveTaskSurface>
  );
}
