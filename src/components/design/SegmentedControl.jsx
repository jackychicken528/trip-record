import { t } from '@/lib/i18n.js';
import { useLanguage } from '@/lib/LanguageContext';
import { cn } from '@/lib/utils';

export default function SegmentedControl({ value, onChange, options, label = t("選項"), className = '' }) {
  useLanguage();
  return (
    <div
      role="tablist"
      aria-label={t(label)}
      className={cn('flex min-h-11 rounded-xl bg-app-fg/[0.07] p-1 md:min-h-9', className)}
    >
      {options.map(option => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={selected}
            onClick={() => onChange(option.value)}
            className={cn(
              'relative flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-lg px-3 text-[13px] font-semibold text-app-secondary transition-colors md:min-h-8 md:text-xs',
              selected && 'bg-app-surface text-app-fg shadow-sm ring-1 ring-app-separator/25',
              !selected && 'hover:text-app-fg',
            )}
          >
            {option.icon}
            <span>{t(option.label)}</span>
          </button>
        );
      })}
    </div>
  );
}
