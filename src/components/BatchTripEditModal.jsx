import db from '@/api/localDb';
import { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { calcDurationMinutes, getCategories, normalizeCurrencyCode, parseFareCurrency } from '../lib/tripHelpers';
import { normalizeCountryCode } from '../lib/countryCodes';

const UNCHANGED = '__unchanged__';
const SPECIAL_CATEGORIES = ['住宿', '觀光'];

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

function isFilled(value) {
  return String(value ?? '').trim() !== '';
}

export default function BatchTripEditModal({ trips, settings, onClose, onSaved }) {
  const categories = getCategories(settings);
  const [form, setForm] = useState(INITIAL_FORM);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState(null);

  const isDark = !document.documentElement.classList.contains('theme-light');
  const inputCls = isDark
    ? 'bg-white/5 border-white/10 text-white placeholder:text-white/20 h-9 text-sm'
    : 'bg-black/5 border-black/10 text-slate-900 placeholder:text-slate-400 h-9 text-sm';
  const inputErrCls = isDark
    ? 'bg-red-500/10 border-red-500/50 text-white placeholder:text-white/20 h-9 text-sm'
    : 'bg-red-50 border-red-400 text-slate-900 placeholder:text-slate-400 h-9 text-sm';
  const labelCls = isDark ? 'text-white/50 text-xs' : 'text-slate-500 text-xs';

  const selectedNames = useMemo(() => trips.map(t => t.service_name || `${t.departure_station || ''} → ${t.arrival_station || ''}`).filter(Boolean).slice(0, 3), [trips]);

  const set = (key, value) => {
    setForm(prev => ({ ...prev, [key]: value }));
    if (errors[key]) setErrors(prev => ({ ...prev, [key]: null }));
  };

  const field = (label, key, type = 'text', placeholder = '留空不變') => (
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
        placeholder="留空不變"
        maxLength={2}
        className={errors[key] ? inputErrCls : inputCls}
      />
      {errors[key] && <p className="text-red-400 text-[11px] mt-0.5">{errors[key]}</p>}
    </div>
  );

  const buildUpdates = () => {
    const nextErrors = {};
    const updates = {};

    TEXT_FIELDS.forEach(key => {
      if (isFilled(form[key])) updates[key] = form[key];
    });

    if (form.category !== UNCHANGED) updates.category = form.category;

    COUNTRY_FIELDS.forEach(key => {
      if (!isFilled(form[key])) return;
      const normalized = normalizeCountryCode(form[key]);
      if (!normalized) nextErrors[key] = '請填入 2 字母國家代碼';
      updates[key] = normalized;
    });

    if (isFilled(form.fare_currency)) {
      const normalized = normalizeCurrencyCode(form.fare_currency);
      if (!normalized) nextErrors.fare_currency = '請填入 3 字母貨幣代碼';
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
      if (Number.isNaN(value)) nextErrors[key] = '請填入數字';
      else updates[key] = value;
    });

    return { updates, nextErrors };
  };

  const handleSubmit = async () => {
    const { updates, nextErrors } = buildUpdates();
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }
    if (Object.keys(updates).length === 0) {
      setErrors({ form: '請至少填入一個要批次更新的欄位。' });
      return;
    }

    setSaving(true);
    setProgress({ current: 0, total: trips.length });
    try {
      for (let i = 0; i < trips.length; i++) {
        const trip = trips[i];
        const data = { ...updates };
        const merged = { ...trip, ...data };
        const isSpecial = SPECIAL_CATEGORIES.includes(merged.category);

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
          if (durationMins) data.duration_minutes = durationMins;
        }

        await db.entities.Trip.update(trip.id, data);
        setProgress({ current: i + 1, total: trips.length });
      }
      onSaved();
    } finally {
      setSaving(false);
      setProgress(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4" onClick={e => e.target === e.currentTarget && !saving && onClose()}>
      <div className="bg-app-panel border border-app-fg/10 rounded-2xl w-full max-w-2xl max-h-[90vh] overflow-hidden flex flex-col">
        <div className="flex items-center justify-between p-4 border-b border-app-fg/10">
          <div>
            <h2 className="text-lg font-bold text-app-fg">批次編輯行程</h2>
            <p className="text-xs text-app-fg/45 mt-1">
              套用至 {trips.length} 筆；留空的欄位不會變更。
              {selectedNames.length > 0 ? ` ${selectedNames.join('、')}${trips.length > selectedNames.length ? '...' : ''}` : ''}
            </p>
          </div>
          <button
            onClick={onClose}
            disabled={saving}
            className="text-app-fg/40 hover:text-app-fg transition-colors p-3 -mr-2 rounded-xl min-h-[44px] min-w-[44px] flex items-center justify-center disabled:opacity-40"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 space-y-4 overflow-y-auto flex-1">
          {errors.form && <p className="text-red-400 text-xs rounded-lg border border-red-500/20 bg-red-500/10 px-3 py-2">{errors.form}</p>}

          <div className="space-y-3">
            <h3 className="text-xs font-medium text-app-fg/40 uppercase tracking-wider">基本資料</h3>
            {field('行程名稱', 'trip_name', 'text', '留空不變')}
            <div className="grid grid-cols-2 gap-3">
              {field('日期', 'date', 'date')}
              <div>
                <Label className={labelCls}>類型</Label>
                <Select value={form.category} onValueChange={value => set('category', value)}>
                  <SelectTrigger className={inputCls + ' flex items-center'}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={UNCHANGED}>不變</SelectItem>
                    {categories.map(c => <SelectItem key={c.name} value={c.name}>{c.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
            {field('航空名/列車名/住宿或景點名稱', 'service_name')}
          </div>

          <div className="space-y-3 border-t border-app-fg/10 pt-4">
            <h3 className="text-xs font-medium text-app-fg/40 uppercase tracking-wider">站點與時間</h3>
            <div className="grid grid-cols-2 gap-3">
              {field('出發站', 'departure_station')}
              {field('到達站', 'arrival_station')}
            </div>
            <div className="grid grid-cols-2 gap-3">
              {countryField('出發國家', 'departure_country')}
              {countryField('到達國家', 'arrival_country')}
            </div>
            <div className="grid grid-cols-2 gap-3">
              {field('出發時間', 'departure_time', 'text', 'HH:MM；留空不變')}
              {field('出發時區', 'departure_tz_offset', 'number', '例如 8；留空不變')}
            </div>
            <div className="grid grid-cols-3 gap-3">
              {field('到達時間', 'arrival_time', 'text', 'HH:MM')}
              {field('日偏移', 'arrival_day_offset', 'number', '例如 1')}
              {field('到達時區', 'arrival_tz_offset', 'number', '例如 9')}
            </div>
          </div>

          <div className="space-y-3 border-t border-app-fg/10 pt-4">
            <h3 className="text-xs font-medium text-app-fg/40 uppercase tracking-wider">座位、費用與備註</h3>
            <div className="grid grid-cols-4 gap-3">
              {field('座席等級', 'seat_class')}
              {field('車廂', 'car_number')}
              {field('行', 'row_number')}
              {field('席', 'seat_number')}
            </div>
            {field('經由線路', 'route')}
            <div className="grid grid-cols-2 gap-3">
              {field('車型/機型', 'vehicle_model')}
              {field('里程 (km)', 'distance_km', 'number')}
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <Label className={labelCls}>貨幣</Label>
                <Input
                  value={form.fare_currency}
                  onChange={e => set('fare_currency', e.target.value.toUpperCase().slice(0, 3))}
                  placeholder="HKD；留空不變"
                  maxLength={3}
                  className={errors.fare_currency ? inputErrCls : inputCls}
                />
                {errors.fare_currency && <p className="text-red-400 text-[11px] mt-0.5">{errors.fare_currency}</p>}
              </div>
              <div className="col-span-2">
                {field('票價/費用', 'fare')}
              </div>
            </div>
            <div>
              <Label className={labelCls}>備注</Label>
              <Textarea
                value={form.notes}
                onChange={e => set('notes', e.target.value)}
                className={`${inputCls} min-h-[64px]`}
                placeholder="留空不變；填寫後會覆蓋所有選取行程的備注"
              />
            </div>
          </div>

          <div className="space-y-3 border-t border-app-fg/10 pt-4">
            <h3 className="text-xs font-medium text-app-fg/40 uppercase tracking-wider">座標與附件網址</h3>
            <div className="grid grid-cols-2 gap-3">
              {field('出發緯度', 'departure_lat', 'number')}
              {field('出發經度', 'departure_lng', 'number')}
            </div>
            <div className="grid grid-cols-2 gap-3">
              {field('到達緯度', 'arrival_lat', 'number')}
              {field('到達經度', 'arrival_lng', 'number')}
            </div>
            {field('訂位確認書 URL', 'booking_pdf_url')}
            {field('KML/GeoJSON URL', 'kml_url')}
          </div>

          {progress && (
            <div className="rounded-lg border border-app-fg/10 bg-app-fg/5 px-3 py-2 space-y-2">
              <div className="flex items-center justify-between text-xs text-app-fg/50">
                <span>更新行程</span>
                <span>{progress.current}/{progress.total}</span>
              </div>
              <Progress value={progress.total ? Math.round((progress.current / progress.total) * 100) : 0} className="bg-app-fg/10 [&>div]:bg-blue-500" />
            </div>
          )}
        </div>

        <div className="flex gap-3 p-4 border-t border-app-fg/10">
          <Button variant="ghost" onClick={onClose} disabled={saving} className="flex-1 text-app-fg/60">取消</Button>
          <Button onClick={handleSubmit} disabled={saving} className="flex-1 bg-blue-600 hover:bg-blue-500 text-white">
            {saving ? '更新中...' : `套用至 ${trips.length} 筆`}
          </Button>
        </div>
      </div>
    </div>
  );
}
