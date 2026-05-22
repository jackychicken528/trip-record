import { MAP_STYLE_LABELS } from '../lib/tripHelpers';
import { Layers } from 'lucide-react';
import { useState } from 'react';

export default function MapStylePicker({ value, onChange }) {
  const [open, setOpen] = useState(false);

  return (
    <div className="relative">
      <button
        onClick={() => setOpen(!open)}
        className="bg-app-panel border border-app-fg/20 rounded-lg p-2 text-app-fg/60 hover:text-app-fg transition-colors shadow"
      >
        <Layers className="w-4 h-4" />
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <div className="absolute right-0 top-10 z-20 bg-app-panel border border-app-fg/20 rounded-xl p-1 shadow-lg min-w-[120px]">
            {Object.entries(MAP_STYLE_LABELS).map(([key, label]) => (
              <button
                key={key}
                onClick={() => { onChange(key); setOpen(false); }}
                className={`w-full text-left px-3 py-2 text-xs rounded-lg transition-colors ${
                  value === key ? 'bg-blue-600/20 text-blue-500' : 'text-app-fg/60 hover:bg-app-fg/5 hover:text-app-fg'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}