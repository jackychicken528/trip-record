import { t } from '@/lib/i18n.js';
import { useLanguage } from '@/lib/LanguageContext';
import { LogOut, ShieldAlert } from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { Button } from './ui/button';

export default function UserNotRegisteredError() {
  useLanguage();
  const { logout } = useAuth();
  return (
    <main className="fixed inset-0 flex items-center justify-center overflow-y-auto bg-app-bg p-4">
      <section className="app-surface w-full max-w-[440px] p-6 text-center sm:p-8">
        <span className="mx-auto mb-5 flex h-12 w-12 items-center justify-center rounded-2xl bg-app-warning/12 text-app-warning">
          <ShieldAlert className="h-6 w-6" aria-hidden="true" />
        </span>
        <h1 className="text-[24px] font-bold tracking-[-0.02em] text-app-fg">{t("此帳戶尚未開通")}</h1>
        <p className="mt-2 text-[14px] leading-relaxed text-app-secondary">{t("目前登入的帳戶沒有使用此應用程式的權限，請聯絡管理員協助開通。")}</p>
        <div className="mt-5 rounded-2xl bg-app-fg/[0.045] p-4 text-left text-[13px] leading-relaxed text-app-secondary">
          {t("請先確認登入帳戶是否正確；如仍無法使用，把登入 Email 提供給管理員即可。")}
        </div>
        <Button type="button" variant="outline" onClick={logout} className="mt-6 w-full"><LogOut aria-hidden="true" />{t("使用其他帳戶")}</Button>
      </section>
    </main>
  );
}
