"use client";

import { AlertCircle, Sparkles, X } from "lucide-react";
import { Locale } from "./types";

export function EmailVerificationBanner({
  onVerifyClick,
}: {
  onVerifyClick: () => void;
}) {
  return (
    <div className="bg-gradient-to-r from-red-900/50 to-orange-900/50 border-b border-red-500/30 px-6 py-3 flex items-center justify-between shadow-inner z-20 relative">
      <div className="flex items-center gap-3">
        <AlertCircle className="w-5 h-5 text-orange-400" />
        <p className="text-orange-100 text-sm font-medium">
          حسابك غير موثق! يرجى توثيق بريدك الإلكتروني لضمان أمان حسابك.
        </p>
      </div>
      <button
        onClick={onVerifyClick}
        className="px-4 py-1.5 bg-orange-600 hover:bg-orange-500 text-white text-xs font-bold rounded-lg transition-colors shadow-lg"
      >
        توثيق الآن
      </button>
    </div>
  );
}

export function UpgradeBanner({
  locale,
  onViewPlans,
  onDismiss,
}: {
  locale: Locale;
  onViewPlans: () => void;
  onDismiss: () => void;
}) {
  return (
    <div className="bg-gradient-to-r from-blue-900/50 to-indigo-900/50 border-b border-blue-500/30 px-6 py-3 flex flex-col sm:flex-row sm:items-center justify-between shadow-inner z-20 relative gap-3">
      <div className="flex items-center gap-3">
        <Sparkles className="w-5 h-5 text-yellow-400 shrink-0" />
        <p className="text-blue-100 text-sm font-medium">
          {locale === "ar"
            ? "أنت على الخطة المجانية. قم بالترقية لفتح الأصوات المميزة وتصدير 1080p."
            : "You're on the Free plan. Upgrade to unlock premium voices and 1080p export."}
        </p>
      </div>
      <div className="flex items-center gap-3 self-end sm:self-auto shrink-0">
        <button
          onClick={onViewPlans}
          className="px-4 py-1.5 bg-yellow-500 hover:bg-yellow-400 text-slate-900 text-xs font-bold rounded-lg transition-colors shadow-lg"
        >
          {locale === "ar" ? "عرض الخطط" : "View Plans"}
        </button>
        <button
          onClick={onDismiss}
          className="text-blue-300 hover:text-white p-1 rounded hover:bg-white/10 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
