'use client';

import React from 'react';
import Link from 'next/link';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Home,
  Info,
  Layers,
  Loader2,
  Sparkles,
} from 'lucide-react';

export interface AIToolPreset {
  id: string;
  label: string;
  icon?: React.ReactNode;
  onSelect: () => void;
}

export interface AIToolHeroProps {
  locale: 'ar' | 'en';
  toolTitle: string;
  toolDescription: string;
  icon: React.ReactNode;
  heroImageSrc?: string;
  badge?: React.ReactNode;
}

export const AIToolHero: React.FC<AIToolHeroProps> = ({
  locale,
  toolTitle,
  toolDescription,
  icon,
  heroImageSrc,
  badge,
}) => {
  const isAr = locale === 'ar';
  const Sep = isAr ? ChevronLeft : ChevronRight;

  return (
    <div className="relative overflow-hidden rounded-2xl border border-sky-400/15 bg-gradient-to-br from-[#07182E] via-[#061326] to-[#050E1C] p-5 sm:p-6">
      {/* Subtle electric-blue ambient radial glow */}
      <div
        className={`pointer-events-none absolute -top-16 h-52 w-52 rounded-full bg-sky-500/20 blur-3xl ${
          isAr ? 'left-10' : 'right-10'
        }`}
      />

      {/* Breadcrumb */}
      <nav
        aria-label="Breadcrumb"
        className="relative z-10 mb-4 flex flex-wrap items-center gap-1.5 text-xs text-slate-400"
      >
        <Link
          href={`/${locale}/projects`}
          className="inline-flex items-center gap-1 hover:text-cyan-300 transition"
        >
          <Home className="w-3.5 h-3.5 shrink-0" />
          <span>{isAr ? 'أدوات الذكاء الاصطناعي' : 'AI Tools'}</span>
        </Link>
        <Sep className="w-3.5 h-3.5 text-slate-600 shrink-0" />
        <span className="text-slate-200 font-medium">{toolTitle}</span>
      </nav>

      {/* Main Title Row */}
      <div className="relative z-10 flex items-center justify-between gap-6">
        <div className="flex items-start gap-4 min-w-0">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#0EA5E9] to-[#2563EB] text-white shadow-[0_6px_22px_rgba(14,165,233,0.35)] border border-cyan-300/30">
            {icon}
          </div>
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
                {toolTitle}
              </h1>
              {badge}
            </div>
            <p className="text-xs sm:text-sm text-slate-300/85 leading-relaxed max-w-xl">
              {toolDescription}
            </p>
          </div>
        </div>

        {heroImageSrc && (
          <div className="hidden md:block relative w-40 lg:w-48 h-28 shrink-0">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={heroImageSrc}
              alt=""
              className="h-full w-full object-contain drop-shadow-[0_0_24px_rgba(14,165,233,0.35)]"
            />
          </div>
        )}
      </div>
    </div>
  );
};

export const AIToolInputCard: React.FC<{
  children: React.ReactNode;
  className?: string;
}> = ({ children, className = '' }) => (
  <section
    className={`rounded-2xl border border-sky-400/20 bg-gradient-to-b from-[#0A1C35]/90 to-[#071529]/95 p-5 sm:p-6 shadow-[0_12px_32px_rgba(2,8,20,0.45)] space-y-5 ${className}`}
  >
    {children}
  </section>
);

export const AIToolSectionLabel: React.FC<{
  icon?: React.ReactNode;
  children: React.ReactNode;
  hint?: string;
}> = ({ icon, children, hint }) => (
  <div className="space-y-1">
    <div className="flex items-center gap-2 text-sm font-bold text-white">
      {icon && <span className="text-cyan-400 shrink-0">{icon}</span>}
      <span>{children}</span>
    </div>
    {hint && <p className="text-xs text-slate-400">{hint}</p>}
  </div>
);

export const AIToolPrimaryButton: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & { loading?: boolean }
> = ({ loading = false, disabled, children, className = '', ...rest }) => (
  <button
    {...rest}
    disabled={disabled || loading}
    className={`w-full inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#0EA5E9] to-[#2563EB] hover:from-[#38BDF8] hover:to-[#3B82F6] px-6 py-3.5 text-sm font-bold text-white shadow-[0_8px_26px_rgba(14,165,233,0.35)] transition disabled:opacity-45 disabled:cursor-not-allowed ${className}`}
  >
    {loading ? <Loader2 className="w-4 h-4 animate-spin shrink-0" /> : null}
    {children}
  </button>
);

export const AIToolResultPanel: React.FC<{
  title: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
  testId?: string;
}> = ({ title, actions, children, testId }) => (
  <section
    data-testid={testId}
    className="rounded-2xl border border-sky-400/20 bg-gradient-to-b from-[#0A1C35]/90 to-[#071529]/95 p-5 sm:p-6 space-y-4 shadow-[0_12px_32px_rgba(2,8,20,0.45)]"
  >
    <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-sky-400/12">
      <div className="flex items-center gap-2 text-sm font-bold text-white">{title}</div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
    {children}
  </section>
);

export const AIToolHistoryPanel: React.FC<{
  title: string;
  children: React.ReactNode;
}> = ({ title, children }) => (
  <section className="rounded-2xl border border-sky-400/15 bg-[#08172B]/85 p-5 space-y-3">
    <div className="flex items-center gap-2 text-sm font-bold text-white">
      <Clock className="w-4 h-4 text-cyan-400 shrink-0" />
      <span>{title}</span>
    </div>
    {children}
  </section>
);

export const AIToolEmptyState: React.FC<{
  icon?: React.ReactNode;
  title: string;
  description?: string;
}> = ({ icon, title, description }) => (
  <div className="rounded-xl border border-dashed border-sky-400/20 bg-[#061326]/70 px-4 py-8 text-center space-y-2">
    {icon && <div className="mx-auto text-sky-400/50 flex justify-center">{icon}</div>}
    <p className="text-xs font-semibold text-slate-300">{title}</p>
    {description && <p className="text-[11px] text-slate-500 max-w-sm mx-auto">{description}</p>}
  </div>
);

export const AIToolLoadingState: React.FC<{ label: string }> = ({ label }) => (
  <div className="flex items-center justify-center gap-2.5 rounded-xl border border-sky-400/15 bg-[#061326]/80 py-8 text-xs text-cyan-200">
    <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
    <span>{label}</span>
  </div>
);

export interface AIToolContextPanelProps {
  locale: 'ar' | 'en';
  aboutTitle?: string;
  aboutText: string;
  presetsTitle?: string;
  presets?: AIToolPreset[];
  tipsTitle?: string;
  tips?: string[];
  extra?: React.ReactNode;
}

export const AIToolContextPanel: React.FC<AIToolContextPanelProps> = ({
  locale,
  aboutTitle,
  aboutText,
  presetsTitle,
  presets = [],
  tipsTitle,
  tips = [],
  extra,
}) => {
  const isAr = locale === 'ar';
  const Arrow = isAr ? ChevronLeft : ChevronRight;

  return (
    <aside
      data-testid="ai-tool-context-panel"
      className="w-full xl:w-[290px] 2xl:w-[310px] shrink-0 space-y-4"
    >
      {/* About the Tool */}
      <section className="rounded-2xl border border-sky-400/15 bg-gradient-to-b from-[#0C1F38]/90 to-[#081528]/95 p-5 space-y-2.5 shadow-[0_10px_28px_rgba(2,8,20,0.4)]">
        <div className="flex items-center gap-2 text-sm font-bold text-white">
          <Info className="w-4 h-4 text-cyan-400 shrink-0" />
          <span>{aboutTitle || (isAr ? 'عن الأداة' : 'About this tool')}</span>
        </div>
        <p className="text-xs text-slate-300/90 leading-relaxed">{aboutText}</p>
      </section>

      {/* Presets */}
      {presets.length > 0 && (
        <section className="rounded-2xl border border-sky-400/15 bg-gradient-to-b from-[#0C1F38]/90 to-[#081528]/95 p-5 space-y-3 shadow-[0_10px_28px_rgba(2,8,20,0.4)]">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <Layers className="w-4 h-4 text-cyan-400 shrink-0" />
            <span>{presetsTitle || (isAr ? 'قوالب جاهزة' : 'Ready presets')}</span>
          </div>
          <div className="space-y-2">
            {presets.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={preset.onSelect}
                className="w-full flex items-center justify-between gap-2 rounded-xl border border-sky-400/15 bg-[#08182E]/90 hover:bg-[#0E2646] hover:border-cyan-400/45 px-3.5 py-2.5 text-xs font-medium text-slate-200 hover:text-white transition"
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  {preset.icon && <span className="text-cyan-400 shrink-0">{preset.icon}</span>}
                  <span className="truncate">{preset.label}</span>
                </span>
                <Arrow className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Tips */}
      {tips.length > 0 && (
        <section className="rounded-2xl border border-sky-400/15 bg-gradient-to-b from-[#0C1F38]/90 to-[#081528]/95 p-5 space-y-3 shadow-[0_10px_28px_rgba(2,8,20,0.4)]">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <Sparkles className="w-4 h-4 text-cyan-400 shrink-0" />
            <span>{tipsTitle || (isAr ? 'نصائح للحصول على نتيجة أفضل' : 'Tips for better results')}</span>
          </div>
          <ul className="space-y-2">
            {tips.map((tip, idx) => (
              <li key={idx} className="flex items-start gap-2 text-xs text-slate-300/90 leading-relaxed">
                <Check className="w-3.5 h-3.5 text-cyan-400 shrink-0 mt-0.5" />
                <span>{tip}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {extra}
    </aside>
  );
};
