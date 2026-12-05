/**
 * Session state for the mobile app. Deltas from the web app only — the shared auth
 * model (HttpOnly cookies, refresh 2 minutes before expiry off a server timestamp,
 * the unauthorized broadcast) is documented in the web app's
 * src/auth/authContext.tsx. Read that first.
 *
 * TOKENS ARE NOT STORED IN SECURESTORE, AND THIS IS DELIBERATE. expo-secure-store
 * is a declared dependency (package.json) and an app.json plugin entry, but it is
 * never imported anywhere in src/ — check before assuming otherwise. Auth is
 * purely cookie-jar: React Native's native networking stack (NSURLSession on iOS,
 * OkHttp on Android) persists the httpOnly cookies auth-service sets and resends
 * them on same-host requests, so the app never holds a token it could store. The
 * unused dependency is what makes the opposite assumption so easy to reach; see
 * src/auth/AppLock.tsx, which also explicitly stores no credential.
 *
 * MOBILE-SPECIFIC BEHAVIOURS:
 * - isAuthedRef mirrors the auth flag on every render so the 401 listener can read
 *   the current value without being re-subscribed each time it changes. Depending
 *   on the state directly would tear down and re-add the listener constantly, and
 *   an event arriving mid-swap would be dropped.
 * - A 401 is interpreted differently for a guest than for a signed-in user: guests
 *   are expected to be unauthenticated, so it must not present as a session
 *   expiry.
 * - Foreground re-check uses a 60-second window rather than the web app's tab
 *   visibility, because a backgrounded app can be suspended for days and its
 *   refresh timer will not have fired.
 * - syncUser is a ladder: getMe, then refreshSession, then clearAuth. A user
 *   returning after a long suspension must come back signed in if the refresh
 *   cookie is still good.
 */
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
  deleteAccount,
  getMe,
  login,
  type PlanLimits,
  logout,
  refreshSession,
  signup,
} from '@/api/authClient';
import { onUnauthorized } from '@/api/client';
import { usePlans } from '@/hooks/usePlans';
import { SERVER_EVENTS } from '@/lib/activity/events';
import { trackActivity } from '@/lib/activity/track';
import { resolvePlanLimits } from '@/lib/uploadLimits';

/** Plan name of a signed-out session — the backend's guest plan. */
export const GUEST_PLAN = 'guest';

type AuthContextValue = {
  isAuthenticated: boolean;
  isLoading: boolean;
  user: AuthUser | null;
  role: string | null;
  plan: string;
  /** Upload limits in force for this session: user.planLimits, else the
   *  matching /auth/plans row, else the static guest fallback until it loads. */
  planLimits: PlanLimits;
  login: (credentials: AuthCredentials) => Promise<AuthUser | null>;
  signup: (credentials: AuthSignupCredentials) => Promise<AuthUser | null>;
  logout: () => Promise<void>;
  /** Permanently deletes the account (password re-checked server-side).
   *  Throws AuthError on failure, leaving the session signed in. */
  deleteAccount: (password: string) => Promise<void>;
  refresh: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [role, setRole] = useState<string | null>(null);
  const [plan, setPlan] = useState<string>(GUEST_PLAN);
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

  // The timer callback must re-schedule the NEXT refresh, i.e. call the very
  // function that created it. Recursing by name would read the const inside
  // its own initializer, so the self-call goes through a ref that an effect
  // fills in after definition — by the time any timer fires, it is set.
  const scheduleTokenRefreshRef = useRef<((expiresAtMs?: number | null) => void) | null>(null);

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
            scheduleTokenRefreshRef.current?.(result.accessExpiresAt);
          }
        } catch {
          // refresh failed — user will get 401 on next API call
        }
      }, delay);
    },
    [clearRefreshTimer]
  );
  useEffect(() => {
    scheduleTokenRefreshRef.current = scheduleTokenRefresh;
  }, [scheduleTokenRefresh]);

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
    setPlan(GUEST_PLAN);
    setIsAuthenticated(false);
    clearRefreshTimer();
  }, [clearRefreshTimer]);

  // Track auth state in a ref so the unauthorized handler can read it without
  // re-subscribing. Updated post-commit (refs must not be written in render);
  // the handler only fires on network 401s, which never race a commit.
  const isAuthedRef = useRef(false);
  useEffect(() => {
    isAuthedRef.current = isAuthenticated;
  }, [isAuthenticated]);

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
    // Deferred a tick: syncUser sets isLoading synchronously, and a sync
    // setState inside the effect body would cascade a render. isLoading
    // starts true, so nothing flashes in the gap.
    const t = setTimeout(() => void syncUser(), 0);
    return () => clearTimeout(t);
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
      // Recorded only on success and only after the cookie jar has the
      // session — the outbox copy needs authenticated ingest. Failures are
      // deliberately NOT tracked: a login error can echo the typed email.
      trackActivity({ eventType: SERVER_EVENTS.authLogin }, { signedIn: true });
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
      trackActivity({ eventType: SERVER_EVENTS.authSignup }, { signedIn: true });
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
    // Local row only: by the time a flush could run, the session cookies are
    // gone, so the outbox copy would be attributed to a guest. signedIn=false
    // keeps the event on-device where it still has an owner.
    trackActivity({ eventType: SERVER_EVENTS.authLogout }, { signedIn: false });
    try {
      await logout();
    } finally {
      clearAuth();
      setIsLoading(false);
    }
  }, [clearAuth]);

  // No activity event: the account and its server-side history are gone, and
  // a local row would outlive the account it describes. The server clears the
  // cookies; clearAuth drops the in-memory session only on success, so a wrong
  // password leaves the user signed in to retry.
  const handleDeleteAccount = useCallback(
    async (password: string) => {
      await deleteAccount(password);
      clearAuth();
    },
    [clearAuth]
  );

  // The public plan list is only needed when the user payload has no limits.
  const userPlanLimits = user?.planLimits;
  const plans = usePlans(!userPlanLimits);
  const planLimits = useMemo(
    () => resolvePlanLimits(userPlanLimits, plans.data, plan),
    [userPlanLimits, plans.data, plan]
  );

  const value = useMemo(
    () => ({
      isAuthenticated,
      isLoading,
      user,
      role,
      plan,
      planLimits,
      login: handleLogin,
      signup: handleSignup,
      logout: handleLogout,
      deleteAccount: handleDeleteAccount,
      refresh: syncUser,
    }),
    [handleDeleteAccount, handleLogin, handleLogout, handleSignup, isAuthenticated, isLoading, role, user, plan, planLimits, syncUser]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = (): AuthContextValue => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within an AuthProvider');
  return ctx;
};
