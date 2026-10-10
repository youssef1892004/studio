"use client";
import React from 'react'
import Link from 'next/link';
import { useLanguage } from '@/contexts/LanguageContext';

function SocialCard() {
        const { t } = useLanguage();

    return (
        <section className="px-6 md:px-12 lg:px-20 mt-20">
            <div className="max-w-6xl mx-auto text-center mb-20">
                <h1 className="text-2xl md:text-3xl font-semibold mb-[4.5rem]">
                    {t.socialCard.title}
                </h1>

                {/* Pain Points */}
                <div className="flex flex-col items-center gap-2 mb-20">
                <div className="bg-slate-100 text-slate-800 px-[4.5rem] py-8 rounded-lg shadow-lg transform -rotate-3 w-full max-w-xl border-2 border-slate-800">
                    <p className="text-lg font-medium">
                        {t.socialCard.pain1}
                    </p>
                </div>

                <div className="bg-slate-100 text-slate-800 px-[6.5rem] py-8 rounded-lg shadow-lg transform rotate-2 w-full max-w-xl border-2 border-slate-800">
                    <p className="text-lg font-medium">
                        {t.socialCard.pain2}
                    </p>
                </div>

                <div className="bg-slate-100 text-slate-800 px-[3.75rem] py-8 rounded-lg shadow-lg transform -rotate-3 w-full max-w-xl border-2 border-slate-800">
                    <p className="text-lg font-medium">
                        {t.socialCard.pain3}
                    </p>
                </div>
                </div>

                {/* Solution */}
                <div className="mb-8">
                <h2 className="text-3xl font-semibold mb-4">
                    {t.socialCard.solutionTitle}
                </h2>
                <p className="text-slate-400 text-lg">
                    {t.socialCard.solutionDescription}
                </p>
                </div>

                {/* CTA Button */}
                <Link
                href="/register"
                className="inline-block bg-yellow-500 text-gray-800 hover:bg-yellow-400 cursor-pointer duration-200 font-semibold px-10 py-3 rounded-2xl transition-colors"
                >
                    {t.socialCard.cta}
                </Link>
            </div>
        </section>
    );
}

export default SocialCard
