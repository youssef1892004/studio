'use client';

import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  Clock,
  Edit3,
  Film,
  Loader2,
  Mic,
  Palette,
  Send,
  Sparkles,
  Video,
  X,
} from 'lucide-react';
import type { CreativeProductionPlan } from '@/lib/creative-brain/types';
import type { CreationAIEngine, ProjectVoiceSettings } from '@/lib/types';
import { buildFriendlyStoryboardView } from '@/lib/creation-chat/chat-helpers';
import { buildFriendlyClassicStoryboardView } from '@/lib/creation-chat/classic-director-adapter';
import { getEngineDisplayLabel } from './AIEngineSelector';

export interface StoryboardApprovalCardProps {
  uiLocale: 'ar' | 'en';
  engine?: CreationAIEngine;
  plan?: CreativeProductionPlan | null;
  classicPlan?: Record<string, any> | null;
  voiceSettings?: ProjectVoiceSettings | null;
  isApproved: boolean;
  isProducing: boolean;
  isRevising: boolean;
  onApproveAndProduce: () => void;
  onRequestChanges: (feedback: string) => void;
  onOpenVoiceLibrary?: () => void;
  onOpenSceneVoicePicker?: (sceneId: string, sceneTitle: string) => void;
  onClearSceneVoiceOverride?: (sceneId: string) => void;
}

export const StoryboardApprovalCard: React.FC<StoryboardApprovalCardProps> = ({
  uiLocale,
  engine = 'creative_brain',
  plan,
  classicPlan,
  voiceSettings,
  isApproved,
  isProducing,
  isRevising,
  onApproveAndProduce,
  onRequestChanges,
  onOpenVoiceLibrary,
  onOpenSceneVoicePicker,
  onClearSceneVoiceOverride,
}) => {
  const isAr = uiLocale === 'ar';
  const effectiveEngine: CreationAIEngine =
    engine === 'classic_director' && classicPlan ? 'classic_director' : 'creative_brain';
  const storyboard = useMemo(() => {
    if (effectiveEngine === 'classic_director' && classicPlan) {
      return buildFriendlyClassicStoryboardView(classicPlan, uiLocale);
    }
    if (plan) {
      return buildFriendlyStoryboardView(plan, uiLocale);
    }
    if (classicPlan) {
      return buildFriendlyClassicStoryboardView(classicPlan, uiLocale);
    }
    return buildFriendlyClassicStoryboardView({ scenes: [] }, uiLocale);
  }, [effectiveEngine, classicPlan, plan, uiLocale]);
  const [showChangeInput, setShowChangeInput] = useState(false);
  const [changeFeedback, setChangeFeedback] = useState('');

  const engineLabel = getEngineDisplayLabel(effectiveEngine, uiLocale);

  const handleSubmitChanges = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = changeFeedback.trim();
    if (!trimmed) return;
    onRequestChanges(trimmed);
    setChangeFeedback('');
    setShowChangeInput(false);
  };

  return (
    <div
      data-testid="storyboard-approval-card"
      className="rounded-2xl bg-[#0D1829]/95 border border-cyan-400/25 shadow-xl shadow-black/30 overflow-hidden"
    >
      {/* Top Creative Summary */}
      <div className="p-4 sm:p-5 bg-gradient-to-br from-[#00B4D8]/15 via-[#0D1829] to-violet-500/10 border-b border-white/10 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1 min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-cyan-300">
                <Sparkles className="w-3.5 h-3.5" />
                <span>{isAr ? 'مقترح لوحة القصة والإنتاج' : 'Creative Storyboard Proposal'}</span>
              </div>
              <span
                data-testid="storyboard-engine-badge"
                className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                  effectiveEngine === 'classic_director'
                    ? 'bg-violet-500/15 text-violet-200 border-violet-400/30'
                    : 'bg-cyan-500/15 text-cyan-200 border-cyan-400/30'
                }`}
              >
                {engineLabel}
              </span>
            </div>
            <h3 dir="auto" className="text-base sm:text-lg font-bold text-white leading-snug">
              {storyboard.title}
            </h3>
            <p dir="auto" className="text-xs sm:text-sm text-gray-300 leading-relaxed">{storyboard.logline}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0 text-xs">
            <span className="px-2.5 py-1 rounded-full bg-white/5 border border-white/10 text-gray-200 flex items-center gap-1">
              <Clock className="w-3.5 h-3.5 text-cyan-400" />
              <span>
                {storyboard.totalDurationSec}
                {isAr ? ' ث' : 's'}
              </span>
            </span>
            <span className="px-2.5 py-1 rounded-full bg-white/5 border border-white/10 text-gray-200">
              {storyboard.aspectRatio}
            </span>
            <span className="px-2.5 py-1 rounded-full bg-white/5 border border-white/10 text-gray-200">
              {storyboard.languageLabel}
            </span>
          </div>
        </div>

        {/* Visual Identity & Concept */}
        <div className="p-3 rounded-xl bg-black/25 border border-white/5 space-y-2">
          <div className="text-xs text-gray-200 leading-relaxed">{storyboard.creativeConcept}</div>
          <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px] text-gray-400">
            <div className="flex items-center gap-1.5">
              <Palette className="w-3.5 h-3.5 text-cyan-400" />
              <span>{isAr ? 'لوحة الألوان:' : 'Color palette:'}</span>
              <div className="flex items-center gap-1">
                {storyboard.paletteSwatches.map((hex, idx) => (
                  <span
                    key={`${hex}_${idx}`}
                    title={hex}
                    className="w-3.5 h-3.5 rounded-full border border-white/25"
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>
            </div>
            <span>•</span>
            <span>
              {isAr ? 'الإيقاع:' : 'Pacing:'}{' '}
              <strong className="text-gray-200 font-medium">{storyboard.pacingProfile}</strong>
            </span>
          </div>
        </div>
      </div>

      {/* User-Friendly Scene Storyboard Cards */}
      <div className="p-4 sm:p-5 space-y-3">
        <div className="text-xs font-bold text-gray-300 flex items-center gap-1.5">
          <Film className="w-3.5 h-3.5 text-cyan-400" />
          <span>
            {isAr
              ? `مشاهد الفيديو (${storyboard.scenes.length} مشاهد)`
              : `Scene-by-Scene Breakdown (${storyboard.scenes.length} scenes)`}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {storyboard.scenes.map((scene) => (
            <div
              key={scene.sceneId}
              className="p-3.5 rounded-xl bg-[#070E1A]/80 border border-white/10 space-y-2 hover:border-cyan-400/30 transition-colors"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-6 h-6 rounded-lg bg-cyan-500/20 text-cyan-300 text-xs font-bold flex items-center justify-center shrink-0">
                    {scene.sceneNumber}
                  </span>
                  <span dir="auto" className="text-xs sm:text-sm font-bold text-white truncate">
                    {scene.headline}
                  </span>
                </div>
                <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-white/5 text-gray-300 shrink-0">
                  {scene.durationSec}
                  {isAr ? ' ث' : 's'}
                </span>
              </div>

              <p dir="auto" className="text-xs text-gray-300 leading-relaxed">
                {scene.visualStory}
              </p>

              {scene.narrationText && (
                <div className="p-2 rounded-lg bg-white/[0.03] border border-white/5 text-[11px] text-cyan-100/90 leading-relaxed">
                  <span className="text-cyan-400 font-semibold me-1">
                    {isAr ? 'التعليق الصوتي:' : 'Voiceover:'}
                  </span>
                  <span dir="auto">“{scene.narrationText}”</span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-gray-400 pt-0.5">
                <span dir="auto" className="truncate">
                  {scene.cameraAndMood}
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  {scene.assetCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded bg-white/5 text-gray-300">
                      {isAr ? `${scene.assetCount} عنصر بصري` : `${scene.assetCount} visual(s)`}
                    </span>
                  )}
                  {onOpenSceneVoicePicker && (
                    <span className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        disabled={isProducing || isRevising}
                        onClick={() => onOpenSceneVoicePicker(scene.sceneId, scene.headline)}
                        className={`px-1.5 py-0.5 rounded border inline-flex items-center gap-1 transition-colors disabled:opacity-40 ${
                          voiceSettings?.perSceneOverrides?.[scene.sceneId]
                            ? 'bg-cyan-500/15 border-cyan-400/40 text-cyan-200 hover:bg-cyan-500/25'
                            : 'bg-white/5 border-white/10 text-gray-300 hover:text-white hover:border-white/25'
                        }`}
                        title={isAr ? 'تخصيص صوت لهذا المشهد' : 'Override voice for this scene'}
                      >
                        <Mic className="w-2.5 h-2.5 text-cyan-400" />
                        <span className="max-w-[110px] truncate">
                          {voiceSettings?.perSceneOverrides?.[scene.sceneId]?.voiceName ||
                            (isAr ? 'صوت المشهد' : 'Scene voice')}
                        </span>
                      </button>
                      {voiceSettings?.perSceneOverrides?.[scene.sceneId] &&
                        onClearSceneVoiceOverride && (
                          <button
                            type="button"
                            disabled={isProducing || isRevising}
                            onClick={() => onClearSceneVoiceOverride(scene.sceneId)}
                            title={isAr ? 'الرجوع للصوت الافتراضي للمشروع' : 'Revert to project voice'}
                            className="p-0.5 rounded bg-white/5 hover:bg-red-500/20 text-gray-400 hover:text-red-300"
                          >
                            <X className="w-2.5 h-2.5" />
                          </button>
                        )}
                    </span>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Collapsible Technical Specs (hidden from ordinary users by default) */}
        <details className="pt-1">
          <summary className="text-[11px] text-gray-400 hover:text-gray-200 cursor-pointer select-none inline-flex items-center gap-1">
            <ChevronDown className="w-3.5 h-3.5" />
            <span>
              {isAr
                ? 'عرض التفاصيل الإنتاجية المتقدمة'
                : 'Advanced production details'}
            </span>
          </summary>
          <div className="mt-2 p-3 rounded-xl bg-black/30 border border-white/10 text-[11px] text-gray-300 space-y-1.5">
            <div>
              {isAr ? 'وضع الإخراج المختار:' : 'Selected direction mode:'}{' '}
              <span className="text-violet-300 font-medium">{engineLabel}</span>
            </div>
            {effectiveEngine === 'creative_brain' && plan && (
              <>
                <div>
                  {isAr ? 'إجمالي النبضات الحركية المخططة:' : 'Planned animation beats:'}{' '}
                  <span className="font-mono text-cyan-300">
                    {plan.scenes.reduce((acc, s) => acc + (s.animationInstructions?.timingBeats?.length || 0), 0)}
                  </span>
                </div>
                <div>
                  {isAr ? 'المؤثرات الصوتية المطلوبة:' : 'Planned SFX cues:'}{' '}
                  <span className="font-mono text-amber-300">
                    {plan.scenes.reduce((acc, s) => acc + (s.audioInstructions?.soundEffects?.length || 0), 0)}
                  </span>
                </div>
              </>
            )}
          </div>
        </details>

        {/* Revision Feedback Input (when requested) */}
        {showChangeInput && (
          <form onSubmit={handleSubmitChanges} className="pt-2 space-y-2">
            <textarea
              rows={2}
              value={changeFeedback}
              onChange={(e) => setChangeFeedback(e.target.value)}
              placeholder={
                isAr
                  ? 'اكتب التعديلات المطلوبة قبل الإنتاج (مثال: اختصر المشهد الثاني واجعل النبرة أكثر حيوية)...'
                  : 'Describe what you would like adjusted before production (e.g., make Scene 2 faster and highlight pricing)...'
              }
              className="w-full rounded-xl bg-[#070E1A] border border-cyan-400/30 p-2.5 text-xs sm:text-sm text-white placeholder-gray-500 outline-none focus:border-cyan-400"
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowChangeInput(false)}
                className="px-3 py-1.5 rounded-lg text-xs text-gray-400 hover:text-white"
              >
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={!changeFeedback.trim() || isRevising}
                className="px-4 py-1.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-40"
              >
                {isRevising ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                <span>{isAr ? 'تحديث الخطة' : 'Update Plan'}</span>
              </button>
            </div>
          </form>
        )}

        {/* Narration Voice Summary Bar */}
        {onOpenVoiceLibrary && (
          <div className="p-2.5 rounded-xl bg-white/[0.03] border border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <Mic className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
              <span className="text-gray-400">
                {isAr ? 'صوت التعليق للمشروع:' : 'Project Narration Voice:'}
              </span>
              <span className="font-semibold text-cyan-200 truncate">
                {voiceSettings?.defaultVoiceName ||
                  (isAr ? 'الصوت المصري الافتراضي' : 'Default Narration Voice')}
              </span>
            </div>
            <button
              type="button"
              disabled={isProducing || isRevising}
              onClick={onOpenVoiceLibrary}
              className="px-2.5 py-1 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/30 text-[11px] font-semibold text-cyan-200 transition-colors disabled:opacity-40"
            >
              {isAr ? 'تغيير الصوت والمكتبة المصرية' : 'Change Voice / Library'}
            </button>
          </div>
        )}

        {/* Approval & Production Buttons */}
        <div className="pt-2 border-t border-white/10 flex flex-wrap items-center justify-between gap-2.5">
          <div className="text-xs text-gray-400">
            {isApproved ? (
              <span className="inline-flex items-center gap-1.5 text-emerald-300 font-semibold">
                <CheckCircle2 className="w-4 h-4" />
                {isAr ? 'تم اعتماد الخطة ودخلت مسار الإنتاج' : 'Approved and sent to production'}
              </span>
            ) : (
              <span>
                {isAr
                  ? 'راجع المشاهد ثم اعتمد الخطة لبدء تجهيز الوسائط والصوت والمعاينة.'
                  : 'Review the storyboard above, then approve to produce visuals, voice, and video.'}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isProducing || isRevising}
              onClick={() => setShowChangeInput((v) => !v)}
              className="px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-xs font-semibold text-gray-200 flex items-center gap-1.5 transition-colors disabled:opacity-40"
            >
              <Edit3 className="w-3.5 h-3.5 text-violet-300" />
              <span>{isAr ? 'طلب تعديل' : 'Request Changes'}</span>
            </button>

            <button
              type="button"
              data-testid="approve-produce-btn"
              disabled={isProducing || isRevising}
              onClick={onApproveAndProduce}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#00B4D8] to-blue-600 hover:from-[#00C4EB] hover:to-blue-500 text-white text-xs sm:text-sm font-bold flex items-center gap-2 shadow-lg shadow-cyan-950/50 transition-all disabled:opacity-50"
            >
              {isProducing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{isAr ? 'جاري الإنتاج...' : 'Producing Video...'}</span>
                </>
              ) : (
                <>
                  <Video className="w-4 h-4" />
                  <span>
                    {isApproved
                      ? isAr
                        ? 'إعادة إنتاج الفيديو'
                        : 'Re-run Production'
                      : isAr
                        ? 'الموافقة وإنتاج الفيديو'
                        : 'Approve & Produce'}
                  </span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
