'use client'

import React from 'react'
import Image from 'next/image'
import { ArrowRight } from 'lucide-react'
import { useLanguage } from '@/contexts/LanguageContext'
import ExploreLink from '@/components/ui/Content-creator-card'
import Link from 'next/link'
import { FaArrowLeft, FaArrowRight } from 'react-icons/fa6'

interface CreatorsCardProps {
    title: string
    desc: string
    img: string
    className?: string
    imageClassName?: string
    href?: string
    // direction?:"row"|"col"
    dir?:"ltr"|"rtl"
}

function CreatorsCard({ title, desc, img, className, imageClassName, href, dir}: CreatorsCardProps) {
    const { t, locale } = useLanguage()

    return (
        <div
            className={`
                rounded-[24px]
                border
                border-white/35
                bg-[#4E5B66]/40
                p-6
                backdrop-blur-lg
                transition-all
                duration-500
                hover:border-white/60
                hover:shadow-[0_0_25px_rgba(255,255,255,0.18)]
                hover:bg-[#4E5B66]/20
                ${className || ''}
            `}
        >

            <div
                className={`
                    relative
                    mb-8
                    h-[250px]
                    w-full
                    overflow-hidden
                    rounded-2xl
                    ${imageClassName || ''}
                `}
            >

                <Image
                    src={img}
                    alt={title}
                    fill
                    className="object-cover transition-transform duration-700"
                />

            </div>

            {/* Text Content */}
            <div className={`flex-col items-center justify-between ${locale === "ar" ? "text-right" : "text-left"}`}>
            <h3
                className="
                    mb-3
                    text-3xl
                    text-white/90
                    transition-all
                    duration-300
                "
            >
                {title}
            </h3>

            <p
                className="
                    mb-8
                    text-md
                    text-white/60
                    transition-all
                    duration-300
                "
            >
                {desc}
            </p>

            <Link
                href={href ? `/${locale}${href}` : `/${locale}/creators`}
                className={`inline-flex items-center gap-2 text-[#F7A600] underline underline-offset-4 text-lg hover:text-yellow-500 transition-colors
                    ${locale === "ar" ? "flex-row-reverse" : ""}`}
            >
                {t.creators.explore}
                {locale === "ar" ? <FaArrowLeft size={14}/> : <FaArrowRight size={14}/>}
            </Link>
            </div>
                {/* <button
                    className="
                        flex
                        items-center
                        gap-3
                        text-xl
                        text-[#F7A600]
                        transition-all
                        duration-300
                    "
                >
    
                    {t.creators.explore}
    
                    <ArrowRight
                        size={20}
                        className={`
                            transition-transform
                            duration-300
                            ${locale === 'ar' ? 'rotate-180' : ''}
                        `}
                    />
    
                </button> */}
        </div>
    )
}

export default CreatorsCard