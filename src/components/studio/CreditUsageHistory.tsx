"use client";

import React, { useState, useEffect } from 'react';
import { History, Loader2, ArrowDownLeft, ArrowUpRight, RefreshCw } from 'lucide-react';
import { LedgerEntry } from '@/server/credits/credits.types';

export default function CreditUsageHistory() {
  const [history, setHistory] = useState<LedgerEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchHistory = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/usage/history');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      if (json.success) {
        setHistory(json.history || []);
      }
    } catch (err: any) {
      console.error("[CreditUsageHistory Error]:", err);
      setError("تعذر تحميل سجل الاستهلاك حالياً.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchHistory();
  }, []);

  const getEntryLabel = (entryType: string, operation: string) => {
    if (entryType === 'grant') return 'تجديد رصيد شهري';
    if (entryType === 'refund' || entryType === 'release') return 'إعادة رصيد (مسترجع)';
    if (entryType === 'adjustment') return 'تعديل حساب';

    switch (operation) {
      case 'content_audit': return 'فحص وتقييم المحتوى (AI Feedback)';
      case 'analyze_transcript': return 'تحليل التفريغ والنقاط السلبية';
      case 'rewrite_script': return 'إعادة كتابة السكربت';
      case 'chat': return 'المساعد الذكي (AI Chat)';
      case 'transcription': return 'تفريغ الصوت والفيديو إلى نص';
      case 'voice_generation': return 'توليد صوت ذكي (ElevenLabs)';
      default: return operation;
    }
  };

  return (
    <div className="bg-[#1A1A1A] border border-[#2A2A2A] rounded-xl p-5 space-y-4 text-white">
      <div className="flex items-center justify-between border-b border-[#2A2A2A] pb-3">
        <h3 className="text-sm font-semibold flex items-center gap-2">
          <History className="w-4 h-4 text-[#00A6FB]" />
          سجل استهلاك الرصيد (Usage History)
        </h3>
        <button
          onClick={fetchHistory}
          disabled={loading}
          className="text-gray-400 hover:text-white transition-colors"
          title="تحديث"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {loading ? (
        <div className="flex justify-center items-center py-8">
          <Loader2 className="w-5 h-5 animate-spin text-gray-500" />
        </div>
      ) : error ? (
        <div className="text-xs text-red-400 text-center py-4 bg-red-500/5 rounded-lg border border-red-500/10">
          {error}
        </div>
      ) : history.length === 0 ? (
        <div className="text-xs text-gray-500 text-center py-8">
          لم يتم استهلاك أي رصيد بعد.
        </div>
      ) : (
        <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
          {history.map((item) => {
            const isNegative = item.entryType === 'consume' || item.entryType === 'reserve';
            const isPositive = item.entryType === 'grant' || item.entryType === 'release' || item.entryType === 'refund';

            return (
              <div
                key={item.id}
                className="flex items-center justify-between bg-[#222222] border border-[#2E2E2E] rounded-lg p-3 hover:border-[#3E3E3E] transition-colors"
              >
                <div className="flex items-center gap-3">
                  <div
                    className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                      isPositive
                        ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                        : 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                    }`}
                  >
                    {isPositive ? (
                      <ArrowDownLeft className="w-4 h-4" />
                    ) : (
                      <ArrowUpRight className="w-4 h-4" />
                    )}
                  </div>
                  <div>
                    <div className="text-xs font-medium text-gray-200">
                      {getEntryLabel(item.entryType, item.operation)}
                    </div>
                    <div className="text-[10px] text-gray-500">
                      {new Date(item.createdAt).toLocaleDateString('ar-EG', {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </div>
                  </div>
                </div>

                <div
                  className={`text-xs font-bold ${
                    isPositive ? 'text-emerald-400' : 'text-amber-400'
                  }`}
                >
                  {isPositive ? `+${item.credits}` : `-${item.credits}`} رصيد
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
