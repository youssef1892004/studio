"use client";
import React from 'react'
import Link from 'next/link';
import Image from 'next/image';
import { useLanguage } from '@/contexts/LanguageContext';

function StepsCard() {
  const { t } = useLanguage();

  return (
    <section className="px-6 md:px-12 lg:px-20 mt-45">
      <div className="max-w-5xl mx-auto ">
        
        <h2 className="text-4xl font-semibold text-center mt-20">
          {t.stepsCard.title}
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-8 mt-14">

          {/* Step 1 */}
          <div className="bg-slate-800/50 border border-slate-200 rounded-xl p-5">
            <h3 className="font-semibold mb-2 text-lg">
              {t.stepsCard.step1Title}
            </h3>
            <p className="text-slate-400 text-sm mb-4 leading-relaxed">
              {t.stepsCard.step1Desc}
            </p>

            <div className="rounded-lg overflow-hidden">
              <Image
                src="/rhythm.webp"
                width={20}
                height={20}
                alt="Wave visualization"
                loading="lazy"
                className="w-full h-24 object-contain"
              />
            </div>
          </div>

          {/* Step 2 */}
          <div className="bg-slate-800/50 border border-slate-200 rounded-xl p-5">
            <h3 className="font-semibold mb-2 text-lg">
              {t.stepsCard.step2Title}
            </h3>
            <p className="text-slate-400 text-sm mb-4 leading-relaxed">
              {t.stepsCard.step2Desc}
            </p>

            <div className="rounded-lg overflow-hidden">
              <Image
                src="/rhythm.webp"
                width={20}
                height={20}
                alt="Wave visualization"
                loading="lazy"
                className="w-full h-24 object-contain"
              />
            </div>
          </div>

          {/* Step 3 */}
          <div className="bg-slate-800/50 border border-slate-200 rounded-xl p-5 md:col-span-2">
            <div className="flex flex-col md:flex-row md:items-start gap-4">

              <div className="flex-1">
                <h3 className="font-semibold mb-2 text-lg">
                  {t.stepsCard.step3Title}
                </h3>

                <p className="text-slate-400 text-sm mb-4 leading-relaxed">
                  {t.stepsCard.step3Desc}
                </p>

                <Link
                  href="/register"
                  className="inline-block bg-yellow-500 text-gray-800 hover:bg-yellow-400 cursor-pointer duration-200 font-semibold px-10 py-3 rounded-2xl transition-colors"
                >
                  {t.stepsCard.cta}
                </Link>
              </div>

              <div className="rounded-lg overflow-hidden md:w-76">
                <Image
                  src="/rhythm.webp"
                  width={22}
                  height={22}
                  alt="Wave visualization"
                  loading="lazy"
                  className="w-full h-30 object-contain"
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