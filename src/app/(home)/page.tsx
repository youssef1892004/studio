import React from 'react'
import Image from 'next/image'
import { Features } from '@/components/ui/Feature-card'
import { ContentEngine } from '@/components/ui/Content-creator-card'
import SocialCard from '@/components/ui/Social-content-card';
import StepsCard from '@/components/ui/Steps-card';
import { ClientsReview } from '@/components/ui/Clients-review';
import { FAQQuestion } from '@/components/ui/FAQ-question';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import Link from 'next/link';
import Script from 'next/script';

export default function LandingPage() {
    return (
        <>
        <div dir="ltr" className="landing-page relative overflow-hidden text-white" style={{ minHeight: '100vh' }}>
            {/* Ambient Glows */}
            <div className="pointer-events-none absolute bottom-[90%] -left-1 h-[420px] w-[420px] -z-10 rounded-full bg-[radial-gradient(circle,rgba(255,255,255,0.16)_65%,rgba(255,255,255,0.08)_18%,rgba(255,255,255,0.03)_36%,transparent_70%)] blur-3xl" />
            <div className="pointer-events-none absolute -top-22 -right-24 h-[440px] w-[440px] -z-10 rounded-full bg-[radial-gradient(circle,rgba(255,255,255,0.15)_35%,rgba(255,255,255,0.07)_20%,rgba(255,255,255,0.02)_40%,transparent_72%)] blur-3xl" />
            <div className="pointer-events-none absolute bottom-[78%] -right-28 h-[440px] w-[440px] -z-10 rounded-full bg-[radial-gradient(circle,rgba(255,255,255,0.15)_85%,rgba(255,255,255,0.07)_20%,rgba(255,255,255,0.02)_40%,transparent_72%)] blur-3xl" />
            <div className="pointer-events-none absolute top-[25%] -left-28 h-[460px] w-[460px] -z-10 rounded-full bg-[radial-gradient(circle,rgba(255,255,255,0.12)_60%,rgba(255,255,255,0.05)_22%,rgba(255,255,255,0.02)_42%,transparent_72%)] blur-3xl" />
            <div className="pointer-events-none absolute top-[46%] -left-28 h-[460px] w-[460px] -z-10 rounded-full bg-[radial-gradient(circle,rgba(255,255,255,0.12)_70%,rgba(255,255,255,0.05)_22%,rgba(255,255,255,0.02)_42%,transparent_72%)] blur-3xl" />
            <div className="pointer-events-none absolute top-[34%] -right-24 h-[460px] w-[460px] -z-10 rounded-full bg-[radial-gradient(circle,rgba(255,255,255,0.12)_50%,rgba(255,255,255,0.05)_22%,rgba(255,255,255,0.02)_42%,transparent_72%)] blur-3xl" />
            <div className="pointer-events-none absolute top-[68%] -left-24 h-[440px] w-[440px] -z-10 rounded-full bg-[radial-gradient(circle,rgba(255,255,255,0.12)_50%,rgba(255,255,255,0.05)_20%,rgba(255,255,255,0.02)_40%,transparent_72%)] blur-3xl" />
            <div className="pointer-events-none absolute bottom-[10%] -right-28 h-[460px] w-[460px] -z-10 rounded-full bg-[radial-gradient(circle,rgba(255,255,255,0.12)_50%,rgba(255,255,255,0.05)_22%,rgba(255,255,255,0.02)_42%,transparent_72%)] blur-3xl" />
            <div className="pointer-events-none absolute bottom-[-60px] -left-28 h-[420px] w-[420px] -z-10 rounded-full bg-[radial-gradient(circle,rgba(255,255,255,0.15)_50%,rgba(255,255,255,0.07)_18%,rgba(255,255,255,0.03)_36%,transparent_72%)] blur-3xl" />

            {/* Standalone Navbar for Landing Page */}
            <Navbar />

            <div className="relative z-10">
                {/* Hero Section */}
                <section className="pt-16 pb-20 px-6 md:px-12 lg:px-20">
                    <div className="w-full mx-auto text-center mt-28">
                        <span className="text-gray-300 text-base md:text-xl">
                            Muejam Studio
                        </span>

                        <h1 className="text-4xl md:text-5xl lg:text-6xl font-bold text-white mb-6 leading-tight mt-4">
                            Turn ideas into{" "}
                            <span className="relative inline-block">
                                <span className="relative z-10 text-yellow-400">motion</span>
                                <svg className="absolute -top-3 -right-16 w-14 h-14 text-white opacity-70" viewBox="0 0 24 24" fill="currentColor">
                                    <path d="M12 2l1.5 4.5L18 8l-4.5 1.5L12 14l-1.5-4.5L6 8l4.5-1.5z"/>
                                    <path d="M19 14l.8 2.4L22 17l-2.2.6L19 20l-.8-2.4L16 17l2.2-.6z" opacity="0.6"/>
                                    <path d="M5 17l.5 1.5L7 19l-1.5.5L5 21l-.5-1.5L3 19l1.5-.5z" opacity="0.4"/>
                                </svg>
                            </span>
                        </h1>

                        <p className="text-gray-300 text-base md:text-3xl max-w-4xl mx-auto mb-10">
                            A system to plan, create, and publish content — all in one place.
                        </p>

                        <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
                            <Link
                                href="/register"
                                className="flex items-center gap-2 bg-yellow-400 text-gray-900 px-10 py-3 rounded-2xl font-bold text-lg hover:bg-gray-300 transition-colors cursor-pointer duration-75"
                            >
                                Try for free
                            </Link>

                            <div className="flex items-center gap-2">
                                <div className="flex -space-x-3">
                                    <Image src="/avatar.svg" width={40} height={40} alt="User" className="w-9 h-9 rounded-full border-2 border-[#0a0f1a] object-cover" />
                                    <Image src="/avatarM.svg" width={40} height={40} alt="User" className="w-9 h-9 rounded-full border-2 border-[#0a0f1a] object-cover" />
                                    <Image src="/avatar.svg" width={40} height={40} alt="User" className="w-9 h-9 rounded-full border-2 border-[#0a0f1a] object-cover" />
                                    <Image src="/avatarM.svg" width={40} height={40} alt="User" className="w-9 h-9 rounded-full border-2 border-[#0a0f1a] object-cover" />
                                </div>
                                <span className="text-gray-400 text-sm">
                                    Trusted by 10,000+ creators
                                </span>
                            </div>
                        </div>
                    </div>
                </section>

                <SocialCard />
                <StepsCard />
                <Features />
                <ContentEngine />
                <ClientsReview />
                <FAQQuestion />
            </div>

            <Footer />
        </div>

        <Script
            id="faq-schema"
            type="application/ld+json"
            dangerouslySetInnerHTML={{
                __html: JSON.stringify({
                    "@context": "https://schema.org",
                    "@type": "FAQPage",
                    "mainEntity": [
                        {
                            "@type": "Question",
                            "name": "Can I use Muejam Studio for free?",
                            "acceptedAnswer": {
                                "@type": "Answer",
                                "text": "Yes! The basic plan is free. You can create projects, generate voices, and edit your timeline."
                            }
                        },
                        {
                            "@type": "Question",
                            "name": "What Arabic dialects do you support?",
                            "acceptedAnswer": {
                                "@type": "Answer",
                                "text": "We support 30+ Arabic dialects including Egyptian, Saudi, Emirati, Levantine, and Moroccan."
                            }
                        }
                    ]
                })
            }}
        />
        </>
    );
}