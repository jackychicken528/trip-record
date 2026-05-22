import { useState } from 'react';
import { Filter } from 'lucide-react';
import { getCategoryColor } from '../lib/tripHelpers';

export default function MapFilter({ categories, hiddenCategories, onChange, settings }) {
  const [open, setOpen] = useState(false);

  const toggle = (name) => {
    const next = new Set(hiddenCategories);
    next.has(name) ? next.delete(name) : next.add(name);
    onChange(next);
  };

  const allVisible = hiddenCategories.size === 0;
  const toggleAll = () => onChange(allVisible ? new Set(categories) : new Set());

  return (
    <div className="relative">
      <button
        onClick={() => setOpen(!open)}
        className={`bg-app-panel border rounded-lg p-2 transition-colors shadow ${hiddenCategories.size > 0 ? 'border-blue-500/60 text-blue-400' : 'border-app-fg/20 text-app-fg/60 hover:text-app-fg'}`}
        title="篩選交通類型"
      >
        <Filter className="w-4 h-4" />
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <div className="absolute right-0 top-10 z-20 bg-app-panel border border-app-fg/20 rounded-xl p-3 shadow-lg min-w-[160px]">
            <div className="flex items-center justify-between mb-2 pb-2 border-b border-app-fg/10">
              <span className="text-xs font-medium text-app-fg/60">交通類型</span>
              <button onClick={toggleAll} className="text-[10px] text-blue-500 hover:text-blue-400">
                {allVisible ? '全部隱藏' : '全部顯示'}
              </button>
            </div>
            {categories.map(cat => {
              const color = getCategoryColor(cat, settings);
              const visible = !hiddenCategories.has(cat);
              return (
                <label key={cat} className="flex items-center gap-2 py-1.5 cursor-pointer group">
                  <input
                    type="checkbox"
                    checked={visible}
                    onChange={() => toggle(cat)}
                    className="hidden"
                  />
                  <div className={`w-4 h-4 rounded border-2 flex items-center justify-center flex-shrink-0 transition-colors`}
                    style={{ borderColor: color, backgroundColor: visible ? color : 'transparent' }}>
                    {visible && <svg className="w-2.5 h-2.5 text-white" fill="none" viewBox="0 0 10 10"><path d="M1.5 5l2.5 2.5 4.5-4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>}
                  </div>
                  <span className={`text-xs transition-colors ${visible ? 'text-app-fg' : 'text-app-fg/30'}`}>{cat}</span>
                </label>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}