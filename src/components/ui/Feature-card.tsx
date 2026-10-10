"use client";

import { useState } from "react";
import Image from "next/image";
import { FaLayerGroup, FaVolumeUp, FaPalette, FaMagic } from "react-icons/fa";
import type { IconType } from "react-icons";
import { useLanguage } from "@/contexts/LanguageContext";

type Feature = {
  id: number;
  title: string;
  description: string;
  icon: IconType;
  tags: string[];
  image?: string;
};

type FeatureCardProps = {
  feature: Feature;
  isActive: boolean;
  isCompact?: boolean;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
};

function FeatureCard({
  feature,
  isActive,
  isCompact = false,
  onMouseEnter,
  onMouseLeave,
}: FeatureCardProps) {
  const Icon = feature.icon;
  const { locale } = useLanguage();

  return (
    <div
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      className={`w-full rounded-[30px] bg-slate-100/20 border border-slate-500 text-left px-4 md:px-6 transition-all duration-300 hover:shadow-[0_25px_70px_rgba(0,0,0,0.22)] hover:-translate-y-2 cursor-default
                ${isCompact ? "py-4" : "py-6"}
                ${isActive ? "shadow-[0_20px_60px_rgba(0,0,0,0.18)]" : "shadow-none"}
                ${locale === "ar" ? "text-right" : "text-left"}`}
    >
      <div className="flex items-start gap-4">
        <div className="hidden sm:flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#0b2f4a] text-white">
          <Icon size={18} />
        </div>

        <div className="flex-1 md:text-lg">
          <h3
            className={`font-semibold text-[#E4EBF0] leading-tight mb-4 ${
              isCompact ? "text-xl" : "text-xl "
            }`}
          >
            {feature.title}
          </h3>

          <div
            className={`grid transition-all duration-500 ease-in-out ${
              isActive
                ? "grid-rows-[1fr] opacity-100 mt-6"
                : "grid-rows-[0fr] opacity-0 mt-0"
            }`}
          >
            <div className="overflow-hidden">
              {feature.image && (
                <Image
                  src={feature.image}
                  alt={feature.title}
                  width={600}
                  height={340}
                  loading="lazy"
                  className="w-full h-auto rounded-2xl mb-6 object-cover"
                />
              )}
              <p className="max-w-xl text-base md:text-[18px] leading-relaxed text-[#E0E0E0]">
                {feature.description}
              </p>
            </div>
          </div>

          <div
            className={`flex flex-wrap gap-3 transition-all duration-500 ${isActive ? "mt-8" : "mt-6"}`}
          >
            {feature.tags.map((tag) => (
              <span
                key={tag}
                className="inline-flex items-center rounded-full bg-slate-100/20 border border-slate-400 px-2 py-1 text-sm md:text-base text-white"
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
  const [activeId, setActiveId] = useState<number>(0);
  const { t } = useLanguage();

  const features: Feature[] = [
    {
      id: 1,
      title: t.features.items["1"].title,
      description: t.features.items["1"].description,
      icon: FaLayerGroup,
      tags: t.features.items["1"].tags,
      image: "/feature.png",
    },
    {
      id: 2,
      title: t.features.items["2"].title,
      description: t.features.items["2"].description,
      icon: FaVolumeUp,
      tags: t.features.items["2"].tags,
      image: "/feature.png",
    },
    {
      id: 3,
      title: t.features.items["3"].title,
      description: t.features.items["3"].description,
      icon: FaPalette,
      tags: t.features.items["3"].tags,
      image: "/feature.png",
    },
    {
      id: 4,
      title: t.features.items["4"].title,
      description: t.features.items["4"].description,
      icon: FaMagic,
      tags: t.features.items["4"].tags,
      image: "/feature.png",
    },
    {
      id: 5,
      title: t.features.items["5"].title,
      description: t.features.items["5"].description,
      icon: FaLayerGroup,
      tags: t.features.items["5"].tags,
      image: "/feature.png",
    },
    {
      id: 6,
      title: t.features.items["6"].title,
      description: t.features.items["6"].description,
      icon: FaMagic,
      tags: t.features.items["6"].tags,
      image: "/feature.png",
    },
  ];

  // Reorder for the single grid so it matches the desktop columns and reads left to right
  // Column 1: f0, f3
  // Column 2: f1, f4
  // Column 3: f2, f5
  const gridFeatures = [
    features[0],
    features[1],
    features[2],
    features[3],
    features[4],
    features[5],
  ];

  return (
    <section className="relative overflow-hidden px-8 py-20 md:px-16 lg:px-20">
      <div className="relative mx-auto max-w-6xl">
        <div className="mb-14 text-center">
          <h2 className="text-4xl md:text-5xl font-semibold text-white">
            {t.features.title}
          </h2>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 lg:gap-7 items-start pt-10">
          {gridFeatures.map((feature, index) => {
            // Make the center-bottom item compact
            const isCenterBottom = index === 4;
            // Add specific column spacing or alignment if needed, though grid handles it naturally

            return (
              <div key={feature.id} className="flex flex-col">
                <FeatureCard
                  feature={feature}
                  isActive={activeId === feature.id}
                  isCompact={isCenterBottom}
                  onMouseEnter={() => setActiveId(feature.id)}
                  onMouseLeave={() => setActiveId(0)}
                />
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
