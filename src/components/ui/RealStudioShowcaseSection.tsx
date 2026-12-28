"use client";

import React from "react";
import Image from "next/image";
import Link from "next/link";
import { Check, Film, ShieldCheck, Tv, Wand2 } from "lucide-react";
import { useLanguage } from "@/contexts/LanguageContext";
import { PLANS } from "@/constants/plans";

const PLAN_LABELS: Record<string, { ar: string; en: string }> = {
  free: { ar: "المجانية", en: "Free" },
  starter: { ar: "الأساسية", en: "Starter" },
  creator: { ar: "صنّاع المحتوى", en: "Creator" },
  pro: { ar: "الاحترافية", en: "Pro" },
  business: { ar: "الأعمال", en: "Business" },
};

export default function RealStudioShowcaseSection() {
  const { locale } = useLanguage();
  const isAr = locale === "ar";
  const publicPlans = PLANS.filter((p) => p.id !== "test");

  return (
    <section
      dir={isAr ? "rtl" : "ltr"}
      className="px-6 md:px-12 lg:px-20 py-20"
    >
      <div className="max-w-6xl mx-auto space-y-16">
        {/* Real Studio Dashboard + YouTube Publishing Showcase (Replaces fake Creators/Testimonials) */}
        <div className="rounded-[28px] border border-slate-400/60 bg-slate-100/10 p-6 sm:p-10 shadow-2xl space-y-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-5 space-y-4">
              <span className="inline-flex items-center gap-2 rounded-full bg-[#0b2f4a] border border-sky-400/40 px-3.5 py-1 text-xs font-bold text-sky-300">
                <Film className="w-3.5 h-3.5" />
                <span>{isAr ? "مساحة عمل متكاملة" : "All-In-One Workspace"}</span>
              </span>
              <h2 className="text-3xl sm:text-4xl font-bold text-white leading-tight">
                {isAr
                  ? "لوحة تحكم واحدة للمشاريع والأدوات وقناة YouTube"
                  : "One Dashboard for Projects, AI Tools & YouTube"}
              </h2>
              <p className="text-slate-300 text-sm leading-relaxed">
                {isAr
                  ? "أدر مشاريعك، شغّل أدوات الذكاء الاصطناعي بحساب رصيد موحّد، واربط قناتك على YouTube عبر Google OAuth مشفّر للنشر والمراجعة الآمنة."
                  : "Manage projects, run AI tools from one unified credit balance, and connect your YouTube channel via encrypted Google OAuth for safe publishing."}
              </p>

              <div className="space-y-2 pt-1 text-xs sm:text-sm text-slate-200">
                <div className="flex items-center gap-2">
                  <Wand2 className="w-4 h-4 text-sky-300 shrink-0" />
                  <span>
                    {isAr
                      ? "حفظ تلقائي لكل نتائج الأدوات في قاعدة البيانات"
                      : "Persistent database history across all AI tools"}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <Tv className="w-4 h-4 text-sky-300 shrink-0" />
                  <span>
                    {isAr
                      ? "رفع مباشر إلى YouTube بصيغة خاص أو غير مدرج أو علني"
                      : "Direct YouTube uploads as Private, Unlisted, or Public"}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-sky-300 shrink-0" />
                  <span>
                    {isAr
                      ? "تشفير AES-256-GCM لرموز OAuth على الخادم فقط"
                      : "Server-side AES-256-GCM encryption for OAuth tokens"}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap gap-3 pt-3">
                <Link
                  href={`/${locale}/demo`}
                  className="inline-flex items-center justify-center rounded-xl bg-[#00A6FB] hover:bg-[#0582CA] text-white font-bold px-6 py-2.5 text-sm transition"
                >
                  {isAr ? "استكشف الاستوديو" : "Explore Studio"}
                </Link>
                <Link
                  href={`/${locale}/youtube`}
                  className="inline-flex items-center justify-center rounded-xl border border-slate-400 hover:border-white text-white font-semibold px-5 py-2.5 text-sm transition"
                >
                  {isAr ? "إدارة YouTube" : "YouTube Workspace"}
                </Link>
              </div>
            </div>

            <div className="lg:col-span-7">
              <div className="relative aspect-[16/10] w-full rounded-2xl overflow-hidden border border-white/15 bg-[#03131F] shadow-2xl">
                <Image
                  src={
                    isAr
                      ? "/assets/landing/hero-dashboard-ar.png"
                      : "/assets/landing/hero-dashboard-en.png"
                  }
                  alt={isAr ? "لوحة تحكم معجم ستوديو" : "Muejam Studio Dashboard"}
                  fill
                  sizes="(max-width: 1024px) 100vw, 640px"
                  className="object-cover object-top"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Real Pricing Strip Connected to @/constants/plans */}
        <div className="space-y-8">
          <div className="text-center space-y-2">
            <h2 className="text-3xl sm:text-4xl font-semibold text-white">
              {isAr ? "الباقات الرسمية" : "Official Plans"}
            </h2>
            <p className="text-slate-300 text-sm">
              {isAr
                ? "ابدأ مجاناً برصيد 100 نقطة شهرياً أو اختر الباقة المناسبة لإنتاجك."
                : "Start free with 100 monthly credits or choose the plan that fits your production."}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            {publicPlans.map((plan) => {
              const name = PLAN_LABELS[plan.id]?.[isAr ? "ar" : "en"] || plan.id;
              return (
                <div
                  key={plan.id}
                  className={`rounded-2xl border p-5 flex flex-col justify-between space-y-5 ${
                    plan.highlighted
                      ? "border-[#00A6FB] bg-[#0b2f4a]/80 shadow-xl"
                      : "border-slate-500/70 bg-slate-100/10"
                  }`}
                >
                  <div className="space-y-3">
                    <h3 className="text-lg font-bold text-white">{name}</h3>
                    <div className="text-2xl font-extrabold font-mono text-white tabular-nums">
                      {plan.priceMonthly.egp.toLocaleString("en-US")}{" "}
                      <span className="text-xs text-sky-300">EGP</span>
                    </div>
                    <ul className="space-y-1.5 text-xs text-slate-200 pt-2 border-t border-white/10">
                      <li className="flex items-center gap-1.5">
                        <Check className="w-3.5 h-3.5 text-sky-300 shrink-0" />
                        <span className="font-mono">{plan.monthlyCredits.toLocaleString("en-US")}</span>
                        <span>{isAr ? "رصيد/شهر" : "credits/mo"}</span>
                      </li>
                      <li className="flex items-center gap-1.5">
                        <Check className="w-3.5 h-3.5 text-sky-300 shrink-0" />
                        <span>{plan.exportQuality}</span>
                      </li>
                    </ul>
                  </div>
                  <Link
                    href={
                      plan.priceMonthly.egp === 0
                        ? `/${locale}/register`
                        : `/${locale}/checkout?plan_id=${plan.id}&cycle=monthly`
                    }
                    className={`w-full text-center rounded-lg py-2 text-xs font-bold transition ${
                      plan.highlighted
                        ? "bg-[#f59e0b] text-black hover:bg-[#fbbf24]"
                        : "border border-slate-400 text-white hover:bg-white/10"
                    }`}
                  >
                    {plan.priceMonthly.egp === 0
                      ? isAr ? "ابدأ مجاناً" : "Start Free"
                      : isAr ? "اشترك الآن" : "Choose Plan"}
                  </Link>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
