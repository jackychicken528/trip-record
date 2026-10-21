import db from '@/api/localDb';
import React, { createContext, useState, useContext, useEffect, useRef, useCallback } from 'react';

const AuthContext = createContext(null);

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isLoadingAuth, setIsLoadingAuth] = useState(true);
  const [isLoadingPublicSettings, setIsLoadingPublicSettings] = useState(true);
  const [authError, setAuthError] = useState(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [isSessionVerified, setIsSessionVerified] = useState(false);
  const authRevision = useRef(0);
  const currentUserRef = useRef(null);
  const [appPublicSettings, setAppPublicSettings] = useState(null); // Contains only { id, public_settings }

  useEffect(() => {
    checkAppState();
  }, []);

  const checkAppState = async () => {
    try {
      setIsLoadingPublicSettings(true);
      setAuthError(null);
      setAppPublicSettings({ id: 'local', public_settings: { auth_required: false } });
      setIsLoadingPublicSettings(false);
      await checkUserAuth();
    } catch (error) {
      console.error('Unexpected error:', error);
      setAuthError({
        type: 'unknown',
        message: error.message || 'An unexpected error occurred'
      });
      setIsLoadingPublicSettings(false);
      setIsLoadingAuth(false);
    }
  };

  const checkUserAuth = useCallback(async () => {
    const revision = ++authRevision.current;
    let settled = false;
    if (!currentUserRef.current) setIsLoadingAuth(true);
    // Cache reads and session validation start together. A cached identity only
    // unlocks browsing; the adapter blocks writes until the server confirms it.
    const cached = db.cache.readSession().then(cachedUser => {
      if (settled || revision !== authRevision.current || !cachedUser || currentUserRef.current) return;
      db.auth.useCachedSession(cachedUser);
      currentUserRef.current = cachedUser;
      setUser(cachedUser);
      setIsAuthenticated(true);
      setIsLoadingAuth(false);
      setAuthChecked(true);
    });
    try {
      const currentUser = await db.auth.me();
      settled = true;
      if (revision !== authRevision.current) return;
      currentUserRef.current = currentUser;
      setUser(currentUser);
      setIsAuthenticated(true);
      setIsSessionVerified(true);
      setAuthError(null);
      void db.cache.saveSession(currentUser);
    } catch (error) {
      await cached;
      settled = true;
      if (revision !== authRevision.current) return;
      setIsSessionVerified(false);
      db.auth.useCachedSession(currentUserRef.current);
      if (error.status === 401 || error.status === 403) {
        currentUserRef.current = null;
        setUser(null);
        setIsAuthenticated(false);
        setAuthError({ type: 'auth_required', message: 'Authentication required' });
        await db.cache.clear();
      } else if (!currentUserRef.current) {
        setIsAuthenticated(false);
      }
    } finally {
      if (revision === authRevision.current) {
        setIsLoadingAuth(false);
        setAuthChecked(true);
      }
    }
  }, []);

  const login = async (credentials) => {
    authRevision.current += 1;
    const currentUser = await db.auth.login(credentials);
    await db.cache.saveSession(currentUser);
    currentUserRef.current = currentUser;
    setUser(currentUser);
    setIsAuthenticated(true);
    setAuthError(null);
    setAuthChecked(true);
    setIsSessionVerified(true);
    return currentUser;
  };

  const register = async (credentials) => {
    authRevision.current += 1;
    const currentUser = await db.auth.register(credentials);
    await db.cache.saveSession(currentUser);
    currentUserRef.current = currentUser;
    setUser(currentUser);
    setIsAuthenticated(true);
    setAuthError(null);
    setAuthChecked(true);
    setIsSessionVerified(true);
    return currentUser;
  };

  const logout = async () => {
    authRevision.current += 1;
    await db.auth.logout();
    currentUserRef.current = null;
    setUser(null);
    setIsAuthenticated(false);
    setIsSessionVerified(false);
    setAuthError({
      type: 'auth_required',
      message: 'Authentication required'
    });
  };

  const navigateToLogin = () => {
    setAuthError({
      type: 'auth_required',
      message: 'Authentication required'
    });
  };

  return (
    <AuthContext.Provider value={{ 
      user, 
      isAuthenticated, 
      isLoadingAuth,
      isLoadingPublicSettings,
      authError,
      appPublicSettings,
      authChecked,
      isSessionVerified,
      login,
      register,
      logout,
      navigateToLogin,
      checkUserAuth,
      checkAppState
    }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
