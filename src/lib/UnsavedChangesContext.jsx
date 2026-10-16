import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

const UnsavedChangesContext = createContext(null);

export function UnsavedChangesProvider({ children }) {
  const [dirty, setDirtyState] = useState(false);
  const [pendingSaves, setPendingSaves] = useState(0);
  const setDirty = useCallback(value => setDirtyState(Boolean(value)), []);
  const trackPendingSave = useCallback(promise => {
    setPendingSaves(count => count + 1);
    return promise.finally(() => setPendingSaves(count => count - 1));
  }, []);

  useEffect(() => {
    if (!dirty && !pendingSaves) return undefined;
    const handleBeforeUnload = event => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [dirty, pendingSaves]);

  const value = useMemo(() => ({ dirty, setDirty, trackPendingSave }), [dirty, setDirty, trackPendingSave]);
  return <UnsavedChangesContext.Provider value={value}>{children}</UnsavedChangesContext.Provider>;
}

export function useUnsavedChanges() {
  const context = useContext(UnsavedChangesContext);
  if (!context) throw new Error('useUnsavedChanges must be used inside UnsavedChangesProvider');
  return context;
}
