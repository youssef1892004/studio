"use client";

import React, { useState } from 'react';
import Link from 'next/link';
import { Zap, AlertTriangle, Calendar, ArrowUpRight, History, Layers, RefreshCw, Loader2, Sparkles, CheckCircle2 } from 'lucide-react';
import { useCredits } from '@/hooks/useCredits';
import CreditUsageHistory from './CreditUsageHistory';
import PlanComparison from './PlanComparison';
import { FEATURE_PRICING_TABLE } from '@/server/credits/credits.pricing';
import Button from '@/components/ui/Button';
import SupportAndRefundNotice from '@/components/payments/SupportAndRefundNotice';
import { useLanguage } from '@/contexts/LanguageContext';

export default function CreditsDashboard() {
  const {
    credits,
    remainingCredits,
    monthlyCredits,
    usedCredits,
    reservedCredits,
    percentageUsed,
    plan,
    period,
    warning,
    unlimited,
    loading,
    error,
    refreshCredits,
  } = useCredits();

  const [activeTab, setActiveTab] = useState<'overview' | 'history' | 'plans'>('overview');
  const { locale } = useLanguage();

  const getStatusColor = (percentage: number) => {
    if (percentage >= 100) return 'bg-red-500 text-red-400 border-red-500/30';
    if (percentage >= 95) return 'bg-orange-500 text-orange-400 border-orange-500/30';
    if (percentage >= 80) return 'bg-amber-500 text-amber-400 border-amber-500/30';
    return 'bg-[#00A6FB] text-sky-400 border-[#00A6FB]/30';
  };

  const getProgressBarColor = (percentage: number) => {
    if (percentage >= 100) return 'bg-red-500';
    if (percentage >= 95) return 'bg-orange-500';
    if (percentage >= 80) return 'bg-amber-500';
    return 'bg-gradient-to-r from-[#00A6FB] to-sky-400';
  };

  const getStatusMessage = (percentage: number) => {
    if (percentage >= 100) return 'لقد استهلكت جميع رصيدك الشهري المتاح.';
    if (percentage >= 95) return `متبقي فقط ${100 - percentage}% من رصيدك الشهري!`;
    if (percentage >= 80) return `لقد استهلكت ${percentage}% من رصيدك الشهري.`;
    return 'رصيدك في حالة ممتازة ومتاح للاستخدام.';
  };

  const formattedResetDate = period?.resetAt
    ? new Date(period.resetAt).toLocaleDateString('ar-EG', { month: 'long', day: 'numeric' })
    : 'بداية الشهر القادم';

  return (
    <div className="bg-[#121212] text-white min-h-full p-6 space-y-6 max-w-6xl mx-auto rounded-2xl border border-[#262626] shadow-xl">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-[#262626] pb-5">
        <div>
          <h2 className="text-xl font-bold flex items-center gap-2">
            <Zap className="w-6 h-6 text-[#00A6FB]" />
            لوحة إدارة الرصيد والاستهلاك (Credits & Usage)
          </h2>
          <p className="text-xs text-gray-400 mt-1">تابع رصيدك المتاح، استهلاك الأدوات الذكية، وخطط الترقية.</p>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={refreshCredits}
            disabled={loading}
            className="flex items-center gap-2 px-3 py-1.5 bg-[#222] hover:bg-[#2A2A2A] text-xs text-gray-300 rounded-lg border border-[#333] transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            تحديث الرصيد
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="px-4 pt-4 pb-3 border-b border-studio-ui-border/30">
        <div className="flex gap-1 p-1 rounded-lg">
          {([
            { id: 'overview', icon: Zap, label: 'ملخص الرصيد (Overview)' },
            { id: 'history', icon: History, label: 'سجل الاستهلاك (History)' },
            { id: 'plans', icon: Layers, label: 'الباقت والترقية (Plans)' },
          ] as const).map(({ id, icon: Icon, label }) => (
            <button
              key={id}
              onClick={() => setActiveTab(id)}
              className={[
                "flex-1 py-1.5 text-xs font-semibold rounded-lg transition-all flex items-center justify-center gap-1.5",
                activeTab === id
                  ? "bg-studio-bg text-white"
                  : "bg-transparent border border-transparent text-white/40 hover:text-white/70",
              ].join(" ")}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Content */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          {/* Main Card */}
          <div className="bg-[#1A1A1A] border border-[#2D2D2D] rounded-2xl p-6 space-y-6 relative overflow-hidden">
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
              <div>
                <span className="text-[10px] bg-[#00A6FB]/10 text-[#00A6FB] border border-[#00A6FB]/30 px-3 py-1 rounded-full font-bold uppercase tracking-wider">
                  الباقة الحالية: {plan.displayName}
                </span>
                <h3 className="text-3xl font-extrabold text-white mt-3 flex items-baseline gap-2">
                  <span>{unlimited ? '∞' : remainingCredits}</span>
                  <span className="text-sm font-normal text-gray-400">رصيد متبقي</span>
                </h3>
              </div>

              <div className="text-right space-y-1">
                <div className="text-xs text-gray-400 flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-gray-500" />
                  يتجدد الرصيد المجاني في: <strong className="text-white">{formattedResetDate}</strong>
                </div>
                <div className="text-xs text-gray-500">
                  تم استهلاك {usedCredits} من إجمالي {monthlyCredits} رصيد شهرياً
                </div>
              </div>
            </div>

            {/* Progress Bar */}
            <div className="space-y-2">
              <div className="flex justify-between text-xs font-semibold">
                <span className="text-gray-400">{getStatusMessage(percentageUsed)}</span>
                <span className="text-white">{percentageUsed}% مستهلك</span>
              </div>
              <div className="w-full bg-[#262626] rounded-full h-3 overflow-hidden p-0.5 border border-[#333]">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${getProgressBarColor(percentageUsed)}`}
                  style={{ width: `${Math.min(100, Math.max(2, percentageUsed))}%` }}
                />
              </div>
            </div>

            {/* Warning Banner if >= 80% */}
            {percentageUsed >= 80 && (
              <div className="bg-amber-500/10 border border-amber-500/20 rounded-xl p-4 flex items-center justify-between gap-4 text-amber-300 text-xs">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />
                  <span>
                    {percentageUsed >= 100
                      ? 'لقد نَفَد رصيدك لهذا الشهر. قم بالترقية لمتابعة توليد الصوت والذكاء الاصطناعي.'
                      : 'أنت تقترب من الحد الأقصى لرصيدك الشهري. ترقية باقتك توفر لك رصيداً فورياً.'}
                  </span>
                </div>
                <Button
                  onClick={() => setActiveTab('plans')}
                  className="bg-amber-500 hover:bg-amber-600 text-black font-bold text-xs py-1.5 px-3 rounded-lg shrink-0"
                >
                  ترقية الآن
                </Button>
              </div>
            )}
          </div>

          {/* Pricing Info Section */}
          <div className="bg-[#1A1A1A] border border-[#2D2D2D] rounded-2xl p-6 space-y-4">
            <div>
              <h4 className="text-sm font-bold text-white flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#00A6FB]" />
                تكلفة الميزات بالرصيد (What uses your Credits?)
              </h4>
              <p className="text-xs text-gray-400 mt-1">جميع الأدوات في المبيعات وتوليد الصوت والذكاء الاصطناعي تستملك من نفس الرصيد الموحد.</p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {FEATURE_PRICING_TABLE.map((f) => (
                <div
                  key={f.operation}
                  className="bg-[#222222] border border-[#2E2E2E] rounded-xl p-3.5 flex justify-between items-center hover:border-[#3E3E3E] transition-colors"
                >
                  <div>
                    <div className="text-xs font-semibold text-gray-200">{f.displayName}</div>
                    {f.operation === 'voice_generation' && (
                      <div className="text-[10px] text-gray-500 mt-0.5">مثال: 100 حرف ≈ 10 رصيد</div>
                    )}
                  </div>
                  <span className="text-xs font-bold text-[#00A6FB] bg-[#00A6FB]/10 px-2.5 py-1 rounded-lg border border-[#00A6FB]/20">
                    {f.creditsDisplay}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Credit Top-up Packs (studio_credits) */}
          <div className="bg-[#1A1A1A] border border-[#2D2D2D] rounded-2xl p-6 space-y-4">
            <div>
              <h4 className="text-sm font-bold text-white flex items-center gap-2">
                <Zap className="w-4 h-4 text-emerald-400" />
                شحن رصيد إضافي فوري (Credit Top-Up)
              </h4>
              <p className="text-xs text-gray-400 mt-1">
                اشترِ رصيداً إضافياً عبر Muejam Pay ليُضاف مباشرة إلى محفظتك الحالية.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {[
                { credits: 500, price: 75 },
                { credits: 1500, price: 199 },
                { credits: 5000, price: 499 },
              ].map((pack) => (
                <Link
                  key={pack.credits}
                  href={`/${locale}/checkout?product=studio_credits&credits=${pack.credits}`}
                  className="bg-[#222222] hover:bg-[#2A2A2A] border border-[#333] hover:border-emerald-500/50 rounded-xl p-4 flex items-center justify-between transition-colors"
                >
                  <div>
                    <div className="text-sm font-bold text-white">{pack.credits.toLocaleString()} رصيد</div>
                    <div className="text-xs text-emerald-400 font-semibold mt-0.5">{pack.price} جنيه</div>
                  </div>
                  <ArrowUpRight className="w-4 h-4 text-gray-400" />
                </Link>
              ))}
            </div>
          </div>

          <SupportAndRefundNotice locale={locale} dark />
        </div>
      )}

      {activeTab === 'history' && <CreditUsageHistory />}

      {activeTab === 'plans' && <PlanComparison currentPlanName={plan.name} />}
    </div>
  );
}
