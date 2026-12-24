import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { safeParseJson } from '../utils/apiUtils';

export type UserRole =
  | 'ADMINISTRATOR'
  | 'ANALYST'
  | 'COMMERCIAL_MANAGER'
  | 'APPROVER'
  | 'VIEWER';

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  isActive: boolean;
  authProvider: string;
  permissions: string[];
  lastLoginAt: string | null;
  createdAt: string;
}

export interface SsoStatusInfo {
  provider: string;
  supportedProviders: string[];
  configured: boolean;
  connected: boolean;
  requiredEnvKeys: string[];
  envChecklist: Record<string, boolean>;
  message: string;
}

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  bootstrapRequired: boolean;
  sso: SsoStatusInfo | null;
  hasPermission: (permission: string) => boolean;
  login: (email: string, password: string) => Promise<void>;
  bootstrap: (email: string, displayName: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshAuth: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
let activeCsrfToken = '';
let interceptorInstalled = false;
let onUnauthorizedCallback: (() => void) | null = null;

/**
 * Installs a single same-origin /api/* fetch interceptor so every existing component
 * automatically sends HttpOnly session cookies + X-CSRF-Token on mutations without
 * duplicating auth plumbing across 15+ views.
 */
function installFetchAuthInterceptor() {
  if (interceptorInstalled || typeof window === 'undefined') return;
  interceptorInstalled = true;
  const nativeFetch = window.fetch.bind(window);

  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const isApiCall = urlStr.startsWith('/api/') || urlStr.startsWith(`${window.location.origin}/api/`);

    if (!isApiCall) return nativeFetch(input, init);

    const method = (init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
    const headers = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined));

    if (MUTATING.has(method) && activeCsrfToken && !headers.has('X-CSRF-Token')) {
      headers.set('X-CSRF-Token', activeCsrfToken);
    }

    const res = await nativeFetch(input, {
      ...init,
      headers,
      credentials: 'include'
    });

    if (
      res.status === 401 &&
      !urlStr.includes('/api/auth/login') &&
      !urlStr.includes('/api/auth/bootstrap') &&
      !urlStr.includes('/api/auth/me')
    ) {
      activeCsrfToken = '';
      onUnauthorizedCallback?.();
    }
    return res;
  };
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [bootstrapRequired, setBootstrapRequired] = useState<boolean>(false);
  const [sso, setSso] = useState<SsoStatusInfo | null>(null);

  installFetchAuthInterceptor();

  const refreshAuth = useCallback(async () => {
    setLoading(true);
    try {
      const statusRes = await fetch('/api/auth/status');
      const statusData = await safeParseJson(statusRes, { bootstrapRequired: false, sso: null });
      setBootstrapRequired(Boolean(statusData.bootstrapRequired));
      setSso(statusData.sso || null);

      const meRes = await fetch('/api/auth/me');
      if (meRes.ok) {
        const meData = await safeParseJson(meRes, null);
        if (meData?.user) {
          activeCsrfToken = meData.csrfToken || '';
          setUser(meData.user);
        } else {
          setUser(null);
        }
      } else {
        activeCsrfToken = '';
        setUser(null);
      }
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    onUnauthorizedCallback = () => setUser(null);
    refreshAuth();
    return () => {
      onUnauthorizedCallback = null;
    };
  }, [refreshAuth]);

  const login = useCallback(async (email: string, password: string) => {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    });
    const data = await safeParseJson(res, null);
    if (!res.ok) throw new Error(data?.error || 'Login failed');
    activeCsrfToken = data.csrfToken || '';
    setUser(data.user);
    setBootstrapRequired(false);
  }, []);

  const bootstrap = useCallback(async (email: string, displayName: string, password: string) => {
    const res = await fetch('/api/auth/bootstrap', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, displayName, password })
    });
    const data = await safeParseJson(res, null);
    if (!res.ok) throw new Error(data?.error || 'Administrator setup failed');
    activeCsrfToken = data.csrfToken || '';
    setUser(data.user);
    setBootstrapRequired(false);
  }, []);

  const logout = useCallback(async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } finally {
      activeCsrfToken = '';
      setUser(null);
      refreshAuth();
    }
  }, [refreshAuth]);

  const hasPermission = useCallback(
    (permission: string) => Boolean(user?.permissions?.includes(permission)),
    [user]
  );

  return (
    <AuthContext.Provider
      value={{ user, loading, bootstrapRequired, sso, hasPermission, login, bootstrap, logout, refreshAuth }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
