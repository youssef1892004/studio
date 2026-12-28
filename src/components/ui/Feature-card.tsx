"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  FaVolumeUp,
  FaClosedCaptioning,
  FaLayerGroup,
  FaImage,
  FaMusic,
  FaMicrophoneAlt,
} from "react-icons/fa";
import type { IconType } from "react-icons";
import { useLanguage } from "@/contexts/LanguageContext";

type Feature = {
  id: number;
  title: string;
  description: string;
  icon: IconType;
  tags: string[];
  image: string;
  href: string;
};

type FeatureCardProps = {
  feature: Feature;
  isActive: boolean;
  isCompact?: boolean;
  onActivate: () => void;
};

function FeatureCard({
  feature,
  isActive,
  isCompact = false,
  onActivate,
}: FeatureCardProps) {
  const Icon = feature.icon;
  const { locale } = useLanguage();
  const isAr = locale === "ar";

  return (
    <div
      onMouseEnter={onActivate}
      onClick={onActivate}
      className={`w-full rounded-[30px] bg-slate-100/20 border border-slate-500 px-4 md:px-6 transition-all duration-300 hover:shadow-[0_25px_70px_rgba(0,0,0,0.22)] hover:-translate-y-1 cursor-pointer
        ${isCompact ? "py-5" : "py-6"}
        ${isActive ? "shadow-[0_20px_60px_rgba(0,0,0,0.22)] border-sky-400/70" : "shadow-none"}
        ${isAr ? "text-right" : "text-left"}`}
    >
      <div className="flex items-start gap-4">
        <div className="hidden sm:flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#0b2f4a] text-sky-300">
          <Icon size={17} />
        </div>

        <div className="flex-1 min-w-0">
          <h3 className="font-semibold text-[#E4EBF0] leading-tight mb-3 text-xl">
            {feature.title}
          </h3>

          <div
            className={`grid transition-all duration-500 ease-in-out ${
              isActive
                ? "grid-rows-[1fr] opacity-100 mt-4"
                : "grid-rows-[0fr] opacity-0 mt-0"
            }`}
          >
            <div className="overflow-hidden">
              <div className="relative w-full aspect-[16/10] rounded-2xl overflow-hidden mb-4 border border-white/15 bg-[#03131F]">
                <Image
                  src={feature.image}
                  alt={feature.title}
                  fill
                  sizes="(max-width: 1024px) 100vw, 380px"
                  className="object-cover object-top"
                />
              </div>
              <p className="text-sm md:text-base leading-relaxed text-[#E0E0E0] mb-3">
                {feature.description}
              </p>
              <Link
                href={feature.href}
                onClick={(e) => e.stopPropagation()}
                className="inline-flex items-center text-xs font-bold text-sky-300 hover:text-white transition-colors"
              >
                {isAr ? "افتح الأداة ←" : "Open tool →"}
              </Link>
            </div>
          </div>

          <div className={`flex flex-wrap gap-2 transition-all duration-500 ${isActive ? "mt-5" : "mt-4"}`}>
            {feature.tags.map((tag) => (
              <span
                key={tag}
                className="inline-flex items-center rounded-full bg-slate-100/20 border border-slate-400 px-2.5 py-0.5 text-xs md:text-sm text-white"
              >
                {tag}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export function Features() {
  const [activeId, setActiveId] = useState<number>(1);
  const { locale } = useLanguage();
  const isAr = locale === "ar";

  const features: Feature[] = [
    {
      id: 1,
      title: isAr ? "التعليق الصوتي عبر ElevenLabs" : "ElevenLabs AI Voiceover",
      description: isAr
        ? "تصفح مكتبة الأصوات العربية والمصرية والإنجليزية، استمع للمعاينة الفورية، واضبط الثبات والتشابه والأسلوب وسرعة الإلقاء."
        : "Browse Arabic, Egyptian, and English ElevenLabs voices with audio previews and full stability, similarity, style, and speed controls.",
      icon: FaVolumeUp,
      tags: isAr ? ["أصوات عربية ومصرية", "معاينة فورية", "ElevenLabs"] : ["Arabic & Egyptian", "Voice Previews", "ElevenLabs"],
      image: "/assets/landing/tool-voiceover.png",
      href: `/${locale}/tools/tts-voiceover`,
    },
    {
      id: 2,
      title: isAr ? "قوالب الكابشن التلقائي وSRT" : "Auto Captions & SRT Templates",
      description: isAr
        ? "5 قوالب كابشن رسمية مع مزامنة الكلمات من النص المباشر أو عبر تفريغ الصوت، وتصدير ملف SRT جاهز."
        : "5 official Studio caption templates with word synchronization from script text or uploaded audio, plus instant SRT export.",
      icon: FaClosedCaptioning,
      tags: isAr ? ["5 قوالب رسمية", "مزامنة الكلمة", "تصدير SRT"] : ["5 Templates", "Word-Sync", "SRT Export"],
      image: "/assets/landing/tool-auto-captions.png",
      href: `/${locale}/tools/auto-captions`,
    },
    {
      id: 3,
      title: isAr ? "مكتبة مشاهد الحركة (32 قالباً)" : "32 Live Motion Scene Templates",
      description: isAr
        ? "تصفح 32 قالب موشن جرافيك حياً على محرك Canvas وعدّل العناوين والألوان والأبعاد (16:9 و9:16 و1:1) فورياً."
        : "Explore 32 live Canvas motion templates and customize headlines, palettes, and 16:9 / 9:16 / 1:1 layouts with timeline scrubbing.",
      icon: FaLayerGroup,
      tags: isAr ? ["32 قالباً حياً", "معاينة Canvas", "16:9 / 9:16"] : ["32 Templates", "Live Canvas", "16:9 / 9:16"],
      image: "/assets/landing/tool-motion-scenes.png",
      href: `/${locale}/tools/motion-scenes`,
    },
    {
      id: 4,
      title: isAr ? "توليد الصور بالذكاء الاصطناعي" : "AI Image Generator (FLUX.2)",
      description: isAr
        ? "ولّد صوراً مخصصة لمشاهدك عبر FLUX.2 Klein 4B مع 6 أنماط فنية و5 نسب أبعاد وحفظ تلقائي في معرض المشروع."
        : "Create custom visuals with FLUX.2 Klein 4B across 6 artistic styles and 5 aspect ratios, saved straight to your project gallery.",
      icon: FaImage,
      tags: isAr ? ["FLUX.2 Klein 4B", "6 أنماط", "5 أبعاد"] : ["FLUX.2 Klein 4B", "6 Styles", "5 Aspect Ratios"],
      image: "/assets/landing/tool-image-generator.png",
      href: `/${locale}/tools/ai-image`,
    },
    {
      id: 5,
      title: isAr ? "وسائط Pixabay والمؤثرات الصوتية" : "Pixabay Stock Media & SFX",
      description: isAr
        ? "ابحث عن صور وفيديوهات Pixabay المرخصة والمؤثرات الصوتية مع معاينة فورية وحفظ مباشر في حسابك."
        : "Search licensed Pixabay photos, video clips, and sound effects with instant audio previews and account saving.",
      icon: FaMusic,
      tags: isAr ? ["صور وفيديو Pixabay", "مؤثرات صوتية", "مرخصة"] : ["Pixabay Photo/Video", "SFX Search", "Licensed"],
      image: "/assets/landing/tool-stock-sfx.png",
      href: `/${locale}/tools/stock-sfx`,
    },
    {
      id: 6,
      title: isAr ? "تفريغ الصوت إلى نص (STT)" : "Audio & Video Transcription (STT)",
      description: isAr
        ? "ارفع ملفات MP3 أو WAV أو MP4 لتحصل على نص دقيق بتوقيتات الكلمات جاهز للنسخ والتصدير بصيغتي TXT وSRT."
        : "Upload MP3, WAV, or MP4 recordings to get accurate timestamped transcripts ready to export as TXT or SRT.",
      icon: FaMicrophoneAlt,
      tags: isAr ? ["عربي وإنجليزي", "TXT & SRT", "سجل محفوظ"] : ["Arabic & English", "TXT & SRT", "Saved History"],
      image: "/assets/landing/tool-transcription.png",
      href: `/${locale}/tools/stt-transcript`,
    },
  ];

  return (
    <section
      id="features"
      dir={isAr ? "rtl" : "ltr"}
      className="relative overflow-hidden px-8 py-20 md:px-16 lg:px-20 scroll-mt-24"
    >
      <div className="relative mx-auto max-w-6xl">
        <div className="mb-14 text-center space-y-3">
          <h2 className="text-4xl md:text-5xl font-semibold text-white">
            {isAr ? "مزايا وأدوات حقيقية داخل الاستوديو" : "Real Capabilities Built Into Studio"}
          </h2>
          <p className="text-slate-300 text-sm md:text-base max-w-2xl mx-auto">
            {isAr
              ? "اضغط أو مرّر على أي أداة لمشاهدة لقطتها الحقيقية من داخل معجم ستوديو."
              : "Hover or click any tool below to preview its real Muejam Studio interface."}
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 lg:gap-7 items-start pt-4">
          {features.map((feature, index) => (
            <div key={feature.id} className="flex flex-col">
              <FeatureCard
                feature={feature}
                isActive={activeId === feature.id}
                isCompact={index === 4}
                onActivate={() => setActiveId(feature.id)}
              />
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
