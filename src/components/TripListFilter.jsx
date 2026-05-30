import { X } from 'lucide-react';
import { getCategoryColor } from '../lib/tripHelpers';

export default function TripListFilter({ trips, filters, onChange, onClose, settings }) {
  const categories = [...new Set(trips.map(t => t.category).filter(Boolean))];

  const toggleCategory = (cat) => {
    const next = new Set(filters.hiddenCategories);
    next.has(cat) ? next.delete(cat) : next.add(cat);
    onChange({ ...filters, hiddenCategories: next });
  };

  const allCatsVisible = categories.every(cat => !filters.hiddenCategories.has(cat));
  const toggleAllCats = () => onChange({
    ...filters,
    hiddenCategories: allCatsVisible ? new Set(categories) : new Set()
  });

  return (
    <div className="border-b border-app-fg/10 bg-app-panel px-4 py-3 space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-app-fg/60 uppercase tracking-wider">篩選條件</span>
        <button onClick={onClose} className="text-app-fg/40 hover:text-app-fg"><X className="w-4 h-4" /></button>
      </div>

      {/* Date range */}
      <div>
        <p className="text-xs text-app-fg/40 mb-1.5">日期範圍</p>
        <div className="flex items-center gap-2">
          <input
            type="date"
            value={filters.dateFrom || ''}
            onChange={e => onChange({ ...filters, dateFrom: e.target.value })}
            className="flex-1 bg-app-fg/5 border border-app-fg/10 rounded-lg px-2 py-1.5 text-xs text-app-fg focus:outline-none focus:border-blue-500/50"
          />
          <span className="text-app-fg/30 text-xs">至</span>
          <input
            type="date"
            value={filters.dateTo || ''}
            onChange={e => onChange({ ...filters, dateTo: e.target.value })}
            className="flex-1 bg-app-fg/5 border border-app-fg/10 rounded-lg px-2 py-1.5 text-xs text-app-fg focus:outline-none focus:border-blue-500/50"
          />
        </div>
      </div>

      {/* Category filter */}
      <div>
        <div className="flex items-center justify-between mb-1.5">
          <p className="text-xs text-app-fg/40">交通類型</p>
          <button onClick={toggleAllCats} className="text-[10px] text-blue-500 hover:text-blue-400">
            {allCatsVisible ? '全部隱藏' : '全部顯示'}
          </button>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {categories.map(cat => {
            const color = getCategoryColor(cat, settings);
            const visible = !filters.hiddenCategories.has(cat);
            return (
              <button
                key={cat}
                onClick={() => toggleCategory(cat)}
                className="flex items-center gap-1 px-2 py-1 rounded-lg text-xs transition-all border"
                style={{
                  backgroundColor: visible ? color + '25' : 'transparent',
                  borderColor: visible ? color + '60' : 'rgba(var(--app-fg)/0.1)',
                  color: visible ? color : 'rgba(var(--app-fg)/0.3)',
                }}
              >
                {cat}
              </button>
            );
          })}
        </div>
      </div>

      {/* Reset */}
      {(filters.hiddenCategories.size > 0 || filters.dateFrom || filters.dateTo) && (
        <button
          onClick={() => onChange({ hiddenCategories: new Set(), dateFrom: '', dateTo: '' })}
          className="text-xs text-red-400 hover:text-red-300 transition-colors"
        >
          清除所有篩選
        </button>
      )}
    </div>
  );
}
