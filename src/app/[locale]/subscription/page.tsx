'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';
import CreditsDashboard from '@/components/studio/CreditsDashboard';
import CreditUsageHistory from '@/components/studio/CreditUsageHistory';
import PlanComparison from '@/components/studio/PlanComparison';

export default function SubscriptionPage() {
  const { locale } = useLanguage();
  const isAr = locale === 'ar';

  return (
    <div className="min-h-screen bg-[#020617] text-white py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-6xl mx-auto space-y-10">
        <div className="flex items-center justify-between">
          <Link
            href={`/${locale}/projects`}
            className="inline-flex items-center gap-2 text-slate-400 hover:text-white transition-colors group"
          >
            <ArrowLeft className={`w-4 h-4 transition-transform ${isAr ? 'rotate-180' : ''}`} />
            {isAr ? 'العودة للمشاريع' : 'Back to Projects'}
          </Link>
          <h1 className="text-3xl font-extrabold tracking-tight">
            {isAr ? 'إدارة الاشتراك والرصيد الموحد' : 'Subscription & Credits Management'}
          </h1>
        </div>

        {/* 1. Main Credits Dashboard */}
        <CreditsDashboard />

        {/* 2. Usage Ledger Feed */}
        <CreditUsageHistory />

        {/* 3. Available Plans Comparison */}
        <PlanComparison />
      </div>
    </div>
  );
}
