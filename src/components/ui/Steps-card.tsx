"use client";
import React from 'react'
import Link from 'next/link';
import Image from 'next/image';
import { useLanguage } from '@/contexts/LanguageContext';

function StepsCard() {
  const { t } = useLanguage();

  return (
    <section className="px-6 md:px-12 lg:px-20 mt-32 mb-20">
      <div className="max-w-6xl mx-auto">
        <h2 className="text-4xl font-semibold text-center mb-14">
          {t.stepsCard?.title || "Steps"}
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">

          {/* Step 1 */}
          <div className="bg-transparent rounded-[24px] flex flex-col overflow-hidden shadow-xl border border-slate-400">
            <div className="p-8 pb-4">
              <h3 className="font-bold text-white mb-3 text-xl">
                {t.stepsCard?.step1Title || "1 - Describe your idea"}
              </h3>
              <p className="text-slate-300 text-sm leading-relaxed max-w-xs">
                {t.stepsCard?.step1Desc || "Lorem ipsum dolor sit amet, consectetur adipiscing elit."}
              </p>
            </div>
            <div className="px-8 pb-8 pt-4 mt-auto">
              <div className="relative w-[90%] ml-auto h-[160px] rounded-xl overflow-hidden shadow-2xl border border-white/10">
                <Image
                  src="/rhythm.webp"
                  alt="Wave visualization"
                  fill
                  className="object-cover"
                />
              </div>
            </div>
          </div>

          {/* Step 2 */}
          <div className="bg-transparent rounded-[24px] flex flex-col overflow-hidden shadow-xl border border-slate-400">
            <div className="p-8 pb-4">
              <h3 className="font-bold text-white mb-3 text-xl">
                {t.stepsCard?.step2Title || "2 - AI Generates content"}
              </h3>
              <p className="text-slate-300 text-sm leading-relaxed max-w-xs">
                {t.stepsCard?.step2Desc || "Lorem ipsum dolor sit amet, consectetur adipiscing elit."}
              </p>
            </div>
            <div className="px-8 pb-8 pt-4 mt-auto">
              <div className="relative w-[90%] ml-auto h-[160px] rounded-xl overflow-hidden shadow-2xl border border-white/10">
                <Image
                  src="/rhythm.webp"
                  alt="Wave visualization"
                  fill
                  className="object-cover"
                />
              </div>
            </div>
          </div>

          {/* Step 3 */}
          <div className="bg-transparent rounded-[24px] overflow-hidden md:col-span-2 flex flex-col md:flex-row items-center shadow-xl border border-slate-400">
            <div className="p-10 md:p-12 flex-1">
              <h3 className="font-bold text-white mb-4 text-2xl">
                {t.stepsCard?.step3Title || "3 - Edit & Publish"}
              </h3>
              <p className="text-slate-300 text-sm leading-relaxed mb-8 max-w-md">
                {t.stepsCard?.step3Desc || "Lorem ipsum dolor sit amet, consectetur adipiscing elit."}
              </p>
              <Link
                href="/register"
                className="inline-block bg-[#f59e0b] text-black hover:bg-[#fbbf24] font-bold px-8 py-3 rounded-lg transition-colors duration-200"
              >
                {t.stepsCard?.cta || "Try it for free"}
              </Link>
            </div>
            
            <div className="w-full md:w-1/2 p-10 md:pl-0 pt-0 md:pt-10 flex justify-end">
               <div className="relative w-full md:w-[90%] ml-auto h-[220px] md:h-[260px] rounded-xl overflow-hidden shadow-2xl border border-white/10">
                 <Image
                  src="/rhythm.webp"
                  alt="Wave visualization"
                  fill
                  className="object-cover object-left-top"
                />
               </div>
            </div>
          </div>

        </div>
      </div>
    </section>
  );
}

export default StepsCard