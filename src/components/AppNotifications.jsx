import { t } from '@/lib/i18n.js';
import { useLanguage } from '@/lib/LanguageContext';
import { useEffect, useState } from 'react';
import { Bell, Download, Smartphone } from 'lucide-react';
import { toast } from 'sonner';
import db from '@/api/localDb';
import { applicationServerKey, canInstallApp, getServiceWorker, installApp, isIOS, isStandalone, notificationSupportMessage } from '@/lib/pwa';
import { REMINDER_MINUTES } from '@/lib/tripReminders';
import FormSection from './design/FormSection';
import { Button } from './ui/button';
import { Label } from './ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';
import { Switch } from './ui/switch';

export default function AppNotifications() {
  useLanguage();
  const [installed, setInstalled] = useState(isStandalone);
  const [installable, setInstallable] = useState(canInstallApp);
  const [config, setConfig] = useState(null);
  const [enabled, setEnabled] = useState(false);
  const [minutes, setMinutes] = useState(30);
  const [railUpdates, setRailUpdates] = useState(true);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const supportMessage = notificationSupportMessage();

  useEffect(() => {
    const update = () => { setInstalled(isStandalone()); setInstallable(canInstallApp()); };
    window.addEventListener('pwa-install-change', update);
    const displayMode = window.matchMedia('(display-mode: standalone)');
    displayMode.addEventListener('change', update);
    return () => { window.removeEventListener('pwa-install-change', update); displayMode.removeEventListener('change', update); };
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (supportMessage) { setLoading(false); return; }
      try {
        const info = await db.notifications.config();
        if (cancelled) return;
        setConfig(info);
        if (!info.supported) return;
        const registration = await getServiceWorker();
        const subscription = await registration.pushManager.getSubscription();
        if (subscription) {
          const status = await db.notifications.status(subscription.endpoint);
          if (!cancelled) { setEnabled(status.enabled); setMinutes(status.reminder_minutes); setRailUpdates(status.rail_updates !== false); }
        }
      } catch { if (!cancelled) setError(t("無法載入通知設定，請檢查網絡後重新整理。")); }
      finally { if (!cancelled) setLoading(false); }
    }
    load();
    return () => { cancelled = true; };
  }, [supportMessage]);

  const reportError = failure => {
    const message = failure.status === 429 ? t("操作過於頻繁，請等候一分鐘後重試。")
      : failure.status === 410 || failure.status === 404 ? t("此裝置的通知訂閱已失效，請重新啟用通知。")
        : failure.message === 'permission' ? t("尚未允許通知。請在裝置或瀏覽器的通知設定中允許 Trip Record。")
          : t("通知設定未能完成，請檢查網絡連線後重試。");
    if ([404, 410].includes(failure.status)) setEnabled(false);
    setError(message);
  };

  const enable = async () => {
    setBusy(true);
    setError('');
    try {
      // Request permission before network/worker awaits to preserve the iOS tap gesture.
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') throw new Error('permission');
      const registration = await getServiceWorker();
      let subscription = await registration.pushManager.getSubscription();
      const key = applicationServerKey(config.publicKey);
      if (subscription?.options.applicationServerKey
        && String(new Uint8Array(subscription.options.applicationServerKey)) !== String(key)) {
        await subscription.unsubscribe();
        subscription = null;
      }
      subscription ||= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      await db.notifications.subscribe(subscription.toJSON(), minutes, Intl.DateTimeFormat().resolvedOptions().timeZone, railUpdates);
      setEnabled(true);
      toast.success(t("已啟用這部裝置的出發提醒"));
    } catch (failure) { reportError(failure); }
    finally { setBusy(false); }
  };

  const disable = async () => {
    setBusy(true);
    setError('');
    try {
      const registration = await getServiceWorker();
      const subscription = await registration.pushManager.getSubscription();
      if (subscription) {
        // Stop the sender before removing the browser subscription.
        await db.notifications.unsubscribe(subscription.endpoint);
        setEnabled(false);
        await subscription.unsubscribe();
      } else setEnabled(false);
      toast.success(t("已關閉這部裝置的通知"));
    } catch (failure) { reportError(failure); }
    finally { setBusy(false); }
  };

  const test = async () => {
    setBusy(true);
    setError('');
    try {
      const subscription = await (await getServiceWorker()).pushManager.getSubscription();
      if (!subscription) { setEnabled(false); throw new Error('subscription'); }
      await db.notifications.test(subscription.endpoint);
      toast.success(t("測試通知已送出，請查看裝置通知中心"));
    } catch (failure) { reportError(failure); }
    finally { setBusy(false); }
  };

  const updateSubscription = async (nextMinutes, nextRailUpdates, message) => {
    setBusy(true);
    setError('');
    try {
      const subscription = await (await getServiceWorker()).pushManager.getSubscription();
      if (!subscription) { setEnabled(false); throw new Error('subscription'); }
      await db.notifications.subscribe(subscription.toJSON(), nextMinutes, Intl.DateTimeFormat().resolvedOptions().timeZone, nextRailUpdates);
      setMinutes(nextMinutes);
      setRailUpdates(nextRailUpdates);
      toast.success(message);
    } catch (failure) { reportError(failure); }
    finally { setBusy(false); }
  };

  const changeMinutes = value => {
    const next = Number(value);
    if (!enabled) setMinutes(next);
    else updateSubscription(next, railUpdates, t("已更新提醒時間"));
  };

  const changeRailUpdates = value => {
    if (!enabled) setRailUpdates(value);
    else updateSubscription(minutes, value, value ? t("已開啟英國列車即時變動通知") : t("已關閉英國列車即時變動通知"));
  };

  return (
    <>
      <FormSection title={t("加入主畫面")} description={t("從手機主畫面直接開啟 Trip Record。")}>
        <div className="flex items-start gap-3 text-[13px] leading-relaxed text-app-secondary">
          <Smartphone className="mt-0.5 h-5 w-5 flex-none text-app-accent" aria-hidden="true" />
          <div className="space-y-3">
            {installed ? <p>{t("已從主畫面開啟。")}</p> : isIOS() ? (
              <ol className="list-decimal space-y-1 pl-4">
                <li>{t("在 Safari 開啟此 HTTPS 網址。")}</li>
                <li>{t("點選「分享」→「加入主畫面」。")}</li>
                <li>{t("如有「以網頁 App 開啟」，請將它開啟，再點「加入」。")}</li>
                <li>{t("從主畫面開啟後，在下方啟用通知。")}</li>
              </ol>
            ) : <p>{t("使用瀏覽器的「安裝應用程式」或「加入主畫面」功能。")}</p>}
            {!installed && installable && <Button variant="outline" onClick={() => installApp().catch(() => toast.error(t("請使用瀏覽器選單安裝應用程式")))}><Download className="mr-2 h-4 w-4" />{t("安裝 Trip Record")}</Button>}
          </div>
        </div>
      </FormSection>
      <FormSection title={t("出發提醒")} description={t("這部裝置可在行程出發前收到通知，即使 App 已關閉。")}>
        <div className="space-y-4">
          {supportMessage ? <p className="text-[13px] leading-relaxed text-app-secondary">{supportMessage}</p>
            : config && !config.supported ? <p className="text-[13px] text-app-secondary">{t("通知需要使用內建伺服器儲存與帳戶登入；目前的儲存模式不支援。")}</p>
              : <>
                <div className="space-y-2">
                  <Label htmlFor="reminder-minutes">{t("提醒時間")}</Label>
                  <Select value={String(minutes)} onValueChange={changeMinutes} disabled={busy || loading}>
                    <SelectTrigger id="reminder-minutes"><SelectValue /></SelectTrigger>
                    <SelectContent>{REMINDER_MINUTES.map(value => <SelectItem key={value} value={String(value)}>{t("出發前")} {value} {t("分鐘")}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div className="flex items-start justify-between gap-4 border-t border-app-separator/25 pt-4">
                  <div>
                    <Label htmlFor="rail-update-notifications" className="text-[14px] text-app-fg">{t("英國列車即時變動")}</Label>
                    <p className="mt-0.5 text-[12px] leading-relaxed text-app-secondary">{t("RTT（英國）或 Transitous（其他歐洲列車）收到時間或月台變更時立即通知，內容包括列車編號、車站、原定及實際／預計時間與月台。")}</p>
                  </div>
                  <Switch id="rail-update-notifications" checked={railUpdates} onCheckedChange={changeRailUpdates} disabled={busy || loading} aria-label={t("英國列車即時變動")} />
                </div>
                <p className="text-[12px] leading-relaxed text-app-secondary">{t("只提醒自己的交通行程，不包含住宿、觀光、垃圾桶或他人共享行程。未填出發時區的行程會採用啟用通知時的裝置時區。伺服器須保持運作；通知可能受網絡及專注模式影響。")}</p>
                <p className="text-[13px] text-app-secondary" role="status">{loading ? t("正在載入通知設定…") : enabled ? t("這部裝置已啟用通知；登出後會停止。") : t("這部裝置尚未啟用通知。")}</p>
                <div className="flex flex-wrap gap-2">
                  {enabled ? <>
                    <Button variant="outline" onClick={test} disabled={busy || loading}><Bell className="mr-2 h-4 w-4" />{t("傳送測試通知")}</Button>
                    <Button variant="outline" onClick={disable} disabled={busy || loading}>{t("關閉通知")}</Button>
                  </> : <Button onClick={enable} disabled={busy || loading || !config?.supported}><Bell className="mr-2 h-4 w-4" />{busy ? t("正在啟用…") : t("啟用通知")}</Button>}
                </div>
              </>}
          {error && <p role="alert" className="text-[13px] text-app-danger">{t(error)}</p>}
        </div>
      </FormSection>
    </>
  );
}
