'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ArrowLeft, CheckCircle2 } from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';
import { useAuth } from '@/contexts/AuthContext';
import { PLANS } from '@/constants/plans';

export default function PricingClient() {
  const { t, locale } = useLanguage();
  const { user } = useAuth();
  const [isYearly, setIsYearly] = useState(false);

  // Helper to resolve dot-notation paths from t (e.g. "pricing.features.basicEditor")
  const getTranslation = (path: string) => {
    return path.split('.').reduce((obj: any, key: string) => (obj && obj[key] !== undefined ? obj[key] : path), t);
  };

  return (
    <div className="min-h-screen bg-[#020617] text-white">
      {/* Hero */}
      <div className="relative pt-24 pb-16 overflow-hidden">
        {/* Glows */}
        <div className="absolute inset-0 overflow-hidden pointer-events-none">
          <div className="absolute top-0 right-1/4 w-[600px] h-[600px] bg-[#00A6FB]/8 blur-[120px] rounded-full" />
          <div className="absolute bottom-0 left-1/4 w-[500px] h-[500px] bg-blue-800/10 blur-[100px] rounded-full" />
        </div>

        <div className="max-w-6xl mx-auto px-6 relative z-10">
          <Link href="/" className="inline-flex items-center gap-2 text-slate-400 hover:text-white transition-colors mb-12 group">
            <ArrowLeft className={`w-4 h-4 transition-transform ${locale === 'ar' ? 'rotate-180' : ''}`} />
            {locale === 'ar' ? 'العودة للرئيسية' : 'Back to Home'}
          </Link>

          <div className="text-center mb-16">
            <h1 className="text-5xl md:text-7xl font-black tracking-tight mb-6">
              {t.pricing?.title}
            </h1>
            <p className="text-xl text-slate-400 max-w-2xl mx-auto leading-relaxed">
              {t.pricing?.subtitle}
            </p>
          </div>

          {/* Toggle */}
          <div className="flex justify-center mb-16">
            <div className="flex items-center gap-4 bg-slate-900 p-2 rounded-full border border-slate-800">
              <button 
                onClick={() => setIsYearly(false)}
                className={`px-6 py-2 rounded-full font-medium transition-all ${!isYearly ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'}`}
              >
                {t.pricing?.monthly}
              </button>
              <button 
                onClick={() => setIsYearly(true)}
                className={`px-6 py-2 rounded-full font-medium transition-all flex items-center gap-2 ${isYearly ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'}`}
              >
                {t.pricing?.yearly}
                <span className="bg-yellow-500/20 text-yellow-500 text-xs px-2 py-0.5 rounded-full font-bold">
                  {t.pricing?.savePercent}
                </span>
              </button>
            </div>
          </div>

          {/* Pricing Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 justify-center">
            {PLANS.map((plan) => {
              const isPopular = plan.highlighted;
              
              const isEgp = locale === 'ar';
              const currency = isEgp ? t.pricing?.currencyEGP : t.pricing?.currencyUSD;
              const priceObj = isYearly ? plan.priceYearly : plan.priceMonthly;
              const priceValue = isEgp ? priceObj.egp : priceObj.usd;

              const suffix = isYearly ? t.pricing?.perYear : t.pricing?.perMonth;

              return (
                <div
                  key={plan.id}
                  className={`relative flex flex-col rounded-2xl border p-8 transition-all duration-300 hover:scale-[1.02] bg-[#0f172a] ${
                    isPopular
                      ? 'border-yellow-500 shadow-2xl shadow-yellow-500/10'
                      : 'border-slate-700'
                  }`}
                >
                  {/* Popular Badge */}
                  {isPopular && (
                    <div className="absolute -top-4 left-1/2 -translate-x-1/2">
                      <span className="bg-yellow-500 text-gray-900 text-xs font-bold px-4 py-1.5 rounded-full shadow-lg">
                        ⭐ {t.pricing?.mostPopular}
                      </span>
                    </div>
                  )}

                  {/* Plan Header */}
                  <div className="mb-6">
                    <h2 className="text-2xl font-bold text-white mb-2">{getTranslation(plan.nameKey)}</h2>
                  </div>

                  {/* Price */}
                  <div className="mb-8">
                    <div className="flex items-end gap-1">
                      <span className="text-4xl font-black text-white">{priceValue}</span>
                      <span className="text-slate-400 text-lg font-medium">{currency}</span>
                    </div>
                    <p className="text-slate-500 text-sm mt-1">{suffix}</p>
                  </div>

                  {/* CTA */}
                  <div className="mb-8">
                    <Link
                      href={user ? `/${locale}/checkout?plan_id=${plan.id}&cycle=${isYearly ? 'yearly' : 'monthly'}` : `/${locale}/register`}
                      className={`w-full py-3 rounded-xl text-center font-bold text-base flex items-center justify-center transition-colors ${
                        isPopular ? 'bg-yellow-500 text-gray-900 hover:bg-yellow-400' : 'bg-slate-800 text-white hover:bg-slate-700'
                      }`}
                    >
                      {getTranslation(plan.ctaKey)}
                    </Link>
                  </div>

                  {/* Features */}
                  <ul className="space-y-4 flex-1">
                    {plan.features.map((featureKey, i) => (
                      <li key={i} className="flex items-start gap-3">
                        <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                        <span className="text-sm text-slate-300">
                          {getTranslation(featureKey)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>

        </div>
      </div>
    </div>
  );
}