import { t, getLocale } from '@/lib/i18n.js';
import { useLanguage } from '@/lib/LanguageContext';
import { memo, useMemo } from 'react';
import { CalendarDays, ChevronRight, Clock3, Share2 } from 'lucide-react';

function getGroupStatus(startDate, endDate) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const start = new Date(`${startDate}T00:00:00`);
  const end = new Date(`${endDate}T00:00:00`);
  if (end < today) return 'past';
  if (start > today) return 'future';
  return 'current';
}

function getDurationDays(startDate, endDate) {
  const start = new Date(`${startDate}T00:00:00`);
  const end = new Date(`${endDate}T00:00:00`);
  return Math.round((end.getTime() - start.getTime()) / 86400000) + 1;
}

function formatCompactDate(value) {
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(getLocale(), { month: 'short', day: 'numeric' }).format(date);
}

const STATUS_META = {
  current: { label: '進行中', dot: 'bg-app-success' },
  future: { label: '未來行程', dot: 'bg-app-accent' },
  past: { label: '過去行程', dot: 'bg-app-tertiary' },
};

const MemoTripGroupList = memo(function TripGroupList(/** @type {any} */ props) {
  const { language } = useLanguage();
  const { trips, onGroupClick } = props;
  const groups = useMemo(() => {
    const grouped = {};
    trips.forEach(trip => {
      if (!trip.trip_name) return;
      const key = trip._groupKey || trip.trip_name;
      const displayName = trip._shared ? t("共享：{0}", { 0: trip._groupLabel || trip.trip_name }) : trip.trip_name;
      if (!grouped[key]) grouped[key] = { key, name: displayName, dates: [], shared: Boolean(trip._shared) };
      grouped[key].dates.push(trip.date);
    });
    return Object.values(grouped).map(group => {
      const sortedDates = [...group.dates].sort();
      const startDate = sortedDates[0];
      const endDate = sortedDates[sortedDates.length - 1];
      return {
        key: group.key,
        name: group.name,
        shared: group.shared,
        startDate,
        endDate,
        status: getGroupStatus(startDate, endDate),
        days: getDurationDays(startDate, endDate),
      };
    });
  }, [trips, language]);

  const sections = [
    { status: 'current', items: groups.filter(group => group.status === 'current').sort((a, b) => a.startDate.localeCompare(b.startDate)) },
    { status: 'future', items: groups.filter(group => group.status === 'future').sort((a, b) => a.startDate.localeCompare(b.startDate)) },
    { status: 'past', items: groups.filter(group => group.status === 'past').sort((a, b) => b.startDate.localeCompare(a.startDate)) },
  ];

  if (groups.length === 0) {
    return (
      <div className="flex min-h-56 flex-col items-center justify-center px-6 text-center">
        <CalendarDays className="mb-3 h-8 w-8 text-app-tertiary" aria-hidden="true" />
        <p className="text-[15px] font-semibold text-app-fg">{t("尚未建立行程分組")}</p>
        <p className="mt-1 max-w-64 text-[13px] leading-relaxed text-app-secondary">{t("在新增行程時填入「行程名稱」，相關項目便會自動整理在一起。")}</p>
      </div>
    );
  }

  return sections.map(section => {
    if (section.items.length === 0) return null;
    const meta = STATUS_META[section.status];
    return (
      <section key={section.status} aria-labelledby={`group-${section.status}`}>
        <div className="sticky top-0 z-10 flex items-center gap-2 border-b border-app-separator/25 bg-app-panel px-4 py-2">
          <span className={`h-2 w-2 rounded-full ${meta.dot}`} aria-hidden="true" />
          <h2 id={`group-${section.status}`} className="text-[12px] font-semibold text-app-secondary">{t(meta.label)}</h2>
          <span className="text-[12px] tabular-nums text-app-tertiary">{section.items.length}</span>
        </div>
        {section.items.map(group => (
          <button
            type="button"
            key={group.key}
            onClick={() => onGroupClick(group.key)}
            className="flex min-h-[78px] w-full items-center gap-3 border-b border-app-separator/25 px-4 py-3 text-left transition-colors hover:bg-app-fg/[0.045] active:bg-app-fg/[0.075]"
          >
            <span className="flex h-10 w-10 flex-none items-center justify-center rounded-xl bg-app-fg/[0.06] text-app-secondary">
              <CalendarDays className="h-[19px] w-[19px]" aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-2">
                <span className="truncate text-[15px] font-semibold text-app-fg">{group.name}</span>
                {group.shared && (
                  <span className="inline-flex flex-none items-center gap-1 text-[12px] text-app-secondary">
                    <Share2 className="h-3.5 w-3.5" aria-hidden="true" />{t("共享")}
                  </span>
                )}
              </span>
              <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-app-secondary">
                <span>{formatCompactDate(group.startDate)} → {formatCompactDate(group.endDate)}</span>
                <span className="inline-flex items-center gap-1"><Clock3 className="h-3.5 w-3.5" aria-hidden="true" />{group.days} {t("天")}</span>
              </span>
            </span>
            <ChevronRight className="h-4 w-4 flex-none text-app-tertiary" aria-hidden="true" />
          </button>
        ))}
      </section>
    );
  });
});

/** @type {import('react').ComponentType<any>} */
export default MemoTripGroupList;
