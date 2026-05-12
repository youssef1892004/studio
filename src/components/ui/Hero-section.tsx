"use client";
import React from "react";
import { useLanguage } from "@/contexts/LanguageContext";
import Link from "next/link";

export default function Hero() {
    const { t, locale } = useLanguage();
    return (
        <>
        {/* Hero Section */}
        <section className="pt-16 pb-20 px-6 md:px-12 lg:px-20">
            <div className="w-full mx-auto text-center mt-28">
            <span className="text-gray-300 text-base md:text-xl">
                {t.hero.badge}
            </span>

            <h1 className="text-4xl md:text-5xl lg:text-6xl font-bold text-white mb-6 leading-tight mt-4">
                {t.hero.title}
                <span className="relative inline-block">
                <span className="relative z-10 text-yellow-500">
                    {t.hero.highlightedWord}
                </span>
                <svg
                    className={`absolute -top-3 w-14 h-14 text-white opacity-70 ${locale === "ar" ? "-left-16" : "-right-16"}`}
                    viewBox="0 0 24 24"
                    fill="currentColor"
                >
                    <path d="M12 2l1.5 4.5L18 8l-4.5 1.5L12 14l-1.5-4.5L6 8l4.5-1.5z" />
                    <path
                    d="M19 14l.8 2.4L22 17l-2.2.6L19 20l-.8-2.4L16 17l2.2-.6z"
                    opacity="0.6"
                    />
                    <path
                    d="M5 17l.5 1.5L7 19l-1.5.5L5 21l-.5-1.5L3 19l1.5-.5z"
                    opacity="0.4"
                    />
                </svg>
                </span>
            </h1>

            <p className="text-gray-300 text-base md:text-3xl max-w-4xl mx-auto mb-10">
                {t.hero.description}
            </p>

            <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
                <Link
                href="/register"
                className="flex items-center gap-2 bg-yellow-500 text-gray-800 px-10 py-3 rounded-2xl font-bold text-lg hover:bg-yellow-400 transition-colors cursor-pointer duration-200"
                >
                {t.hero.cta}
                </Link>
            </div>
            </div>
        </section>
        </>
    );
}
