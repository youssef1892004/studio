"use client";

import React from 'react';
import { Check, Sparkles, Zap, Shield, Crown } from 'lucide-react';
import Button from '@/components/ui/Button';

interface PlanComparisonProps {
  currentPlanName?: string;
}

export default function PlanComparison({ currentPlanName = 'free' }: PlanComparisonProps) {
  const plans = [
    {
      id: 'free',
      name: 'FREE',
      displayName: 'الباقة المجانية',
      price: '0 EGP',
      credits: '100 رصيد / شهرياً',
      features: ['توليد صوت ذكي (ElevenLabs)', 'تفريغ وتلخيص الفيديوهات', 'تقييم واستشارات AI', 'مشاريع محدودة'],
      badge: null,
      cta: 'الباقة الحالية',
    },
    {
      id: 'starter',
      name: 'STARTER',
      displayName: 'الباقة الأساسية',
      price: '150 EGP / شهرياً',
      credits: '1,000 رصيد / شهرياً',
      features: ['كل مميزات الباقة المجانية', '1,000 رصيد شهرياً', 'دعم سرعة الاستجابة', 'تصدير بجودة عالية'],
      badge: 'الأكثر شعبية',
      cta: 'قريباً (Coming Soon)',
    },
    {
      id: 'creator',
      name: 'CREATOR',
      displayName: 'صانع المحتوى',
      price: '$5 / شهرياً',
      credits: '2,500 رصيد / شهرياً',
      features: ['2,500 رصيد شهرياً', 'أولوية معالجة الصوت والذكاء الاصطناعي', 'تصدير بدون علامة مائية', 'دعم فني مخصص'],
      badge: null,
      cta: 'قريباً (Coming Soon)',
    },
    {
      id: 'pro',
      name: 'PRO',
      displayName: 'الاحترافية (PRO)',
      price: '$10 / شهرياً',
      credits: '6,000 رصيد / شهرياً',
      features: ['6,000 رصيد شهرياً', 'أعلى سرعة معالجة وأولوية GPU', 'دعم كامل للمؤسسات والفرق', 'تكامل مخصص'],
      badge: 'PRO',
      cta: 'قريباً (Coming Soon)',
    },
    {
      id: 'business',
      name: 'BUSINESS',
      displayName: 'باقة الشركات',
      price: 'حسب الطلب',
      credits: 'رصيد مخصص (Custom)',
      features: ['رصيد شهري مخصص حسب الاحتياج', 'خوادم خاصة وحماية بيانات', 'مدير حساب مخصص', 'اتفاقية مستوى الخدمة SLA'],
      badge: 'ENTERPRISE',
      cta: 'تواصل مع المبيعات',
    },
  ];

  return (
    <div className="space-y-5">
      <div className="text-right">
        <h3 className="text-base font-bold text-white flex items-center gap-2">
          <Sparkles className="w-5 h-5 text-[#8B5CF6]" />
          خطط الباقات والترقية (Subscription Plans)
        </h3>
        <p className="text-xs text-gray-400 mt-1">اختر الباقة المناسبة لاحتياجاتك للحصول على المزيد من الرصيد.</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {plans.map((p) => {
          const isCurrent = currentPlanName.toLowerCase() === p.id;

          return (
            <div
              key={p.id}
              className={`bg-[#1A1A1A] border rounded-xl p-5 flex flex-col justify-between relative transition-all ${
                isCurrent
                  ? 'border-[#8B5CF6] ring-1 ring-[#8B5CF6]/50 bg-[#1E1A29]'
                  : 'border-[#2A2A2A] hover:border-[#3A3A3A]'
              }`}
            >
              {p.badge && (
                <span className="absolute -top-2.5 right-4 bg-[#8B5CF6] text-white text-[10px] font-bold px-2.5 py-0.5 rounded-full shadow-sm">
                  {p.badge}
                </span>
              )}

              <div className="space-y-4">
                <div className="flex justify-between items-start">
                  <div>
                    <h4 className="text-sm font-bold text-white">{p.displayName}</h4>
                    <span className="text-[10px] text-gray-400 font-mono">{p.name}</span>
                  </div>
                  {isCurrent && (
                    <span className="text-[10px] bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 px-2 py-0.5 rounded-full font-medium">
                      باقتك الحالية
                    </span>
                  )}
                </div>

                <div>
                  <div className="text-xl font-extrabold text-white">{p.price}</div>
                  <div className="text-xs font-semibold text-[#8B5CF6] mt-0.5">{p.credits}</div>
                </div>

                <div className="space-y-2 border-t border-[#2A2A2A] pt-3 text-xs">
                  {p.features.map((f, idx) => (
                    <div key={idx} className="flex items-center text-gray-300 text-[11px]">
                      <Check className="w-3.5 h-3.5 text-emerald-400 ml-2 shrink-0" />
                      <span>{f}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="pt-5 border-t border-[#2A2A2A] mt-4">
                <Button
                  disabled={isCurrent || p.cta.includes('Coming Soon')}
                  className={`w-full text-xs py-2 rounded-lg font-medium transition-colors ${
                    isCurrent
                      ? 'bg-[#2A2A2A] text-gray-400 border border-[#3A3A3A]'
                      : p.id === 'business'
                      ? 'bg-white text-black hover:bg-gray-200'
                      : 'bg-[#8B5CF6] hover:bg-[#7C3AED] text-white'
                  }`}
                >
                  {isCurrent ? 'باقتك الحالية' : p.cta}
                </Button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
