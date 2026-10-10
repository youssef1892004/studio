import React from "react";
import Image from "next/image";
import dynamic from "next/dynamic";
import Script from "next/script";
import Hero from "@/components/ui/Hero-section";

// Below-the-fold sections are code-split so the initial JS bundle only
// has to cover the hero. Each one hydrates as it scrolls into view
// instead of blocking first paint/interactivity of the page.
const Features = dynamic(() =>
  import("@/components/ui/Feature-card").then((m) => m.Features),
);
const CreatorsSection = dynamic(() => import("../creators/page"));
const SocialCard = dynamic(() => import("@/components/ui/Social-content-card"));
const StepsCard = dynamic(() => import("@/components/ui/Steps-card"));
const FAQQuestion = dynamic(() =>
  import("@/components/ui/FAQ-question").then((m) => m.FAQQuestion),
);

export default function LandingPage() {
  return (
    <>
      <div className="landing-page relative overflow-hidden text-white">

        <div className="pointer-events-none absolute -z-10 inset-0">
          <div className="pointer-events-none absolute -top-20 -right-24 h-[440px] w-[440px] rounded-full bg-[radial-gradient(circle,rgba(255,255,255,0.08)_0%,transparent_70%)]" />
          <div className="pointer-events-none absolute top-[40%] -left-28 h-[460px] w-[460px] rounded-full bg-[radial-gradient(circle,rgba(255,255,255,0.06)_0%,transparent_70%)]" />
          <div className="pointer-events-none absolute bottom-[10%] -right-28 h-[460px] w-[460px] rounded-full bg-[radial-gradient(circle,rgba(255,255,255,0.06)_0%,transparent_70%)]" />
        </div>

        <div className="relative z-10 ">
          <Hero />
          {/* <SocialCard /> */}
          <StepsCard />
          <Features />
          <CreatorsSection />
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
            mainEntity: [
              {
                "@type": "Question",
                name: "Can I use Muejam Studio for free?",
                acceptedAnswer: {
                  "@type": "Answer",
                  text: "Yes! The basic plan is free. You can create projects, generate voices, and edit your timeline.",
                },
              },
              {
                "@type": "Question",
                name: "What Arabic dialects do you support?",
                acceptedAnswer: {
                  "@type": "Answer",
                  text: "We support 30+ Arabic dialects including Egyptian, Saudi, Emirati, Levantine, and Moroccan.",
                },
              },
            ],
          }),
        }}
      />
    </>
  );
}
