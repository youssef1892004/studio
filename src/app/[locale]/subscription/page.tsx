'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';
import CreditsDashboard from '@/components/studio/CreditsDashboard';
import CreditUsageHistory from '@/components/studio/CreditUsageHistory';
import PlanComparison from '@/components/studio/PlanComparison';
import SharedMuejamWalletCard from '@/components/studio/SharedMuejamWalletCard';
import SupportAndRefundNotice from '@/components/payments/SupportAndRefundNotice';

export default function SubscriptionPage() {
  const { locale } = useLanguage();
  const isAr = locale === 'ar';

  return (
    <div dir={isAr ? 'rtl' : 'ltr'} className="min-h-screen bg-[#040C1A] text-white py-10 px-4 sm:px-6 lg:px-8">
      <div className="max-w-6xl mx-auto space-y-8">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-sky-400/15 pb-5">
          <Link
            href={`/${locale}/projects`}
            className="inline-flex items-center gap-2 text-sm text-sky-300 hover:text-cyan-200 transition-colors"
          >
            <ArrowLeft className={`w-4 h-4 ${isAr ? 'rotate-180' : ''}`} />
            <span>{isAr ? 'العودة للمشاريع' : 'Back to Projects'}</span>
          </Link>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
            {isAr ? 'إدارة الاشتراك والمحفظة الموحدة' : 'Subscription & Unified Wallet'}
          </h1>
        </div>

        {/* 1. Studio AI Credits Balance */}
        <CreditsDashboard />

        {/* 2. Shared Muejam Library EGP Wallet, Referrals & Studio Payment History */}
        <SharedMuejamWalletCard />

        {/* 3. Studio Credit Usage Ledger */}
        <CreditUsageHistory />

        {/* 4. Available Plans */}
        <PlanComparison />

        {/* 5. Refund Policy & Technical Support (01555222467) */}
        <SupportAndRefundNotice locale={locale} dark />
      </div>
    </div>
  );
}
