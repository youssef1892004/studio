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
  login: (email: string, password: string, rememberMe?: boolean) => Promise<void>;
  updateUser: (updatedFields: Partial<User>) => void;
  logout: () => void;
  refreshSubscription: () => Promise<void>;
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

  const refreshSubscription = useCallback(async () => {
    const currentToken = token || (typeof window !== 'undefined' ? localStorage.getItem('token') : null) || getCookie('token');

    try {
      const headers: Record<string, string> = {};
      if (currentToken) {
        headers['Authorization'] = `Bearer ${currentToken}`;
      }
      const res = await fetch('/api/user/subscription', { headers });
      if (res.ok) {
        const { subscription: subData } = await res.json();
        console.log("Subscription data:", subData);
        setSubscription(subData);
      } else if (res.status === 401 || res.status === 403) {
        console.warn("Auth token invalid/expired for subscription API. Logging out.");
        localStorage.removeItem('user');
        localStorage.removeItem('token');
        fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
        document.cookie = 'token=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT';
        window.location.href = '/login';
      }
    } catch (error) {
      console.error("Failed to refresh subscription:", error);
      setSubscription(null);
    }
  }, [token]);

  useEffect(() => {
    const loadAuthData = async () => {
      try {
        const storedUser = localStorage.getItem('user');
        const storedToken = localStorage.getItem('token') || getCookie('token');
        if (storedUser) {
          setUser(JSON.parse(storedUser));
          if (storedToken) {
            setToken(storedToken);
          }
          // Fetch subscription data after loading user
          await refreshSubscription();
        }
      } catch (error) {
        console.error("Failed to parse auth data from localStorage", error);
        localStorage.clear();
        fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
        document.cookie = 'token=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT';
      } finally {
        setIsLoading(false);
      }
    };
    loadAuthData();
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

    const userData: User = data.user;
    const userToken: string = data.accessToken;

    localStorage.setItem('user', JSON.stringify(userData));
    localStorage.setItem('token', userToken);

    setUser(userData);
    setToken(userToken);

    // Fetch subscription after logging in
    await refreshSubscription();
  }, [refreshSubscription]);

  const router = useRouter();

  const logout = useCallback(async () => {
    localStorage.removeItem('user');
    localStorage.removeItem('token');
    try {
      const sessionId = typeof window !== 'undefined' ? sessionStorage.getItem('muejam_studio_session_id') : null;
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId, product: 'studio' }),
      });
      if (typeof window !== 'undefined') {
        sessionStorage.removeItem('muejam_studio_session_id');
      }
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
    logout,
    updateUser,
    refreshSubscription
  }), [user, token, subscription, isLoading, login, logout, updateUser, refreshSubscription]);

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