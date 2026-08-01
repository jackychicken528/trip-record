const SPECIAL_CATEGORIES = new Set(['住宿', '觀光']);

export function normalizePlaceName(value) {
  return String(value || '')
    .normalize('NFKC')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function validCoordinatePair(trip) {
  const rawLat = trip?.departure_lat;
  const rawLng = trip?.departure_lng;
  if (rawLat === null || rawLat === undefined || String(rawLat).trim() === ''
    || rawLng === null || rawLng === undefined || String(rawLng).trim() === '') return null;
  const lat = Number(rawLat);
  const lng = Number(rawLng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { lat, lng };
}

function compareNewestFirst(left, right) {
  const leftKey = `${left.date || ''}|${left.updated_date || ''}|${left.created_date || ''}`;
  const rightKey = `${right.date || ''}|${right.updated_date || ''}|${right.created_date || ''}`;
  return rightKey.localeCompare(leftKey);
}

/**
 * @param {Array<Record<string, any>>} trips
 * @param {{ serviceName?: string, category?: string, categoryAliases?: string[], categoryId?: string, mainCategoryId?: string, excludeId?: string | number }} [options]
 */
export function findReusablePlaceCoordinates(trips, options = {}) {
  const { serviceName, category, categoryAliases = [], categoryId, mainCategoryId, excludeId } = options;
  const categoryNames = new Set([category, ...categoryAliases].filter(Boolean));
  const specialType = SPECIAL_CATEGORIES.has(category)
    || categoryAliases.length > 0
    || ['main-hotel', 'main-attraction'].includes(mainCategoryId);
  if (!specialType) return null;
  const normalizedName = normalizePlaceName(serviceName);
  if (!normalizedName) return null;

  const matches = (Array.isArray(trips) ? trips : [])
    .filter(candidate => (
      candidate
      && candidate.id !== excludeId
      && !candidate._shared
      && !candidate.trashed_at
      && (categoryNames.has(candidate.category)
        || (categoryId && candidate.category_id === categoryId)
        || (mainCategoryId && candidate.main_category_id === mainCategoryId))
      && normalizePlaceName(candidate.service_name) === normalizedName
      && validCoordinatePair(candidate)
    ))
    .sort(compareNewestFirst);

  const sourceTrip = matches[0];
  const coordinates = validCoordinatePair(sourceTrip);
  return sourceTrip && coordinates ? { ...coordinates, sourceTrip } : null;
}
