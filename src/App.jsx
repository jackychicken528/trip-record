import { t } from '@/lib/i18n.js';
import { LanguageProvider, useLanguage } from '@/lib/LanguageContext';
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClientInstance } from '@/lib/query-client'
import { BrowserRouter as Router, Route, Routes } from 'react-router-dom';
import { lazy, Suspense, useState } from 'react';
import { Compass, LockKeyhole, Mail, UserRound } from 'lucide-react';
import { Toaster } from 'sonner';
import { AuthProvider, useAuth } from '@/lib/AuthContext';
import { ThemeProvider, useTheme } from '@/lib/ThemeContext';
import { UnsavedChangesProvider } from '@/lib/UnsavedChangesContext';
import UserNotRegisteredError from '@/components/UserNotRegisteredError';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import AppShell from '@/components/AppShell';
import LanguageSelect from '@/components/LanguageSelect';
import LoadingState from '@/components/design/LoadingState';

// Keep route pages out of the authentication and shell bundle. Dashboard and
// settings also pull in sizeable chart/form dependencies that are not needed
// on the map screen.
const Home = lazy(() => import('./pages/Home'));
const RailPlanner = lazy(() => import('./pages/RailPlanner'));
const Dashboard = lazy(() => import('./pages/Dashboard'));
const Settings = lazy(() => import('./pages/Settings'));
const JoinTrip = lazy(() => import('./pages/JoinTrip'));
const PageNotFound = lazy(() => import('./lib/PageNotFound'));

const getAuthErrorMessage = (err, mode) => {
  if (err?.status === 401) return t("Email 或密碼不正確，請重新輸入。");
  if (err?.status === 409) return t("此 Email 已註冊，請直接登入。");

  const message = err?.message || '';
  if (err?.status === 400 || message) {
    if (/email/i.test(message)) return t("請輸入有效的 Email。");
    if (/password/i.test(message)) return t("密碼至少需要 6 個字元。");
  }

  return mode === 'register' ? t("建立帳戶失敗，請檢查資料後再試。") : t("登入失敗，請稍後再試。");
};

const AuthScreen = () => {
  useLanguage();
  const { login, register } = useAuth();
  const [mode, setMode] = useState('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    const normalizedEmail = email.trim();

    if (!normalizedEmail) {
      setError(t("請輸入 Email。"));
      return;
    }
    if (!normalizedEmail.includes('@')) {
      setError(t("請輸入有效的 Email。"));
      return;
    }
    if (!password) {
      setError(t("請輸入密碼。"));
      return;
    }
    if (mode === 'register' && password.length < 6) {
      setError(t("密碼至少需要 6 個字元。"));
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'register') {
        await register({ email: normalizedEmail, password, full_name: fullName });
      } else {
        await login({ email: normalizedEmail, password });
      }
    } catch (err) {
      setError(getAuthErrorMessage(err, mode));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 flex items-center justify-center overflow-y-auto bg-app-bg px-4 py-8">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-72 bg-[radial-gradient(circle_at_top,rgb(var(--app-accent)/0.13),transparent_68%)]" />
      <form onSubmit={submit} noValidate className="app-surface relative w-full max-w-[420px] p-6 sm:p-8">
        <div className="mb-5"><LanguageSelect id="auth-language" /></div>
        <div className="mb-7 flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-app-accent-fill text-white shadow-sm">
            <Compass className="h-6 w-6" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-[24px] font-bold tracking-[-0.02em] text-app-fg">Trip Record</h1>
            <p className="text-[13px] text-app-secondary">{t("把每一段旅程好好收藏")}</p>
          </div>
        </div>

        <h2 className="text-[17px] font-semibold text-app-fg">{mode === 'register' ? t("建立帳戶") : t("歡迎回來")}</h2>
        <p className="mb-6 mt-1 text-sm text-app-secondary">{mode === 'register' ? t("建立帳戶以安全同步你的行程。") : t("登入以讀取你的行程資料。")}</p>

        {mode === 'register' && (
          <div className="mb-4">
            <label htmlFor="auth-name" className="mb-1.5 block text-[13px] font-medium text-app-secondary">{t("名稱")}</label>
            <div className="relative">
              <UserRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-app-tertiary" aria-hidden="true" />
              <Input id="auth-name" className="pl-10" value={fullName} onChange={(event) => { setFullName(event.target.value); setError(''); }} autoComplete="name" />
            </div>
          </div>
        )}

        <div className="mb-4">
          <label htmlFor="auth-email" className="mb-1.5 block text-[13px] font-medium text-app-secondary">Email</label>
          <div className="relative">
            <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-app-tertiary" aria-hidden="true" />
            <Input id="auth-email" className="pl-10" type="email" value={email} onChange={(event) => { setEmail(event.target.value); setError(''); }} autoComplete="email" aria-invalid={!!error} required />
          </div>
        </div>

        <div className="mb-5">
          <label htmlFor="auth-password" className="mb-1.5 block text-[13px] font-medium text-app-secondary">{t("密碼")}</label>
          <div className="relative">
            <LockKeyhole className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-app-tertiary" aria-hidden="true" />
            <Input id="auth-password" className="pl-10" type="password" value={password} onChange={(event) => { setPassword(event.target.value); setError(''); }} autoComplete={mode === 'register' ? 'new-password' : 'current-password'} aria-invalid={!!error} aria-describedby={error ? 'auth-error' : undefined} required />
          </div>
        </div>

        {error && <p id="auth-error" role="alert" className="mb-4 rounded-xl border border-app-danger/25 bg-app-danger/10 px-3 py-2.5 text-sm text-app-danger">{error}</p>}

        <Button type="submit" className="w-full bg-app-accent-fill text-white hover:bg-app-accent-fill/90" disabled={submitting}>
          {submitting ? t("處理中...") : mode === 'register' ? t("建立帳戶") : t("登入")}
        </Button>

        <button
          type="button"
          onClick={() => { setMode(mode === 'register' ? 'login' : 'register'); setError(''); }}
          className="mt-3 min-h-11 w-full rounded-xl text-sm font-medium text-app-accent hover:bg-app-accent/10"
        >
          {mode === 'register' ? t("已有帳戶？登入") : t("沒有帳戶？建立新帳戶")}
        </button>
      </form>
    </div>
  );
};

const AuthenticatedApp = () => {
  useLanguage();
  const { isLoadingAuth, isLoadingPublicSettings, authError, isAuthenticated, user } = useAuth();

  // Show loading spinner while checking app public settings or auth
  if (isLoadingPublicSettings || isLoadingAuth) {
    return <LoadingState label={t("正在準備你的行程…")} fullScreen />;
  }

  // Handle authentication errors
  if (authError) {
    if (authError.type === 'user_not_registered') {
      return <UserNotRegisteredError />;
    } else if (authError.type === 'auth_required') {
      return <AuthScreen />;
    }
  }

  if (!isAuthenticated) return <AuthScreen />;

  // Render the main app
  return (
    <AppShell key={user?.id}>
      <Suspense fallback={<LoadingState label={t("正在載入頁面…")} />}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/rail" element={<RailPlanner />} />
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/join" element={<JoinTrip />} />
          <Route path="*" element={<PageNotFound />} />
        </Routes>
      </Suspense>
    </AppShell>
  );
};

function AppToaster() {
  useLanguage();
  const { resolvedTheme } = useTheme();
  return <Toaster theme={resolvedTheme} position="top-center" closeButton />;
}

function App() {
  useLanguage();

  return (
    <ThemeProvider>
      <AuthProvider>
        <LanguageProvider>
          <QueryClientProvider client={queryClientInstance}>
            <Router>
              <UnsavedChangesProvider>
                <AuthenticatedApp />
              </UnsavedChangesProvider>
            </Router>
            <AppToaster />
          </QueryClientProvider>
        </LanguageProvider>
      </AuthProvider>
    </ThemeProvider>
  )
}

export default App
