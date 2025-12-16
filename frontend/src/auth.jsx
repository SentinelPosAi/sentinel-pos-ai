import {
  createContext, useContext, useEffect, useRef, useState,
} from 'react';
import { apiRequest, registerAuthAccess } from './api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [auth, setAuth] = useState(() => {
    const cached = localStorage.getItem('sentinel-auth');
    return cached ? JSON.parse(cached) : null;
  });
  const authRef = useRef(auth);

  useEffect(() => {
    authRef.current = auth;
    if (auth) {
      localStorage.setItem('sentinel-auth', JSON.stringify(auth));
    } else {
      localStorage.removeItem('sentinel-auth');
    }
  }, [auth]);

  useEffect(() => {
    registerAuthAccess({
      getAuth: () => authRef.current,
      setAuth,
    });
  }, []);

  useEffect(() => {
    if (auth?.token && !auth?.capabilities) {
      refresh();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth?.token, auth?.capabilities]);

  const fetchProfile = async (token) => {
    if (!token) return null;
    try {
      return await apiRequest('/api/account/profile', { token });
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('[auth] profile fetch failed', err?.message || err);
      return null;
    }
  };

  const mergeWithProfile = (base, profile) => {
    if (!profile) {
      const fallbackCaps = base?.capabilities || base?.plan?.capabilities || {};
      return { ...base, capabilities: fallbackCaps };
    }
    const capabilities = profile?.plan?.capabilities || {};
    return {
      ...base,
      user: profile.user ? { ...(base?.user || {}), ...profile.user } : base?.user,
      tenant: profile.tenant || base?.tenant || null,
      subscription: profile.subscription || base?.subscription || null,
      plan: profile.plan || base?.plan || null,
      capabilities,
      planId: profile.plan?.id || base?.planId || capabilities.planId || null,
      planName: profile.plan?.name || base?.planName || capabilities.planName || null,
    };
  };

  const login = async (email, password) => {
    const data = await apiRequest('/api/auth/login', { method: 'POST', body: { email, password } });
    const profile = await fetchProfile(data?.token);
    const nextAuth = mergeWithProfile(data, profile);
    setAuth(nextAuth);
    return nextAuth;
  };

  const register = async (payload) => {
    const data = await apiRequest('/api/auth/register', { method: 'POST', body: payload });
    setAuth(data);
    return data;
  };

  const logout = () => setAuth(null);

  const refresh = async () => {
    if (!auth?.token) return null;
    const [session, profile] = await Promise.all([
      apiRequest('/api/auth/me', { token: auth.token }).catch((err) => {
        // eslint-disable-next-line no-console
        console.error('[auth] session refresh failed', err?.message || err);
        return null;
      }),
      fetchProfile(auth.token),
    ]);
    const base = { ...(auth || {}), ...(session || {}) };
    const nextAuth = mergeWithProfile(base, profile);
    setAuth(nextAuth);
    return nextAuth;
  };

  return (
    <AuthContext.Provider value={{ auth, setAuth, login, register, logout, refresh }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
