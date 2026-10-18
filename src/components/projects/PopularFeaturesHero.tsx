"use client";

import Image from "next/image";
import { ChevronRight } from "lucide-react";
import { motion } from "framer-motion";
import { Translations } from "./types";

export function MobileQuickActionCard({
  iconSrc,
  label,
  onClick,
}: {
  iconSrc: string;
  label: string;
  onClick: () => void;
}) {
  const getBoxShadow = () => {
    switch (label) {
      case "Instagram":
        return "0px -40px 46.8px -30px #B0408980 inset, 0px -34px 26.7px -15px #FF925C80 inset, 0px -37px 16px -36px #FFFFFF40 inset, 0px -30px 12px -1px #FFE9B12B inset, 0px -1px 10.8px 0px #FFED6633 inset";
      case "Podcast":
        return "0px -40px 46.3px -30px #EE36FF inset, 0px -30px 26.7px -27px #F9BBFF80 inset, 0px -47px 16px -33px #FFFFFFB2 inset, 0px -23px 12px -1px #6F1BFF2B inset, 0px -1px 10.8px 0px #EE36FF33 inset";
      case "YouTube":
        return "0px -30px 46.8px -33px #CD1417CC inset, 0px -34px 26.7px -10px #FF666680 inset, 0px -24px 16.7px -9px #F52222B2 inset, 0px -30px 12px -1px #FF232726 inset, 0px -1px 10.8px 0px #FF826633 inset, -20px -20px 50px 0px #8E2A2A40, 0px 20px 30px 0px #E440434D";
      case "TikTok":
        return "0px -30px 46.8px -33px #144CCD inset, 0px -34px 26.7px -10px #6694FF80 inset, 0px -24px 16.7px -9px #FFFFFFA3 inset, 0px -30px 12px -1px #2365FF26 inset, 0px -1px 10.8px 0px #6694FF33 inset, -20px -20px 50px 0px #2A5E8E40, 0px 20px 30px 0px #4064E44D";
      default:
        return "0px -30px 46.8px -33px rgba(255,255,255,0.4) inset";
    }
  };

  return (
    <button
      onClick={onClick}
      className={`
                relative group
                flex flex-col items-center justify-center
                p-6 sm:p-8 rounded-[2.5rem]
                bg-[#1e2029]
                transition-all duration-300
                hover:scale-[1.03] hover:-translate-y-1
                overflow-visible
                aspect-[4/3]
                w-full
            `}
      style={{ boxShadow: getBoxShadow() }}
    >
      <div className="relative z-10 flex flex-col items-center gap-4">
        <div className="w-14 h-14 relative flex items-center justify-center transition-transform duration-300 group-hover:scale-110">
          <img
            src={iconSrc}
            alt={label}
            className="w-full h-full object-contain"
          />
        </div>
        <span className="font-medium text-white text-sm sm:text-base tracking-wide drop-shadow-md">
          {label}
        </span>
      </div>
    </button>
  );
}

export function DesktopFeatureCard({
  imageSrc,
  title,
  subtitle,
  onClick,
  index,
}: {
  imageSrc: string;
  title: string;
  subtitle: string;
  onClick: () => void;
  index: number;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.1 }}
      onClick={onClick}
      className="group cursor-pointer bg-[#E4EBF033] border-[1px] border-slate-500 rounded-[8px] p-3 transition-all duration-300 hover:shadow-2xl hover:shadow-[#00A6FB]/5 flex flex-col gap-3 w-[238px] h-[159px]"
    >
      <div className="rounded-[8px] overflow-hidden flex-1 bg-transparent relative">
        <Image
          src={imageSrc}
          alt={title}
          fill
          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0f172a]/80 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300"></div>
      </div>
      <div className="flex items-center justify-between px-1 pb-1">
        <div className="flex flex-col">
          <span className="text-slate-200 font-semibold text-sm transition-colors group-hover:text-white">
            {title}
          </span>
          <span className="text-slate-400 text-xs">{subtitle}</span>
        </div>
        <div className="w-8 h-8 rounded-full flex items-center justify-center bg-[#334155]/30 group-hover:bg-[#00A6FB] group-hover:text-white text-slate-400 transition-all duration-300">
          <ChevronRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
        </div>
      </div>
    </motion.div>
  );
}

export function PopularFeaturesHero({
  t,
  onQuickAction,
}: {
  t: Translations;
  onQuickAction: (action: string) => void;
}) {
  return (
    <div className="mb-16">
      {/* Mobile View */}
      <div className="md:hidden text-center">
        <h1 className="text-3xl font-bold mb-8 text-slate-100">
          {t.projects.whatAreYouCreating}
        </h1>
        <div className="grid grid-cols-2 gap-4 max-w-sm mx-auto px-4">
          <MobileQuickActionCard
            iconSrc="/ix_instagram-logo.svg"
            label="Instagram"
            onClick={() => onQuickAction("content_creator")}
          />
          <MobileQuickActionCard
            iconSrc="/icon-park-outline_voice.svg"
            label="Podcast"
            onClick={() => onQuickAction("marketer")}
          />
          <MobileQuickActionCard
            iconSrc="/proicons_youtube.svg"
            label="YouTube"
            onClick={() => onQuickAction("content_creator")}
          />
          <MobileQuickActionCard
            iconSrc="/streamline-flex_tiktok-logo-remix.svg"
            label="TikTok"
            onClick={() => onQuickAction("content_creator")}
          />
        </div>
      </div>

      {/* Desktop View */}
      <div className="hidden md:block">
        <h1 className="text-4xl font-bold mb-12 text-center text-slate-100">
          Popular Feature
        </h1>
        <div className="flex flex-wrap justify-center gap-4 md:gap-6 mx-auto px-4 sm:px-10">
          <DesktopFeatureCard
            imageSrc="/ai-image-1.png"
            title="Text to speech"
            subtitle="Lorem ipsum dolor sit"
            onClick={() => onQuickAction("content_creator")}
            index={0}
          />
          <DesktopFeatureCard
            imageSrc="/ai-image-2.png"
            title="Edit video"
            subtitle="Lorem ipsum dolor sit"
            onClick={() => onQuickAction("marketer")}
            index={1}
          />
          <DesktopFeatureCard
            imageSrc="/ai-image-3.png"
            title="Text to speech"
            subtitle="Lorem ipsum dolor sit"
            onClick={() => onQuickAction("content_creator")}
            index={2}
          />
          <DesktopFeatureCard
            imageSrc="/ai-image-4.png"
            title="Text to speech"
            subtitle="Lorem ipsum dolor sit"
            onClick={() => onQuickAction("content_creator")}
            index={3}
          />
        </div>
      </div>
    </div>
  );
}
