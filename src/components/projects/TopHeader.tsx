"use client";

import { FaGlobe } from "react-icons/fa6";
import { Bell, Search, Settings, Sparkles, Sun, UserPlus, Users } from "lucide-react";
import toast from "react-hot-toast";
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
  return (
    <header className="sticky top-0 z-30 backdrop-blur-md border-b border-t border-[#1E293B] px-3 sm:px-6 py-3 sm:py-4 flex items-center justify-between gap-2">
      <div className="lg:hidden flex items-center gap-2 sm:gap-3 min-w-0">
        <button onClick={onOpenMobileMenu} className="text-slate-200 shrink-0 p-1">
          <svg
            xmlns="http://www.w3.org/2000/svg"
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="lucide lucide-menu"
          >
            <line x1="4" x2="20" y1="12" />
            <line x1="4" x2="20" y1="6" />
            <line x1="4" x2="20" y1="18" />
          </svg>
        </button>
        <span className="font-semibold text-sm sm:text-base text-slate-200 truncate">Muejam Studio</span>
      </div>
      <div className="hidden lg:block"></div> {/* Spacer */}
      <div className="flex items-center gap-1.5 sm:gap-4 shrink-0">
        <button
          onClick={() => router.push("/pricing")}
          className="px-2.5 sm:px-5 py-1.5 bg-gradient-to-r from-[#1F4C6B] to-[#2A658A] text-white text-[11px] sm:text-xs font-bold rounded-full border border-[#38BDF8]/20 hover:opacity-90 transition-opacity flex items-center gap-1.5 shadow-lg shadow-blue-900/20 whitespace-nowrap"
        >
          {t.projects.upgrade}{" "}
          <Sparkles className="w-3 h-3 text-yellow-300 hidden sm:block" />
        </button>
        <button
          onClick={() => toast("هذه الميزة تحت التطوير، قريباً!", { icon: "🚀" })}
          className="hidden sm:block text-slate-400 hover:text-slate-100 p-2 hover:bg-white/5 rounded-full transition-colors"
        >
          <Search className="w-5 h-5" />
        </button>
        <button
          onClick={() => toast("الإشعارات تحت التطوير، قريباً!", { icon: "🔔" })}
          className="hidden sm:block text-slate-400 hover:text-slate-100 p-2 hover:bg-white/5 rounded-full transition-colors"
        >
          <Bell className="w-5 h-5" />
        </button>
        <button
          onClick={() => router.push("/settings")}
          className="text-slate-400 hover:text-slate-100 p-2 hover:bg-white/5 rounded-full transition-colors"
        >
          <Settings className="w-5 h-5" />
        </button>
        <button
          onClick={() => toast("دعوة فريق العمل تحت التطوير، قريباً!", { icon: "🚧" })}
          className="hidden md:block text-slate-400 hover:text-slate-100 p-2 hover:bg-white/5 rounded-full transition-colors"
        >
          <UserPlus className="w-5 h-5" />
        </button>
        <button
          onClick={() => toast("إدارة فريق العمل تحت التطوير، قريباً!", { icon: "🚧" })}
          className="hidden md:block text-slate-400 hover:text-slate-100 p-2 hover:bg-white/5 rounded-full transition-colors"
        >
          <Users className="w-5 h-5" />
        </button>
        <button
          onClick={onSwitchLanguage}
          className="flex items-center gap-2 text-gray-300 hover:text-white font-medium text-sm transition-colors mr-2"
        >
          <FaGlobe />
          <span>{locale === "ar" ? "English" : "عربي"}</span>
        </button>

        {/* Theme Toggle Mockup */}
        <div
          onClick={() => toast("تغيير المظهر تحت التطوير", { icon: "🎨" })}
          className="hidden sm:flex items-center bg-[#334155] rounded-full p-1 w-12 h-6 relative cursor-pointer"
        >
          <div className="absolute right-1 w-4 h-4 bg-black rounded-full shadow-md z-10"></div>
          <Sun className="w-3 h-3 text-yellow-400 ml-1" />
        </div>
      </div>
    </header>
  );
}
