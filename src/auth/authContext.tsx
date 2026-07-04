import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import {
  AuthCredentials,
  AuthSignupCredentials,
  AuthUser,
  getMe,
  login,
  logout,
  refreshSession,
  signup,
} from '@/api/authClient';
import { onUnauthorized } from '@/api/client';

type AuthContextValue = {
  isAuthenticated: boolean;
  isLoading: boolean;
  user: AuthUser | null;
  role: string | null;
  plan: string;
  login: (credentials: AuthCredentials) => Promise<AuthUser | null>;
  signup: (credentials: AuthSignupCredentials) => Promise<AuthUser | null>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [role, setRole] = useState<string | null>(null);
  const [plan, setPlan] = useState<string>('anonymous');
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const accessExpiresAtRef = useRef<number | null>(null);

  const clearRefreshTimer = useCallback(() => {
    if (refreshTimerRef.current) {
      clearTimeout(refreshTimerRef.current);
      refreshTimerRef.current = null;
    }
  }, []);

  // Schedule a refresh 2 minutes before the access token expires. Uses the
  // server-provided expiry (accessExpiresAt) since the cookie is httpOnly.
  const scheduleTokenRefresh = useCallback(
    (expiresAtMs?: number | null) => {
      clearRefreshTimer();
      const expiryMs = expiresAtMs ?? accessExpiresAtRef.current;
      if (!expiryMs) return;
      accessExpiresAtRef.current = expiryMs;

      const delay = expiryMs - 2 * 60 * 1000 - Date.now();
      if (delay <= 0) return;

      refreshTimerRef.current = setTimeout(async () => {
        try {
          const result = await refreshSession();
          if (result) {
            setUser(result.user);
            setRole(result.user.role ?? null);
            setPlan(result.user.planName ?? 'free');
            setIsAuthenticated(true);
            scheduleTokenRefresh(result.accessExpiresAt);
          }
        } catch {
          // refresh failed — user will get 401 on next API call
        }
      }, delay);
    },
    [clearRefreshTimer]
  );

  const hydrateAuth = useCallback(
    (me: AuthUser, accessExpiresAt?: number | null) => {
      setUser(me);
      setRole(me.role ?? null);
      setPlan(me.planName ?? 'free');
      setIsAuthenticated(true);
      scheduleTokenRefresh(accessExpiresAt);
    },
    [scheduleTokenRefresh]
  );

  const clearAuth = useCallback(() => {
    setUser(null);
    setRole(null);
    setPlan('anonymous');
    setIsAuthenticated(false);
    clearRefreshTimer();
  }, [clearRefreshTimer]);

  // Track auth state in a ref so the unauthorized handler can read it without
  // re-subscribing.
  const isAuthedRef = useRef(false);
  isAuthedRef.current = isAuthenticated;

  // Force sign-out when a 401/403 bubbles up — but only if we actually had a
  // session. Guests browse tools freely; an unauthorized response on an
  // account-only call must not eject a guest (they were never signed in).
  useEffect(
    () =>
      onUnauthorized(() => {
        if (isAuthedRef.current) clearAuth();
      }),
    [clearAuth]
  );

  const syncUser = useCallback(async () => {
    setIsLoading(true);
    try {
      const me = await getMe();
      hydrateAuth(me);
    } catch {
      try {
        const result = await refreshSession();
        if (result) {
          hydrateAuth(result.user, result.accessExpiresAt);
          return;
        }
      } catch {
        // refresh also failed — session is truly gone
      }
      clearAuth();
    } finally {
      setIsLoading(false);
    }
  }, [hydrateAuth, clearAuth]);

  useEffect(() => {
    void syncUser();
  }, [syncUser]);

  // Re-check auth when the app returns to the foreground (RN analog of the
  // web's visibilitychange handler).
  useEffect(() => {
    const handleAppStateChange = (state: AppStateStatus) => {
      if (state !== 'active' || !isAuthenticated) return;
      const expiryMs = accessExpiresAtRef.current;
      if (!expiryMs) {
        void syncUser();
        return;
      }
      if (Date.now() >= expiryMs - 60 * 1000) {
        refreshSession()
          .then((result) => {
            if (result) hydrateAuth(result.user, result.accessExpiresAt);
          })
          .catch(() => {});
      } else {
        scheduleTokenRefresh();
      }
    };
    const sub = AppState.addEventListener('change', handleAppStateChange);
    return () => sub.remove();
  }, [isAuthenticated, syncUser, hydrateAuth, scheduleTokenRefresh]);

  const handleLogin = useCallback(
    async (credentials: AuthCredentials) => {
      const response = await login(credentials);
      if (response.user) {
        hydrateAuth(response.user, response.accessExpiresAt);
        return response.user;
      }
      await syncUser();
      return null;
    },
    [syncUser, hydrateAuth]
  );

  const handleSignup = useCallback(
    async (credentials: AuthSignupCredentials) => {
      const response = await signup(credentials);
      if (response.user) {
        hydrateAuth(response.user, response.accessExpiresAt);
        return response.user;
      }
      await syncUser();
      return null;
    },
    [syncUser, hydrateAuth]
  );

  const handleLogout = useCallback(async () => {
    setIsLoading(true);
    try {
      await logout();
    } finally {
      clearAuth();
      setIsLoading(false);
    }
  }, [clearAuth]);

  const value = useMemo(
    () => ({
      isAuthenticated,
      isLoading,
      user,
      role,
      plan,
      login: handleLogin,
      signup: handleSignup,
      logout: handleLogout,
      refresh: syncUser,
    }),
    [handleLogin, handleLogout, handleSignup, isAuthenticated, isLoading, role, user, plan, syncUser]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = (): AuthContextValue => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within an AuthProvider');
  return ctx;
};
