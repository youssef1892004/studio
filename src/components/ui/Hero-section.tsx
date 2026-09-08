"use client";
import React, { useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import { motion, useScroll, useTransform, useSpring } from "framer-motion";
import { useLanguage } from "@/contexts/LanguageContext";
import Link from "next/link";
import HeroAnimatedWord from "../HeroAnimatedWord";
import WaveformHeroBackground from "./WaveformHeroBackground";

const pseudoRandom = (seed: number) => {
  const x = Math.sin(seed) * 10000;
  return x - Math.floor(x);
};

function buildParticles(count: number, seedOffset: number) {
  return [...Array(count)].map((_, i) => ({
    width: pseudoRandom(i + seedOffset + 1) * 6 + 2,
    height: pseudoRandom(i + seedOffset + 2) * 6 + 2,
    left: pseudoRandom(i + seedOffset + 3) * 100,
    top: pseudoRandom(i + seedOffset + 4) * 100,
    duration: pseudoRandom(i + seedOffset + 5) * 10 + 10,
    delay: pseudoRandom(i + seedOffset + 6) * 5,
  }));
}

export default function Hero() {
  const { t, locale } = useLanguage();

  const videoRef = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({
    target: videoRef,
    offset: ["start end", "center center"],
  });

  const smoothProgress = useSpring(scrollYProgress, {
    stiffness: 120,
    damping: 26,
    restDelta: 0.005,
  });

  const scale = useTransform(smoothProgress, [0, 1], [0.35, 1]); // Scales up smoothly
  const opacity = useTransform(smoothProgress, [0, 1], [0, 1]); // Fades in cleanly
  const y = useTransform(smoothProgress, [0, 1], [180, 0]); // Travels up smoothly

  // Desktop shows 12 particles, mobile shows 6 — previously both sets
  // were always mounted and one was hidden with CSS. Now only the set
  // that's actually visible is rendered, and the random layout for
  // each is computed once instead of on every re-render.
  const desktopParticles = useMemo(() => buildParticles(12, 0), []);
  const mobileParticles = useMemo(() => buildParticles(6, 9), []);

  const [isDesktop, setIsDesktop] = useState(true);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 768px)");
    setIsDesktop(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  // Defer the demo video: it previously started downloading/decoding
  // immediately on page load even though it sits well below the fold,
  // competing with the hero's critical rendering path.
  const [shouldLoadVideo, setShouldLoadVideo] = useState(false);
  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setShouldLoadVideo(true);
          observer.disconnect();
        }
      },
      { rootMargin: "200px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const particles = isDesktop ? desktopParticles : mobileParticles;

  return (
    <>
      {/* Hero Section */}
      <section className="pt-16 pb-20 px-6 md:px-12 lg:px-20 relative overflow-hidden">
        {/* Particles */}
        <WaveformHeroBackground className="absolute inset-0 -z-10" />
        <div className="absolute inset-0 overflow-hidden pointer-events-none z-0">
          {isDesktop
            ? particles.map((p, i) => (
                <div
                  key={i}
                  className="absolute bg-white rounded-full opacity-10 animate-float-particle hidden md:block"
                  style={{
                    width: `${p.width}px`,
                    height: `${p.height}px`,
                    left: `${p.left}%`,
                    top: `${p.top}%`,
                    animationDuration: `${p.duration}s`,
                    animationDelay: `${p.delay}s`,
                  }}
                />
              ))
            : particles.map((p, i) => (
                <div
                  key={`mobile-${i}`}
                  className="absolute bg-white rounded-full opacity-10 animate-float-particle md:hidden"
                  style={{
                    width: `${p.width}px`,
                    height: `${p.height}px`,
                    left: `${p.left}%`,
                    top: `${p.top}%`,
                    animationDuration: `${p.duration}s`,
                    animationDelay: `${p.delay}s`,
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

          <div className="flex flex-col sm:flex-row items-center justify-center gap-6 animate-fadeUp-delay-2">
            <Link
              href="/register"
              className="flex items-center gap-2 bg-yellow-500 text-gray-800 px-10 py-3 rounded-2xl font-bold text-lg hover:bg-yellow-400 transition-colors cursor-pointer duration-200"
            >
              {t.hero.cta}
            </Link>

            <div className="flex items-center gap-3">
              <div className="flex -space-x-3">
                <Image
                  src="/avatars/user1.png"
                  alt="User 1"
                  width={36}
                  height={36}
                  className="w-9 h-9 rounded-full border-2 border-[#151b22] object-cover"
                />
                <Image
                  src="/avatars/user2.png"
                  alt="User 2"
                  width={36}
                  height={36}
                  className="w-9 h-9 rounded-full border-2 border-[#151b22] object-cover"
                />
                <Image
                  src="/avatars/user3.png"
                  alt="User 3"
                  width={36}
                  height={36}
                  className="w-9 h-9 rounded-full border-2 border-[#151b22] object-cover"
                />
                <Image
                  src="/avatarM.svg"
                  alt="User 4"
                  width={36}
                  height={36}
                  className="w-9 h-9 rounded-full border-2 border-[#151b22] object-cover bg-slate-200"
                />
              </div>
              <div className="flex items-center gap-2 text-sm text-gray-300 font-medium ml-1">
                <span className="w-1.5 h-1.5 rounded-full bg-white"></span>
                400k people online
              </div>
            </div>
          </div>
        </div>

        {/* Video Scroll Animation */}
        <div className="w-full mx-auto mt-32 relative z-10 flex justify-center">
          <motion.div
            ref={videoRef}
            style={{ scale, opacity, y }}
            className="w-full max-w-[1400px] aspect-video bg-black/30 rounded-[32px] overflow-hidden border border-white/15 shadow-2xl shadow-cyan-950/30 ring-1 ring-white/10 will-change-transform [cursor:url('/cursor-scissors.svg')_4_4,pointer]"
          >
            {shouldLoadVideo && (
              <video
                src="/demo.mp4"
                poster="/hero-modern.png"
                autoPlay
                loop
                muted
                playsInline
                preload="metadata"
                className="w-full h-auto object-cover [cursor:url('/cursor-scissors.svg')_4_4,pointer]"
              />
            )}
          </motion.div>
        </div>
      </section>
    </>
  );
}
