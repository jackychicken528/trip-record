import { t } from '@/lib/i18n.js';
import { useLanguage } from '@/lib/LanguageContext';
import { ArrowLeft } from 'lucide-react';
import { Link } from 'react-router-dom';

export default function PageHeader({ title, subtitle, backTo = null, action = null }) {
  useLanguage();
  return (
    <header className="mb-6 flex min-h-11 items-center gap-3">
      {backTo && (
        <Link to={backTo} className="app-control -ml-2" aria-label={t("返回行程")}>
          <ArrowLeft className="h-5 w-5" aria-hidden="true" />
        </Link>
      )}
      <div className="min-w-0 flex-1">
        <h1 className="break-words text-[28px] font-bold leading-tight tracking-[-0.025em] text-app-fg">{title}</h1>
        {subtitle && <p className="mt-1 break-words text-[13px] leading-relaxed text-app-secondary">{subtitle}</p>}
      </div>
      {action}
    </header>
  );
}
