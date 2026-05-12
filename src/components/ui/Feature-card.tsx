"use client";

import { useState } from "react";
import {
    FaLayerGroup,
    FaVolumeUp,
    FaPalette,
    FaMagic,
} from "react-icons/fa";
import type { IconType } from "react-icons";
import { useLanguage } from "@/contexts/LanguageContext";

type Feature = {
    id: number;
    title: string;
    description: string;
    icon: IconType;
    tags: string[];
};

type FeatureCardProps = {
    feature: Feature;
    isActive: boolean;
    isCompact?: boolean;
    onClick: () => void;
};

function FeatureCard({
    feature,
    isActive,
    isCompact = false,
    onClick,
}: FeatureCardProps) {
    const Icon = feature.icon;
    const { locale } = useLanguage();

    return (
        <button
            type="button"
            onClick={onClick}
            className={`w-full rounded-[30px] bg-[#e7e7e7]  px-4 md:px-6 transition-all duration-300 hover:shadow-[0_25px_70px_rgba(0,0,0,0.22)] hover:-translate-y-2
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
                    className={`font-semibold text-[#0b2f4a] leading-tight mb-4 ${
                    isCompact ? "text-xl" : "text-xl "
                    }`}
                >
                    {feature.title}
                </h3>

                <div
                    className={`overflow-hidden transition-all duration-300 ${
                    isActive ? "max-h-40 opacity-100 mt-6" : "max-h-0 opacity-0 mt-0"
                    }`}
                >
                    <p className="max-w-xl text-base md:text-[18px] leading-relaxed text-[#637a8d]">
                    {feature.description}
                    </p>
                </div>

                <div className="mt-8 flex flex-wrap gap-3">
                    {feature.tags.map((tag) => (
                    <span
                        key={tag}
                        className="inline-flex items-center rounded-full bg-[#0b2f4a] px-2 py-1 text-sm md:text-base text-white"
                    >
                        {tag}
                    </span>
                    ))}
                </div>
                </div>
            </div>
        </button>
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
    },
    {
        id: 2,
        title: t.features.items["2"].title,
        description: t.features.items["2"].description,
        icon: FaVolumeUp,
        tags: t.features.items["2"].tags,
    },
    {
        id: 3,
        title: t.features.items["3"].title,
        description: t.features.items["3"].description,
        icon: FaPalette,
        tags: t.features.items["3"].tags,
    },
    {
        id: 4,
        title: t.features.items["4"].title,
        description: t.features.items["4"].description,
        icon: FaMagic,
        tags: t.features.items["4"].tags,
    },
    {
        id: 5,
        title: t.features.items["5"].title,
        description: t.features.items["5"].description,
        icon: FaLayerGroup,
        tags: t.features.items["5"].tags,
    },
    {
        id: 6,
        title: t.features.items["6"].title,
        description: t.features.items["6"].description,
        icon: FaMagic,
        tags: t.features.items["6"].tags,
    },
];

    const handleCardClick = (id: number) => {
        setActiveId((prev) => (prev === id ? 0 : id));
    };

    const leftColumn = [features[0], features[3]];
    const centerTop = features[1];
    const centerBottom = features[4];
    const rightColumn = [features[2], features[5]];

    return (
        <section className="relative overflow-hidden px-8 py-20 md:px-16 lg:px-20">

        <div className="relative mx-auto max-w-6xl">
            <div className="mb-14 text-center">
            <h2 className="text-4xl md:text-5xl font-semibold text-white">
                {t.features.title}
            </h2>
            </div>

            {/* Mobile / Tablet */}
            <div className="grid grid-cols-1 gap-5 lg:hidden">
            {features.map((feature) => (
                <FeatureCard
                key={feature.id}
                feature={feature}
                isActive={activeId === feature.id}
                onClick={() => handleCardClick(feature.id)}
                />
            ))}
            </div>

            {/* Desktop layout */}
            <div className="hidden lg:grid lg:grid-cols-3 lg:gap-7 lg:items-start">
            {/* Left column */}
            <div className="flex flex-col gap-7 pt-10">
                {leftColumn.map((feature) => (
                <FeatureCard
                    key={feature.id}
                    feature={feature}
                    isActive={activeId === feature.id}
                    onClick={() => handleCardClick(feature.id)}
                />
                ))}
            </div>

            {/* Center column */}
            <div className="flex flex-col gap-8 pt-10">
                <FeatureCard
                feature={centerTop}
                isActive={activeId === centerTop.id}
                onClick={() => handleCardClick(centerTop.id)}
                />

                <FeatureCard
                feature={centerBottom}
                isActive={activeId === centerBottom.id}
                isCompact
                onClick={() => handleCardClick(centerBottom.id)}
                />
            </div>

            {/* Right column */}
            <div className="flex flex-col gap-7 pt-10">
                {rightColumn.map((feature) => (
                <FeatureCard
                    key={feature.id}
                    feature={feature}
                    isActive={activeId === feature.id}
                    onClick={() => handleCardClick(feature.id)}
                />
                ))}
            </div>
            </div>
        </div>
        </section>
    );
}
