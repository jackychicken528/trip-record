import { t } from '@/lib/i18n.js';
import { useLanguage } from '@/lib/LanguageContext';
import db from '@/api/localDb';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Link2, LoaderCircle, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function JoinTrip() {
  useLanguage();
  const navigate = useNavigate();
  const token = new URLSearchParams(window.location.search).get('token');
  const [state, setState] = useState('loading');
  const [errorMessage, setErrorMessage] = useState('');
  const [payload, setPayload] = useState(null);

  useEffect(() => {
    let cancelled = false;
    const loadShare = async () => {
      if (!token) {
        setState('error');
        setErrorMessage(t("分享連結缺少識別碼，請確認網址是否完整。"));
        return;
      }
      setState('loading');
      setErrorMessage('');
      try {
        const data = await db.shares.fetchPublicShare(token);
        if (!data) throw new Error(t("找不到分享連結，或連結已經停用。"));
        if (!cancelled) {
          setPayload(data);
          setState('ready');
        }
      } catch (error) {
        if (!cancelled) {
          setState('error');
          setErrorMessage(error.message || t("讀取分享連結失敗。"));
        }
      }
    };
    loadShare();
    return () => { cancelled = true; };
  }, [token]);

  const join = async () => {
    setState('joining');
    setErrorMessage('');
    try {
      await db.shares.joinShare(token);
      setState('joined');
      window.setTimeout(() => navigate('/'), 700);
    } catch (error) {
      setState('ready');
      setErrorMessage(error.message || t("加入分享行程失敗。"));
    }
  };

  return (
    <main className="fixed inset-0 flex items-center justify-center overflow-y-auto bg-app-bg p-4">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-72 bg-[radial-gradient(circle_at_top,rgb(var(--app-accent)/0.12),transparent_68%)]" />
      <section className="app-surface relative w-full max-w-[440px] p-6 text-center sm:p-8" aria-live="polite">
        {state === 'loading' && (
          <>
            <LoaderCircle className="mx-auto mb-4 h-9 w-9 animate-spin text-app-accent" aria-hidden="true" />
            <h1 className="text-[24px] font-bold tracking-[-0.02em] text-app-fg">{t("讀取分享行程")}</h1>
            <p className="mt-2 text-[14px] text-app-secondary">{t("正在確認分享連結…")}</p>
          </>
        )}

        {state === 'error' && (
          <>
            <span className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-app-danger/12 text-app-danger"><AlertCircle className="h-6 w-6" aria-hidden="true" /></span>
            <h1 className="text-[24px] font-bold tracking-[-0.02em] text-app-fg">{t("無法加入分享行程")}</h1>
            <p role="alert" className="mt-2 text-[14px] leading-relaxed text-app-secondary">{errorMessage}</p>
            <Button onClick={() => navigate('/')} variant="outline" className="mt-6 w-full">{t("返回我的行程")}</Button>
          </>
        )}

        {(state === 'ready' || state === 'joining') && payload && (
          <>
            <span className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-app-accent/12 text-app-accent"><Link2 className="h-6 w-6" aria-hidden="true" /></span>
            <p className="mb-1 text-[12px] font-semibold text-app-accent">{t("共享行程邀請")}</p>
            <h1 className="text-[24px] font-bold tracking-[-0.02em] text-app-fg">{payload.share.group_name}</h1>
            <p className="mt-2 text-[14px] text-app-secondary">{payload.share.owner_name ? t("{0} 分享了這個行程", { 0: payload.share.owner_name }) : t("有人分享了這個行程")}</p>
            <div className="mt-5 flex items-start gap-3 rounded-2xl bg-app-fg/[0.045] p-4 text-left">
              <ShieldCheck className="mt-0.5 h-5 w-5 flex-none text-app-success" aria-hidden="true" />
              <p className="text-[13px] leading-relaxed text-app-secondary">{t("包含")} {payload.trips.length} {t("個行程項目。加入後內容會保持同步，並以唯讀方式顯示。")}</p>
            </div>
            {errorMessage && <p role="alert" className="mt-4 rounded-xl bg-app-danger/10 px-3 py-2.5 text-[13px] text-app-danger">{errorMessage}</p>}
            <div className="mt-6 grid grid-cols-2 gap-3">
              <Button onClick={() => navigate('/')} variant="outline">{t("取消")}</Button>
              <Button onClick={join} disabled={state === 'joining'}>{state === 'joining' ? t("加入中…") : t("加入行程")}</Button>
            </div>
          </>
        )}

        {state === 'joined' && (
          <>
            <span className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-app-success/12 text-app-success"><CheckCircle2 className="h-6 w-6" aria-hidden="true" /></span>
            <h1 className="text-[24px] font-bold tracking-[-0.02em] text-app-fg">{t("已加入分享行程")}</h1>
            <p className="mt-2 text-[14px] text-app-secondary">{t("正在返回我的行程…")}</p>
          </>
        )}
      </section>
    </main>
  );
}
