import { t, categoryLabel } from '@/lib/i18n.js';
import { useLanguage } from '@/lib/LanguageContext';
import { RotateCcw, X } from 'lucide-react';
import { getTransportFilterGroups } from '../lib/tripHelpers';
import IconButton from './design/IconButton';
import { Input } from './ui/input';

function itemKeys(item) {
  return [item.key, ...(item.kind === 'sub' ? [item.name, ...(item.legacy_names || [])] : [])].filter(Boolean);
}

export default function TripListFilter({ trips, filters, onChange, onClose, settings, transportTypes: providedTransportTypes }) {
  useLanguage();
  const transportTypes = providedTransportTypes || getTransportFilterGroups(settings, trips);
  const allKeys = transportTypes.flatMap(main => [main.key, ...main.subtypes.map(subtype => subtype.key)]);

  const toggleItem = item => {
    const keys = itemKeys(item);
    const next = new Set(filters.hiddenCategories);
    const hidden = keys.some(key => next.has(key));
    if (hidden) keys.forEach(key => next.delete(key));
    else next.add(item.key);
    onChange({ ...filters, hiddenCategories: next });
  };

  const allCategoriesVisible = allKeys.every(key => !filters.hiddenCategories.has(key))
    && transportTypes.every(main => main.subtypes.every(subtype => itemKeys(subtype).every(key => !filters.hiddenCategories.has(key))));
  const toggleAllCategories = () => onChange({
    ...filters,
    hiddenCategories: allCategoriesVisible ? new Set(allKeys) : new Set(),
  });
  const hasFilters = filters.hiddenCategories.size > 0 || filters.dateFrom || filters.dateTo;

  return (
    <section className="mb-3 rounded-2xl border border-app-separator/35 bg-app-fg/[0.035] p-3" aria-labelledby="trip-filter-title">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 id="trip-filter-title" className="text-[15px] font-semibold text-app-fg">{t("篩選條件")}</h2>
        <IconButton label={t("關閉篩選條件")} onClick={onClose} className="-mr-1">
          <X className="h-[18px] w-[18px]" aria-hidden="true" />
        </IconButton>
      </div>

      <fieldset>
        <legend className="mb-2 text-[12px] font-medium text-app-secondary">{t("日期範圍")}</legend>
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
          <label className="min-w-0">
            <span className="sr-only">{t("開始日期")}</span>
            <Input type="date" value={filters.dateFrom || ''} onChange={event => onChange({ ...filters, dateFrom: event.target.value })} className="min-w-0 px-2 text-[13px]" />
          </label>
          <span className="text-[12px] text-app-tertiary" aria-hidden="true">{t("至")}</span>
          <label className="min-w-0">
            <span className="sr-only">{t("結束日期")}</span>
            <Input type="date" value={filters.dateTo || ''} onChange={event => onChange({ ...filters, dateTo: event.target.value })} className="min-w-0 px-2 text-[13px]" />
          </label>
        </div>
      </fieldset>

      <fieldset className="mt-4">
        <legend className="sr-only">{t("行程類型")}</legend>
        <div className="mb-2 flex items-center justify-between gap-3">
          <span className="text-[12px] font-medium text-app-secondary" aria-hidden="true">{t("行程類型")}</span>
          <button type="button" onClick={toggleAllCategories} className="min-h-11 rounded-lg px-2 text-[12px] font-semibold text-app-accent hover:bg-app-accent/10 md:min-h-8">
            {allCategoriesVisible ? t("全部隱藏") : t("全部顯示")}
          </button>
        </div>
        <div className="space-y-2">
          {transportTypes.map(main => {
            const mainVisible = !filters.hiddenCategories.has(main.key);
            return (
              <div key={main.id} className="rounded-xl border border-app-separator/25 bg-app-surface/60 p-2">
                <button
                  type="button"
                  aria-pressed={mainVisible}
                  onClick={() => toggleItem(main)}
                  className="flex min-h-9 w-full items-center gap-2 rounded-lg px-2 text-left text-[13px] font-semibold text-app-fg hover:bg-app-fg/[0.06]"
                >
                  <span className={`h-2 w-2 rounded-full ${mainVisible ? 'bg-app-secondary' : 'bg-app-tertiary/40'}`} aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate">{categoryLabel(main)}</span>
                  <span className="text-[11px] font-normal text-app-tertiary">{t("主類型")}</span>
                </button>
                <div className="mt-1 grid grid-cols-[repeat(auto-fit,minmax(120px,1fr))] gap-x-2 gap-y-0.5 border-l border-app-separator/25 pl-3">
                  {main.subtypes.map(subtype => {
                    const visible = mainVisible && itemKeys(subtype).every(key => !filters.hiddenCategories.has(key));
                    return (
                      <button
                        type="button"
                        key={subtype.id}
                        aria-pressed={visible}
                        onClick={() => toggleItem(subtype)}
                        className="flex min-h-8 min-w-0 w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left text-[12px] leading-snug text-app-secondary hover:bg-app-fg/[0.06]"
                      >
                        <span className="mt-1 h-2 w-2 flex-none rounded-full" style={{ backgroundColor: visible ? subtype.color : 'rgb(var(--app-tertiary))' }} aria-hidden="true" />
                        <span className="min-w-0 flex-1 break-words whitespace-normal">{categoryLabel(subtype)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </fieldset>

      {hasFilters && (
        <button type="button" onClick={() => onChange({ hiddenCategories: new Set(), dateFrom: '', dateTo: '' })} className="mt-3 inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-[12px] font-semibold text-app-accent hover:bg-app-accent/10 md:min-h-8">
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          {t("清除所有篩選")}
        </button>
      )}
    </section>
  );
}
