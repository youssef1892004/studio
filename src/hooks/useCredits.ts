"use client";

import { useState, useEffect, useCallback } from 'react';

export interface UseCreditsReturn {
  credits: number;
  remainingCredits: number;
  monthlyCredits: number;
  usedCredits: number;
  reservedCredits: number;
  percentageUsed: number;
  plan: {
    name: string;
    displayName: string;
    monthlyCredits: number;
  };
  period: {
    start: string;
    end: string;
    resetAt: string;
  };
  warning: boolean;
  allowed: boolean;
  unlimited: boolean;
  loading: boolean;
  error: string | null;
  refreshCredits: () => Promise<void>;
}

export function useCredits(): UseCreditsReturn {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchCredits = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/usage');
      if (!res.ok) {
        throw new Error(`Failed to fetch usage: ${res.status}`);
      }
      const json = await res.json();
      setData(json);
    } catch (err: any) {
      console.error("[useCredits Hook Error]:", err);
      setError(err.message || "Failed to load credits");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchCredits();
  }, [fetchCredits]);

  const wallet = data?.wallet || {};
  const plan = data?.plan || { name: 'free', displayName: 'الباقة المجانية', monthlyCredits: 100 };
  const period = data?.period || { start: '', end: '', resetAt: '' };

  return {
    credits: wallet.remainingCredits ?? 100,
    remainingCredits: wallet.remainingCredits ?? 100,
    monthlyCredits: wallet.monthlyCredits ?? 100,
    usedCredits: wallet.usedCredits ?? 0,
    reservedCredits: wallet.reservedCredits ?? 0,
    percentageUsed: wallet.percentageUsed ?? 0,
    plan,
    period,
    warning: data?.warning ?? false,
    allowed: data?.allowed ?? true,
    unlimited: Boolean(data?.unlimited),
    loading,
    error,
    refreshCredits: fetchCredits,
  };
}
