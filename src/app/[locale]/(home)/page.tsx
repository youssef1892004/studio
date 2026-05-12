import React from 'react'
import Image from 'next/image'
import { Features } from '@/components/ui/Feature-card'
import { ContentEngine } from '@/components/ui/Content-creator-card'
import SocialCard from '@/components/ui/Social-content-card';
import StepsCard from '@/components/ui/Steps-card';
import { ClientsReview } from '@/components/ui/Clients-review';
import { FAQQuestion } from '@/components/ui/FAQ-question';
import Script from 'next/script';
import Hero from '@/components/ui/Hero-section';

export default function LandingPage() {    
    return (
        <>
        <div className="landing-page relative overflow-hidden text-white">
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

            <div className="relative z-10 ">
                <Hero />
                <SocialCard />
                <StepsCard />
                <Features />
                <ContentEngine />
                <ClientsReview />
                <FAQQuestion />
            </div>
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