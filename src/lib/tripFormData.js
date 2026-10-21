import { t } from './i18n.js';
import { calcDurationMinutes, normalizeCurrencyCode, parseFareCurrency } from './tripHelpers.js';
import { normalizeCountryCode } from './countryCodes.js';
import { isValidTime, normalizeTimeInput } from './timeInput.js';

const TRIP_FIELDS = [
  'trip_name', 'date', 'category', 'category_id', 'main_category_id', 'service_name',
  'departure_station', 'departure_country', 'departure_time', 'departure_tz_offset',
  'arrival_station', 'arrival_country', 'arrival_time', 'arrival_day_offset', 'arrival_tz_offset',
  'duration_minutes', 'seat_class', 'car_number', 'row_number', 'seat_number',
  'route', 'vehicle_model', 'distance_km', 'fare', 'fare_currency', 'notes',
  'booking_pdf_url', 'booking_pdf_file_name', 'booking_pdf_stored_file_name',
  'kml_url', 'kml_file_name', 'kml_stored_file_name',
  'departure_lat', 'departure_lng', 'arrival_lat', 'arrival_lng',
];

const NUMERIC_FIELDS = [
  'distance_km',
  'departure_lat',
  'departure_lng',
  'arrival_lat',
  'arrival_lng',
  'departure_tz_offset',
  'arrival_tz_offset',
  'arrival_day_offset',
];

// Copy only trip content; storage assigns a fresh identity and ownership.
export function getTripEditableData(trip) {
  return Object.fromEntries(TRIP_FIELDS
    .filter(key => Object.hasOwn(trip, key))
    .map(key => [key, trip[key]]));
}

export function validateTripForm(form, { isSpecial = false } = {}) {
  const errors = {};
  if (!form.date) errors.date = t("請填入日期");
  if (!form.category) errors.category = t("請選擇類型");
  if (!form.service_name?.trim()) errors.service_name = isSpecial ? t("請填入名稱") : t("請填入航班/列車名稱");
  if (!isSpecial) {
    if (!form.departure_station?.trim()) errors.departure_station = t("請填入出發站");
    if (!form.arrival_station?.trim()) errors.arrival_station = t("請填入到達站");
  }
  ['departure_country', 'arrival_country'].forEach(key => {
    if (form[key] && !normalizeCountryCode(form[key])) errors[key] = t('請填入 2 字母國家代碼');
  });
  if (form.fare_currency && !normalizeCurrencyCode(form.fare_currency)) errors.fare_currency = t("請填入 3 字母貨幣代碼");
  ['departure_time', 'arrival_time'].forEach(key => {
    if (form[key] && !isValidTime(normalizeTimeInput(form[key]))) errors[key] = t('請使用 24 小時格式 HH:MM（例如 09:30）');
  });
  NUMERIC_FIELDS.forEach(key => {
    if (String(form[key] ?? '').trim() && !Number.isFinite(Number(form[key]))) errors[key] = t('請填入數字');
  });
  return errors;
}

export function prepareTripFormData(form, { isSpecial = false, isUpdate = false } = {}) {
  const data = getTripEditableData(form);
  data.departure_time = normalizeTimeInput(data.departure_time);
  data.arrival_time = normalizeTimeInput(data.arrival_time);
  if (isSpecial) {
    data.departure_station = data.service_name;
    data.arrival_station = data.service_name;
    if (data.departure_country && !data.arrival_country) data.arrival_country = data.departure_country;
  }
  data.departure_country = normalizeCountryCode(data.departure_country);
  data.arrival_country = normalizeCountryCode(data.arrival_country);
  data.fare_currency = normalizeCurrencyCode(data.fare_currency);
  if (!data.fare_currency && data.fare) {
    const parsed = parseFareCurrency(data.fare);
    if (parsed.fare_currency) Object.assign(data, parsed);
  }
  data.duration_minutes = calcDurationMinutes(
    data.departure_time, data.departure_tz_offset,
    data.arrival_time, data.arrival_day_offset, data.arrival_tz_offset,
  ) ?? null;
  return serializeTripFormData(data, { isUpdate });
}

export function getTripFormUpdates(form, previous, { isSpecial = false } = {}) {
  const errors = validateTripForm(form, { isSpecial });
  const validForm = { ...form };
  // Incomplete input stays in the editor while unrelated valid fields still save.
  Object.keys(errors).forEach(key => { validForm[key] = previous[key]; });
  if (errors.category) {
    validForm.category_id = previous.category_id;
    validForm.main_category_id = previous.main_category_id;
  }
  const data = prepareTripFormData(validForm, { isSpecial, isUpdate: true });
  const updates = Object.fromEntries(Object.entries(data)
    .filter(([key, value]) => (value ?? null) !== (previous[key] ?? null)));
  return { updates, errors };
}

export function resolveReusableTripDistanceKm(existingDistance, reusableDistance) {
  const hasExistingDistance = existingDistance !== undefined
    && existingDistance !== null
    && String(existingDistance).trim() !== '';
  if (hasExistingDistance) return existingDistance;

  const hasReusableDistance = reusableDistance !== undefined
    && reusableDistance !== null
    && String(reusableDistance).trim() !== '';
  return hasReusableDistance ? reusableDistance : existingDistance;
}

export function getTripStationMatchDirection(trip, departureStation, arrivalStation) {
  const departure = String(departureStation || '').trim().toLocaleLowerCase();
  const arrival = String(arrivalStation || '').trim().toLocaleLowerCase();
  if (!departure || !arrival) return null;

  const tripDeparture = String(trip?.departure_station || '').trim().toLocaleLowerCase();
  const tripArrival = String(trip?.arrival_station || '').trim().toLocaleLowerCase();
  if (tripDeparture === departure && tripArrival === arrival) return 'same';
  if (tripDeparture === arrival && tripArrival === departure) return 'reversed';
  return null;
}

export function resolveReusableTripRoute(existingRoute, reusableRoute, direction = 'same') {
  if (String(existingRoute || '').trim()) return existingRoute;

  const routeNames = String(reusableRoute || '')
    .split(/[,，]/)
    .map(routeName => routeName.trim())
    .filter(Boolean);
  if (routeNames.length === 0) return existingRoute;
  if (direction === 'reversed') routeNames.reverse();
  return routeNames.join(', ');
}

export function serializeTripFormData(formData, { isUpdate = false } = {}) {
  const data = { ...formData };

  NUMERIC_FIELDS.forEach(key => {
    const value = data[key];
    if (value !== '' && value !== null && value !== undefined) {
      const parsedValue = Number.parseFloat(value);
      if (Number.isFinite(parsedValue)) {
        data[key] = parsedValue;
      } else {
        delete data[key];
      }
      return;
    }

    if (isUpdate && Object.hasOwn(data, key)) {
      data[key] = null;
    } else {
      delete data[key];
    }
  });

  Object.keys(data).forEach(key => {
    if (data[key] !== '') return;
    if (isUpdate) {
      // Update backends merge payloads, so null explicitly clears an existing value.
      data[key] = null;
    } else {
      delete data[key];
    }
  });

  return data;
}
