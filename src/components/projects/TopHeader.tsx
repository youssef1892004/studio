"use client";

import React from "react";
import { FaGlobe } from "react-icons/fa6";
import { Settings, Sparkles, BookOpen, Menu } from "lucide-react";
import { Translations, Locale } from "./types";
import { AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";

export function TopHeader({
  t,
  locale,
  router,
  onOpenMobileMenu,
  onSwitchLanguage,
}: {
  t: Translations;
  locale: Locale;
  router: AppRouterInstance;
  onOpenMobileMenu: () => void;
  onSwitchLanguage: () => void;
}) {
  const isAr = locale === "ar";

  return (
    <header className="sticky top-0 z-30 backdrop-blur-md bg-[#090D16]/80 border-b border-[#1E293B] px-6 py-3.5 flex items-center justify-between">
      <div className="lg:hidden flex items-center gap-3">
        <button
          onClick={onOpenMobileMenu}
          className="p-2 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
          title={isAr ? "القائمة الرئيسية" : "Menu"}
        >
          <Menu className="w-5 h-5" />
        </button>
        <span className="font-bold text-slate-100 text-sm tracking-tight">Muejam Studio</span>
      </div>

      <div className="hidden lg:block" />

      <div className="flex items-center gap-3">
        {/* Upgrade Pro Action */}
        <button
          onClick={() => router.push("/pricing")}
          className="px-3.5 py-1.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white text-xs font-bold rounded-lg border border-blue-400/20 transition-all flex items-center gap-1.5 shadow-md shadow-blue-900/20 cursor-pointer active:scale-95"
        >
          <Sparkles className="w-3.5 h-3.5 text-amber-300" />
          <span>{t.projects.upgrade}</span>
        </button>

        {/* Documentation */}
        <button
          onClick={() => router.push("/docs")}
          className="text-slate-400 hover:text-slate-200 p-2 hover:bg-slate-800/60 rounded-lg transition-colors text-xs font-medium flex items-center gap-1.5"
          title={isAr ? "دليل الاستخدام" : "Documentation"}
        >
          <BookOpen className="w-4 h-4" />
          <span className="hidden sm:inline">{isAr ? "التوثيق" : "Docs"}</span>
        </button>

        {/* Settings */}
        <button
          onClick={() => router.push("/settings")}
          className="text-slate-400 hover:text-slate-200 p-2 hover:bg-slate-800/60 rounded-lg transition-colors"
          title={t.projects.settings}
        >
          <Settings className="w-4 h-4" />
        </button>

        {/* Language Switch */}
        <button
          onClick={onSwitchLanguage}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-800 hover:border-slate-700 bg-slate-900/60 hover:bg-slate-800 text-slate-300 hover:text-white text-xs font-medium transition-all cursor-pointer"
        >
          <FaGlobe className="w-3 h-3 text-slate-400" />
          <span>{locale === "ar" ? "English" : "عربي"}</span>
        </button>
      </div>
    </header>
  );
}
