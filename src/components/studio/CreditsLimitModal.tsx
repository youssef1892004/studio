"use client";

import React from 'react';
import { X, Zap, AlertTriangle, ArrowUpRight, Calendar, History } from 'lucide-react';
import Button from '@/components/ui/Button';
import { useRouter } from 'next/navigation';

interface CreditsLimitModalProps {
  isOpen: boolean;
  onClose: () => void;
  requiredCredits?: number;
  remainingCredits?: number;
  resetDate?: string;
  onUpgradeClick?: () => void;
}

export default function CreditsLimitModal({
  isOpen,
  onClose,
  requiredCredits = 10,
  remainingCredits = 0,
  resetDate,
  onUpgradeClick,
}: CreditsLimitModalProps) {
  const router = useRouter();

  if (!isOpen) return null;

  const formattedResetDate = resetDate
    ? new Date(resetDate).toLocaleDateString('ar-EG', { month: 'long', day: 'numeric', year: 'numeric' })
    : 'بداية الشهر القادم';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4 animate-in fade-in duration-200">
      <div className="bg-[#121827] border border-slate-800 rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-5 text-white relative">
        <button
          onClick={onClose}
          className="absolute top-4 right-4 text-slate-400 hover:text-white transition-colors p-1 rounded-lg hover:bg-slate-800"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="flex items-center space-x-3 space-x-reverse">
          <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-400 shrink-0">
            <Zap className="w-6 h-6 fill-amber-400" />
          </div>
          <div>
            <h3 className="text-lg font-bold text-white">عفواً، رصيدك لا يكفي (Not Enough Credits)</h3>
            <p className="text-xs text-slate-400 mt-0.5">لقد استهلكت رصيدك المتاح لهذه العملية.</p>
          </div>
        </div>

        <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-4 space-y-2.5 text-xs">
          <div className="flex justify-between items-center">
            <span className="text-slate-400">الرصيد المتاح حالياً:</span>
            <span className="font-extrabold text-amber-400">{remainingCredits} رصيد</span>
          </div>
          <div className="flex justify-between items-center border-t border-slate-800/80 pt-2">
            <span className="text-slate-400">الرصيد المطلوب للعملية:</span>
            <span className="font-extrabold text-white">{requiredCredits} رصيد</span>
          </div>
          <div className="flex justify-between items-center border-t border-slate-800/80 pt-2">
            <span className="text-slate-400">تاريخ التجديد القادم:</span>
            <span className="text-slate-300 flex items-center gap-1 font-medium">
              <Calendar className="w-3.5 h-3.5 text-slate-500" />
              {formattedResetDate}
            </span>
          </div>
        </div>

        <p className="text-xs text-slate-400 leading-relaxed">
          يمكنك ترقية باقتك فوراً للحصول على رصيد شهري إضافي ومتابعة استخدام أدوات الذكاء الاصطناعي والتفريغ والتوليد الصوتي دون انقطاع.
        </p>

        <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
          <Button
            onClick={() => {
              onClose();
              if (onUpgradeClick) {
                onUpgradeClick();
              } else {
                router.push('/subscription');
              }
            }}
            className="flex-1 bg-blue-600 hover:bg-blue-500 text-white py-2.5 rounded-xl flex items-center justify-center font-bold text-xs transition-colors shadow-lg shadow-blue-600/20"
          >
            <ArrowUpRight className="w-4 h-4 ml-1.5" />
            ترقية الباقة الآن (Upgrade)
          </Button>
          <Button
            onClick={() => {
              onClose();
              router.push('/subscription');
            }}
            variant="secondary"
            className="px-4 py-2.5 text-xs text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 rounded-xl flex items-center justify-center gap-1.5"
          >
            <History className="w-3.5 h-3.5" />
            عرض الاستهلاك
          </Button>
        </div>
      </div>
    </div>
  );
}
