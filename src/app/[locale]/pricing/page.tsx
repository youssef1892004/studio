'use client';

import Link from 'next/link';
import { useState, useEffect } from 'react';
import { ArrowLeft, CheckCircle2, XCircle, Zap, Star, Sparkles, MessageSquare } from 'lucide-react';
import { executeGraphQL } from '@/lib/graphql';
import CenteredLoader from '@/components/CenteredLoader';
import { useLanguage } from '@/contexts/LanguageContext';

const GET_PLANS = `
query GetPlans {
  Voice_Studio_Plans(order_by: {price: asc}) {
    id
    name
    price
      max_chars
      max_vioce_clones
      support_level
    }
  }
  `;
  
  interface Plan {
    id: string;
    name: string;
    price: string;
    max_chars: number;
    max_vioce_clones: number;
    support_level: string;
}

const freePlan: Plan = {
  id: 'free',
  name: 'المتدرب',
  price: '0',
  max_chars: 15000,
  max_vioce_clones: 0,
  support_level: 'أساسي',
};

const getPlanFeatures = (plan: Plan, t: any) => [
  { text: `${plan.max_chars.toLocaleString()} ${t.pricing.chars} ${t.pricing.monthly}`, included: true },
  { text: plan.max_vioce_clones > 0 ? `${plan.max_vioce_clones} ${t.pricing.voiceClones}` : t.pricing.voiceClone, included: plan.max_vioce_clones > 0 },
  { text: `${t.pricing.support} ${plan.support_level}`, included: true },
  { text: t.pricing.mp3Export, included: true },
  { text: `${t.pricing.aiVoice}`, included: true },
  { text: t.pricing.unlimitedProjects, included: parseFloat(plan.price) > 0 },
];

const planMeta = (t: any): Record<string, { gradient: string; badge: string | null; icon: any }> => ({
  free: { gradient: 'from-slate-800 to-slate-900', badge: null, icon: Zap },
  default: { gradient: 'from-[#00A6FB]/20 to-blue-900/40', badge: `⭐ ${t.pricing.popular}`, icon: Star },
});

export default function PricingPage() {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { t , locale }=useLanguage();

  useEffect(() => {
    const fetchPlans = async () => {
      try {
        const response = await executeGraphQL<{ Voice_Studio_Plans: Plan[] }>({ query: GET_PLANS });
        if (response.errors) throw new Error(response.errors[0].message);
        const paid = response.data?.Voice_Studio_Plans.filter(p => parseFloat(p.price) > 0) || [];
        setPlans(paid);
      } catch (err: any) {
        setError(err.message);
      } finally {
        setIsLoading(false);
      }
    };
    fetchPlans();
  }, []);

  if (isLoading) return <CenteredLoader message={t.pricing.loading} />;
  if (error) return <div className="text-red-500 text-center p-8">{t.pricing.error}: {error}</div>;

  const allPlans = [freePlan, ...plans];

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
            <ArrowLeft className={`w-4 h-4  transition-transform ${locale === 'ar' ? 'rotate-180' : ''}`} />
            {t.pricing.backHome}
          </Link>

          <div className="text-center mb-16">
            <div className="inline-flex items-center gap-2 bg-[#00A6FB]/10 border border-[#00A6FB]/20 rounded-full px-4 py-1.5 text-sm text-[#00A6FB] font-medium mb-6">
              <Sparkles className="w-4 h-4" />
              {t.pricing.badge}
            </div>
            <h1 className="text-5xl md:text-7xl font-black tracking-tight mb-6">
              {t.pricing.title1}
              <span className="block text-transparent bg-clip-text bg-gradient-to-l from-[#00A6FB] to-blue-300">
                {t.pricing.title2}
              </span>
            </h1>
            <p className="text-xl text-slate-400 max-w-2xl mx-auto leading-relaxed">
              {t.pricing.subtitle}
            </p>
          </div>

          {/* Pricing Cards */}
          <div className={`grid gap-6 justify-center ${allPlans.length === 1 ? 'grid-cols-1 max-w-sm mx-auto' : allPlans.length === 2 ? 'md:grid-cols-2 max-w-2xl mx-auto' : 'md:grid-cols-2 lg:grid-cols-3'}`}>
            {allPlans.map((plan, idx) => {
              const isFree = parseFloat(plan.price) === 0;
              const isPopular = idx === 1;
              const meta = isPopular ? planMeta(t).default : planMeta(t).free;
              const IconComp = meta.icon;
              const features = getPlanFeatures(plan,t);

              return (
                <div
                  key={plan.id}
                  className={`relative flex flex-col rounded-3xl border p-8 transition-all duration-300 hover:scale-[1.02] ${
                    isPopular
                      ? 'border-[#00A6FB]/50 bg-gradient-to-b from-[#00A6FB]/10 to-slate-900 shadow-2xl shadow-[#00A6FB]/10'
                      : 'border-slate-800 bg-gradient-to-b from-slate-900 to-slate-950'
                  }`}
                >
                  {/* Popular Badge */}
                  {isPopular && (
                    <div className="absolute -top-4 left-1/2 -translate-x-1/2">
                      <span className="bg-gradient-to-r from-[#00A6FB] to-blue-400 text-white text-xs font-bold px-4 py-1.5 rounded-full shadow-lg">
                        ⭐ {t.pricing.popular}
                      </span>
                    </div>
                  )}

                  {/* Plan Header */}
                  <div className="mb-8">
                    <div className={`w-12 h-12 rounded-2xl flex items-center justify-center mb-4 ${isPopular ? 'bg-[#00A6FB]/20 text-[#00A6FB]' : 'bg-slate-800 text-slate-400'}`}>
                      <IconComp className="w-6 h-6" />
                    </div>
                    <h2 className="text-2xl font-bold text-white mb-1">{plan.name}</h2>
                    <p className="text-slate-400 text-sm">
                      {isFree ? t.pricing.freeDesc : t.pricing.proDesc}
                    </p>
                  </div>

                  {/* Price */}
                  <div className="mb-8">
                    {isFree ? (
                      <div>
                        <span className="text-5xl font-black text-white">{t.pricing.free}</span>
                        <p className="text-slate-500 text-sm mt-1">{t.pricing.always}</p>
                      </div>
                    ) : (
                      <div>
                        <div className="flex items-end gap-1">
                          <span className="text-slate-400 text-lg font-medium">{locale === 'en' ? 'LE' : 'ل.س'}</span>
                          <span className="text-5xl font-black text-white">{(parseFloat(plan.price) / 100).toFixed(0)}</span>
                        </div>
                        <p className="text-slate-500 text-sm mt-1">{t.pricing.monthly}</p>
                      </div>
                    )}
                  </div>

                  {/* Features */}
                  <ul className="space-y-3 mb-10 flex-1">
                    {features.map((f, i) => (
                      <li key={i} className="flex items-center gap-3">
                        {f.included
                          ? <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                          : <XCircle className="w-5 h-5 text-slate-700 shrink-0" />
                        }
                        <span className={`text-sm ${f.included ? 'text-slate-200' : 'text-slate-600 line-through'}`}>
                          {f.text}
                        </span>
                      </li>
                    ))}
                  </ul>

                  {/* CTA */}
                  <div className="flex flex-col items-center gap-2">
                    <button
                      disabled
                      className="w-full py-4 rounded-2xl text-center font-bold text-base cursor-not-allowed opacity-50 bg-slate-700 text-slate-400 flex items-center justify-center gap-2"
                    >
                      <span>🔒</span>
                      {isFree ? t.pricing.startFree : t.pricing.subscribe}
                    </button>
                    <span className="text-xs text-amber-400/80 font-medium">⚠️ {t.pricing.underDevelopment}</span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Bottom Trust Strip */}
          <div className="mt-20 border-t border-slate-800 pt-10 flex flex-col md:flex-row items-center justify-between gap-6 text-sm text-slate-500">
            <p>{t.pricing.trust}</p>
            <Link href={`/${locale}/contact`} className="flex items-center gap-2 hover:text-[#00A6FB] transition-colors">
              <MessageSquare className="w-4 h-4" />
              {t.pricing.contact}
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}