import { t } from '@/lib/i18n.js';
import { useLanguage } from '@/lib/LanguageContext';
import { useEffect } from 'react';
import { Outlet } from 'react-router-dom';
import { useAuth } from '@/lib/AuthContext';
import UserNotRegisteredError from '@/components/UserNotRegisteredError';
import LoadingState from '@/components/design/LoadingState';

const DefaultFallback = () => <LoadingState label={t("正在驗證帳戶…")} fullScreen />;

export default function ProtectedRoute({ fallback = <DefaultFallback />, unauthenticatedElement }) {
  useLanguage();
  const { isAuthenticated, isLoadingAuth, authChecked, authError, checkUserAuth } = useAuth();

  useEffect(() => {
    if (!authChecked && !isLoadingAuth) {
      checkUserAuth();
    }
  }, [authChecked, isLoadingAuth, checkUserAuth]);

  if (isLoadingAuth || !authChecked) {
    return fallback;
  }

  if (authError) {
    if (authError.type === 'user_not_registered') {
      return <UserNotRegisteredError />;
    }
    return unauthenticatedElement;
  }

  if (!isAuthenticated) {
    return unauthenticatedElement;
  }

  return <Outlet />;
}
