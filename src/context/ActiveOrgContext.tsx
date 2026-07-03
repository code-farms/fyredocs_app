import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Tracks the active organization workspace. When set, finished jobs are filed
 * into that org (via the workspace-hint) and document lists are org-scoped.
 * Mirrors the web app's ActiveOrgContext, including a module-level getter that
 * non-React code (the job hook) reads.
 */

const STORAGE_KEY = 'fyredocs.activeOrgId';

let activeOrgId: string | null = null;

/** Non-React accessor used by the job pipeline. */
export const getActiveOrgId = (): string | null => activeOrgId;

type ActiveOrgContextValue = {
  activeOrgId: string | null;
  setActiveOrgId: (id: string | null) => void;
};

const ActiveOrgContext = createContext<ActiveOrgContextValue | undefined>(undefined);

export const ActiveOrgProvider = ({ children }: { children: ReactNode }) => {
  const [orgId, setOrgId] = useState<string | null>(null);

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .then((stored) => {
        if (stored) {
          activeOrgId = stored;
          setOrgId(stored);
        }
      })
      .catch(() => {});
  }, []);

  const setActiveOrgId = useCallback((id: string | null) => {
    activeOrgId = id;
    setOrgId(id);
    if (id) AsyncStorage.setItem(STORAGE_KEY, id).catch(() => {});
    else AsyncStorage.removeItem(STORAGE_KEY).catch(() => {});
  }, []);

  const value = useMemo(() => ({ activeOrgId: orgId, setActiveOrgId }), [orgId, setActiveOrgId]);
  return <ActiveOrgContext.Provider value={value}>{children}</ActiveOrgContext.Provider>;
};

export const useActiveOrg = (): ActiveOrgContextValue => {
  const ctx = useContext(ActiveOrgContext);
  if (!ctx) throw new Error('useActiveOrg must be used within an ActiveOrgProvider');
  return ctx;
};
