import { Toaster } from "@/components/ui/toaster"
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClientInstance } from '@/lib/query-client'
import { BrowserRouter as Router, Route, Routes } from 'react-router-dom';
import { useState } from 'react';
import PageNotFound from './lib/PageNotFound';
import { AuthProvider, useAuth } from '@/lib/AuthContext';
import UserNotRegisteredError from '@/components/UserNotRegisteredError';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import Home from './pages/Home';
import Dashboard from './pages/Dashboard';
import Settings from './pages/Settings';
import JoinTrip from './pages/JoinTrip';

const getAuthErrorMessage = (err, mode) => {
  if (err?.status === 401) return 'Email 或密碼不正確，請重新輸入。';
  if (err?.status === 409) return '此 Email 已註冊，請直接登入。';

  const message = err?.message || '';
  if (err?.status === 400 || message) {
    if (/email/i.test(message)) return '請輸入有效的 Email。';
    if (/password/i.test(message)) return '密碼至少需要 6 個字元。';
  }

  return mode === 'register' ? '建立帳戶失敗，請檢查資料後再試。' : '登入失敗，請稍後再試。';
};

const AuthScreen = () => {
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
      setError('請輸入 Email。');
      return;
    }
    if (!normalizedEmail.includes('@')) {
      setError('請輸入有效的 Email。');
      return;
    }
    if (!password) {
      setError('請輸入密碼。');
      return;
    }
    if (mode === 'register' && password.length < 6) {
      setError('密碼至少需要 6 個字元。');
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
    <div className="fixed inset-0 bg-app-bg flex items-center justify-center px-4">
      <form onSubmit={submit} noValidate className="w-full max-w-sm bg-app-panel border border-app-fg/10 rounded-xl p-5 shadow-xl">
        <h1 className="text-xl font-bold text-app-fg mb-1">Trip Record</h1>
        <p className="text-sm text-app-fg/50 mb-5">{mode === 'register' ? '建立帳戶以同步你的行程' : '登入以讀取你的行程資料'}</p>

        {mode === 'register' && (
          <div className="mb-3">
            <label className="text-xs text-app-fg/50 block mb-1">名稱</label>
            <Input value={fullName} onChange={(event) => { setFullName(event.target.value); setError(''); }} autoComplete="name" />
          </div>
        )}

        <div className="mb-3">
          <label className="text-xs text-app-fg/50 block mb-1">Email</label>
          <Input type="email" value={email} onChange={(event) => { setEmail(event.target.value); setError(''); }} autoComplete="email" aria-invalid={!!error} required />
        </div>

        <div className="mb-4">
          <label className="text-xs text-app-fg/50 block mb-1">密碼</label>
          <Input type="password" value={password} onChange={(event) => { setPassword(event.target.value); setError(''); }} autoComplete={mode === 'register' ? 'new-password' : 'current-password'} aria-invalid={!!error} required />
        </div>

        {error && <p role="alert" className="text-sm text-red-400 mb-3">{error}</p>}

        <Button type="submit" className="w-full" disabled={submitting}>
          {submitting ? '處理中...' : mode === 'register' ? '建立帳戶' : '登入'}
        </Button>

        <button
          type="button"
          onClick={() => { setMode(mode === 'register' ? 'login' : 'register'); setError(''); }}
          className="w-full text-sm text-app-fg/50 hover:text-app-fg mt-4"
        >
          {mode === 'register' ? '已有帳戶？登入' : '沒有帳戶？建立新帳戶'}
        </button>
      </form>
    </div>
  );
};

const AuthenticatedApp = () => {
  const { isLoadingAuth, isLoadingPublicSettings, authError, isAuthenticated } = useAuth();

  // Show loading spinner while checking app public settings or auth
  if (isLoadingPublicSettings || isLoadingAuth) {
    return (
      <div className="fixed inset-0 flex items-center justify-center">
        <div className="w-8 h-8 border-4 border-slate-200 border-t-slate-800 rounded-full animate-spin"></div>
      </div>
    );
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
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/dashboard" element={<Dashboard />} />
      <Route path="/settings" element={<Settings />} />
      <Route path="/join" element={<JoinTrip />} />
      <Route path="*" element={<PageNotFound />} />
    </Routes>
  );
};

function App() {

  return (
    <AuthProvider>
      <QueryClientProvider client={queryClientInstance}>
        <Router>
          <AuthenticatedApp />
        </Router>
        <Toaster />
      </QueryClientProvider>
    </AuthProvider>
  )
}

export default App
