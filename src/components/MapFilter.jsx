import { Filter } from 'lucide-react';
import { getTransportFilterGroups } from '../lib/tripHelpers';
import IconButton from './design/IconButton';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './ui/dropdown-menu';

function itemKeys(item) {
  return [item.key, ...(item.kind === 'sub' ? [item.name, ...(item.legacy_names || [])] : [])].filter(Boolean);
}

export default function MapFilter({ trips = [], hiddenCategories, onChange, settings, transportTypes: providedTransportTypes }) {
  const transportTypes = providedTransportTypes || getTransportFilterGroups(settings, trips);
  const allKeys = transportTypes.flatMap(main => [main.key, ...main.subtypes.map(subtype => subtype.key)]);
  const toggle = item => {
    const keys = itemKeys(item);
    const next = new Set(hiddenCategories);
    const hidden = keys.some(key => next.has(key));
    if (hidden) keys.forEach(key => next.delete(key));
    else next.add(item.key);
    onChange(next);
  };
  const allVisible = allKeys.every(key => !hiddenCategories.has(key))
    && transportTypes.every(main => main.subtypes.every(subtype => itemKeys(subtype).every(key => !hiddenCategories.has(key))));

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <IconButton label="篩選地圖行程類型" active={!allVisible}>
          <Filter className="h-[18px] w-[18px]" aria-hidden="true" />
        </IconButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="app-scrollbar max-h-[min(70vh,32rem)] min-w-64 overflow-y-auto rounded-2xl border-app-separator/40 bg-app-elevated p-1.5 text-app-fg">
        <div className="flex items-center justify-between gap-3 px-2 py-1">
          <DropdownMenuLabel className="p-0 text-[13px] text-app-secondary">地圖顯示類型</DropdownMenuLabel>
          <button
            type="button"
            onClick={() => onChange(allVisible ? new Set(allKeys) : new Set())}
            className="min-h-11 rounded-lg px-2 text-[12px] font-semibold text-app-accent hover:bg-app-accent/10 md:min-h-8"
          >
            {allVisible ? '全部隱藏' : '全部顯示'}
          </button>
        </div>
        <DropdownMenuSeparator className="bg-app-separator/30" />
        {transportTypes.map(main => {
          const mainVisible = !hiddenCategories.has(main.key);
          return (
            <div key={main.id} className="mb-1 last:mb-0">
              <DropdownMenuCheckboxItem
                checked={mainVisible}
                onCheckedChange={() => toggle(main)}
                onSelect={event => event.preventDefault()}
                className="min-h-10 rounded-xl pl-9 text-[13px] font-semibold focus:bg-app-fg/[0.08] focus:text-app-fg"
              >
                <span className="mr-1 h-2.5 w-2.5 rounded-full bg-app-secondary" aria-hidden="true" />
                {main.name}
                <span className="ml-auto text-[11px] font-normal text-app-tertiary">主類型</span>
              </DropdownMenuCheckboxItem>
              <div className="ml-3 border-l border-app-separator/25 pl-1">
                {main.subtypes.map(subtype => {
                  const visible = mainVisible && itemKeys(subtype).every(key => !hiddenCategories.has(key));
                  return (
                    <DropdownMenuCheckboxItem
                      key={subtype.id}
                      checked={visible}
                      onCheckedChange={() => toggle(subtype)}
                      onSelect={event => event.preventDefault()}
                      className="min-h-10 rounded-xl pl-9 text-[12px] text-app-secondary focus:bg-app-fg/[0.08] focus:text-app-fg"
                    >
                      <span className="mr-1 h-2.5 w-2.5 rounded-full" style={{ backgroundColor: visible ? subtype.color : 'rgb(var(--app-tertiary))' }} aria-hidden="true" />
                      {subtype.name}
                    </DropdownMenuCheckboxItem>
                  );
                })}
              </div>
            </div>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
