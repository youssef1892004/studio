// File path: src/contexts/AuthContext.tsx
'use client';

import React, { createContext, useState, useEffect, ReactNode, useContext, useCallback, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { User, Subscription } from '@/lib/types';

// --- START: Define the shape of the context data ---
interface AuthContextType {
  user: User | null;
  token: string | null;
  subscription: Subscription | null;
  isLoading: boolean;
  login: (email: string, password: string, rememberMe?: boolean) => Promise<{ mfaRequired: boolean; setupRequired?: boolean }>;
  startMfaEnrollment: () => Promise<string>;
  completeMfaLogin: (code: string) => Promise<string[]>;
  updateUser: (updatedFields: Partial<User>) => void;
  logout: () => void;
  refreshSubscription: (overrideToken?: string | null) => Promise<void>;
}
// --- END: Define the shape of the context data ---

export const AuthContext = createContext<AuthContextType | undefined>(undefined);

const getCookie = (name: string): string | null => {
  if (typeof window === 'undefined') return null;
  const value = `; ${document.cookie}`;
  const parts = value.split(`; ${name}=`);
  if (parts.length === 2) return parts.pop()?.split(';').shift() || null;
  return null;
};

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [subscription, setSubscription] = useState<Subscription | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const updateUser = useCallback((updatedFields: Partial<User>) => {
    setUser(prev => {
      if (!prev) return null;
      const newUser = { ...prev, ...updatedFields };
      localStorage.setItem('user', JSON.stringify(newUser));
      return newUser;
    });
  }, []);

  const refreshSubscription = useCallback(async (overrideToken?: string | null) => {
    const rawToken =
      overrideToken ||
      token ||
      (typeof window !== 'undefined' ? localStorage.getItem('token') : null) ||
      getCookie('token');
    const currentToken =
      rawToken && rawToken !== 'undefined' && rawToken !== 'null' ? rawToken : null;

    try {
      const headers: Record<string, string> = {};
      if (currentToken) {
        headers['Authorization'] = `Bearer ${currentToken}`;
      }
      const res = await fetch('/api/user/subscription', {
        headers,
        credentials: 'include',
      });
      if (res.ok) {
        const { subscription: subData } = await res.json();
        console.log("Subscription data:", subData);
        setSubscription(subData);
      } else if (res.status === 401 || res.status === 403) {
        console.warn("Auth token invalid/expired for subscription API. Logging out.");
        localStorage.removeItem('user');
        localStorage.removeItem('token');
        fetch('/api/auth/logout', { method: 'POST' }).catch(() => { });
        document.cookie = 'token=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT';
        setUser(null);
        setToken(null);
        setSubscription(null);
        if (typeof window !== 'undefined' && !window.location.pathname.includes('/login')) {
          window.location.href = '/login';
        }
      }
    } catch (error) {
      console.error("Failed to refresh subscription:", error);
      setSubscription(null);
    }
  }, [token]);

  useEffect(() => {
    let isMounted = true;
    const loadAuthData = async () => {
      try {
        const storedUser = localStorage.getItem('user');
        const storedToken = localStorage.getItem('token') || getCookie('token');
        if (storedUser) {
          if (isMounted) {
            setUser(JSON.parse(storedUser));
          }
          if (storedToken && storedToken !== 'undefined' && storedToken !== 'null') {
            if (isMounted) {
              setToken(storedToken);
            }
          }
          // Fetch subscription data once after loading user
          await refreshSubscription(storedToken);
        }
      } catch (error) {
        console.error("Failed to parse auth data from localStorage", error);
        localStorage.clear();
        fetch('/api/auth/logout', { method: 'POST' }).catch(() => { });
        document.cookie = 'token=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT';
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    };
    loadAuthData();
    return () => {
      isMounted = false;
    };
    // Run once on initial mount to prevent duplicate /api/user/subscription requests when token state updates
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const storeLogin = useCallback(async (data: any) => {
    const userData: User = data.user;
    const userToken: string = data.accessToken;
    localStorage.setItem('user', JSON.stringify(userData));
    localStorage.setItem('token', userToken);
    setUser(userData);
    setToken(userToken);
    void refreshSubscription(userToken);
  }, [refreshSubscription]);

  const login = useCallback(async (email: string, password: string, rememberMe: boolean = false) => {
    const response = await fetch('/api/auth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, rememberMe }),
    });

    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'فشل تسجيل الدخول.');
    }
    if (data.mfaRequired) return { mfaRequired: true, setupRequired: Boolean(data.mfaSetupRequired) };
    await storeLogin(data);
    return { mfaRequired: false };
  }, [storeLogin]);

  const startMfaEnrollment = useCallback(async () => {
    const response = await fetch('/api/auth/mfa/enroll', { method: 'POST', credentials: 'include' });
    const data = await response.json();
    if (!response.ok || !data.success || !data.otpauthUri) throw new Error(data.message || 'تعذر إعداد التحقق بخطوتين.');
    return String(data.otpauthUri);
  }, []);

  const completeMfaLogin = useCallback(async (code: string) => {
    const response = await fetch('/api/auth/mfa/verify', {
      method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }),
    });
    const data = await response.json();
    if (!response.ok || !data.accessToken || !data.user) throw new Error(data.message || 'رمز التحقق غير صحيح.');
    await storeLogin(data);
    return Array.isArray(data.recoveryCodes) ? data.recoveryCodes : [];
  }, [storeLogin]);

  const router = useRouter();

  const logout = useCallback(async () => {
    localStorage.removeItem('user');
    localStorage.removeItem('token');
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } catch (e) {
      console.error("Logout API call error:", e);
    }
    document.cookie = 'token=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT';
    setUser(null);
    setToken(null);
    setSubscription(null);
    router.push('/login');
  }, [router]);

  const value = useMemo(() => ({
    user,
    token,
    subscription,
    isLoading,
    login,
    startMfaEnrollment,
    completeMfaLogin,
    logout,
    updateUser,
    refreshSubscription
  }), [user, token, subscription, isLoading, login, startMfaEnrollment, completeMfaLogin, logout, updateUser, refreshSubscription]);

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
};

// Custom hook to use the AuthContext
export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
