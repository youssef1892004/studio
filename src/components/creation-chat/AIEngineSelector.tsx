'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Film, Sparkles } from 'lucide-react';
import type { CreationAIEngine } from '@/lib/types';

export interface AIEngineSelectorProps {
  uiLocale: 'ar' | 'en';
  value: CreationAIEngine;
  disabled?: boolean;
  onChange: (nextEngine: CreationAIEngine) => void;
}

interface EngineOptionMeta {
  id: CreationAIEngine;
  labelAr: string;
  labelEn: string;
  descAr: string;
  descEn: string;
  recommended?: boolean;
}

export const CREATION_ENGINE_OPTIONS: EngineOptionMeta[] = [
  {
    id: 'creative_brain',
    labelAr: 'العقل الإبداعي',
    labelEn: 'AI Creative Brain',
    descAr: 'إخراج إبداعي متكامل وبناء مشاهد احترافي وتوجيه بصري ذكي.',
    descEn: 'Autonomous art-directed visual storytelling, bespoke frames, and motion direction.',
    recommended: true,
  },
  {
    id: 'classic_director',
    labelAr: 'المخرج الذكي الكلاسيكي',
    labelEn: 'Classic AI Director',
    descAr: 'تخطيط منظم وبناء مشاهد متتابع مباشرة على خط الزمن داخل الاستوديو.',
    descEn: 'Structured timeline-first scene production built directly into multi-track layers.',
  },
];

export function getEngineDisplayLabel(
  engine: CreationAIEngine | undefined,
  uiLocale: 'ar' | 'en'
): string {
  const target = engine === 'classic_director' ? CREATION_ENGINE_OPTIONS[1] : CREATION_ENGINE_OPTIONS[0];
  return uiLocale === 'ar' ? target.labelAr : target.labelEn;
}

export const AIEngineSelector: React.FC<AIEngineSelectorProps> = ({
  uiLocale,
  value,
  disabled = false,
  onChange,
}) => {
  const isAr = uiLocale === 'ar';
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const activeMeta =
    CREATION_ENGINE_OPTIONS.find((o) => o.id === value) || CREATION_ENGINE_OPTIONS[0];
  const isClassic = value === 'classic_director';

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative inline-block">
      <button
        type="button"
        data-testid="ai-engine-selector-trigger"
        data-engine={value}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={isAr ? 'اختر محرك الإنتاج' : 'Select AI creation mode'}
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold border transition-all disabled:opacity-50 ${
          isClassic
            ? 'bg-violet-500/15 hover:bg-violet-500/20 text-violet-200 border-violet-400/35'
            : 'bg-cyan-500/15 hover:bg-cyan-500/20 text-cyan-200 border-cyan-400/35'
        }`}
      >
        {isClassic ? (
          <Film className="w-3.5 h-3.5 text-violet-300 shrink-0" />
        ) : (
          <Sparkles className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
        )}
        <span className="truncate max-w-[165px] sm:max-w-none">
          {isAr ? activeMeta.labelAr : activeMeta.labelEn}
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 opacity-80 transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          data-testid="ai-engine-selector-menu"
          className="absolute bottom-full mb-2 start-0 z-[80] w-72 sm:w-80 max-w-[calc(100vw-2rem)] rounded-2xl bg-[#0B1526] border border-white/15 shadow-2xl shadow-black/80 p-1.5 space-y-1"
        >
          <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-gray-400">
            {isAr ? 'وضع الإخراج والإنتاج' : 'Production Mode'}
          </div>
          {CREATION_ENGINE_OPTIONS.map((opt) => {
            const selected = opt.id === value;
            const OptIcon = opt.id === 'classic_director' ? Film : Sparkles;
            return (
              <button
                key={opt.id}
                type="button"
                role="option"
                aria-selected={selected}
                data-testid={`ai-engine-option-${opt.id}`}
                onClick={() => {
                  setOpen(false);
                  if (opt.id !== value) {
                    onChange(opt.id);
                  }
                }}
                className={`w-full text-start rounded-xl px-3 py-2.5 transition-colors flex items-start gap-2.5 ${
                  selected
                    ? opt.id === 'classic_director'
                      ? 'bg-violet-500/15 border border-violet-400/35'
                      : 'bg-cyan-500/15 border border-cyan-400/35'
                    : 'hover:bg-white/[0.06] border border-transparent'
                }`}
              >
                <div
                  className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                    opt.id === 'classic_director'
                      ? 'bg-violet-500/20 text-violet-300'
                      : 'bg-cyan-500/20 text-cyan-300'
                  }`}
                >
                  <OptIcon className="w-3.5 h-3.5" />
                </div>

                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-white flex items-center gap-1.5 truncate">
                      <span>{isAr ? opt.labelAr : opt.labelEn}</span>
                      {opt.recommended && (
                        <span className="px-1.5 py-0.5 rounded-full text-[9px] font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 shrink-0">
                          {isAr ? 'موصى به' : 'Recommended'}
                        </span>
                      )}
                    </span>
                    {selected && <Check className="w-3.5 h-3.5 text-cyan-300 shrink-0" />}
                  </div>
                  <p className="text-[11px] text-gray-400 leading-snug">
                    {isAr ? opt.descAr : opt.descEn}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
