export function formatRelativeDay(days) {
  const numericDays = Number(days);
  const safeDays = Number.isFinite(numericDays) ? Math.trunc(numericDays) : 0;
  if (safeDays === 0) {
    return { number: 0, label: '今天', spoken: '今天' };
  }
  const number = Math.abs(safeDays);
  const label = safeDays > 0 ? '天後' : '天前';
  return { number, label, spoken: `${number} ${label}` };
}
