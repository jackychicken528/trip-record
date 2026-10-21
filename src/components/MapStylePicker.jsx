import { t } from '@/lib/i18n.js';
import { useLanguage } from '@/lib/LanguageContext';
import { Check, Layers3 } from 'lucide-react';
import { MAP_STYLE_LABELS } from '../lib/tripHelpers';
import IconButton from './design/IconButton';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from './ui/dropdown-menu';

export default function MapStylePicker({ value, onChange }) {
  useLanguage();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <IconButton label={t("選擇地圖樣式")}>
          <Layers3 className="h-[18px] w-[18px]" aria-hidden="true" />
        </IconButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-44 rounded-2xl border-app-separator/40 bg-app-elevated p-1.5 text-app-fg">
        <DropdownMenuLabel className="px-2 py-1.5 text-[12px] text-app-secondary">{t("地圖樣式")}</DropdownMenuLabel>
        {Object.entries(MAP_STYLE_LABELS).map(([key, label]) => (
          <DropdownMenuItem
            key={key}
            onSelect={() => onChange(key)}
            className="min-h-11 rounded-xl text-[13px] focus:bg-app-fg/[0.08] focus:text-app-fg md:min-h-10"
          >
            <span className="flex-1">{t(label)}</span>
            {value === key && <Check className="h-4 w-4 text-app-accent" aria-label={t("已選取")} />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
