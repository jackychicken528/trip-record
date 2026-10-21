import { Languages } from 'lucide-react';
import { LANGUAGES } from '@/lib/i18n.js';
import { useLanguage } from '@/lib/LanguageContext';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';

export default function LanguageSelect({ id = 'website-language' }) {
  const { language, setLanguage, t } = useLanguage();
  return (
    <Select value={language} onValueChange={setLanguage}>
      <SelectTrigger id={id} aria-label={t('網站語言')} className="w-full min-w-40 gap-2 text-left [&>span]:flex-1">
        <Languages className="h-4 w-4 shrink-0" aria-hidden="true" /><SelectValue />
      </SelectTrigger>
      <SelectContent>
        {LANGUAGES.map(option => <SelectItem key={option.value} value={option.value}><span lang={option.value}>{t(option.label)}</span></SelectItem>)}
      </SelectContent>
    </Select>
  );
}
