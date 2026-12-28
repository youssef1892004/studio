'use client';

import React from 'react';
import { MessageCircle, AlertCircle } from 'lucide-react';

interface SupportAndRefundNoticeProps {
  locale?: string;
  compact?: boolean;
  dark?: boolean;
}

export default function SupportAndRefundNotice({
  locale = 'ar',
  compact = false,
  dark = false,
}: SupportAndRefundNoticeProps) {
  const isAr = locale === 'ar';
  const whatsapp = process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP || '01555222467';
  const waHref = `https://wa.me/2${whatsapp.replace(/^0+/, '0').replace(/\D/g, '')}`;

  const containerCls = dark
    ? 'bg-slate-900/70 border-slate-800 text-slate-200'
    : 'bg-amber-50/80 dark:bg-zinc-900/60 border-amber-200/80 dark:border-zinc-800 text-gray-800 dark:text-gray-200';

  return (
    <div className={`rounded-2xl border p-4 ${compact ? 'space-y-2' : 'space-y-3'} ${containerCls}`}>
      <div className="flex items-start gap-2.5 text-xs sm:text-sm leading-relaxed">
        <AlertCircle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
        <div>
          <span className="font-bold">
            {isAr ? 'سياسة الاسترجاع: ' : 'Refund Policy: '}
          </span>
          <span>
            {isAr
              ? 'المحتوى الرقمي والباقات والرصيد تُفعّل فورياً ولا تقبل الاسترجاع بعد إتمام الشراء.'
              : 'Digital content, plans, and credits are activated immediately and are non-refundable once purchased.'}
          </span>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-black/5 dark:border-white/10 text-xs sm:text-sm">
        <span className="font-semibold flex items-center gap-1.5">
          <MessageCircle className="w-4 h-4 text-emerald-500" />
          {isAr ? 'الدعم الفني المباشر (واتساب):' : 'Direct Technical Support (WhatsApp):'}
        </span>
        <a
          href={waHref}
          target="_blank"
          rel="noopener noreferrer"
          dir="ltr"
          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-bold hover:bg-emerald-500/25 transition-colors"
        >
          {whatsapp}
        </a>
      </div>
    </div>
  );
}
