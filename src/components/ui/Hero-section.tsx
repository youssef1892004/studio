"use client";
import React from "react";
import { useLanguage } from "@/contexts/LanguageContext";
import Link from "next/link";
import HeroAnimatedWord from "../HeroAnimatedWord";

export default function Hero() {
    const { t, locale } = useLanguage();
    return (
        <>
        {/* Hero Section */}
        <section className="pt-16 pb-20 px-6 md:px-12 lg:px-20 relative overflow-hidden">
            {/* Particles */}
            <div className="absolute inset-0 overflow-hidden pointer-events-none z-0">
                {[...Array(12)].map((_, i) => (
                    <div
                        key={i}
                        className="absolute bg-white rounded-full opacity-10 animate-float-particle hidden md:block"
                        style={{
                            width: `${Math.random() * 6 + 2}px`,
                            height: `${Math.random() * 6 + 2}px`,
                            left: `${Math.random() * 100}%`,
                            top: `${Math.random() * 100}%`,
                            animationDuration: `${Math.random() * 10 + 10}s`,
                            animationDelay: `${Math.random() * 5}s`,
                        }}
                    />
                ))}
                {[...Array(6)].map((_, i) => (
                    <div
                        key={`mobile-${i}`}
                        className="absolute bg-white rounded-full opacity-10 animate-float-particle md:hidden"
                        style={{
                            width: `${Math.random() * 6 + 2}px`,
                            height: `${Math.random() * 6 + 2}px`,
                            left: `${Math.random() * 100}%`,
                            top: `${Math.random() * 100}%`,
                            animationDuration: `${Math.random() * 10 + 10}s`,
                            animationDelay: `${Math.random() * 5}s`,
                        }}
                    />
                ))}
            </div>

            <div className="w-full mx-auto text-center mt-28 relative z-10">
            <span className="text-gray-300 text-base md:text-xl">
                {t.hero.badge}
            </span>

            <h1 className="text-4xl md:text-5xl lg:text-6xl font-bold text-white mb-6 leading-tight mt-4">
                {t.hero.title} <HeroAnimatedWord />
            </h1>

            <p className="text-gray-300 text-base md:text-3xl max-w-4xl mx-auto mb-10 animate-fadeUp-delay-1">
                {t.hero.description}
            </p>

            <div className="flex flex-col sm:flex-row items-center justify-center gap-4 animate-fadeUp-delay-2">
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
