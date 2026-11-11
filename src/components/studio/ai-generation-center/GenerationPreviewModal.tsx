'use client';

import React, { useState } from 'react';
import {
  X,
  Play,
  Pause,
  Sparkles,
  Layers,
  Clock,
  Mic,
  Monitor,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ShieldCheck,
} from 'lucide-react';
import { AIGenerationJob } from '@/lib/director/ai-generation-jobs-db';
import type { StudioController } from '../studio-page/hooks/useStudioController';

interface GenerationPreviewModalProps {
  job: AIGenerationJob | null;
  isOpen: boolean;
  onClose: () => void;
  onApplyToTimeline: (job: AIGenerationJob) => void;
}

export default function GenerationPreviewModal({
  job,
  isOpen,
  onClose,
  onApplyToTimeline,
}: GenerationPreviewModalProps) {
  const [activeSceneIndex, setActiveSceneIndex] = useState(0);
  const [isPlayingAudio, setIsPlayingAudio] = useState(false);
  const audioRef = React.useRef<HTMLAudioElement | null>(null);

  if (!isOpen || !job) return null;

  const plan = job.result?.plan;
  const scenes = plan?.scenes || [];
  const currentScene = scenes[activeSceneIndex] || scenes[0];
  const narration = currentScene?.audioIntent?.narration;

  const toggleAudio = () => {
    if (!audioRef.current) return;
    if (isPlayingAudio) {
      audioRef.current.pause();
      setIsPlayingAudio(false);
    } else {
      audioRef.current.play().catch(() => {});
      setIsPlayingAudio(true);
    }
  };

  return (
    <div className="fixed inset-0 z-[150] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-200">
      <div className="relative w-full max-w-4xl max-h-[90vh] bg-[#0c1523] border border-white/15 rounded-3xl shadow-2xl flex flex-col overflow-hidden text-white">
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between bg-[#111c2e]/70">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-[#00B4D8] to-[#90E0EF] flex items-center justify-center text-[#06101B] font-bold shadow-lg shadow-[#00B4D8]/20 shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="font-bold text-sm sm:text-base text-white truncate">
                {plan?.title || job.prompt.slice(0, 50)}
              </h3>
              <div className="flex items-center gap-2 text-xs text-gray-400 mt-0.5">
                <span>{job.configuration.aspectRatio}</span>
                <span>•</span>
                <span>{plan?.totalDuration || job.configuration.targetDuration}s</span>
                <span>•</span>
                <span>{scenes.length} مشاهد</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onApplyToTimeline(job)}
              className="py-2 px-4 rounded-xl bg-gradient-to-r from-[#00B4D8] to-[#0096C7] hover:brightness-110 text-[#06101B] font-extrabold text-xs flex items-center gap-1.5 transition-all shadow-md shadow-[#00B4D8]/20"
            >
              <Sparkles className="w-4 h-4" />
              <span>تطبيق على التايم لاين</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl text-gray-400 hover:text-white hover:bg-white/10 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Scene Carousel Selector */}
          <div className="flex items-center gap-2 overflow-x-auto pb-2 scrollbar-thin">
            {scenes.map((sc, idx) => (
              <button
                key={sc.sceneId}
                type="button"
                onClick={() => {
                  setActiveSceneIndex(idx);
                  setIsPlayingAudio(false);
                }}
                className={`py-2 px-3.5 rounded-xl text-xs font-semibold shrink-0 transition-all flex items-center gap-2 border ${
                  activeSceneIndex === idx
                    ? 'bg-[#00B4D8]/20 border-[#00B4D8]/60 text-white shadow-sm shadow-[#00B4D8]/20'
                    : 'bg-white/5 border-white/5 text-gray-400 hover:text-white hover:bg-white/10'
                }`}
              >
                <span className="w-5 h-5 rounded-md bg-black/40 flex items-center justify-center font-mono text-[10px]">
                  {idx + 1}
                </span>
                <span className="truncate max-w-[120px]">{sc.name}</span>
                <span className="text-[10px] opacity-70 font-mono">{sc.duration}s</span>
              </button>
            ))}
          </div>

          {currentScene ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
              {/* Scene Visual Preview Box */}
              <div className="space-y-3">
                <div className="relative aspect-video rounded-2xl bg-black/60 border border-white/10 overflow-hidden flex items-center justify-center p-4">
                  {currentScene.assetManifest?.selectedAssets?.[0]?.assetUrl ? (
                    <img
                      src={
                        currentScene.assetManifest.selectedAssets[0].assetUrl.startsWith('http')
                          ? `/api/asset-proxy?url=${encodeURIComponent(
                              currentScene.assetManifest.selectedAssets[0].assetUrl
                            )}`
                          : currentScene.assetManifest.selectedAssets[0].assetUrl
                      }
                      alt={currentScene.name}
                      className="w-full h-full object-contain"
                    />
                  ) : currentScene.motionGraphics ? (
                    <div className="text-center space-y-2">
                      <Monitor className="w-12 h-12 text-[#00B4D8] mx-auto animate-pulse" />
                      <span className="text-xs font-bold text-[#90E0EF] block">
                        مشهد موشن جرافيك: {currentScene.motionGraphics.layoutId}
                      </span>
                      <p className="text-[11px] text-gray-400 max-w-xs mx-auto">
                        {currentScene.headlineText || 'تصميم حركي سينمائي متكامل'}
                      </p>
                    </div>
                  ) : (
                    <div className="text-center space-y-2 text-gray-400">
                      <Layers className="w-10 h-10 mx-auto opacity-50" />
                      <span className="text-xs">مشهد سينمائي مع وسائط بصرية</span>
                    </div>
                  )}

                  <span className="absolute bottom-2.5 start-2.5 px-2 py-0.5 rounded bg-black/70 text-[10px] font-mono border border-white/10">
                    ⏱️ مدة المشهد: {currentScene.duration}s
                  </span>
                </div>

                {/* Voiceover Player if available */}
                {narration?.audioUrl && (
                  <div className="p-3 rounded-xl bg-[#132034] border border-emerald-500/30 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <button
                        type="button"
                        onClick={toggleAudio}
                        className="w-8 h-8 rounded-full bg-emerald-500 text-[#06101B] flex items-center justify-center font-bold shrink-0 hover:scale-105 transition-transform"
                      >
                        {isPlayingAudio ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
                      </button>
                      <div className="min-w-0">
                        <span className="text-xs font-bold text-emerald-300 block">
                          🎙️ التعليق الصوتي المُسجّل
                        </span>
                        <span className="text-[10px] text-gray-400 font-mono">
                          المدة: {narration.targetDuration}s
                        </span>
                      </div>
                    </div>
                    <audio
                      ref={audioRef}
                      src={narration.audioUrl}
                      onEnded={() => setIsPlayingAudio(false)}
                      className="hidden"
                    />
                  </div>
                )}
              </div>

              {/* Scene Script & Details */}
              <div className="space-y-4">
                <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 space-y-3">
                  <div>
                    <span className="text-[10px] font-bold text-[#00B4D8] uppercase tracking-wider block">
                      العنوان الرئيسي للمشهد
                    </span>
                    <h4 className="text-sm font-bold text-white mt-0.5">
                      {currentScene.headlineText || currentScene.name}
                    </h4>
                  </div>

                  <div>
                    <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block">
                      نص التعليق الصوتي (Voiceover Script)
                    </span>
                    <p className="text-xs text-gray-300 leading-relaxed mt-1 p-2.5 rounded-xl bg-black/30 border border-white/5">
                      {currentScene.scriptSegment || 'لا يوجد نص تعليق صوتي لهذا المشهد.'}
                    </p>
                  </div>

                  {currentScene.visualPrompt && (
                    <div>
                      <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block">
                        التوجيه البصري (Visual Direction)
                      </span>
                      <p className="text-[11px] text-gray-400 leading-snug mt-0.5">
                        {currentScene.visualPrompt}
                      </p>
                    </div>
                  )}
                </div>

                {/* Matched Assets for Scene */}
                {currentScene.assetManifest?.selectedAssets &&
                  currentScene.assetManifest.selectedAssets.length > 0 && (
                    <div className="p-3.5 rounded-2xl bg-emerald-500/[0.06] border border-emerald-500/20 space-y-2">
                      <span className="text-[11px] font-bold text-emerald-300 flex items-center gap-1.5">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        <span>الأصول المستخدمة في هذا المشهد</span>
                      </span>
                      <div className="space-y-1.5">
                        {currentScene.assetManifest.selectedAssets.map((asset) => (
                          <div
                            key={asset.assetId}
                            className="flex items-center gap-2 text-xs text-gray-300 bg-black/30 p-1.5 rounded-lg border border-white/5"
                          >
                            <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
                            <span className="truncate flex-1">{asset.assetName || asset.assetId}</span>
                            <span className="text-[10px] text-emerald-400 font-mono">
                              {asset.role}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
              </div>
            </div>
          ) : (
            <div className="py-12 text-center text-gray-400 text-sm">
              لا توجد مشاهد مسجلة في هذا التوليد.
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-6 py-3.5 border-t border-white/10 flex items-center justify-between bg-[#111c2e]/60">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={activeSceneIndex === 0}
              onClick={() => {
                setActiveSceneIndex((i) => Math.max(0, i - 1));
                setIsPlayingAudio(false);
              }}
              className="py-1.5 px-3 rounded-lg bg-white/5 hover:bg-white/10 text-xs font-semibold disabled:opacity-30 flex items-center gap-1"
            >
              <ChevronRight className="w-3.5 h-3.5" />
              <span>المشهد السابق</span>
            </button>
            <button
              type="button"
              disabled={activeSceneIndex >= scenes.length - 1}
              onClick={() => {
                setActiveSceneIndex((i) => Math.min(scenes.length - 1, i + 1));
                setIsPlayingAudio(false);
              }}
              className="py-1.5 px-3 rounded-lg bg-white/5 hover:bg-white/10 text-xs font-semibold disabled:opacity-30 flex items-center gap-1"
            >
              <span>المشهد التالي</span>
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="py-2 px-4 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-semibold text-gray-300"
            >
              إغلاق المعاينة
            </button>
            <button
              type="button"
              onClick={() => onApplyToTimeline(job)}
              className="py-2 px-5 rounded-xl bg-gradient-to-r from-[#00B4D8] to-[#0096C7] hover:brightness-110 text-[#06101B] font-extrabold text-xs flex items-center gap-1.5 shadow-md shadow-[#00B4D8]/20"
            >
              <Sparkles className="w-4 h-4" />
              <span>تطبيق على التايم لاين</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

