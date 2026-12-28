'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import {
  CheckCircle2,
  XCircle,
  RefreshCw,
  ShieldAlert,
  Loader2,
  ExternalLink,
} from 'lucide-react';

interface StudioPaymentRow {
  id: string;
  user_id: string;
  plan_id: string;
  amount: number;
  currency: string;
  payment_method: string;
  transaction_id: string;
  paymob_transaction_id?: string | null;
  status: string;
  created_at: string;
}

function extractReceiptUrl(meta: string): string | null {
  const match = /receipt:(https?:\/\/\S+)/i.exec(meta || '');
  return match ? match[1] : null;
}

export default function AdminPaymentsPage() {
  const { user, token } = useAuth();
  const { locale } = useLanguage();
  const isAr = locale === 'ar';

  const [productFilter, setProductFilter] = useState<'all' | 'studio_plan' | 'studio_credits'>('all');
  const [overview, setOverview] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [noteById, setNoteById] = useState<Record<string, string>>({});

  const fetchOverview = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const qs = productFilter !== 'all' ? `?product=${productFilter}` : '';
      const res = await fetch(`/api/admin/payments${qs}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'تعذر تحميل بيانات المدفوعات');
      }
      setOverview(data);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [token, productFilter]);

  useEffect(() => {
    void fetchOverview();
  }, [fetchOverview]);

  const handleReview = async (sessionId: string, action: 'approve' | 'reject') => {
    if (!token) return;
    const note = (noteById[sessionId] || '').trim();
    if (action === 'reject' && note.length < 3) {
      setError(
        isAr
          ? 'سبب الرفض إلزامي (3 أحرف على الأقل).'
          : 'Rejection reason (at least 3 characters) is mandatory.'
      );
      return;
    }
    setError(null);
    setReviewingId(sessionId);
    try {
      const res = await fetch(`/api/admin/payments/${encodeURIComponent(sessionId)}/review`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          action,
          adminNote: note,
          reviewedBy: user?.email || 'admin',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'فشل تنفيذ المراجعة');
      }
      await fetchOverview();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setReviewingId(null);
    }
  };

  const summary = overview?.summary || {
    totalOrders: 0,
    paidOrders: 0,
    pendingOrders: 0,
    manualReviewOrders: 0,
    failedOrders: 0,
    totalRevenueEgp: 0,
  };
  const studioPayments: StudioPaymentRow[] = Array.isArray(overview?.studioPayments)
    ? overview.studioPayments
    : [];
  const centralSessions: any[] = overview?.sessions || overview?.transactions || overview?.items || [];

  return (
    <div dir={isAr ? 'rtl' : 'ltr'} className="min-h-screen bg-[#040C1A] text-white py-10 px-4 sm:px-6 lg:px-8">
      <div className="max-w-7xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-sky-400/15 pb-5">
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold">
              {isAr ? 'لوحة إدارة مدفوعات Muejam Pay (الاستوديو)' : 'Studio Muejam Pay Admin'}
            </h1>
            <p className="text-xs sm:text-sm text-slate-400 mt-1">
              {isAr
                ? 'مراقبة الباقات، شحن الرصيد، واعتماد/رفض التحويلات اليدوية (إنستاباي / فودافون كاش).'
                : 'Monitor plans, credit top-ups, and review manual InstaPay / Vodafone Cash transfers.'}
            </p>
          </div>

          <div className="flex items-center gap-2">
            {(['all', 'studio_plan', 'studio_credits'] as const).map((f) => (
              <button
                key={f}
                onClick={() => setProductFilter(f)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors ${
                  productFilter === f
                    ? 'bg-gradient-to-r from-[#0EA5E9] to-[#2563EB] border-sky-400/50 text-white'
                    : 'bg-[#08172B] border-sky-400/20 text-slate-300 hover:text-white'
                }`}
              >
                {f === 'all' ? (isAr ? 'الكل' : 'All') : f === 'studio_plan' ? (isAr ? 'الباقات' : 'Plans') : isAr ? 'الرصيد' : 'Credits'}
              </button>
            ))}
            <button
              onClick={() => void fetchOverview()}
              className="p-2 rounded-lg border border-sky-400/20 bg-[#08172B] text-sky-300 hover:bg-[#102746]"
              title="Refresh"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* KPI Overview Cards */}
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
          {[
            { label: isAr ? 'إجمالي الطلبات' : 'Total', val: summary.totalOrders, cls: 'text-white' },
            { label: isAr ? 'مدفوعة' : 'Paid', val: summary.paidOrders, cls: 'text-emerald-300' },
            { label: isAr ? 'مراجعة يدوية' : 'Manual Queue', val: summary.manualReviewOrders, cls: 'text-amber-300' },
            { label: isAr ? 'قيد الانتظار' : 'Pending', val: summary.pendingOrders, cls: 'text-sky-300' },
            { label: isAr ? 'فاشلة / مرفوضة' : 'Failed', val: summary.failedOrders, cls: 'text-rose-300' },
            {
              label: isAr ? 'الإيرادات (EGP)' : 'Revenue (EGP)',
              val: `${Number(summary.totalRevenueEgp || 0).toLocaleString('en-US')}`,
              cls: 'text-cyan-300',
            },
          ].map((k) => (
            <div
              key={k.label}
              className="rounded-xl border border-sky-400/15 bg-[#08172B] px-4 py-3 space-y-1"
            >
              <span className="text-[11px] text-slate-400 block">{k.label}</span>
              <span className={`text-xl font-extrabold font-mono tabular-nums ${k.cls}`}>{k.val}</span>
            </div>
          ))}
        </div>

        {error && (
          <div className="flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Studio Local & Manual Payments Table */}
        <section className="rounded-2xl border border-sky-400/20 bg-[#08172B] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-sky-400/15 flex items-center justify-between">
            <h2 className="text-sm font-bold text-white">
              {isAr ? 'طلبات الاستوديو والتحويلات اليدوية' : 'Studio Orders & Manual Transfers'}
            </h2>
            <span className="font-mono text-xs text-cyan-300">{studioPayments.length}</span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-start">
              <thead>
                <tr className="border-b border-sky-400/15 bg-[#061326] text-slate-400">
                  <th className="py-2.5 px-4 text-start">{isAr ? 'رقم الطلب' : 'Order ID'}</th>
                  <th className="py-2.5 px-4 text-start">{isAr ? 'المبلغ' : 'Amount'}</th>
                  <th className="py-2.5 px-4 text-start">{isAr ? 'الطريقة / الإيصال' : 'Method / Receipt'}</th>
                  <th className="py-2.5 px-4 text-start">{isAr ? 'الحالة' : 'Status'}</th>
                  <th className="py-2.5 px-4 text-start">{isAr ? 'إجراء المراجعة' : 'Review Action'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-sky-400/10">
                {studioPayments.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-400">
                      {loading ? (isAr ? 'جارٍ التحميل...' : 'Loading...') : isAr ? 'لا توجد طلبات.' : 'No orders.'}
                    </td>
                  </tr>
                ) : (
                  studioPayments.map((p) => {
                    const receiptUrl = extractReceiptUrl(p.payment_method);
                    const isPendingReview = p.status === 'pending_review';
                    return (
                      <tr key={p.id}>
                        <td className="py-3 px-4 font-mono text-slate-200">{p.transaction_id}</td>
                        <td className="py-3 px-4 font-mono text-cyan-300 tabular-nums">
                          {Number(p.amount || 0).toLocaleString('en-US')} {p.currency || 'EGP'}
                        </td>
                        <td className="py-3 px-4 text-slate-300 space-y-1">
                          <div className="max-w-xs truncate">{p.payment_method}</div>
                          {receiptUrl && (
                            <a
                              href={`/api/asset-proxy?url=${encodeURIComponent(receiptUrl)}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-cyan-300 hover:underline"
                            >
                              <ExternalLink className="w-3 h-3" />
                              <span>{isAr ? 'معاينة الإيصال' : 'View Receipt'}</span>
                            </a>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                              p.status === 'paid' || p.status === 'successful'
                                ? 'bg-emerald-500/15 text-emerald-300'
                                : isPendingReview
                                  ? 'bg-amber-500/15 text-amber-300'
                                  : 'bg-rose-500/15 text-rose-300'
                            }`}
                          >
                            {p.status}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          {isPendingReview ? (
                            <div className="flex flex-wrap items-center gap-2">
                              <input
                                type="text"
                                value={noteById[p.transaction_id] || ''}
                                onChange={(e) =>
                                  setNoteById((prev) => ({
                                    ...prev,
                                    [p.transaction_id]: e.target.value,
                                  }))
                                }
                                placeholder={isAr ? 'ملاحظة / سبب الرفض...' : 'Note / rejection reason...'}
                                className="w-44 rounded-lg border border-sky-400/20 bg-[#061326] px-2.5 py-1 text-[11px] text-white"
                              />
                              <button
                                disabled={reviewingId === p.transaction_id}
                                onClick={() => void handleReview(p.transaction_id, 'approve')}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-2.5 py-1 text-[11px] font-bold text-white"
                              >
                                {reviewingId === p.transaction_id ? (
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                ) : (
                                  <CheckCircle2 className="w-3 h-3" />
                                )}
                                {isAr ? 'اعتماد' : 'Approve'}
                              </button>
                              <button
                                disabled={reviewingId === p.transaction_id}
                                onClick={() => void handleReview(p.transaction_id, 'reject')}
                                className="inline-flex items-center gap-1 rounded-lg bg-rose-600 hover:bg-rose-500 px-2.5 py-1 text-[11px] font-bold text-white"
                              >
                                <XCircle className="w-3 h-3" />
                                {isAr ? 'رفض' : 'Reject'}
                              </button>
                            </div>
                          ) : (
                            <span className="text-[11px] text-slate-500 font-mono">
                              {new Date(p.created_at).toLocaleDateString('en-US')}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Central Muejam Pay Sessions (Read-Only Gateway Monitoring) */}
        <section className="rounded-2xl border border-sky-400/15 bg-[#08172B] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-sky-400/15 flex items-center justify-between">
            <h2 className="text-sm font-bold text-white">
              {isAr ? 'جلسات بوابة Muejam Pay المركزية (للقراءة فقط)' : 'Central Muejam Pay Sessions (Read-Only)'}
            </h2>
            <span className="font-mono text-xs text-cyan-300">{centralSessions.length}</span>
          </div>
          <div className="p-4 text-xs text-slate-400">
            {centralSessions.length === 0
              ? isAr
                ? 'لا توجد جلسات مركزية مسجّلة.'
                : 'No central sessions returned.'
              : `${centralSessions.length} ${isAr ? 'جلسة متاحة من البوابة.' : 'gateway sessions loaded.'}`}
          </div>
        </section>
      </div>
    </div>
  );
}
