'use client'

import React from 'react'
import Image from "next/image"
import { useLanguage } from '@/contexts/LanguageContext'
import Link from "next/link";
import CreatorsCard from '@/components/Creators-card';

function CreatorsPage() {
    const { t } = useLanguage()
    const cards = [
        {
            title: t.creators.cards.transcript.title,
            desc: t.creators.cards.transcript.desc,
            img: "/content_creator/card-4.png",
            href: "/creators/transcript",
        },
        {
            title: t.creators.cards.workflow.title,
            desc: t.creators.cards.workflow.desc,
            img: "/content_creator/card-3.png",
            href: "/creators/workflow",
        },
        {
            title: t.creators.cards.tts.title,
            desc: t.creators.cards.tts.desc,
            img: "/content_creator/card-1.png",
            href: "/creators/tts",
        },
        {
            title: t.creators.cards.clone.title,
            desc: t.creators.cards.clone.desc,
            img: "/content_creator/card-2.png",
            href: "/creators/clone",
        },
    ]

    return (
        <>
            <section className="relative z-20 mx-auto max-w-6xl px-6 pb-24 pt-10">
            
            <div className="pointer-events-none absolute bottom-[78%] -right-28 h-[440px] w-[440px] -z-10 rounded-full bg-[radial-gradient(circle,rgba(255,255,255,0.15)_85%,rgba(255,255,255,0.07)_20%,rgba(255,255,255,0.02)_40%,transparent_72%)] blur-3xl" />
            <div className="pointer-events-none absolute top-[25%] -left-28 h-[460px] w-[460px] -z-10 rounded-full bg-[radial-gradient(circle,rgba(255,255,255,0.12)_60%,rgba(255,255,255,0.05)_22%,rgba(255,255,255,0.02)_42%,transparent_72%)] blur-3xl" />
            <div className="pointer-events-none absolute bottom-[10%] -right-28 h-[460px] w-[460px] -z-10 rounded-full bg-[radial-gradient(circle,rgba(255,255,255,0.12)_50%,rgba(255,255,255,0.05)_22%,rgba(255,255,255,0.02)_42%,transparent_72%)] blur-3xl" />
            <div className="pointer-events-none absolute bottom-[-90px] -left-28 h-[420px] w-[420px] -z-10 rounded-full bg-[radial-gradient(circle,rgba(255,255,255,0.15)_30%,rgba(255,255,255,0.07)_28%,rgba(255,255,255,0.03)_46%,transparent_72%)] blur-3xl" />


                <h2 className="mb-16 text-center text-4xl">
                    {t.creators.hero.title}
                </h2>

                <div className="grid grid-cols-1 gap-10 md:grid-cols-2">

                    {cards.map((card, index) => (
                        <CreatorsCard
                            key={index}
                            title={card.title}
                            desc={card.desc}
                            img={card.img}
                            href={card.href}
                        />
                    ))}

                    {/* Large Card */}
                    <CreatorsCard
                        title={t.creators.aiChat.title}
                        desc={t.creators.aiChat.desc}
                        img="/content_creator/card-5.png"
                        href="/creators/ai-chat"
                        className={`md:col-span-2 flex flex-row-reverse items-center justify-between px-10 py-6`}
                        imageClassName="object-contain h-[260px] w-[450px] mb-0"
                    />

                </div>
            </section>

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
    )
}

export default CreatorsPage