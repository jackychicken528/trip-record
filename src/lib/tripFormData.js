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
