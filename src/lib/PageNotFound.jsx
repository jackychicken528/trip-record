import { t } from './i18n.js';
import { useLanguage } from '@/lib/LanguageContext';
import { Map, MoveLeft } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { Button } from '@/components/ui/button';

export default function PageNotFound() {
  useLanguage();
  const location = useLocation();
  return (
    <main className="app-page flex items-center justify-center p-4">
      <section className="app-surface w-full max-w-[440px] p-6 text-center sm:p-8">
        <span className="mx-auto mb-5 flex h-12 w-12 items-center justify-center rounded-2xl bg-app-accent/12 text-app-accent"><Map className="h-6 w-6" aria-hidden="true" /></span>
        <p className="text-[13px] font-semibold tabular-nums text-app-tertiary">404</p>
        <h1 className="mt-1 text-[24px] font-bold tracking-[-0.02em] text-app-fg">{t("找不到這個頁面")}</h1>
        <p className="mt-2 text-[14px] leading-relaxed text-app-secondary">{t("路徑「")}{location.pathname}{t("」不存在，或已經移動到其他位置。")}</p>
        <Button asChild className="mt-6 w-full"><Link to="/"><MoveLeft aria-hidden="true" />{t("返回我的行程")}</Link></Button>
      </section>
    </main>
  );
}
