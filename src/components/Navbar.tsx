"use client";

import React, { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import { FaBars, FaXmark, FaGlobe } from "react-icons/fa6";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import {
  getVideoStudioHref,
  getVideoStudioLabel,
  isVoiceLedDemoSurfaceEnabled,
} from "@/lib/voice-led-demo/feature-flag";

const Navbar = () => {
  const [isOpen, setIsOpen] = useState(false);
  const { user } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const { t, locale } = useLanguage();
  const isAr = locale === "ar";
  const videoStudioEnabled = isVoiceLedDemoSurfaceEnabled();

  const switchLanguage = () => {
    const nextLocale = locale === "ar" ? "en" : "ar";
    const segments = pathname.split("/");
    if (segments[1] === "ar" || segments[1] === "en") {
      segments[1] = nextLocale;
      router.push(segments.join("/"));
      router.refresh();
    } else {
      router.push(`/${nextLocale}${pathname}`);
      router.refresh();
    }
  };

  const navItems = user
    ? [
        { label: t.nav?.projects || (isAr ? "المشاريع" : "Projects"), href: `/${locale}/projects`, testId: "nav-projects" },
        { label: isAr ? "الأدوات" : "Tools", href: `/${locale}/tools`, testId: "nav-tools" },
        ...(videoStudioEnabled
          ? [{ label: getVideoStudioLabel(locale), href: getVideoStudioHref(locale), testId: "nav-video-studio" }]
          : []),
        { label: t.nav?.pricing || (isAr ? "الأسعار" : "Pricing"), href: `/${locale}/pricing`, testId: "nav-pricing" },
      ]
    : [
        { label: isAr ? "كيف يعمل" : "How It Works", href: `/${locale}#how-it-works`, testId: "nav-steps" },
        { label: isAr ? "المميزات" : "Features", href: `/${locale}#features`, testId: "nav-features" },
        { label: t.nav?.pricing || (isAr ? "الأسعار" : "Pricing"), href: `/${locale}/pricing`, testId: "nav-pricing" },
        { label: t.nav?.contact || (isAr ? "تواصل معنا" : "Contact"), href: `/${locale}/contact`, testId: "nav-contact" },
      ];

  return (
    <nav
      dir={isAr ? "rtl" : "ltr"}
      className="sticky top-0 z-50 w-full border-b border-[#0A2D47] bg-[#03131F]/95 backdrop-blur-md"
    >
      <div className="max-w-7xl mx-auto h-16 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-6">
        {/* Brand */}
        <Link href={`/${locale}`} className="flex items-center gap-2.5 shrink-0">
          <Image
            src="/logo-full.png"
            alt="Muejam Studio"
            width={160}
            height={160}
            className="h-9 w-auto object-contain"
            priority
          />
          <span className="text-[15px] font-bold tracking-tight text-[#E4EBF0] hidden sm:inline">
            {isAr ? "معجم ستوديو" : "Muejam Studio"}
          </span>
        </Link>

        {/* Clean Flat Desktop Navigation (No pill container, no bright cyan) */}
        <div className="hidden md:flex items-center gap-8">
          {navItems.map((item) => {
            const isActive = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                data-testid={item.testId}
                className={`text-sm font-medium transition-colors ${
                  isActive
                    ? "text-white font-semibold"
                    : "text-slate-300/85 hover:text-white"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </div>

        {/* Actions — Unified Muejam Navy/Blue */}
        <div className="hidden md:flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={switchLanguage}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#0A2D47] bg-[#0A1C29] hover:bg-[#0E2638] px-3 py-1.5 text-xs font-medium text-slate-200 transition"
          >
            <FaGlobe className="text-slate-400" />
            <span>{isAr ? "EN" : "عربي"}</span>
          </button>

          {user ? (
            <>
              <Link
                href={`/${locale}/settings`}
                className="inline-flex items-center justify-center rounded-lg border border-[#0A2D47] bg-[#0A1C29] hover:bg-[#0E2638] px-4 py-1.5 text-sm font-medium text-[#E4EBF0] transition"
              >
                {t.nav?.profile || (isAr ? "حسابي" : "Profile")}
              </Link>
              <Link
                href={`/${locale}/projects`}
                className="inline-flex items-center justify-center rounded-lg bg-[#0A2D47] hover:bg-[#0E3F63] border border-[#1B537B] px-4 py-1.5 text-sm font-semibold text-white transition"
              >
                {t.nav?.myProjects || (isAr ? "مشاريعي" : "My Projects")}
              </Link>
            </>
          ) : (
            <>
              <Link
                href={`/${locale}/login`}
                className="inline-flex items-center justify-center rounded-lg px-3.5 py-1.5 text-sm font-medium text-slate-200 hover:text-white transition"
              >
                {t.nav?.login || (isAr ? "تسجيل الدخول" : "Log in")}
              </Link>
              <Link
                href={`/${locale}/register`}
                className="inline-flex items-center justify-center rounded-lg bg-[#0A2D47] hover:bg-[#0E3F63] border border-[#1B537B] px-4 py-1.5 text-sm font-semibold text-white transition"
              >
                {t.nav?.signup || (isAr ? "إنشاء حساب" : "Sign Up")}
              </Link>
            </>
          )}
        </div>

        {/* Mobile Menu Button */}
        <button
          type="button"
          className="md:hidden inline-flex items-center justify-center h-9 w-9 rounded-lg border border-[#0A2D47] bg-[#0A1C29] text-white"
          onClick={() => setIsOpen((v) => !v)}
          aria-expanded={isOpen}
          aria-controls="mobile-menu"
          aria-label={isOpen ? "Close menu" : "Open menu"}
        >
          {isOpen ? <FaXmark size={18} /> : <FaBars size={18} />}
        </button>
      </div>

      {/* Mobile Menu */}
      {isOpen && (
        <div
          id="mobile-menu"
          className="md:hidden border-t border-[#0A2D47] bg-[#03131F] px-5 py-4 space-y-4"
        >
          <div className="flex flex-col gap-1">
            {navItems.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setIsOpen(false)}
                className="rounded-lg px-3 py-2 text-sm font-medium text-slate-200 hover:bg-[#0A1C29] hover:text-white transition"
              >
                {item.label}
              </Link>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-3 border-t border-[#0A2D47]">
            <button
              type="button"
              onClick={() => {
                setIsOpen(false);
                switchLanguage();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#0A2D47] bg-[#0A1C29] px-3 py-1.5 text-xs font-medium text-slate-200"
            >
              <FaGlobe className="text-slate-400" />
              <span>{isAr ? "English" : "عربي"}</span>
            </button>

            {user ? (
              <>
                <Link
                  href={`/${locale}/projects`}
                  onClick={() => setIsOpen(false)}
                  className="inline-flex items-center rounded-lg bg-[#0A2D47] border border-[#1B537B] px-4 py-1.5 text-xs font-semibold text-white"
                >
                  {t.nav?.myProjects || (isAr ? "مشاريعي" : "My Projects")}
                </Link>
                <Link
                  href={`/${locale}/settings`}
                  onClick={() => setIsOpen(false)}
                  className="inline-flex items-center rounded-lg border border-[#0A2D47] px-4 py-1.5 text-xs font-medium text-slate-200"
                >
                  {t.nav?.profile || (isAr ? "حسابي" : "Profile")}
                </Link>
              </>
            ) : (
              <>
                <Link
                  href={`/${locale}/register`}
                  onClick={() => setIsOpen(false)}
                  className="inline-flex items-center rounded-lg bg-[#0A2D47] border border-[#1B537B] px-4 py-1.5 text-xs font-semibold text-white"
                >
                  {t.nav?.signup || (isAr ? "إنشاء حساب" : "Sign Up")}
                </Link>
                <Link
                  href={`/${locale}/login`}
                  onClick={() => setIsOpen(false)}
                  className="inline-flex items-center rounded-lg border border-[#0A2D47] px-4 py-1.5 text-xs font-medium text-slate-200"
                >
                  {t.nav?.login || (isAr ? "تسجيل الدخول" : "Log in")}
                </Link>
              </>
            )}
          </div>
        </div>
      )}
    </nav>
  );
};

export default Navbar;
