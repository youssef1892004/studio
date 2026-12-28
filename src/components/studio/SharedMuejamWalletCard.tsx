'use client';

import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Gift,
  History,
  Loader2,
  Receipt,
  Wallet,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';

interface SharedWalletData {
  libraryWalletBalanceEgp: number;
  libraryTransactions: Array<{
    id: string;
    type: string;
    amountEgp: number;
    method: string;
    reference: string | null;
    status: string;
    description: string | null;
    createdAt: string;
  }>;
  referralCode: string | null;
  referralsAsReferrer: Array<{
    id: string;
    referredRole: string;
    creditsAwarded: number;
    status: string;
    createdAt: string;
  }>;
  totalReferralCreditsEarned: number;
  manualConfig: {
    instapayHandle: string;
    vodafoneCashNumber: string;
    supportWhatsapp: string;
  };
}

export default function SharedMuejamWalletCard() {
  const { token } = useAuth();
  const { locale } = useLanguage();
  const isAr = locale === 'ar';

  const [data, setData] = useState<SharedWalletData | null>(null);
  const [payments, setPayments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    if (!token) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    Promise.all([
      fetch('/api/user/shared-wallet', {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      }).then((r) => (r.ok ? r.json() : null)),
      fetch('/api/user/payments', {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      }).then((r) => (r.ok ? r.json() : null)),
    ])
      .then(([walletJson, payJson]) => {
        if (cancelled) return;
        if (walletJson?.ok) setData(walletJson);
        if (Array.isArray(payJson?.payments)) setPayments(payJson.payments);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const copyValue = async (key: string, val: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1600);
    } catch {}
  };

  if (loading) {
    return (
      <div className="rounded-2xl border border-sky-400/15 bg-[#061529] p-6 flex items-center justify-center gap-2 text-xs text-slate-400">
        <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
        <span>{isAr ? 'جارٍ تحميل المحفظة الموحّدة وسجل الإحالات...' : 'Loading shared wallet & referrals...'}</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="rounded-2xl border border-sky-400/20 bg-[#061529] p-5 space-y-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-cyan-300 text-xs font-bold">
              <Wallet className="w-4 h-4" />
              <span>{isAr ? 'محفظة معجم المشتركة (مكتبة معجم)' : 'Shared Muejam Library Wallet'}</span>
            </div>
            <div className="text-3xl font-extrabold text-white font-mono tabular-nums">
              {(data?.libraryWalletBalanceEgp ?? 0).toLocaleString('en-US')}{' '}
              <span className="text-sm font-semibold text-cyan-300">EGP</span>
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              {isAr
                ? 'رصيد نقدي موثّق بالجنيه المصري من جدول libaray.user_wallets. يظل منفصلاً عن رصيد الذكاء الاصطناعي لضمان الدقة المالية.'
                : 'Authoritative EGP balance from libaray.user_wallets. Kept distinct from AI credits — never silently converted.'}
            </p>
          </div>

          {data && data.libraryTransactions.length > 0 && (
            <div className="border-t border-sky-400/12 pt-3 space-y-1.5 max-h-48 overflow-y-auto">
              <span className="text-[11px] font-bold text-slate-300 flex items-center gap-1.5">
                <History className="w-3.5 h-3.5 text-cyan-400" />
                {isAr ? 'آخر حركات المحفظة' : 'Recent Wallet Transactions'}
              </span>
              {data.libraryTransactions.slice(0, 6).map((tx) => (
                <div
                  key={tx.id}
                  className="flex items-center justify-between gap-2 rounded-lg bg-[#040F1F] border border-sky-400/10 px-3 py-2 text-xs"
                >
                  <span className="text-slate-200 truncate">{tx.description || tx.type}</span>
                  <span className="font-mono text-cyan-300 shrink-0 tabular-nums">
                    {tx.amountEgp.toLocaleString('en-US')} EGP
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-sky-400/20 bg-[#061529] p-5 space-y-4">
          <div className="flex items-center gap-2 text-cyan-300 text-xs font-bold">
            <Gift className="w-4 h-4" />
            <span>{isAr ? 'برنامج الإحالات المشترك' : 'Shared Referral Program'}</span>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-xl border border-sky-400/20 bg-[#040F1F] px-4 py-3">
            <div>
              <span className="text-[11px] text-slate-400 block">
                {isAr ? 'كود الإحالة الخاص بك' : 'Your Referral Code'}
              </span>
              <span className="text-lg font-extrabold font-mono text-white">
                {data?.referralCode || (isAr ? 'أنشئ كودك من مكتبة معجم' : 'Available via Library')}
              </span>
            </div>
            {data?.referralCode && (
              <button
                type="button"
                onClick={() => void copyValue('ref', data.referralCode!)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/25 bg-[#0A203E] px-3 py-1.5 text-xs font-semibold text-cyan-200"
              >
                {copiedKey === 'ref' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedKey === 'ref' ? (isAr ? 'تم النسخ' : 'Copied') : isAr ? 'نسخ' : 'Copy'}</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="rounded-xl border border-sky-400/12 bg-[#040F1F] p-3">
              <span className="text-slate-400 block text-[11px]">
                {isAr ? 'عدد الإحالات' : 'Referrals'}
              </span>
              <span className="text-lg font-extrabold font-mono text-white tabular-nums">
                {data?.referralsAsReferrer.length ?? 0}
              </span>
            </div>
            <div className="rounded-xl border border-sky-400/12 bg-[#040F1F] p-3">
              <span className="text-slate-400 block text-[11px]">
                {isAr ? 'رصيد الذكاء المكتسب' : 'Credits Earned'}
              </span>
              <span className="text-lg font-extrabold font-mono text-cyan-300 tabular-nums">
                {(data?.totalReferralCreditsEarned ?? 0).toLocaleString('en-US')}
              </span>
            </div>
          </div>

          <div className="border-t border-sky-400/12 pt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-slate-400">
              {isAr ? 'إنستاباي / فودافون كاش:' : 'InstaPay / Vodafone Cash:'}
            </span>
            <button
              type="button"
              onClick={() =>
                void copyValue('manual', data?.manualConfig.instapayHandle || '01012350680')
              }
              className="inline-flex items-center gap-1.5 font-mono font-bold text-cyan-300 hover:text-cyan-200"
            >
              <span>{data?.manualConfig.instapayHandle || '01012350680'}</span>
              {copiedKey === 'manual' ? (
                <Check className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </section>
      </div>

      <section className="rounded-2xl border border-sky-400/20 bg-[#061529] p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <Receipt className="w-4 h-4 text-cyan-400" />
            <span>{isAr ? 'سجل مدفوعات الاستوديو' : 'Studio Payment History'}</span>
          </h3>
          <span className="font-mono text-xs text-cyan-300">{payments.length}</span>
        </div>

        {payments.length === 0 ? (
          <p className="text-xs text-slate-400 py-4 text-center">
            {isAr ? 'لا توجد عمليات شراء سابقة في الاستوديو.' : 'No Studio purchases recorded yet.'}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-start">
              <thead>
                <tr className="border-b border-sky-400/15 text-slate-400">
                  <th className="py-2 px-3 text-start">{isAr ? 'رقم الطلب' : 'Order ID'}</th>
                  <th className="py-2 px-3 text-start">{isAr ? 'الطريقة' : 'Method'}</th>
                  <th className="py-2 px-3 text-start">{isAr ? 'المبلغ' : 'Amount'}</th>
                  <th className="py-2 px-3 text-start">{isAr ? 'الحالة' : 'Status'}</th>
                  <th className="py-2 px-3 text-start">{isAr ? 'التاريخ' : 'Date'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-sky-400/10">
                {payments.map((p) => (
                  <tr key={p.id}>
                    <td className="py-2.5 px-3 font-mono text-slate-200">{p.transaction_id || p.id}</td>
                    <td className="py-2.5 px-3 text-slate-300">{p.payment_method || '-'}</td>
                    <td className="py-2.5 px-3 font-mono text-cyan-300 tabular-nums">
                      {Number(p.amount || 0).toLocaleString('en-US')} {p.currency || 'EGP'}
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          p.status === 'paid' || p.status === 'successful'
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : p.status === 'pending_review' || p.status === 'pending'
                              ? 'bg-amber-500/15 text-amber-300'
                              : 'bg-rose-500/15 text-rose-300'
                        }`}
                      >
                        {p.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-400">
                      {p.created_at ? new Date(p.created_at).toLocaleDateString('en-US') : '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
