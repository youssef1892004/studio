"use client";
import React from "react";
import Link from "next/link";
import Image from "next/image";
import { useLanguage } from "@/contexts/LanguageContext";

function StepsCard() {
  const { locale } = useLanguage();
  const isAr = locale === "ar";

  return (
    <section
      id="how-it-works"
      dir={isAr ? "rtl" : "ltr"}
      className="px-6 md:px-12 lg:px-20 mt-32 mb-20 scroll-mt-24"
    >
      <div className="max-w-6xl mx-auto">
        <h2 className="text-4xl font-semibold text-center mb-14 text-white">
          {isAr
            ? "اصنع فيديوهاتك الاحترافية في 3 خطوات"
            : "Create Professional Videos in 3 Real Steps"}
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          {/* Step 1 — Script Writer / AI Director */}
          <div className="bg-transparent rounded-[24px] flex flex-col overflow-hidden shadow-xl border border-slate-400">
            <div className="p-8 pb-4">
              <h3 className="font-bold text-white mb-3 text-xl">
                {isAr
                  ? "1 - اكتب فكرتك أو السكربت"
                  : "1 - Describe Your Idea & Script"}
              </h3>
              <p className="text-slate-300 text-sm leading-relaxed max-w-md">
                {isAr
                  ? "حدد نوع الفيديو ونبرته ومدته داخل كاتب السكربت أو المخرج الذكي، وأضف لقطات منتجك الحقيقية."
                  : "Set your video type, tone, and target duration inside Script Writer or AI Director, and attach your real product assets."}
              </p>
            </div>
            <div className="px-8 pb-8 pt-4 mt-auto">
              <div className="relative w-full h-[210px] rounded-xl overflow-hidden shadow-2xl border border-white/15 bg-[#03131F]">
                <Image
                  src={
                    isAr
                      ? "/assets/landing/tool-script-writer-ar.png"
                      : "/assets/landing/tool-script-writer-en.png"
                  }
                  alt={isAr ? "كاتب السكربت في معجم ستوديو" : "Muejam Studio Script Writer"}
                  fill
                  sizes="(max-width: 768px) 100vw, 520px"
                  className="object-cover object-top"
                />
              </div>
            </div>
          </div>

          {/* Step 2 — Unified AI Production Tools */}
          <div className="bg-transparent rounded-[24px] flex flex-col overflow-hidden shadow-xl border border-slate-400">
            <div className="p-8 pb-4">
              <h3 className="font-bold text-white mb-3 text-xl">
                {isAr
                  ? "2 - جهّز الصوت والصور والكابشن والموشن"
                  : "2 - Build Voice, Visuals, Captions & Motion"}
              </h3>
              <p className="text-slate-300 text-sm leading-relaxed max-w-md">
                {isAr
                  ? "ولّد تعليقاً صوتياً عبر ElevenLabs، صوراً عبر FLUX.2، كابشن متزامناً، ومشاهد موشن من 32 قالباً جاهزاً."
                  : "Generate ElevenLabs voiceovers, FLUX.2 visuals, word-synced captions, Pixabay stock, and 32 live motion scenes from one tools hub."}
              </p>
            </div>
            <div className="px-8 pb-8 pt-4 mt-auto">
              <div className="relative w-full h-[210px] rounded-xl overflow-hidden shadow-2xl border border-white/15 bg-[#03131F]">
                <Image
                  src="/assets/landing/tools-hub.png"
                  alt={isAr ? "مركز أدوات الذكاء الاصطناعي في معجم ستوديو" : "Muejam Studio AI Tools Hub"}
                  fill
                  sizes="(max-width: 768px) 100vw, 520px"
                  className="object-cover object-top"
                />
              </div>
            </div>
          </div>

          {/* Step 3 — Multi-Layer Studio Timeline & Export */}
          <div className="bg-transparent rounded-[24px] overflow-hidden md:col-span-2 flex flex-col md:flex-row items-center shadow-xl border border-slate-400">
            <div className="p-10 md:p-12 flex-1">
              <h3 className="font-bold text-white mb-4 text-2xl">
                {isAr
                  ? "3 - عدّل على التايم لاين وصدّر أو انشر على YouTube"
                  : "3 - Edit on the Timeline, Export & Publish"}
              </h3>
              <p className="text-slate-300 text-sm leading-relaxed mb-8 max-w-md">
                {isAr
                  ? "افتح مشروعك في محرر الفيديو متعدد الطبقات لضبط التوقيت والانتقالات والصوت والكابشن، ثم صدّر بجودة عالية أو ارفع مباشرة لقناتك على YouTube."
                  : "Refine timing, layers, transitions, captions, and audio inside the multi-layer timeline editor, then export in HD/4K or publish directly to YouTube."}
              </p>
              <Link
                href={`/${locale}/register`}
                className="inline-block bg-[#f59e0b] text-black hover:bg-[#fbbf24] font-bold px-8 py-3 rounded-lg transition-colors duration-200"
              >
                {isAr ? "ابدأ مجاناً الآن" : "Try it for free"}
              </Link>
            </div>

            <div className="w-full md:w-1/2 p-8 md:p-10 pt-0 md:pt-10 flex justify-end">
              <div className="relative w-full h-[220px] md:h-[260px] rounded-xl overflow-hidden shadow-2xl border border-white/15 bg-[#03131F]">
                <Image
                  src="/assets/landing/studio-timeline.png"
                  alt={isAr ? "محرر التايم لاين في معجم ستوديو" : "Muejam Studio Multi-layer Timeline"}
                  fill
                  sizes="(max-width: 768px) 100vw, 560px"
                  className="object-cover object-top"
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

export default StepsCard;
