"use client";

import React from "react";
import { Translations } from "./types";
import { useLanguage } from "@/contexts/LanguageContext";
import { Mic, Video, Smartphone, Instagram, Sparkles, ArrowRight } from "lucide-react";

function YouTubeBrandIcon({ className = "w-5 h-5" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor">
      <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
    </svg>
  );
}

function TikTokBrandIcon({ className = "w-5 h-5" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor">
      <path d="M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.24 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z" />
    </svg>
  );
}

export interface CreationCategory {
  id: string;
  wizardType: string;
  titleAr: string;
  titleEn: string;
  descAr: string;
  descEn: string;
  aspectRatio: string;
  icon: React.ReactNode;
  accentColor: string;
  badgeAr?: string;
  badgeEn?: string;
}

export function PopularFeaturesHero({
  t,
  onQuickAction,
}: {
  t: Translations;
  onQuickAction: (action: string) => void;
}) {
  const { locale } = useLanguage();
  const isAr = locale === "ar";

  const categories: CreationCategory[] = [
    {
      id: "youtube",
      wizardType: "content_creator",
      titleAr: "فيديو YouTube عريض",
      titleEn: "YouTube Video (16:9)",
      descAr: "إنتاج مقاطع فيديو أفقية كاملة مع دعم النشر المباشر للقناة",
      descEn: "Full landscape videos with direct channel publishing support",
      aspectRatio: "16:9",
      icon: <YouTubeBrandIcon className="w-5 h-5 text-red-500" />,
      accentColor: "hover:border-red-500/40 hover:bg-red-500/5",
      badgeAr: "مباشر للنشر",
      badgeEn: "Direct Publish",
    },
    {
      id: "tiktok",
      wizardType: "content_creator",
      titleAr: "تيك توك وReels رأسي",
      titleEn: "TikTok & Reels (9:16)",
      descAr: "مقاطع رأسية سريعة مع ترجمات وتأثيرات بصرية جذابة",
      descEn: "Vertical short-form video with kinetic captions & effects",
      aspectRatio: "9:16",
      icon: <TikTokBrandIcon className="w-5 h-5 text-cyan-400" />,
      accentColor: "hover:border-cyan-500/40 hover:bg-cyan-500/5",
      badgeAr: "الأكثر طلباً",
      badgeEn: "Trending",
    },
    {
      id: "instagram",
      wizardType: "content_creator",
      titleAr: "منشور Instagram مربع",
      titleEn: "Instagram Square (1:1)",
      descAr: "تنسيق متوازن للمنشورات ومقاطع الترويج عبر شبكات التواصل",
      descEn: "Balanced 1:1 format optimized for feeds and promo clips",
      aspectRatio: "1:1",
      icon: <Instagram className="w-5 h-5 text-pink-500" />,
      accentColor: "hover:border-pink-500/40 hover:bg-pink-500/5",
    },
    {
      id: "podcast",
      wizardType: "marketer",
      titleAr: "صوتيات وبودكاست",
      titleEn: "Voiceover & Podcast",
      descAr: "توليد تعليق صوتي بالذكاء الاصطناعي مع تدفقات متعددة",
      descEn: "AI multi-speaker voice synthesis with waveform visualization",
      aspectRatio: "Audio",
      icon: <Mic className="w-5 h-5 text-purple-400" />,
      accentColor: "hover:border-purple-500/40 hover:bg-purple-500/5",
    },
  ];

  return (
    <div className="mb-10">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 mb-5">
        <div>
          <h2 className="text-xl sm:text-2xl font-black text-slate-100 tracking-tight flex items-center gap-2">
            <span>{isAr ? "إنشاء محتوى جديد" : "Create New Content"}</span>
            <Sparkles className="w-4 h-4 text-primary" />
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            {isAr
              ? "اختر قالباً جاهزاً ومُحسناً للمنصة المستهدفة لبدء مشروعك فوراً"
              : "Choose an optimized format preset for your target destination"}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {categories.map((cat) => (
          <button
            key={cat.id}
            type="button"
            onClick={() => onQuickAction(cat.wizardType)}
            className={`p-4 sm:p-5 rounded-2xl border border-slate-800/90 bg-slate-900/50 text-right transition-all duration-200 flex flex-col justify-between group cursor-pointer hover:-translate-y-1 hover:shadow-xl ${cat.accentColor}`}
          >
            <div>
              <div className="flex items-center justify-between mb-3.5">
                <div className="w-10 h-10 rounded-xl bg-slate-800/90 border border-slate-700/80 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                  {cat.icon}
                </div>

                <div className="flex items-center gap-1.5">
                  {cat.badgeAr && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-800 border border-slate-700 text-slate-300">
                      {isAr ? cat.badgeAr : cat.badgeEn}
                    </span>
                  )}
                  <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-md bg-blue-500/10 border border-blue-500/20 text-blue-400">
                    {cat.aspectRatio}
                  </span>
                </div>
              </div>

              <h3 className="font-bold text-sm text-slate-100 group-hover:text-white transition-colors mb-1.5">
                {isAr ? cat.titleAr : cat.titleEn}
              </h3>

              <p className="text-xs text-slate-400 leading-relaxed line-clamp-2">
                {isAr ? cat.descAr : cat.descEn}
              </p>
            </div>

            <div className="mt-4 pt-3 border-t border-slate-800/60 flex items-center justify-between text-xs text-slate-400 group-hover:text-primary transition-colors">
              <span className="font-semibold text-[11px]">{isAr ? "بدء المشروع" : "Start Project"}</span>
              <ArrowRight className={`w-3.5 h-3.5 transform group-hover:translate-x-[-2px] transition-transform ${isAr ? "rotate-180" : ""}`} />
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}
