import { t } from './i18n.js';
let registrationPromise;
let installPrompt;

export function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches || Boolean(navigator['standalone']);
}

export function isIOS() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

export function notificationSupportMessage() {
  if (!window.isSecureContext) return t("請使用 HTTPS 網址開啟網站，才能啟用通知。");
  if (isIOS() && !isStandalone()) return t("請先加入主畫面，再從主畫面開啟 Trip Record 以啟用通知（需要 iOS 16.4 或以上）。");
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return t("此瀏覽器不支援推播通知，請使用支援的瀏覽器或更新系統。");
  return '';
}

export function getServiceWorker() {
  if (!window.isSecureContext || !('serviceWorker' in navigator)) return Promise.reject(new Error('Service workers require HTTPS'));
  if (!registrationPromise) {
    registrationPromise = navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' })
      .then(async () => {
        let timeout;
        try {
          return await Promise.race([
            navigator.serviceWorker.ready,
            new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error('Service worker timed out')), 15000); }),
          ]);
        } finally { clearTimeout(timeout); }
      })
      .catch(error => { registrationPromise = null; throw error; });
  }
  return registrationPromise;
}

export function preparePwa() {
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    installPrompt = event;
    window.dispatchEvent(new Event('pwa-install-change'));
  });
  window.addEventListener('appinstalled', () => {
    installPrompt = null;
    window.dispatchEvent(new Event('pwa-install-change'));
  });
  if (window.isSecureContext && 'serviceWorker' in navigator) {
    const warmAssets = (registration, entries = performance.getEntriesByType('resource')) => {
      const urls = entries.map(entry => entry.name).filter(name => {
        try { const url = new URL(name); return url.origin === location.origin && /^\/(assets|fonts|icons)\//.test(url.pathname); }
        catch { return false; }
      });
      if (urls.length) registration.active?.postMessage({ type: 'CACHE_APP_ASSETS', urls });
    };
    getServiceWorker().then(registration => {
      warmAssets(registration);
      if (document.readyState !== 'complete') window.addEventListener('load', () => warmAssets(registration), { once: true });
      if ('PerformanceObserver' in window) {
        const observer = new PerformanceObserver(list => warmAssets(registration, list.getEntries()));
        observer.observe({ type: 'resource', buffered: true });
      }
    }).catch(error => console.warn('App service worker unavailable:', error.message));
  }
}

export function canInstallApp() { return Boolean(installPrompt); }

export async function installApp() {
  const prompt = installPrompt;
  if (!prompt) return;
  installPrompt = null;
  await prompt.prompt();
  await prompt.userChoice;
  window.dispatchEvent(new Event('pwa-install-change'));
}

export function applicationServerKey(value) {
  const raw = atob(value.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(value.length / 4) * 4, '='));
  return Uint8Array.from(raw, character => character.charCodeAt(0));
}
