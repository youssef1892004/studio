'use client';

import React, { useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { motion, useReducedMotion, useScroll, useTransform } from 'framer-motion';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Minus,
  Play,
  Plus,
  ShieldCheck,
  Tv,
} from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';
import { PLANS } from '@/constants/plans';

/**
 * Muejam Studio — Original Brand Palette Tokens (recovered from src/app/globals.css & tailwind.config.ts)
 * - Deep Navy Canvas: #03131F (studio.bg / --timeline-bg)
 * - Surface Navy:     #0A1C29 (studio.panel / --card)
 * - Landing Navy:     #082D47 (--background dark landing)
 * - Border / Accent:  #0A2D47 (studio.border)
 * - Original Cyan:    #00A6FB (--primary: 200 100% 49%)
 * - Mid Cyan-Blue:    #0582CA (--accent: 202 93% 41%)
 * - Crisp Text:       #E4EBF0 (studio.text.DEFAULT)
 */

const PLAN_NAMES: Record<string, { ar: string; en: string }> = {
  free: { ar: 'المجانية', en: 'FREE' },
  starter: { ar: 'الأساسية', en: 'STARTER' },
  creator: { ar: 'صنّاع المحتوى', en: 'CREATOR' },
  pro: { ar: 'الاحترافية', en: 'PRO' },
  business: { ar: 'الأعمال', en: 'BUSINESS' },
};

const QUALITY_LABELS: Record<string, string> = {
  '720p-watermark': '720p',
  '1080p': '1080p Full HD',
  '4k': '4K Ultra HD',
};

export default function MuejamLandingClient() {
  const { locale } = useLanguage();
  const isAr = locale === 'ar';
  const prefersReducedMotion = useReducedMotion();
  const ArrowIcon = isAr ? ArrowLeft : ArrowRight;

  const [billingCycle, setBillingCycle] = useState<'monthly' | 'yearly'>('monthly');
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [activeToolIdx, setActiveToolIdx] = useState(0);

  const heroRef = useRef<HTMLDivElement | null>(null);
  const { scrollYProgress: heroProgress } = useScroll({
    target: heroRef,
    offset: ['start start', 'end start'],
  });
  const heroFrameY = useTransform(heroProgress, [0, 1], prefersReducedMotion ? [0, 0] : [0, -36]);
  const heroFrameScale = useTransform(heroProgress, [0, 1], prefersReducedMotion ? [1, 1] : [1, 1.025]);

  const displayFont = isAr
    ? "font-['Cairo',sans-serif] font-black tracking-tight"
    : "font-['Bebas_Neue','Oswald',sans-serif] tracking-[0.02em] uppercase";

  const productionTools = [
    {
      id: 'ai-director',
      tagAr: '01 · المخرج الذكي والسكربت',
      tagEn: '01 · AI DIRECTOR & SCRIPT',
      titleAr: 'حوّل فكرتك إلى سكربت وخطة مشاهد',
      titleEn: 'TURN YOUR IDEA INTO A SCENE PLAN',
      descAr:
        'اكتب فكرة الفيديو ونبرته ومدته. يساعدك المخرج الذكي وكاتب السكربت في صياغة النص وتنظيم المشاهد والأصول البصرية.',
      descEn:
        'Describe your brief, tone, and duration. AI Director and Script Writer structure your narration, scenes, and visual direction.',
      image: isAr ? '/assets/landing/tool-script-writer-ar.png' : '/assets/landing/tool-script-writer-en.png',
      href: `/${locale}/tools/script-writer`,
    },
    {
      id: 'voiceover',
      tagAr: '02 · التعليق الصوتي (ELEVENLABS)',
      tagEn: '02 · ELEVENLABS VOICEOVER',
      titleAr: 'أصوات عربية ومصرية وإنجليزية بمعاينة فورية',
      titleEn: 'ARABIC, EGYPTIAN & ENGLISH VOICES',
      descAr:
        'تصفّح مكتبة أصوات ElevenLabs حسب اللغة واللهجة والنوع، استمع للمعاينة قبل التوليد، واضبط الثبات والتشابه وسرعة الإلقاء.',
      descEn:
        'Filter real ElevenLabs voices by language, accent, and gender, audition previews before generating, and fine-tune delivery controls.',
      image: '/assets/landing/tool-voiceover.png',
      href: `/${locale}/tools/tts-voiceover`,
    },
    {
      id: 'captions',
      tagAr: '03 · الكابشن التلقائي وSRT',
      tagEn: '03 · SMART CAPTIONS & SRT',
      titleAr: '5 قوالب كابشن متزامنة بالكلمة وتصدير SRT',
      titleEn: '5 WORD-SYNC TEMPLATES & SRT EXPORT',
      descAr:
        'أدخل النص مباشرة أو فرّغ ملفاً صوتياً عبر محرك STT، اختر من قوالب الكابشن الرسمية، وعدّل اللون وحجم الخط قبل التصدير.',
      descEn:
        'Input script text or transcribe uploaded audio, choose from 5 Studio caption templates with live word sync, and export SRT.',
      image: '/assets/landing/tool-auto-captions.png',
      href: `/${locale}/tools/auto-captions`,
    },
    {
      id: 'motion',
      tagAr: '04 · مشاهد الحركة (32 قالباً)',
      tagEn: '04 · MOTION SCENES (32 TEMPLATES)',
      titleAr: '32 قالب موشن جرافيك حي على محرك CANVAS',
      titleEn: '32 LIVE CANVAS MOTION TEMPLATES',
      descAr:
        'خصّص العناوين والألوان والأبعاد (16:9 و9:16 و1:1) بمعاينة Canvas حية وشريط زمني دقيق لكل إطار.',
      descEn:
        'Customize headlines, brand palettes, and 16:9 / 9:16 / 1:1 framing with real-time Canvas playback and frame-accurate scrubbing.',
      image: '/assets/landing/tool-motion-scenes.png',
      href: `/${locale}/tools/motion-scenes`,
    },
    {
      id: 'images',
      tagAr: '05 · توليد الصور (FLUX.2)',
      tagEn: '05 · AI IMAGE GENERATION (FLUX.2)',
      titleAr: 'مشاهد بصرية مخصصة بـ 6 أنماط و5 أبعاد',
      titleEn: 'CUSTOM VISUALS IN 6 STYLES & 5 RATIOS',
      descAr:
        'أنشئ صوراً احترافية لمشاهدك عبر FLUX.2 Klein 4B واحفظها تلقائياً في معرض مشروعك السحابي.',
      descEn:
        'Generate production visuals via FLUX.2 Klein 4B across 6 artistic styles and 5 aspect ratios, saved straight to your project.',
      image: '/assets/landing/tool-image-generator.png',
      href: `/${locale}/tools/ai-image`,
    },
    {
      id: 'stock-sfx',
      tagAr: '06 · وسائط PIXABAY والمؤثرات الصوتية',
      tagEn: '06 · PIXABAY STOCK & SFX',
      titleAr: 'صور وفيديوهات مرخصة ومؤثرات صوتية فورية',
      titleEn: 'LICENSED FOOTAGE & SOUND EFFECTS',
      descAr:
        'ابحث في صور وفيديوهات Pixabay والمؤثرات الصوتية مع معاينة فورية وحفظ مباشر في حسابك.',
      descEn:
        'Search licensed Pixabay photos, video clips, and sound effects with instant previews and one-click saving.',
      image: '/assets/landing/tool-stock-sfx.png',
      href: `/${locale}/tools/stock-sfx`,
    },
  ];

  const workflowStages = isAr
    ? ['الفكرة', 'التخطيط', 'الأصول', 'الصوت', 'المونتاج', 'التصدير']
    : ['IDEA', 'PLAN', 'ASSETS', 'VOICE', 'EDIT', 'EXPORT'];

  const useCaseCards = [
    {
      featured: true,
      roleAr: 'صنّاع المحتوى',
      roleEn: 'CONTENT CREATORS',
      tagAr: 'سكربت ← صوت ← كابشن ← تصدير',
      tagEn: 'SCRIPT → VOICE → CAPTIONS → EXPORT',
      bodyAr:
        'اكتب فكرتك، ولّد تعليقاً صوتياً واضحاً عبر ElevenLabs، أضف كابشن متزامناً، وعدّل الفيديو بالكامل من استوديو واحد دون التنقل بين عدة تطبيقات.',
      bodyEn:
        'Write your script, generate natural ElevenLabs voiceovers, style word-synced captions, and finish the cut in one studio without juggling disconnected apps.',
    },
    {
      featured: false,
      roleAr: 'منشئو قنوات YOUTUBE',
      roleEn: 'YOUTUBE CREATORS',
      tagAr: 'تخطيط ← مونتاج ← مراجعة ← نشر',
      tagEn: 'PLAN → EDIT → REVIEW → PUBLISH',
      bodyAr:
        'حرّر مقاطعك على تايم لاين متعدد الطبقات، صدّر بجودة عالية، واربط قناتك عبر Google OAuth مشفّر لرفع الفيديو كخاص أو غير مدرج للمراجعة.',
      bodyEn:
        'Edit multi-track timelines, export clean masters, and connect your channel via encrypted OAuth to upload Private or Unlisted drafts for review.',
    },
    {
      featured: false,
      roleAr: 'فرق التسويق والشركات',
      roleEn: 'MARKETING & BRANDS',
      tagAr: 'لقطات المنتج ← موشن ← صوت ← إعلان',
      tagEn: 'PRODUCT UI → MOTION → VOICE → PROMO',
      bodyAr:
        'ادمج لقطات منتجك الحقيقية مع 32 قالب موشن جرافيك وصور AI ومؤثرات صوتية لإنتاج فيديوهات ترويجية وتعليمية متماسكة الهوية.',
      bodyEn:
        'Combine real product screenshots with 32 live motion templates, AI visuals, and SFX to produce cohesive product demos and educational videos.',
    },
  ];

  const faqs = [
    {
      qAr: 'هل يمكنني البدء باستخدام معجم ستوديو مجاناً؟',
      qEn: 'IS MUEJAM STUDIO FREE TO START?',
      aAr: 'نعم. الباقة المجانية تمنحك 100 رصيد شهرياً لتجربة المحرر وأدوات الذكاء الاصطناعي قبل الترقية.',
      aEn: 'Yes. The Free plan includes 100 monthly credits to try the timeline editor and AI production tools before upgrading.',
    },
    {
      qAr: 'هل يدعم معجم ستوديو التصدير بدقة 1080P و4K؟',
      qEn: 'DOES MUEJAM STUDIO SUPPORT 1080P & 4K EXPORT?',
      aAr: 'نعم. الباقات الأساسية وصنّاع المحتوى تدعم 1080p Full HD، وباقات Pro وBusiness تدعم التصدير بدقة 4K Ultra HD.',
      aEn: 'Yes. Starter and Creator plans export at 1080p Full HD, while Pro and Business plans support 4K Ultra HD export.',
    },
    {
      qAr: 'ما اللغات المدعومة في التعليق الصوتي والكابشن؟',
      qEn: 'WHICH LANGUAGES ARE SUPPORTED FOR VOICEOVER & CAPTIONS?',
      aAr: 'يدعم الاستوديو العربية (بما فيها أصوات مصرية مختارة) والإنجليزية عبر ElevenLabs، بالإضافة إلى تفريغ الصوت وتصدير SRT للغتين.',
      aEn: 'Studio supports Arabic (including curated Egyptian voices) and English via ElevenLabs, plus bilingual STT transcription and SRT export.',
    },
    {
      qAr: 'كيف تعمل ميزة الربط والنشر على YOUTUBE؟',
      qEn: 'HOW DOES YOUTUBE PUBLISHING WORK?',
      aAr: 'تتم المصادقة عبر Google OAuth بأقل صلاحيات مطلوبة (الرفع وقراءة بيانات القناة فقط) مع تشفير AES-256-GCM للرموز على الخادم.',
      aEn: 'Channel connection uses minimal-scope Google OAuth (upload + read-only channel metadata) with AES-256-GCM server-side token encryption.',
    },
    {
      qAr: 'كيف أفعّل الباقات المدفوعة في مصر والعالم العربي؟',
      qEn: 'WHAT PAYMENT METHODS ARE AVAILABLE?',
      aAr: 'عبر بوابة Muejam Pay المركزية، أو بالتحويل اليدوي عبر إنستاباي وفودافون كاش (01012350680) مع رفع إيصال التحويل للمراجعة.',
      aEn: 'Pay via the central Muejam Pay gateway, or submit InstaPay / Vodafone Cash transfers (01012350680) with receipt upload verification.',
    },
  ];

  const publicPlans = PLANS.filter((p) => p.id !== 'test');

  return (
    <div dir={isAr ? 'rtl' : 'ltr'} className="min-h-screen bg-[#03131F] text-[#E4EBF0] overflow-x-hidden">
      {/* ===================================================================== */}
      {/* SCENE 1: HIGH-IMPACT EDITORIAL HERO (ORIGINAL CYAN + DEEP NAVY)       */}
      {/* ===================================================================== */}
      <section
        ref={heroRef}
        className="relative bg-[#00A6FB] text-[#03131F] pt-12 sm:pt-16 pb-20 sm:pb-28 px-4 sm:px-6 lg:px-10 overflow-hidden"
      >
        {/* Subtle structural editorial grid lines (restrained, zero neon clutter) */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-[0.09]"
          style={{
            backgroundImage:
              'linear-gradient(to right, #03131F 1px, transparent 1px), linear-gradient(to bottom, #03131F 1px, transparent 1px)',
            backgroundSize: '72px 72px',
          }}
        />

        <div className="relative max-w-7xl mx-auto">
          {/* Editorial Eyebrow */}
          <motion.div
            initial={prefersReducedMotion ? false : { opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45 }}
            className="flex flex-wrap items-center justify-between gap-4 border-b border-[#03131F]/20 pb-4 mb-8 sm:mb-12 text-xs font-bold uppercase tracking-widest"
          >
            <span>{isAr ? 'معجم ستوديو · منصة إنتاج الفيديو' : 'MUEJAM STUDIO · AI VIDEO PRODUCTION'}</span>
            <span className="font-mono">
              {isAr ? 'مونتاج · صوت · كابشن · 32 قالب موشن' : 'TIMELINE · VOICE · CAPTIONS · 32 MOTION TEMPLATES'}
            </span>
          </motion.div>

          {/* Oversized 3-Line Kinetic Headline + Asymmetric Subcopy/CTA */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-end mb-12 sm:mb-16">
            <motion.h1
              initial={prefersReducedMotion ? false : { opacity: 0, y: 28 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
              className={`lg:col-span-8 text-[3.1rem] sm:text-[5rem] lg:text-[6.8rem] leading-[0.94] text-[#03131F] ${displayFont}`}
            >
              {isAr ? (
                <>
                  <span className="block">من فكرتك.</span>
                  <span className="block">إلى مشهدك.</span>
                  <span className="block text-white">إلى فيديو احترافي.</span>
                </>
              ) : (
                <>
                  <span className="block">YOUR IDEAS.</span>
                  <span className="block">YOUR VISION.</span>
                  <span className="block text-white">YOUR VIDEO.</span>
                </>
              )}
            </motion.h1>

            <motion.div
              initial={prefersReducedMotion ? false : { opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, delay: 0.12 }}
              className="lg:col-span-4 space-y-5"
            >
              <p className="text-sm sm:text-base font-semibold leading-relaxed text-[#03131F]/90">
                {isAr
                  ? 'خطط، ولّد التعليق الصوتي والكابشن والموشن جرافيك، وحرّر مشروعك على تايم لاين متعدد الطبقات — كل ذلك في استوديو واحد.'
                  : 'Plan scenes, generate ElevenLabs voiceovers, captions, and motion graphics, and cut your final video in one integrated studio.'}
              </p>

              <div className="flex flex-wrap items-center gap-3">
                <Link
                  href={`/${locale}/register`}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#03131F] hover:bg-[#082D47] text-white px-6 py-3.5 text-xs sm:text-sm font-extrabold uppercase tracking-wider transition"
                >
                  <span>{isAr ? 'ابدأ الإنشاء' : 'Start Creating'}</span>
                  <ArrowIcon className="w-4 h-4 text-[#00A6FB]" />
                </Link>
                <Link
                  href={`/${locale}/demo`}
                  className="inline-flex items-center gap-2 rounded-lg border-2 border-[#03131F] hover:bg-[#03131F]/10 text-[#03131F] px-5 py-3 text-xs sm:text-sm font-extrabold uppercase tracking-wider transition"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>{isAr ? 'استكشف الاستوديو' : 'Explore Studio'}</span>
                </Link>
              </div>
            </motion.div>
          </div>

          {/* Framed Real Video Studio Product Showcase with Scroll Parallax */}
          <motion.div
            style={{ y: heroFrameY, scale: heroFrameScale }}
            className="relative rounded-2xl border-2 border-[#03131F] bg-[#03131F] p-2 sm:p-3 shadow-[0_36px_90px_rgba(3,19,31,0.45)]"
          >
            <div className="flex items-center justify-between px-3 py-2 border-b border-[#0A2D47] mb-2 text-[11px] font-mono text-[#E4EBF0]/70">
              <div className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[#00A6FB]" />
                <span className="h-2.5 w-2.5 rounded-full bg-[#0582CA]/70" />
                <span className="h-2.5 w-2.5 rounded-full bg-[#0A2D47]" />
              </div>
              <span>studio.muejam.com</span>
            </div>
            <div className="relative aspect-[16/10] w-full overflow-hidden rounded-xl bg-[#03131F]">
              <Image
                src={isAr ? '/assets/landing/hero-dashboard-ar.png' : '/assets/landing/hero-dashboard-en.png'}
                alt={isAr ? 'الواجهة الحقيقية لاستوديو معجم' : 'Live Muejam Studio dashboard interface'}
                fill
                priority
                sizes="(max-width: 1280px) 100vw, 1200px"
                className="object-cover object-top"
              />
            </div>
          </motion.div>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* SCENE 2: "WHAT IS MUEJAM STUDIO" KINETIC EDITORIAL STATEMENT          */}
      {/* (Reference Frames 2 & 3 — Oversized Statement + Inline UI Pills)      */}
      {/* ===================================================================== */}
      <section className="relative py-24 sm:py-32 px-4 sm:px-6 lg:px-10 bg-[#03131F] border-b border-[#0A2D47]">
        <div className="max-w-6xl mx-auto text-center space-y-8">
          <div className="inline-block border border-[#00A6FB]/40 bg-[#0A1C29] px-4 py-1.5 text-xs font-extrabold uppercase tracking-[0.2em] text-[#00A6FB]">
            {isAr ? 'ما هو معجم ستوديو؟' : 'WHAT IS MUEJAM STUDIO'}
          </div>

          <motion.div
            initial={prefersReducedMotion ? false : { opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.35 }}
            transition={{ duration: 0.6 }}
            className={`text-3xl sm:text-5xl lg:text-[4.6rem] leading-[1.1] text-[#E4EBF0] ${displayFont}`}
          >
            {isAr ? (
              <p className="space-y-3">
                <span className="text-[#00A6FB]">خطّط، أنشئ، </span>
                <span className="inline-block align-middle mx-2 rounded-lg border border-[#00A6FB]/60 overflow-hidden w-24 sm:w-36 h-10 sm:h-14 relative bg-[#0A1C29]">
                  <Image
                    src="/assets/landing/studio-timeline.png"
                    alt="Muejam Timeline"
                    fill
                    sizes="144px"
                    className="object-cover"
                  />
                </span>
                <span className="text-[#00A6FB]">وحرّر فيديوهاتك </span>
                <span className="text-white">بأدوات ذكاء اصطناعي حقيقية: تعليق صوتي، كابشن متزامن، موشن جرافيك، </span>
                <span className="text-[#6F777B]">وتايم لاين احترافي في مكان واحد.</span>
              </p>
            ) : (
              <p>
                <span className="text-[#00A6FB]">PLAN, CREATE, </span>
                <span className="inline-block align-middle mx-2 rounded-lg border-2 border-[#00A6FB] overflow-hidden w-28 sm:w-40 h-10 sm:h-14 relative bg-[#0A1C29]">
                  <Image
                    src="/assets/landing/studio-timeline.png"
                    alt="Muejam Studio Timeline"
                    fill
                    sizes="160px"
                    className="object-cover"
                  />
                </span>
                <span className="text-[#00A6FB]">AND EDIT </span>
                <span className="text-white">
                  STUNNING VIDEOS WITH REAL VOICEOVER, SMART CAPTIONS, MOTION SCENES,{' '}
                </span>
                <span className="text-[#6F777B]">AND A MULTI-LAYER EDITING WORKSPACE.</span>
              </p>
            )}
          </motion.div>

          {/* Compact Real Capability Strip */}
          <div className="pt-4 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs font-mono text-[#E4EBF0]/70">
            <span>AI Director</span>
            <span className="text-[#00A6FB]">•</span>
            <span>ElevenLabs TTS</span>
            <span className="text-[#00A6FB]">•</span>
            <span>5 Caption Templates</span>
            <span className="text-[#00A6FB]">•</span>
            <span>32 Motion Templates</span>
            <span className="text-[#00A6FB]">•</span>
            <span>FLUX.2 Images</span>
            <span className="text-[#00A6FB]">•</span>
            <span>Pixabay & SFX</span>
            <span className="text-[#00A6FB]">•</span>
            <span>YouTube OAuth</span>
          </div>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* SCENE 3: HIGH-PERFORMANCE EDITING SUITE (Reference Frames 4 & 5)      */}
      {/* Asymmetric Split Header + Full-Bleed Real Timeline Showcase           */}
      {/* ===================================================================== */}
      <section className="py-20 sm:py-28 px-4 sm:px-6 lg:px-10 bg-[#0A1C29] border-b border-[#0A2D47]">
        <div className="max-w-7xl mx-auto space-y-10">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-end">
            <motion.h2
              initial={prefersReducedMotion ? false : { opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.5 }}
              className={`lg:col-span-7 text-4xl sm:text-6xl lg:text-[4.8rem] leading-[0.95] text-white ${displayFont}`}
            >
              {isAr ? (
                <>
                  استوديو مونتاج
                  <br />
                  <span className="text-[#00A6FB]">متعدد الطبقات</span>
                </>
              ) : (
                <>
                  HIGH-PERFORMANCE
                  <br />
                  <span className="text-[#00A6FB]">EDITING SUITE</span>
                </>
              )}
            </motion.h2>

            <div className="lg:col-span-5 space-y-3 text-sm text-[#E4EBF0]/80 leading-relaxed">
              <p>
                {isAr
                  ? 'معجم ستوديو ليس مجرد مولّد تلقائي — بل بيئة مونتاج حقيقية تتيح لك تعديل كل طبقة صوت وفيديو ونص وموشن جرافيك بدقة قبل التصدير.'
                  : 'Muejam Studio is a real browser editing environment — adjust video tracks, audio, transitions, captions, and motion layers with full precision before export.'}
              </p>
              <Link
                href={`/${locale}/projects`}
                className="inline-flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-[#00A6FB] hover:text-white transition"
              >
                <span>{isAr ? 'افتح مساحة المشاريع' : 'OPEN PROJECTS WORKSPACE'}</span>
                <ArrowIcon className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>

          {/* Full-Bleed Framed Timeline Screenshot with Cyan Highlight Border */}
          <motion.div
            initial={prefersReducedMotion ? false : { opacity: 0, scale: 0.98 }}
            whileInView={{ opacity: 1, scale: 1 }}
            viewport={{ once: true, amount: 0.2 }}
            transition={{ duration: 0.55 }}
            className="relative rounded-xl border border-[#00A6FB]/45 bg-[#03131F] p-2 sm:p-3 shadow-[0_24px_70px_rgba(0,0,0,0.6)]"
          >
            <div className="relative aspect-[16/9] w-full overflow-hidden rounded-lg bg-[#03131F]">
              <Image
                src="/assets/landing/studio-timeline.png"
                alt={isAr ? 'التايم لاين متعدد الطبقات في معجم ستوديو' : 'Muejam Studio multi-layer timeline editor'}
                fill
                sizes="(max-width: 1280px) 100vw, 1240px"
                className="object-cover object-top"
              />
            </div>
            {/* Bottom Spec Ribbon */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-3 px-2 text-[11px] font-mono text-[#E4EBF0]/80">
              <div className="border-t border-[#00A6FB] pt-2">
                <span className="text-[#00A6FB] font-bold block">01</span>
                {isAr ? 'طبقات فيديو وصوت متعددة' : 'Multi-Track Video & Audio'}
              </div>
              <div className="border-t border-[#0A2D47] pt-2">
                <span className="text-[#00A6FB] font-bold block">02</span>
                {isAr ? 'انتقالات وموشن جرافيك' : 'Transitions & Motion Layers'}
              </div>
              <div className="border-t border-[#0A2D47] pt-2">
                <span className="text-[#00A6FB] font-bold block">03</span>
                {isAr ? 'معاينة Canvas مطابقة للتصدير' : 'Canvas Preview / Export Parity'}
              </div>
              <div className="border-t border-[#0A2D47] pt-2">
                <span className="text-[#00A6FB] font-bold block">04</span>
                {isAr ? 'تصدير حتى 4K Ultra HD' : 'Export up to 4K Ultra HD'}
              </div>
            </div>
          </motion.div>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* SCENE 4: SEAMLESS AI PRODUCTION TOOLS (Reference Frame 6)             */}
      {/* Sharp Cyan Top Bar + Asymmetric Wide Real Product Panels              */}
      {/* ===================================================================== */}
      <section className="py-20 sm:py-28 px-4 sm:px-6 lg:px-10 bg-[#03131F] border-b border-[#0A2D47]">
        <div className="max-w-7xl mx-auto space-y-12">
          <div className="text-center max-w-3xl mx-auto space-y-3">
            <h2 className={`text-4xl sm:text-6xl lg:text-[4.6rem] leading-[0.95] text-white ${displayFont}`}>
              {isAr ? 'أدوات الإنتاج الذكية' : 'SEAMLESS AI PRODUCTION'}
            </h2>
            <p className="text-sm text-[#E4EBF0]/75">
              {isAr
                ? 'كل أداة متصلة مباشرة بالاستوديو — لقطات حقيقية من الواجهات الفعّالة اليوم.'
                : 'Every tool wired into the same studio workflow — real screenshots from live workspaces.'}
            </p>
          </div>

          {/* Index Selector Strip */}
          <div className="flex flex-wrap justify-center gap-2">
            {productionTools.map((tool, i) => {
              const active = i === activeToolIdx;
              return (
                <button
                  key={tool.id}
                  type="button"
                  onClick={() => setActiveToolIdx(i)}
                  className={`px-3.5 py-2 text-xs font-extrabold uppercase tracking-wider border transition ${
                    active
                      ? 'bg-[#00A6FB] text-[#03131F] border-[#00A6FB]'
                      : 'bg-[#0A1C29] text-[#E4EBF0]/80 border-[#0A2D47] hover:border-[#00A6FB]/60 hover:text-white'
                  }`}
                >
                  {isAr ? tool.tagAr : tool.tagEn}
                </button>
              );
            })}
          </div>

          {/* Asymmetric 2-Panel Editorial Layout (Featured Wide + Secondary Preview) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {(() => {
              const current = productionTools[activeToolIdx];
              const nextTool = productionTools[(activeToolIdx + 1) % productionTools.length];
              return (
                <>
                  <motion.div
                    key={current.id}
                    initial={prefersReducedMotion ? false : { opacity: 0, y: 14 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.35 }}
                    className="lg:col-span-8 bg-[#0A1C29] border border-[#0A2D47] overflow-hidden flex flex-col"
                  >
                    <div className="h-2 w-full bg-[#00A6FB]" />
                    <div className="relative aspect-[16/10] w-full bg-[#03131F]">
                      <Image
                        src={current.image}
                        alt={isAr ? current.titleAr : current.titleEn}
                        fill
                        sizes="(max-width: 1024px) 100vw, 820px"
                        className="object-cover object-top"
                      />
                    </div>
                    <div className="p-6 sm:p-8 flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-t border-[#0A2D47]">
                      <div className="space-y-2 max-w-xl">
                        <span className="text-[11px] font-mono font-bold text-[#00A6FB]">
                          {isAr ? current.tagAr : current.tagEn}
                        </span>
                        <h3 className={`text-2xl sm:text-3xl text-white ${displayFont}`}>
                          {isAr ? current.titleAr : current.titleEn}
                        </h3>
                        <p className="text-xs sm:text-sm text-[#E4EBF0]/75 leading-relaxed">
                          {isAr ? current.descAr : current.descEn}
                        </p>
                      </div>
                      <Link
                        href={current.href}
                        className="inline-flex items-center gap-2 bg-[#00A6FB] hover:bg-[#0582CA] text-[#03131F] hover:text-white px-5 py-2.5 text-xs font-extrabold uppercase tracking-wider shrink-0 transition"
                      >
                        <span>{isAr ? 'جرب الأداة' : 'OPEN TOOL'}</span>
                        <ArrowIcon className="w-3.5 h-3.5" />
                      </Link>
                    </div>
                  </motion.div>

                  <button
                    type="button"
                    onClick={() => setActiveToolIdx((activeToolIdx + 1) % productionTools.length)}
                    className="lg:col-span-4 text-start bg-[#0A1C29] border border-[#0A2D47] hover:border-[#00A6FB]/60 overflow-hidden flex flex-col transition group"
                  >
                    <div className="h-2 w-full bg-[#0582CA] group-hover:bg-[#00A6FB] transition" />
                    <div className="relative aspect-[16/10] lg:flex-1 w-full bg-[#03131F]">
                      <Image
                        src={nextTool.image}
                        alt={isAr ? nextTool.titleAr : nextTool.titleEn}
                        fill
                        sizes="(max-width: 1024px) 100vw, 400px"
                        className="object-cover object-top opacity-85 group-hover:opacity-100 transition"
                      />
                    </div>
                    <div className="p-6 border-t border-[#0A2D47] space-y-2">
                      <span className="text-[11px] font-mono text-[#00A6FB]">
                        {isAr ? 'الأداة التالية ←' : 'NEXT TOOL →'}
                      </span>
                      <h4 className={`text-xl text-white ${displayFont}`}>
                        {isAr ? nextTool.titleAr : nextTool.titleEn}
                      </h4>
                      <p className="text-xs text-[#E4EBF0]/65 line-clamp-2">
                        {isAr ? nextTool.descAr : nextTool.descEn}
                      </p>
                    </div>
                  </button>
                </>
              );
            })()}
          </div>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* SCENE 5: EDITORIAL USE CASES (Reference Frame 7 — Sharp Contrast      */}
      {/* Columns in Original Cyan + Crisp White + Deep Navy, NO FAKE REVIEWS)  */}
      {/* ===================================================================== */}
      <section className="py-20 sm:py-28 px-4 sm:px-6 lg:px-10 bg-[#0A1C29] border-b border-[#0A2D47]">
        <div className="max-w-7xl mx-auto space-y-12">
          <div className="text-center space-y-2">
            <h2 className={`text-4xl sm:text-6xl leading-[0.95] text-white ${displayFont}`}>
              {isAr ? 'مُصمّم لكل فريق ومبدع' : 'BUILT FOR REAL CREATORS'}
            </h2>
            <p className="text-xs sm:text-sm text-[#E4EBF0]/70">
              {isAr
                ? 'مسارات عمل فعلية مدعومة بأدوات معجم ستوديو المتاحة اليوم.'
                : 'Practical production workflows backed by real Muejam Studio capabilities.'}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-0 border border-[#0A2D47]">
            {useCaseCards.map((card) => (
              <div
                key={card.roleEn}
                className={`p-7 sm:p-9 min-h-[320px] flex flex-col justify-between ${
                  card.featured
                    ? 'bg-[#00A6FB] text-[#03131F]'
                    : 'bg-[#E4EBF0] text-[#03131F] border-t md:border-t-0 md:border-s border-[#03131F]/15'
                }`}
              >
                <div className="space-y-2">
                  <div className={`text-2xl sm:text-3xl ${displayFont}`}>
                    {isAr ? card.roleAr : card.roleEn}
                  </div>
                  <div className="text-[11px] font-mono font-bold opacity-80">
                    {isAr ? card.tagAr : card.tagEn}
                  </div>
                </div>

                <p className="text-sm font-medium leading-relaxed pt-10">
                  {isAr ? card.bodyAr : card.bodyEn}
                </p>
              </div>
            ))}
          </div>

          {/* YouTube Integration Strip */}
          <div className="bg-[#03131F] border border-[#0A2D47] p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="space-y-2 max-w-2xl">
              <div className="inline-flex items-center gap-2 text-xs font-mono font-bold text-[#00A6FB]">
                <Tv className="w-4 h-4" />
                <span>{isAr ? 'YOUTUBE CREATOR INTEGRATION' : 'YOUTUBE CREATOR INTEGRATION'}</span>
              </div>
              <h3 className={`text-2xl sm:text-3xl text-white ${displayFont}`}>
                {isAr ? 'ربط مباشر وآمن مع قناتك على YOUTUBE' : 'DIRECT, ENCRYPTED YOUTUBE PUBLISHING'}
              </h3>
              <p className="text-xs sm:text-sm text-[#E4EBF0]/75 leading-relaxed">
                {isAr
                  ? 'مصادقة Google OAuth بأقل صلاحيات (youtube.upload و youtube.readonly)، تشفير AES-256-GCM على الخادم، وتحكم كامل بالخصوصية قبل النشر.'
                  : 'Minimal-scope Google OAuth (youtube.upload & youtube.readonly), AES-256-GCM server-side token encryption, and Private/Unlisted/Public controls.'}
              </p>
            </div>
            <Link
              href={`/${locale}/youtube`}
              className="inline-flex items-center gap-2 border border-[#00A6FB] text-[#00A6FB] hover:bg-[#00A6FB] hover:text-[#03131F] px-5 py-3 text-xs font-extrabold uppercase tracking-wider shrink-0 transition"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>{isAr ? 'مساحة عمل YouTube' : 'YOUTUBE WORKSPACE'}</span>
            </Link>
          </div>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* SCENE 6: CINEMATIC DEMO & WORKFLOW STRIP (Reference Frame 8)          */}
      {/* Full-Bleed Dark Stage + Flip-Tile Workflow Sequence                   */}
      {/* ===================================================================== */}
      <section className="relative py-24 sm:py-32 px-4 sm:px-6 lg:px-10 bg-[#082D47] border-b border-[#0A2D47] overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(0,166,251,0.18),transparent_65%)]"
        />
        <div className="relative max-w-5xl mx-auto text-center space-y-8">
          <h2 className={`text-5xl sm:text-7xl lg:text-[6rem] leading-[0.92] text-white ${displayFont}`}>
            {isAr ? 'جرّب معجم ستوديو' : 'DEMO MUEJAM STUDIO'}
          </h2>
          <p className="text-sm sm:text-base text-[#E4EBF0]/85 max-w-xl mx-auto">
            {isAr
              ? 'من الفكرة الأولى وحتى الفيديو النهائي الجاهز للنشر — في مسار عمل واحد متكامل.'
              : 'From your first brief to a finished export — one connected studio pipeline.'}
          </p>

          <div>
            <Link
              href={`/${locale}/demo`}
              className="inline-flex items-center gap-2 bg-[#00A6FB] hover:bg-[#0582CA] text-[#03131F] hover:text-white px-8 py-4 text-sm font-extrabold uppercase tracking-wider transition"
            >
              <span>{isAr ? 'افتح الاستوديو الآن' : 'TRY STUDIO DEMO'}</span>
              <ArrowIcon className="w-4 h-4" />
            </Link>
          </div>

          {/* Flip-Tile Pipeline Sequence (Inspired by Frame 8 — real stages, zero fake stats) */}
          <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5 pt-4 max-w-4xl mx-auto">
            {workflowStages.map((stage, idx) => (
              <div
                key={stage}
                className="bg-[#03131F] border border-[#00A6FB]/30 py-4 px-2 flex flex-col items-center justify-center gap-1"
              >
                <span className="font-mono text-[10px] text-[#00A6FB]">0{idx + 1}</span>
                <span className={`text-lg sm:text-xl text-white ${displayFont}`}>{stage}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* SCENE 7: REAL PRICING (CONNECTED TO @/constants/plans)                */}
      {/* ===================================================================== */}
      <section className="py-20 sm:py-28 px-4 sm:px-6 lg:px-10 bg-[#03131F] border-b border-[#0A2D47]">
        <div className="max-w-7xl mx-auto space-y-10">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
            <div className="space-y-2">
              <span className="text-xs font-mono font-bold text-[#00A6FB] uppercase">
                {isAr ? 'الباقات الرسمية' : 'TRANSPARENT PRICING'}
              </span>
              <h2 className={`text-4xl sm:text-6xl leading-[0.95] text-white ${displayFont}`}>
                {isAr ? 'ابدأ مجاناً وتوسّع بثقة' : 'START FREE. SCALE ON DEMAND.'}
              </h2>
            </div>

            <div className="inline-flex border border-[#0A2D47] bg-[#0A1C29] p-1 text-xs self-start">
              <button
                type="button"
                onClick={() => setBillingCycle('monthly')}
                className={`px-4 py-2 font-bold uppercase tracking-wider transition ${
                  billingCycle === 'monthly' ? 'bg-[#00A6FB] text-[#03131F]' : 'text-[#E4EBF0]/75'
                }`}
              >
                {isAr ? 'شهري' : 'Monthly'}
              </button>
              <button
                type="button"
                onClick={() => setBillingCycle('yearly')}
                className={`px-4 py-2 font-bold uppercase tracking-wider transition ${
                  billingCycle === 'yearly' ? 'bg-[#00A6FB] text-[#03131F]' : 'text-[#E4EBF0]/75'
                }`}
              >
                {isAr ? 'سنوي' : 'Yearly'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
            {publicPlans.map((plan) => {
              const priceEgp = billingCycle === 'yearly' ? plan.priceYearly.egp : plan.priceMonthly.egp;
              const priceUsd = billingCycle === 'yearly' ? plan.priceYearly.usd : plan.priceMonthly.usd;
              const label = PLAN_NAMES[plan.id]?.[isAr ? 'ar' : 'en'] || plan.id;
              return (
                <div
                  key={plan.id}
                  className={`border p-5 flex flex-col justify-between space-y-6 ${
                    plan.highlighted
                      ? 'border-[#00A6FB] bg-[#082D47]'
                      : 'border-[#0A2D47] bg-[#0A1C29]'
                  }`}
                >
                  <div className="space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className={`text-xl text-white ${displayFont}`}>{label}</h3>
                      {plan.highlighted && (
                        <span className="bg-[#00A6FB] text-[#03131F] px-2 py-0.5 text-[10px] font-extrabold uppercase">
                          {isAr ? 'موصى به' : 'POPULAR'}
                        </span>
                      )}
                    </div>
                    <div>
                      <div className="text-2xl font-extrabold font-mono text-white tabular-nums">
                        {priceEgp.toLocaleString('en-US')}{' '}
                        <span className="text-xs text-[#00A6FB]">EGP</span>
                      </div>
                      <div className="text-[11px] font-mono text-[#E4EBF0]/60">
                        {priceUsd > 0 ? `$${priceUsd} / ` : ''}
                        {billingCycle === 'yearly' ? (isAr ? 'سنة' : 'year') : isAr ? 'شهر' : 'month'}
                      </div>
                    </div>
                    <ul className="space-y-2 text-xs text-[#E4EBF0]/85 border-t border-white/10 pt-3">
                      <li className="flex items-center gap-2">
                        <Check className="w-3.5 h-3.5 text-[#00A6FB] shrink-0" />
                        <span className="font-mono">{plan.monthlyCredits.toLocaleString('en-US')}</span>
                        <span>{isAr ? 'رصيد شهرياً' : 'credits/mo'}</span>
                      </li>
                      <li className="flex items-center gap-2">
                        <Check className="w-3.5 h-3.5 text-[#00A6FB] shrink-0" />
                        <span>{QUALITY_LABELS[plan.exportQuality] || plan.exportQuality}</span>
                      </li>
                      <li className="flex items-center gap-2">
                        <Check className="w-3.5 h-3.5 text-[#00A6FB] shrink-0" />
                        <span className="font-mono">{plan.teamAccounts}</span>
                        <span>{isAr ? 'حساب' : plan.teamAccounts > 1 ? 'seats' : 'seat'}</span>
                      </li>
                    </ul>
                  </div>

                  <Link
                    href={
                      plan.priceMonthly.egp === 0
                        ? `/${locale}/register`
                        : `/${locale}/checkout?plan_id=${plan.id}&cycle=${billingCycle}`
                    }
                    className={`w-full text-center py-2.5 text-xs font-extrabold uppercase tracking-wider transition ${
                      plan.highlighted
                        ? 'bg-[#00A6FB] hover:bg-[#0582CA] text-[#03131F] hover:text-white'
                        : 'border border-[#00A6FB]/50 text-[#E4EBF0] hover:bg-[#00A6FB] hover:text-[#03131F]'
                    }`}
                  >
                    {plan.priceMonthly.egp === 0
                      ? isAr ? 'ابدأ مجاناً' : 'START FREE'
                      : isAr ? 'اختر الباقة' : 'CHOOSE PLAN'}
                  </Link>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* SCENE 8: HIGH-CONTRAST FAQ BARS (Reference Frame 9)                   */}
      {/* ===================================================================== */}
      <section className="py-20 sm:py-28 px-4 sm:px-6 lg:px-10 bg-[#0A1C29] border-b border-[#0A2D47]">
        <div className="max-w-4xl mx-auto space-y-4">
          <div className="mb-8 space-y-1">
            <span className="text-xs font-mono font-bold text-[#00A6FB]">FAQ</span>
            <h2 className={`text-4xl sm:text-5xl text-white ${displayFont}`}>
              {isAr ? 'الأسئلة الشائعة' : 'FREQUENTLY ASKED'}
            </h2>
          </div>

          {faqs.map((item, idx) => {
            const isOpen = openFaq === idx;
            return (
              <div
                key={item.qEn}
                className="bg-[#03131F] border border-[#0A2D47] overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => setOpenFaq(isOpen ? null : idx)}
                  className="w-full flex items-center justify-between gap-4 px-5 py-4 text-start"
                >
                  <span className={`text-base sm:text-xl text-white ${displayFont}`}>
                    {isAr ? item.qAr : item.qEn}
                  </span>
                  <span className="h-8 w-8 shrink-0 bg-[#00A6FB] text-[#03131F] flex items-center justify-center">
                    {isOpen ? <Minus className="w-4 h-4 stroke-[3]" /> : <Plus className="w-4 h-4 stroke-[3]" />}
                  </span>
                </button>
                {isOpen && (
                  <div className="px-5 pb-5 pt-1 text-xs sm:text-sm text-[#E4EBF0]/80 leading-relaxed border-t border-[#0A2D47]">
                    {isAr ? item.aAr : item.aEn}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* ===================================================================== */}
      {/* SCENE 9: MONUMENTAL WORDMARK FINAL STATEMENT (Reference Frame 10)     */}
      {/* ===================================================================== */}
      <section className="pt-16 pb-10 px-4 sm:px-6 lg:px-10 bg-[#03131F]">
        <div className="max-w-7xl mx-auto space-y-10">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 border-b border-[#0A2D47] pb-10">
            <p className="text-sm text-[#E4EBF0]/75 max-w-md leading-relaxed">
              {isAr
                ? 'منصة معجم ستوديو لإنتاج ومونتاج الفيديو بالذكاء الاصطناعي — أدوات حقيقية لصنّاع المحتوى والفرق الحديثة.'
                : 'Edit and produce videos effortlessly with AI voiceovers, captions, motion templates, and a full multi-layer timeline.'}
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <Link
                href={`/${locale}/register`}
                className="inline-flex items-center gap-2 bg-[#00A6FB] hover:bg-[#0582CA] text-[#03131F] hover:text-white px-7 py-3.5 text-xs font-extrabold uppercase tracking-wider transition"
              >
                <span>{isAr ? 'ابدأ الإنشاء مجاناً' : 'START CREATING FREE'}</span>
                <ArrowIcon className="w-4 h-4" />
              </Link>
              <Link
                href={`/${locale}/pricing`}
                className="inline-flex items-center gap-2 border border-[#0A2D47] hover:border-[#00A6FB] text-[#E4EBF0] px-6 py-3.5 text-xs font-extrabold uppercase tracking-wider transition"
              >
                <span>{isAr ? 'عرض الباقات' : 'VIEW PRICING'}</span>
              </Link>
            </div>
          </div>

          <div
            className={`text-[18vw] sm:text-[13vw] leading-[0.82] text-[#00A6FB] select-none tracking-tight ${displayFont}`}
          >
            {isAr ? 'معجم.' : 'MUEJAM.'}
          </div>
        </div>
      </section>
    </div>
  );
}
