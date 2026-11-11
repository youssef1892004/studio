'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ArrowLeft, CheckCircle2, Zap, HelpCircle, ChevronDown, ShieldCheck, Sparkles, Star } from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';
import { useAuth } from '@/contexts/AuthContext';
import { PLANS } from '@/constants/plans';

export default function PricingClient() {
  const { t, locale } = useLanguage();
  const { user } = useAuth();
  const [isYearly, setIsYearly] = useState(false);
  const [openFaq, setOpenFaq] = useState<number | null>(null);

  const isAr = locale === 'ar';

  const getTranslation = (path: string) => {
    return path.split('.').reduce((obj: any, key: string) => (obj && obj[key] !== undefined ? obj[key] : path), t);
  };

  const faqs = [
    {
      q: isAr ? 'ما هو الرصيد الموحد (Credits)؟' : 'What are Credits?',
      a: isAr ? 'الرصيد الموحد هو العملة الأساسية البسيطة التي تستخدمها لتوليد الأصوات، تفريغ الفيديوهات، واستخدام جميع ميزات الذكاء الاصطناعي في المنصة دون الحاجة لحساب دقائق أو حروف معقدة.' : 'Credits are the single unified consumption metric used for AI features, transcription, and voice generation across Muejam Studio.'
    },
    {
      q: isAr ? 'هل يتجدد الرصيد شهرياً؟' : 'Do Credits reset monthly?',
      a: isAr ? 'نعم، يتجدد رصيدك الشهري تلقائياً في بداية كل دورة فلترة أو شهر جديد حسب باقتك المفعّلة.' : 'Yes, your monthly credit allocation automatically resets at the beginning of each monthly billing period.'
    },
    {
      q: isAr ? 'هل يمكنني استخدام الرصيد عبر ميزات مختلفة؟' : 'Can I use Credits across different features?',
      a: isAr ? 'بالتأكيد! الرصيد مشترك بالكامل بين الذكاء الاصطناعي والتفريغ الصوتي وتوليد الأصوات. يمكنك توزيعه بالطريقة التي تناسب مشروعك.' : 'Absolutely! Credits are 100% shared across all tools including AI Audits, Chat, Transcription, and ElevenLabs Voice Generation.'
    },
    {
      q: isAr ? 'ماذا يحدث إذا نَفَد رصيدي قبل نهاية الشهر؟' : 'What happens when I run out of Credits?',
      a: isAr ? 'عند نفاد رصيدك، يمكنك ترقية باقتك فوراً للحصول على رصيد إضافي وتفعيل المميزات المتقدمة دون الحاجة لانتظار شهر جديد.' : 'If you exhaust your credits, you can instantly upgrade your plan to unlock a higher monthly credit balance.'
    },
    {
      q: isAr ? 'هل يمكنني الترقية أو التغيير لاحقاً؟' : 'Can I upgrade my plan later?',
      a: isAr ? 'نعم، يمكنك الترقية في أي وقت من صفحة اشتراكاتك بسهولة وسيتم تفعيل الرصيد الجديد فوراً.' : 'Yes, you can upgrade your plan at any time from your Subscription dashboard and your new credit balance will be credited.'
    },
    {
      q: isAr ? 'هل هناك أي تكاليف خفية؟' : 'Are there any hidden fees?',
      a: isAr ? 'لا توجد أي تكاليف خفية مطلقاً. الأسعار الظاهرة هي كل ما تدفعه، وتغطى جميع تكاليف المحركات والذكاء الاصطناعي بالكامل.' : 'No hidden fees whatsoever. The price displayed is all you pay, covering all underlying infrastructure and processing.'
    }
  ];

  return (
    <div className="min-h-screen bg-[#020617] text-white selection:bg-blue-500 selection:text-white">
      {/* Hero */}
      <div className="relative pt-20 pb-16 overflow-hidden">
        {/* Ambient Glows */}
        <div className="absolute inset-0 overflow-hidden pointer-events-none">
          <div className="absolute top-0 right-1/4 w-[600px] h-[600px] bg-blue-600/10 blur-[140px] rounded-full" />
          <div className="absolute top-1/3 left-1/4 w-[500px] h-[500px] bg-purple-600/10 blur-[140px] rounded-full" />
        </div>

        <div className="max-w-7xl mx-auto px-6 relative z-10">
          <Link href={`/${locale}/projects`} className="inline-flex items-center gap-2 text-slate-400 hover:text-white transition-colors mb-12 group text-sm font-medium">
            <ArrowLeft className={`w-4 h-4 transition-transform group-hover:-translate-x-1 ${isAr ? 'rotate-180 group-hover:translate-x-1' : ''}`} />
            {isAr ? 'العودة للمشاريع' : 'Back to Projects'}
          </Link>

          <div className="text-center mb-16 max-w-3xl mx-auto">
            <div className="inline-flex items-center gap-2 bg-blue-500/10 border border-blue-500/20 px-4 py-1.5 rounded-full text-blue-400 text-xs font-bold mb-6 backdrop-blur-md">
              <Zap className="w-3.5 h-3.5 fill-blue-400" />
              {isAr ? 'نظام رصيد موحد لكل الميزات' : 'One Credit System for All Features'}
            </div>
            <h1 className="text-4xl md:text-6xl font-black tracking-tight mb-6 leading-tight">
              {isAr ? 'أبدع أكثر. أدر كل شيء بالرصيد الموحد' : 'Create More. Manage Less.'}
            </h1>
            <p className="text-lg text-slate-400 max-w-2xl mx-auto leading-relaxed">
              {isAr 
                ? 'نظام رصيد شهري بسيط ومرن يُغطي الذكاء الاصطناعي، التفريغ الصوتي الشامل، وتوليد الأصوات الاحترافية في مكان واحد.' 
                : 'One simple, flexible monthly credit system powering AI script editing, full transcription, and professional voice generation.'}
            </p>
          </div>

          {/* Billing Cycle Toggle */}
          <div className="flex justify-center mb-16">
            <div className="flex items-center gap-2 bg-slate-900/90 p-1.5 rounded-full border border-slate-800 backdrop-blur-md shadow-xl">
              <button 
                onClick={() => setIsYearly(false)}
                className={`px-6 py-2 rounded-full text-xs font-bold transition-all ${!isYearly ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30' : 'text-slate-400 hover:text-white'}`}
              >
                {isAr ? 'اشتراك شهري' : 'Monthly Billing'}
              </button>
              <button 
                onClick={() => setIsYearly(true)}
                className={`px-6 py-2 rounded-full text-xs font-bold transition-all flex items-center gap-2 ${isYearly ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30' : 'text-slate-400 hover:text-white'}`}
              >
                {isAr ? 'اشتراك سنوي' : 'Yearly Billing'}
                <span className="bg-yellow-500/20 text-yellow-400 text-[10px] px-2 py-0.5 rounded-full font-extrabold border border-yellow-500/30">
                  {isAr ? 'توفير 20%' : 'Save 20%'}
                </span>
              </button>
            </div>
          </div>

          {/* Pricing Cards Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-5 justify-center">
            {PLANS.map((plan) => {
              const isPopular = plan.highlighted;
              
              const isEgp = isAr;
              const currency = plan.id === 'creator' || plan.id === 'pro' 
                ? (isEgp ? 'EGP / $' : '$') 
                : (isEgp ? 'ج.م' : '$');
              
              const priceObj = isYearly ? plan.priceYearly : plan.priceMonthly;
              const priceValue = isEgp ? priceObj.egp : priceObj.usd;
              const suffix = isYearly ? (isAr ? '/ سنوياً' : '/ year') : (isAr ? '/ شهرياً' : '/ month');

              // Usage examples string
              const usageExample = plan.id === 'free'
                ? (isAr ? 'تغطي ~10 عمليات ذكاء اصطناعي أو 10 دقائق تفريغ' : '~10 AI ops or 10 min transcription')
                : plan.id === 'test'
                ? (isAr ? 'باقة تجريبية لاختبار الدفع الفعلي (5 ج.م)' : 'Test live payment verification (5 EGP)')
                : plan.id === 'starter'
                ? (isAr ? 'تغطي ~100 عملية ذكاء اصطناعي أو 10,000 حرف صوت' : '~100 AI ops or 10,000 voice chars')
                : plan.id === 'creator'
                ? (isAr ? 'تغطي ~250 عملية ذكاء اصطناعي أو 25,000 حرف صوت' : '~250 AI ops or 25,000 voice chars')
                : plan.id === 'pro'
                ? (isAr ? 'تغطي ~600 عملية ذكاء اصطناعي أو 600 دقيقة تفريغ' : '~600 AI ops or 600 min transcription')
                : (isAr ? 'حسب احتياجات فريقك ومؤسستك' : 'Tailored for organizational scale');

              return (
                <div
                  key={plan.id}
                  className={`relative flex flex-col rounded-2xl border p-6 transition-all duration-300 hover:scale-[1.02] bg-slate-900/60 backdrop-blur-md ${
                    isPopular
                      ? 'border-yellow-500/80 shadow-2xl shadow-yellow-500/10 ring-1 ring-yellow-500/50'
                      : 'border-slate-800 hover:border-slate-700'
                  }`}
                >
                  {/* Recommended Badge */}
                  {isPopular && (
                    <div className="absolute -top-3.5 left-1/2 -translate-x-1/2">
                      <span className="bg-gradient-to-r from-yellow-500 to-amber-500 text-slate-950 text-[11px] font-black px-3.5 py-1 rounded-full shadow-lg flex items-center gap-1">
                        <Star className="w-3 h-3 fill-slate-950" />
                        {isAr ? 'الأكثر شعبية' : 'Most Popular'}
                      </span>
                    </div>
                  )}

                  {/* Plan Name Header */}
                  <div className="mb-3">
                    <h3 className="text-lg font-bold text-white mb-1">
                      {plan.id === 'free' ? (isAr ? 'المجانية' : 'Free') 
                       : plan.id === 'starter' ? (isAr ? 'الأساسية' : 'Starter') 
                       : plan.id === 'creator' ? (isAr ? 'صانع المحتوى' : 'Creator') 
                       : plan.id === 'pro' ? (isAr ? 'الاحترافية' : 'Pro') 
                       : (isAr ? 'الشركات' : 'Business')}
                    </h3>
                  </div>

                  {/* MONTHLY CREDITS HIGHLIGHT CARD */}
                  <div className="bg-blue-950/40 border border-blue-800/30 rounded-xl p-3.5 mb-5 text-center">
                    <div className="flex items-center justify-center gap-1.5 text-blue-400 font-black text-2xl">
                      <Zap className="w-4 h-4 fill-blue-400" />
                      {plan.monthlyCredits.toLocaleString()}
                    </div>
                    <p className="text-[11px] text-blue-200/80 font-medium mt-0.5">
                      {isAr ? 'رصيد شهري متجدد' : 'Monthly Credits'}
                    </p>
                  </div>

                  {/* Price Display */}
                  <div className="mb-4">
                    <div className="flex items-end gap-1">
                      <span className="text-3xl font-black text-white">{plan.id === 'business' ? (isAr ? 'تواصل معنا' : 'Contact') : priceValue}</span>
                      {plan.id !== 'business' && <span className="text-slate-400 text-xs font-semibold">{currency}</span>}
                    </div>
                    {plan.id !== 'business' && <p className="text-slate-500 text-[11px] mt-0.5">{suffix}</p>}
                  </div>

                  {/* Illustrative Usage Example */}
                  <div className="mb-5 bg-slate-950/40 p-2.5 rounded-lg border border-slate-800/60 text-[11px] text-slate-400 leading-tight">
                    <span className="font-semibold text-slate-300">{isAr ? 'الاستخدام التقريبي:' : 'Est. Usage:'} </span>
                    {usageExample}
                  </div>

                  {/* CTA Button */}
                  <div className="mb-6">
                    <Link
                      href={plan.id === 'business' ? `/${locale}/contact` : user ? `/${locale}/checkout?plan_id=${plan.id}&cycle=${isYearly ? 'yearly' : 'monthly'}` : `/${locale}/register`}
                      className={`w-full py-2.5 rounded-xl text-center font-bold text-xs flex items-center justify-center transition-all ${
                        isPopular 
                          ? 'bg-yellow-500 text-slate-950 hover:bg-yellow-400 shadow-lg shadow-yellow-500/20' 
                          : 'bg-slate-800 text-white hover:bg-slate-700'
                      }`}
                    >
                      {plan.id === 'business' ? (isAr ? 'تواصل مع المبيعات' : 'Contact Sales') : (isAr ? 'اشترك الآن' : 'Get Started')}
                    </Link>
                  </div>

                  {/* Features List */}
                  <ul className="space-y-2.5 flex-1 border-t border-slate-800/80 pt-4">
                    {plan.features.map((feature, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                        <span className="text-[11px] text-slate-300 leading-snug">
                          {feature.startsWith('pricing.') ? getTranslation(feature) : feature}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>

          {/* Credit Value Section */}
          <div className="mt-20 bg-slate-900/60 border border-slate-800 rounded-3xl p-8 max-w-4xl mx-auto backdrop-blur-md">
            <div className="flex items-center gap-3 mb-6">
              <div className="p-2.5 bg-blue-500/10 rounded-2xl border border-blue-500/20 text-blue-400">
                <Zap className="w-6 h-6 fill-blue-400" />
              </div>
              <div>
                <h3 className="text-2xl font-bold text-white">
                  {isAr ? 'كيف يتم استهلاك الرصيد الموحد؟' : 'How Far Do Your Credits Go?'}
                </h3>
                <p className="text-xs text-slate-400 mt-1">
                  {isAr ? 'الرصيد يُمكّنك من استخدام كل المميزات بحرية كاملة دون قيود فئوية' : 'Credits are 100% shared across all tools in Muejam Studio'}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
              <div className="bg-slate-800/40 border border-slate-700/50 rounded-2xl p-4 flex items-center justify-between">
                <span className="text-xs text-slate-200 font-semibold">{isAr ? 'تدقيق ومراجعة الفيديوهات' : 'AI Content Audit'}</span>
                <span className="bg-blue-500/10 text-blue-300 border border-blue-500/20 text-xs font-bold px-3 py-1 rounded-full">10 {isAr ? 'رصيد' : 'Credits'}</span>
              </div>
              <div className="bg-slate-800/40 border border-slate-700/50 rounded-2xl p-4 flex items-center justify-between">
                <span className="text-xs text-slate-200 font-semibold">{isAr ? 'تحليل التفريغ الصوتي' : 'Transcript Analysis'}</span>
                <span className="bg-blue-500/10 text-blue-300 border border-blue-500/20 text-xs font-bold px-3 py-1 rounded-full">10 {isAr ? 'رصيد' : 'Credits'}</span>
              </div>
              <div className="bg-slate-800/40 border border-slate-700/50 rounded-2xl p-4 flex items-center justify-between">
                <span className="text-xs text-slate-200 font-semibold">{isAr ? 'إعادة كتابة وتطوير السكربت' : 'Script Rewrite'}</span>
                <span className="bg-blue-500/10 text-blue-300 border border-blue-500/20 text-xs font-bold px-3 py-1 rounded-full">10 {isAr ? 'رصيد' : 'Credits'}</span>
              </div>
              <div className="bg-slate-800/40 border border-slate-700/50 rounded-2xl p-4 flex items-center justify-between">
                <span className="text-xs text-slate-200 font-semibold">{isAr ? 'مساعد الذكاء الاصطناعي (Chat)' : 'AI Chat Assistant'}</span>
                <span className="bg-blue-500/10 text-blue-300 border border-blue-500/20 text-xs font-bold px-3 py-1 rounded-full">5 {isAr ? 'رصيد' : 'Credits'}</span>
              </div>
              <div className="bg-slate-800/40 border border-slate-700/50 rounded-2xl p-4 flex items-center justify-between">
                <span className="text-xs text-slate-200 font-semibold">{isAr ? 'التفريغ الصوتي الشامل' : 'Full Transcription'}</span>
                <span className="bg-blue-500/10 text-blue-300 border border-blue-500/20 text-xs font-bold px-3 py-1 rounded-full">10 {isAr ? 'رصيد / دقيقة' : 'Credits / min'}</span>
              </div>
              <div className="bg-slate-800/40 border border-slate-700/50 rounded-2xl p-4 flex items-center justify-between">
                <span className="text-xs text-slate-200 font-semibold">{isAr ? 'توليد الصوت الاحترافي' : 'Voice Generation'}</span>
                <span className="bg-blue-500/10 text-blue-300 border border-blue-500/20 text-xs font-bold px-3 py-1 rounded-full">1 {isAr ? 'رصيد / 10 حروف' : 'Credit / 10 chars'}</span>
              </div>
            </div>
          </div>

          {/* Pricing FAQ Section */}
          <div className="mt-20 max-w-3xl mx-auto">
            <h3 className="text-2xl font-bold text-center text-white mb-8">
              {isAr ? 'الأسئلة الشائعة حول الأسعار والرصيد' : 'Frequently Asked Questions'}
            </h3>

            <div className="space-y-4">
              {faqs.map((faq, index) => (
                <div key={index} className="bg-slate-900/60 border border-slate-800 rounded-2xl overflow-hidden">
                  <button
                    onClick={() => setOpenFaq(openFaq === index ? null : index)}
                    className="w-full text-right p-5 font-semibold text-sm flex items-center justify-between gap-4 text-slate-200 hover:text-white transition-colors"
                  >
                    <span>{faq.q}</span>
                    <ChevronDown className={`w-4 h-4 text-slate-400 transition-transform ${openFaq === index ? 'rotate-180 text-blue-400' : ''}`} />
                  </button>
                  {openFaq === index && (
                    <div className="p-5 pt-0 text-xs text-slate-400 leading-relaxed border-t border-slate-800/50 mt-1">
                      {faq.a}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

        </div>
      </div>
    </div>
  );
}