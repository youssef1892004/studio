'use client';

import React, { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { Monitor, Sparkles, ArrowLeft, ArrowRight, Loader2 } from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';
import {
  STUDIO_DESKTOP_MIN_WIDTH_PX,
  shouldAllowFullStudioViewport,
} from '@/lib/creation-chat/landing-helpers';

const StudioPageClient = dynamic(
  () => import('@/components/studio/StudioPageClient'),
  {
    ssr: false,
    loading: () => (
      <div className="h-screen w-screen bg-[#0F172A] flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-[#00A6FB]" />
      </div>
    ),
  }
);

export interface StudioDesktopGateProps {
  projectId: string;
  locale?: string;
}

export function StudioDesktopGate({ projectId, locale }: StudioDesktopGateProps) {
  const { locale: ctxLocale } = useLanguage();
  const effectiveLocale =
    locale === 'en' || locale === 'ar'
      ? locale
      : ctxLocale === 'en'
        ? 'en'
        : 'ar';
  const isAr = effectiveLocale === 'ar';

  // Always start in 'checking' on both SSR and initial client render to guarantee zero hydration mismatch.
  const [viewportState, setViewportState] = useState<'checking' | 'mobile' | 'desktop'>('checking');

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const updateViewport = () => {
      const width = window.innerWidth;
      setViewportState(shouldAllowFullStudioViewport(width) ? 'desktop' : 'mobile');
    };

    updateViewport();

    const mq = window.matchMedia?.(`(min-width: ${STUDIO_DESKTOP_MIN_WIDTH_PX}px)`);
    const handleMediaChange = () => updateViewport();

    if (mq?.addEventListener) {
      mq.addEventListener('change', handleMediaChange);
    } else if (mq?.addListener) {
      mq.addListener(handleMediaChange);
    }
    window.addEventListener('resize', updateViewport);

    return () => {
      if (mq?.removeEventListener) {
        mq.removeEventListener('change', handleMediaChange);
      } else if (mq?.removeListener) {
        mq.removeListener(handleMediaChange);
      }
      window.removeEventListener('resize', updateViewport);
    };
  }, []);

  if (viewportState === 'checking') {
    return (
      <div
        data-testid="studio-viewport-checking"
        className="h-screen w-screen bg-[#0F172A] flex items-center justify-center"
      >
        <Loader2 className="w-7 h-7 animate-spin text-[#00A6FB]" />
      </div>
    );
  }

  if (viewportState === 'mobile') {
    return (
      <div
        dir={isAr ? 'rtl' : 'ltr'}
        data-testid="studio-mobile-gate"
        className="min-h-screen w-full overflow-x-hidden bg-[#090B10] text-slate-100 flex flex-col items-center justify-center px-5 py-10 text-center"
      >
        <div className="w-full max-w-md rounded-3xl bg-slate-900/90 border border-slate-800 p-6 sm:p-8 shadow-2xl">
          <div className="w-16 h-16 mx-auto mb-5 rounded-2xl bg-cyan-500/10 border border-cyan-500/25 text-cyan-400 flex items-center justify-center">
            <Monitor className="w-8 h-8" />
          </div>

          <h1 className="text-xl sm:text-2xl font-bold text-white mb-3 leading-snug">
            {isAr
              ? 'الاستوديو الاحترافي مصمم لشاشات الكمبيوتر.'
              : 'Professional Studio is optimized for desktop.'}
          </h1>

          <p className="text-sm text-slate-400 leading-relaxed mb-6">
            {isAr
              ? 'يحتوي الاستوديو الاحترافي على الخط الزمني وأدوات تحرير متقدمة تتطلب شاشة كبيرة. من الهاتف يمكنك إنشاء وتعديل ومعاينة الفيديو بسهولة عبر محادثة الذكاء الاصطناعي.'
              : 'The full timeline editor requires a desktop screen. Continue seamlessly in AI Creation Chat to create, revise, preview, and export your video from mobile.'}
          </p>

          <div className="flex flex-col gap-3">
            <Link
              href={`/${effectiveLocale}/projects/${projectId}/create`}
              data-testid="mobile-gate-continue-chat"
              className="w-full px-5 py-3 rounded-xl bg-gradient-to-r from-[#00A6FB] to-blue-600 hover:from-[#1DB2FF] hover:to-blue-500 text-white text-sm font-bold flex items-center justify-center gap-2 shadow-lg shadow-[#00A6FB]/25 transition-all"
            >
              <Sparkles className="w-4 h-4 shrink-0" />
              <span>
                {isAr ? 'المتابعة في محادثة AI' : 'Continue in AI Chat'}
              </span>
            </Link>

            <Link
              href={`/${effectiveLocale}/projects`}
              data-testid="mobile-gate-back-projects"
              className="w-full px-5 py-2.5 rounded-xl bg-slate-800/80 hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              {isAr ? (
                <ArrowRight className="w-4 h-4 shrink-0" />
              ) : (
                <ArrowLeft className="w-4 h-4 shrink-0" />
              )}
              <span>{isAr ? 'العودة إلى المشاريع' : 'Back to Projects'}</span>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div data-testid="studio-desktop-shell" className="h-screen w-screen overflow-hidden">
      <StudioPageClient />
    </div>
  );
}
