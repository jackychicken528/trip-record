import { useMemo } from 'react';
import { Calendar, Clock, ChevronRight } from 'lucide-react';

function getGroupStatus(startDate, endDate) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const s = new Date(startDate);
  const e = new Date(endDate);
  if (e < today) return 'past';
  if (s > today) return 'future';
  return 'current';
}

function getDurationDays(startDate, endDate) {
  const s = new Date(startDate);
  const e = new Date(endDate);
  return Math.round((e - s) / (1000 * 60 * 60 * 24)) + 1;
}

export default function TripGroupList({ trips, onGroupClick }) {
  const groups = useMemo(() => {
    const map = {};
    trips.forEach(t => {
      if (!t.trip_name) return;
      const key = t._groupKey || t.trip_name;
      const displayName = t._shared ? `共享：${t._groupLabel || t.trip_name}` : t.trip_name;
      if (!map[key]) map[key] = { key, name: displayName, dates: [], shared: Boolean(t._shared) };
      map[key].dates.push(t.date);
    });
    return Object.values(map).map(g => {
      const sorted = [...g.dates].sort();
      const start = sorted[0];
      const end = sorted[sorted.length - 1];
      return { key: g.key, name: g.name, shared: g.shared, startDate: start, endDate: end, status: getGroupStatus(start, end), days: getDurationDays(start, end) };
    });
  }, [trips]);

  const future = groups.filter(g => g.status === 'future').sort((a, b) => a.startDate.localeCompare(b.startDate));
  const current = groups.filter(g => g.status === 'current').sort((a, b) => a.startDate.localeCompare(b.startDate));
  const past = groups.filter(g => g.status === 'past').sort((a, b) => b.startDate.localeCompare(a.startDate));

  if (groups.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-40 text-app-fg/30">
        <p className="text-sm">尚無行程名稱</p>
        <p className="text-xs mt-1">在新增行程時填入「行程名稱」即可建立</p>
      </div>
    );
  }

  const Section = ({ title, items, accent }) => items.length === 0 ? null : (
    <div>
      <div className="px-4 py-1.5 bg-app-fg/5 border-b border-app-fg/5">
        <span className={`text-[11px] font-semibold uppercase tracking-wider ${accent}`}>{title}</span>
      </div>
      {items.map(g => (
        <button key={g.key} onClick={() => onGroupClick(g.key)}
          className="w-full text-left px-4 py-3 hover:bg-app-fg/5 transition-colors border-b border-app-fg/5 flex items-center gap-3">
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold text-app-fg truncate">
              {g.name}
              {g.shared && <span className="ml-2 text-[10px] text-cyan-400 font-bold">共享</span>}
            </p>
            <div className="flex items-center gap-3 mt-1">
              <span className="flex items-center gap-1 text-[11px] text-app-fg/60">
                <Calendar className="w-3 h-3" />
                {g.startDate} → {g.endDate}
              </span>
              <span className="flex items-center gap-1 text-[11px] text-app-fg/60">
                <Clock className="w-3 h-3" />
                {g.days} 天
              </span>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-app-fg/30 flex-shrink-0" />
        </button>
      ))}
    </div>
  );

  return (
    <div className="flex-1 overflow-y-auto">
      <Section title="進行中" items={current} accent="text-green-400" />
      <Section title="未來行程" items={future} accent="text-blue-400" />
      <Section title="過去行程" items={past} accent="text-app-fg/40" />
    </div>
  );
}
