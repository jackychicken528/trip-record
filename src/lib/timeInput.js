const TIME_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

/**
 * Keep the editable value keyboard-friendly while making the separator
 * deterministic across operating systems. The native time input is avoided
 * because macOS renders it according to the user's locale.
 */
export function formatTimeInput(value) {
  const raw = String(value ?? '').replace(/[^\d:]/g, '');
  const colonIndex = raw.indexOf(':');

  if (colonIndex >= 0) {
    const hours = raw.slice(0, colonIndex).replace(/\D/g, '').slice(0, 2);
    const minutes = raw.slice(colonIndex + 1).replace(/\D/g, '').slice(0, 2);
    return `${hours}:${minutes}`;
  }

  const digits = raw.replace(/\D/g, '').slice(0, 4);
  if (digits.length <= 2) return digits;
  return `${digits.slice(0, 2)}:${digits.slice(2)}`;
}

export function normalizeTimeInput(value) {
  const formatted = formatTimeInput(value);
  const match = formatted.match(/^(\d{1,2}):(\d{1,2})$/);
  if (!match) return formatted;
  return `${match[1].padStart(2, '0')}:${match[2].padStart(2, '0')}`;
}

export function isValidTime(value) {
  return TIME_PATTERN.test(String(value ?? ''));
}
