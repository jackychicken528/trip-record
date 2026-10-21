import { t } from './i18n.js';
export function formatRelativeDay(days) {
  const numericDays = Number(days);
  const safeDays = Number.isFinite(numericDays) ? Math.trunc(numericDays) : 0;
  if (safeDays === 0) {
    return { number: 0, label: t("今天"), spoken: t("今天") };
  }
  const number = Math.abs(safeDays);
  const label = safeDays > 0 ? t("天後") : t("天前");
  return { number, label, spoken: `${number} ${label}` };
}
