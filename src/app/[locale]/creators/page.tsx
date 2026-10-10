'use client'

import React from 'react'
import Image from "next/image"
import { useLanguage } from '@/contexts/LanguageContext'
import Link from "next/link";
import { FaArrowRight } from 'react-icons/fa';
import { ClientsReview } from '@/components/ui/Clients-review';

function CreatorsPage() {
    const { t, locale } = useLanguage();
    const isAr = locale === 'ar';

    return (
      <>
        <section className="relative z-20 mx-auto max-w-6xl px-6 pb-24 pt-10">
          <div className="pointer-events-none absolute bottom-[78%] -right-28 h-[440px] w-[440px] -z-10 rounded-full bg-[radial-gradient(circle,rgba(255,255,255,0.08)_0%,transparent_70%)]" />
          <div className="pointer-events-none absolute top-[25%] -left-28 h-[460px] w-[460px] -z-10 rounded-full bg-[radial-gradient(circle,rgba(255,255,255,0.06)_0%,transparent_70%)]" />
          <div className="pointer-events-none absolute bottom-[10%] -right-28 h-[460px] w-[460px] -z-10 rounded-full bg-[radial-gradient(circle,rgba(255,255,255,0.06)_0%,transparent_70%)]" />
          <div className="pointer-events-none absolute bottom-[-90px] -left-28 h-[420px] w-[420px] -z-10 rounded-full bg-[radial-gradient(circle,rgba(255,255,255,0.06)_0%,transparent_70%)]" />

          <div className="mb-16 text-center">
            <h2 className="text-3xl md:text-4xl font-bold text-white mb-4">
              {isAr ? 'محرك محتوى متكامل. مصمم لكل صانع محتوى' : 'One content engine. Built for every creator'}
            </h2>
            <p className="text-lg text-white/60">
              {isAr ? 'سير عمل احترافي يناسب طريقتك في الإبداع.' : 'One workflow engine. Built to fit how you create.'}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Left Column */}
            <div className="flex flex-col gap-6">
              <div className="relative h-[300px] md:h-[450px] w-full rounded-[24px] overflow-hidden">
                <Image
                  src="/creator2.png"
                  alt="Creator"
                  fill
                  className="object-cover"
                />
              </div>

              <div className="rounded-[24px] border border-white/20 bg-slate-800/40 p-8 flex flex-col justify-between transition-all hover:bg-slate-800/60">
                <div>
                  <h3 className="mb-3 text-2xl font-semibold text-white">
                    {isAr ? 'الأعمال والشركات' : 'Businesses'}
                  </h3>
                  <p className="text-white/60 text-sm md:text-base leading-relaxed mb-10">
                    {isAr
                      ? 'أنشئ فيديوهات تدريبية وترويجية لعلامتك التجارية بسرعة واحترافية وبأصوات متقنة.'
                      : 'Create professional training and promotional videos for your brand with lifelike AI voices.'}
                  </p>
                </div>
                <Link
                  href="/register"
                  className="inline-flex items-center gap-2 hover:text-[#F2A71B] border-b hover:border-[#F2A71B] pb-1 text-sm transition-colors hover:opacity-80 w-fit"
                >
                  {t.creators.explore} <FaArrowRight size={14} className={isAr ? 'rotate-180' : ''} />
                </Link>
              </div>

              <div className="rounded-[24px] border border-white/20 bg-slate-800/40 p-8 flex flex-col justify-between transition-all hover:bg-slate-800/60">
                <div>
                  <h3 className="mb-3 text-2xl font-semibold text-white">
                    {isAr ? 'المستقلون' : 'Freelancers'}
                  </h3>
                  <p className="text-white/60 text-sm md:text-base leading-relaxed mb-10">
                    {isAr
                      ? 'أنجز مشاريع عملائك بسرعة فائقة وجودة استثنائية وضاعف إنتاجيتك وأرباحك.'
                      : 'Deliver client projects with exceptional speed, voice quality, and creative control.'}
                  </p>
                </div>
                <Link
                  href="/register"
                  className="inline-flex items-center gap-2 hover:text-[#F2A71B] border-b hover:border-[#F2A71B] pb-1 text-sm transition-colors hover:opacity-80 w-fit"
                >
                  {t.creators.explore} <FaArrowRight size={14} className={isAr ? 'rotate-180' : ''} />
                </Link>
              </div>
            </div>

            {/* Right Column */}
            <div className="flex flex-col gap-6">
              <div className="rounded-[24px] border border-white/20 bg-slate-800/40 p-8 flex flex-col justify-between transition-all hover:bg-slate-800/60">
                <div>
                  <h3 className="mb-3 text-2xl font-semibold text-white">
                    {isAr ? 'صناع المحتوى' : 'Content creators'}
                  </h3>
                  <p className="text-white/60 text-sm md:text-base leading-relaxed mb-10">
                    {isAr
                      ? 'حوّل أفكارك إلى مقاطع فيديو متكاملة مع سكريبت وترجمة وتحرير فوري.'
                      : 'Turn your ideas into complete videos with instant scripts, subtitles, and timelines.'}
                  </p>
                </div>
                <Link
                  href="/register"
                  className="inline-flex items-center gap-2 hover:text-[#F2A71B] border-b hover:border-[#F2A71B] pb-1 text-sm transition-colors hover:opacity-80 w-fit"
                >
                  {t.creators.explore} <FaArrowRight size={14} className={isAr ? 'rotate-180' : ''} />
                </Link>
              </div>

              <div className="rounded-[24px] border border-white/20 bg-slate-800/40 p-8 flex flex-col justify-between transition-all hover:bg-slate-800/60">
                <div>
                  <h3 className="mb-3 text-2xl font-semibold text-white">
                    {isAr ? 'شركات التسويق' : 'Marketing Companies'}
                  </h3>
                  <p className="text-white/60 text-sm md:text-base leading-relaxed mb-10">
                    {isAr
                      ? 'أطلق حملات إعلانية متعددة اللهجات بمرونة تامة وأعلى عائد على الاستثمار.'
                      : 'Launch multi-dialect video ad campaigns at scale with maximum engagement.'}
                  </p>
                </div>
                <Link
                  href="/register"
                  className="inline-flex items-center gap-2 hover:text-[#F2A71B] border-b hover:border-[#F2A71B] pb-1 text-sm transition-colors hover:opacity-80 w-fit"
                >
                  {t.creators.explore} <FaArrowRight size={14} className={isAr ? 'rotate-180' : ''} />
                </Link>
              </div>

              <div className="relative h-[300px] md:h-[450px] w-full rounded-[24px] overflow-hidden">
                <Image
                  src="/creator3.jpg"
                  alt="Creator"
                  fill
                  className="object-cover"
                />
              </div>
            </div>
          </div>
        </section>

        {/* Clients Review */}
        <ClientsReview />

        {/* CTA */}
        <section className="relative z-20 py-24 text-center">
          <h2 className="mb-7 text-5xl font-semibold">
            {t.creators.cta.title}
          </h2>

          <p className="mx-auto mb-10 text-xl text-white/70">
            {t.creators.cta.desc}
          </p>

          <Link
            href="/register"
            className="inline-block bg-yellow-500 text-gray-800 hover:bg-yellow-400 font-bold px-14 py-3 rounded-2xl transition-colors cursor-pointer duration-200 text-xl"
          >
            {t.creators.cta.button}
          </Link>
        </section>
      </>
    );
}

export default CreatorsPage