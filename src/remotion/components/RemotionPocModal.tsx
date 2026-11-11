'use client';

/**
 * Muejam Studio — Remotion POC Modal & Inspector
 *
 * Isolated preview modal to inspect canonical MotionGraphicsDocuments
 * running through the Remotion Rendering Backend without disrupting the main editor.
 */

import React, { useState } from 'react';
import { MotionGraphicsDocument } from '../../lib/motion-graphics/types';
import { createArabicExplainer10sScene } from '../../lib/motion-graphics/code-authored/sample-scenes/arabic-explainer-10s';
import { RemotionPlayerBridge } from './RemotionPlayerBridge';
import { X, Layers, Code, PlayCircle } from 'lucide-react';

export interface RemotionPocModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialDocument?: MotionGraphicsDocument;
}

export const RemotionPocModal: React.FC<RemotionPocModalProps> = ({
  isOpen,
  onClose,
  initialDocument,
}) => {
  // If no document passed, load representative real project 10-second scene
  const [activeDoc, setActiveDoc] = useState<MotionGraphicsDocument>(() => {
    if (initialDocument) return initialDocument;
    const realSample = createArabicExplainer10sScene({
      headline: 'تحكّم برمجي كامل في كل حركة وإطار',
      primaryColor: '#0062A8',
      accentColor: '#0084D6',
    });
    return realSample.nativeDocument;
  });

  const [activeTab, setActiveTab] = useState<'preview' | 'json'>('preview');

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4 animate-in fade-in duration-200">
      <div className="relative w-full max-w-5xl bg-[#090F1C] border border-slate-700/80 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Modal Top Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800 bg-slate-900/60">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-cyan-500/10 text-cyan-400 border border-cyan-500/20">
              <PlayCircle className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white flex items-center gap-2">
                Remotion Composition Backend — إثبات المفهوم (POC)
              </h2>
              <p className="text-xs text-slate-400">
                تشغيل وثيقة MotionGraphicsDocument حقيقية عبر محرك Remotion بمعزل عن التايملاين الأساسي
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="flex bg-slate-800/80 rounded-lg p-1 text-xs">
              <button
                onClick={() => setActiveTab('preview')}
                className={`px-3 py-1.5 rounded-md transition-colors flex items-center gap-1.5 ${
                  activeTab === 'preview' ? 'bg-cyan-500 text-slate-950 font-semibold' : 'text-slate-300 hover:text-white'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                المعاينة التفاعلية
              </button>
              <button
                onClick={() => setActiveTab('json')}
                className={`px-3 py-1.5 rounded-md transition-colors flex items-center gap-1.5 ${
                  activeTab === 'json' ? 'bg-cyan-500 text-slate-950 font-semibold' : 'text-slate-300 hover:text-white'
                }`}
              >
                <Code className="w-3.5 h-3.5" />
                بيانات الوثيقة
              </button>
            </div>

            <button
              onClick={onClose}
              className="p-2 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-6">
          {activeTab === 'preview' ? (
            <div className="flex flex-col gap-4">
              <RemotionPlayerBridge document={activeDoc} autoPlay={false} />

              <div className="grid grid-cols-3 gap-4 text-xs">
                <div className="p-3 rounded-xl bg-slate-900/60 border border-slate-800 flex flex-col gap-1">
                  <span className="text-slate-400">النموذج المصدر (Source of Truth):</span>
                  <span className="font-semibold text-white">MotionGraphicsDocument (Canonical)</span>
                </div>
                <div className="p-3 rounded-xl bg-slate-900/60 border border-slate-800 flex flex-col gap-1">
                  <span className="text-slate-400">محول Remotion:</span>
                  <span className="font-semibold text-emerald-400">Deterministic Adapter (Frame-based)</span>
                </div>
                <div className="p-3 rounded-xl bg-slate-900/60 border border-slate-800 flex flex-col gap-1">
                  <span className="text-slate-400">العناصر النشطة في المشهد:</span>
                  <span className="font-semibold text-cyan-400">{activeDoc.elements.length} عناصر حركية</span>
                </div>
              </div>
            </div>
          ) : (
            <div className="bg-slate-950 p-4 rounded-xl border border-slate-800 font-mono text-xs text-slate-300 overflow-x-auto max-h-[550px]">
              <pre>{JSON.stringify(activeDoc, null, 2)}</pre>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

