'use client';

import React, { useState } from 'react';
import { TimelineItem } from '@/lib/types';
import { RemotionSceneDocument, RemotionCompositionProps, RemotionFeatureCard } from '@/lib/remotion/types';
import {
  Sparkles,
  Layers,
  Palette,
  Hash,
  Sliders,
  PlaySquare,
  Loader2,
  CheckCircle,
  AlertCircle,
  ExternalLink,
  ChevronDown,
  ChevronRight,
  Rocket
} from 'lucide-react';

export interface RemotionInspectorProps {
  item: TimelineItem;
  onUpdateItem: (updated: TimelineItem) => void;
  projectId?: string;
}

export const RemotionInspector: React.FC<RemotionInspectorProps> = ({
  item,
  onUpdateItem,
  projectId = 'default-project',
}) => {
  const doc = (item as any).remotionScene as RemotionSceneDocument | undefined;
  if (!doc) return null;

  const [activeTab, setActiveTab] = useState<'content' | 'style' | 'cards' | 'render'>('content');
  const [isRendering, setIsRendering] = useState(false);
  const [renderResult, setRenderResult] = useState<{ url?: string; error?: string } | null>(null);

  const updateDoc = (updatedDoc: RemotionSceneDocument) => {
    const fps = updatedDoc.fps || 30;
    const durationSeconds = updatedDoc.durationInFrames / fps;

    onUpdateItem({
      ...item,
      duration: durationSeconds,
      content: updatedDoc.title || item.content,
      remotionScene: updatedDoc,
    });
  };

  const updateProps = (partialProps: Partial<RemotionCompositionProps>) => {
    updateDoc({
      ...doc,
      props: {
        ...doc.props,
        ...partialProps,
      },
    });
  };

  const updateCard = (index: number, partialCard: Partial<RemotionFeatureCard>) => {
    const updatedCards = [...doc.props.cards];
    updatedCards[index] = {
      ...updatedCards[index],
      ...partialCard,
    };
    updateProps({ cards: updatedCards });
  };

  const handleDurationChange = (newSec: number) => {
    const clampedSec = Math.max(2, Math.min(30, newSec));
    const fps = doc.fps || 30;
    updateDoc({
      ...doc,
      durationInFrames: Math.round(clampedSec * fps),
    });
  };

  const handleServerRender = async () => {
    setIsRendering(true);
    setRenderResult(null);

    try {
      const res = await fetch('/api/remotion/render', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sceneDocument: doc,
          projectId,
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || 'Server render failed');
      }

      setRenderResult({ url: data.renderedAssetUrl });

      // Update doc with durable rendered asset URL
      updateDoc({
        ...doc,
        renderedAssetUrl: data.renderedAssetUrl,
        lastRenderedAt: new Date().toISOString(),
        renderStatus: 'completed',
      });
    } catch (err: any) {
      setRenderResult({ error: err.message || 'Render failed' });
    } finally {
      setIsRendering(false);
    }
  };

  const durationSec = ((doc.durationInFrames || 240) / (doc.fps || 30)).toFixed(1);

  return (
    <div className="flex flex-col space-y-4 text-xs text-white/80 p-4" dir="rtl">
      {/* 1. Header Banner */}
      <div className="flex items-center justify-between border-b border-white/10 pb-3">
        <div className="flex items-center gap-2">
          <div className="w-6 h-6 rounded-lg bg-gradient-to-tr from-[#00B4D8] to-[#00F5D4] flex items-center justify-center text-black">
            <Sparkles className="w-3.5 h-3.5" />
          </div>
          <div>
            <span className="font-bold text-white text-sm block">Remotion Scene (PoC)</span>
            <span className="text-[10px] text-white/50">{doc.compositionId}</span>
          </div>
        </div>
        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[#00B4D8]/20 text-[#00B4D8] border border-[#00B4D8]/30">
          v{doc.schemaVersion}
        </span>
      </div>

      {/* 2. Sub-Tabs */}
      <div className="grid grid-cols-4 gap-1 p-1 bg-white/[0.04] rounded-lg border border-white/5 text-[11px] font-medium text-center">
        <button
          onClick={() => setActiveTab('content')}
          className={`py-1.5 rounded transition-all cursor-pointer ${
            activeTab === 'content' ? 'bg-[#00B4D8] text-black font-bold shadow-sm' : 'text-white/60 hover:text-white'
          }`}
        >
          المحتوى
        </button>
        <button
          onClick={() => setActiveTab('cards')}
          className={`py-1.5 rounded transition-all cursor-pointer ${
            activeTab === 'cards' ? 'bg-[#00B4D8] text-black font-bold shadow-sm' : 'text-white/60 hover:text-white'
          }`}
        >
          البطاقات
        </button>
        <button
          onClick={() => setActiveTab('style')}
          className={`py-1.5 rounded transition-all cursor-pointer ${
            activeTab === 'style' ? 'bg-[#00B4D8] text-black font-bold shadow-sm' : 'text-white/60 hover:text-white'
          }`}
        >
          المظهر
        </button>
        <button
          onClick={() => setActiveTab('render')}
          className={`py-1.5 rounded transition-all cursor-pointer ${
            activeTab === 'render' ? 'bg-[#00B4D8] text-black font-bold shadow-sm' : 'text-white/60 hover:text-white'
          }`}
        >
          الرندرة
        </button>
      </div>

      {/* 3. TAB 1: Content & Texts */}
      {activeTab === 'content' && (
        <div className="space-y-3">
          {/* Duration Setting */}
          <div className="bg-white/[0.03] p-3 rounded-xl border border-white/5 space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-[11px] font-bold text-white/80">مدة المشهد (ثوانٍ)</label>
              <span className="font-mono text-[#00B4D8] text-xs font-bold">{durationSec}s</span>
            </div>
            <input
              type="range"
              min={3}
              max={20}
              step={0.5}
              value={parseFloat(durationSec)}
              onChange={(e) => handleDurationChange(parseFloat(e.target.value))}
              className="w-full h-1.5 bg-white/20 rounded-lg appearance-none cursor-pointer accent-[#00B4D8]"
            />
          </div>

          {/* Badge & Headline */}
          <div className="space-y-2">
            <div>
              <label className="text-[10px] text-white/50 block mb-1">شارة البداية (Badge)</label>
              <input
                type="text"
                value={doc.props.badgeText}
                onChange={(e) => updateProps({ badgeText: e.target.value })}
                className="w-full bg-black/40 border border-white/10 rounded-lg px-2.5 py-1.5 text-white text-xs focus:outline-none focus:border-[#00B4D8]"
              />
            </div>

            <div>
              <label className="text-[10px] text-white/50 block mb-1">العنوان الرئيسي الحركي</label>
              <textarea
                rows={2}
                value={doc.props.headline}
                onChange={(e) => updateProps({ headline: e.target.value })}
                className="w-full bg-black/40 border border-white/10 rounded-lg px-2.5 py-1.5 text-white text-xs focus:outline-none focus:border-[#00B4D8] resize-none"
              />
            </div>

            <div>
              <label className="text-[10px] text-white/50 block mb-1">الوصف الفرعي</label>
              <textarea
                rows={2}
                value={doc.props.subheadline}
                onChange={(e) => updateProps({ subheadline: e.target.value })}
                className="w-full bg-black/40 border border-white/10 rounded-lg px-2.5 py-1.5 text-white text-xs focus:outline-none focus:border-[#00B4D8] resize-none"
              />
            </div>
          </div>

          {/* Metric Counter Settings */}
          <div className="p-3 bg-white/[0.03] rounded-xl border border-white/5 space-y-2">
            <div className="flex items-center gap-1.5 text-white font-bold text-[11px]">
              <Hash className="w-3.5 h-3.5 text-[#00B4D8]" />
              <span>العداد الرقمي المتحرك</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[10px] text-white/50 block mb-1">القيمة النهائية</label>
                <input
                  type="number"
                  step={0.1}
                  value={doc.props.counter.endValue}
                  onChange={(e) =>
                    updateProps({
                      counter: { ...doc.props.counter, endValue: parseFloat(e.target.value) || 0 },
                    })
                  }
                  className="w-full bg-black/40 border border-white/10 rounded-lg px-2 py-1 text-white text-xs focus:outline-none focus:border-[#00B4D8]"
                />
              </div>
              <div>
                <label className="text-[10px] text-white/50 block mb-1">اللاحقة (Suffix)</label>
                <input
                  type="text"
                  value={doc.props.counter.suffix}
                  onChange={(e) =>
                    updateProps({
                      counter: { ...doc.props.counter, suffix: e.target.value },
                    })
                  }
                  className="w-full bg-black/40 border border-white/10 rounded-lg px-2 py-1 text-white text-xs focus:outline-none focus:border-[#00B4D8]"
                />
              </div>
            </div>
            <div>
              <label className="text-[10px] text-white/50 block mb-1">عنوان العداد</label>
              <input
                type="text"
                value={doc.props.counter.label}
                onChange={(e) =>
                  updateProps({
                    counter: { ...doc.props.counter, label: e.target.value },
                  })
                }
                className="w-full bg-black/40 border border-white/10 rounded-lg px-2 py-1 text-white text-xs focus:outline-none focus:border-[#00B4D8]"
              />
            </div>
          </div>
        </div>
      )}

      {/* 4. TAB 2: Feature Cards */}
      {activeTab === 'cards' && (
        <div className="space-y-3">
          <div className="text-[11px] text-white/60 mb-1">
            البطاقات المتتابعة الثلاث (Sequential Cards)
          </div>

          {doc.props.cards.map((card, idx) => (
            <div
              key={card.id || idx}
              className="p-3 bg-white/[0.03] rounded-xl border border-white/5 space-y-2"
            >
              <div className="flex items-center justify-between">
                <span className="font-bold text-[#00B4D8] text-[11px]">
                  بطاقة {idx + 1}: {card.title}
                </span>
                <span className="text-[10px] bg-white/10 px-2 py-0.5 rounded text-white/70">
                  {card.icon}
                </span>
              </div>

              <div>
                <label className="text-[10px] text-white/50 block mb-1">العنوان</label>
                <input
                  type="text"
                  value={card.title}
                  onChange={(e) => updateCard(idx, { title: e.target.value })}
                  className="w-full bg-black/40 border border-white/10 rounded-lg px-2 py-1 text-white text-xs focus:outline-none focus:border-[#00B4D8]"
                />
              </div>

              <div>
                <label className="text-[10px] text-white/50 block mb-1">الوصف</label>
                <textarea
                  rows={2}
                  value={card.description}
                  onChange={(e) => updateCard(idx, { description: e.target.value })}
                  className="w-full bg-black/40 border border-white/10 rounded-lg px-2 py-1 text-white text-xs focus:outline-none focus:border-[#00B4D8] resize-none"
                />
              </div>

              <div>
                <label className="text-[10px] text-white/50 block mb-1">الوسم (Tag)</label>
                <input
                  type="text"
                  value={card.tag || ''}
                  onChange={(e) => updateCard(idx, { tag: e.target.value })}
                  className="w-full bg-black/40 border border-white/10 rounded-lg px-2 py-1 text-white text-xs focus:outline-none focus:border-[#00B4D8]"
                />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 5. TAB 3: Style Tokens */}
      {activeTab === 'style' && (
        <div className="space-y-3">
          <div className="p-3 bg-white/[0.03] rounded-xl border border-white/5 space-y-3">
            <div className="flex items-center gap-1.5 text-white font-bold text-[11px]">
              <Palette className="w-3.5 h-3.5 text-[#00B4D8]" />
              <span>الألوان وعناصر التصميم</span>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="text-[10px] text-white/50 block mb-1">اللون الأساسي</label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={doc.props.styleTokens.primaryColor}
                    onChange={(e) =>
                      updateProps({
                        styleTokens: { ...doc.props.styleTokens, primaryColor: e.target.value },
                      })
                    }
                    className="w-7 h-7 rounded border-0 cursor-pointer bg-transparent"
                  />
                  <span className="font-mono text-[10px] text-white/70">
                    {doc.props.styleTokens.primaryColor}
                  </span>
                </div>
              </div>

              <div>
                <label className="text-[10px] text-white/50 block mb-1">لون التمييز (Accent)</label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={doc.props.styleTokens.accentColor}
                    onChange={(e) =>
                      updateProps({
                        styleTokens: { ...doc.props.styleTokens, accentColor: e.target.value },
                      })
                    }
                    className="w-7 h-7 rounded border-0 cursor-pointer bg-transparent"
                  />
                  <span className="font-mono text-[10px] text-white/70">
                    {doc.props.styleTokens.accentColor}
                  </span>
                </div>
              </div>

              <div>
                <label className="text-[10px] text-white/50 block mb-1">لون الخلفية</label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={doc.props.styleTokens.backgroundColor}
                    onChange={(e) =>
                      updateProps({
                        styleTokens: { ...doc.props.styleTokens, backgroundColor: e.target.value },
                      })
                    }
                    className="w-7 h-7 rounded border-0 cursor-pointer bg-transparent"
                  />
                  <span className="font-mono text-[10px] text-white/70">
                    {doc.props.styleTokens.backgroundColor}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Logo Asset Slot */}
          <div className="p-3 bg-white/[0.03] rounded-xl border border-white/5 space-y-2">
            <div className="text-[11px] font-bold text-white/80">شعار الخاتمة (Logo Slot)</div>
            <input
              type="text"
              placeholder="رابط الشعار أو اتركه فارغاً"
              value={doc.props.assetSlots.logoUrl || ''}
              onChange={(e) =>
                updateProps({
                  assetSlots: { ...doc.props.assetSlots, logoUrl: e.target.value },
                })
              }
              className="w-full bg-black/40 border border-white/10 rounded-lg px-2.5 py-1.5 text-white text-xs focus:outline-none focus:border-[#00B4D8]"
            />
          </div>
        </div>
      )}

      {/* 6. TAB 4: Server Render Prototype */}
      {activeTab === 'render' && (
        <div className="space-y-3">
          <div className="p-3 bg-gradient-to-br from-[#00B4D8]/10 to-[#070F1E] rounded-xl border border-[#00B4D8]/20 space-y-2">
            <div className="font-bold text-white text-xs flex items-center gap-1.5">
              <PlaySquare className="w-4 h-4 text-[#00B4D8]" />
              <span>نموذج التصدير السحابي (Server Render PoC)</span>
            </div>
            <p className="text-[11px] text-white/70 leading-relaxed">
              يقوم هذا الاختبار بإرسال مستند المشهد JSON إلى نقطة النهاية السحابية المخصصة لمعالجة الرندرة البرمجية وحفظ النتيجة في التخزين السحابي.
            </p>

            <button
              onClick={handleServerRender}
              disabled={isRendering}
              className="w-full py-2.5 px-3 rounded-lg bg-gradient-to-r from-[#00B4D8] to-[#0077B6] hover:from-[#0096C7] hover:to-[#023E8A] text-white text-xs font-bold flex items-center justify-center gap-2 shadow-lg shadow-[#00B4D8]/20 transition-all cursor-pointer disabled:opacity-50"
            >
              {isRendering ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>جارٍ الرندرة السحابية...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  <span>رندرة المشهد الحالي (Remotion Server API)</span>
                </>
              )}
            </button>
          </div>

          {/* Render Result Status */}
          {renderResult?.url && (
            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 space-y-2">
              <div className="flex items-center gap-2 font-bold text-xs">
                <CheckCircle className="w-4 h-4 text-emerald-400" />
                <span>تمت الرندرة وحفظ الملف بنجاح!</span>
              </div>
              <a
                href={renderResult.url}
                target="_blank"
                rel="noreferrer"
                className="text-[11px] text-[#00B4D8] underline flex items-center gap-1 break-all"
              >
                <span>{renderResult.url}</span>
                <ExternalLink className="w-3 h-3 flex-shrink-0" />
              </a>
            </div>
          )}

          {renderResult?.error && (
            <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-300 space-y-1">
              <div className="flex items-center gap-2 font-bold text-xs">
                <AlertCircle className="w-4 h-4 text-red-400" />
                <span>فشلت الرندرة</span>
              </div>
              <p className="text-[10px] text-red-200/80">{renderResult.error}</p>
            </div>
          )}

          {doc.renderedAssetUrl && !renderResult?.url && (
            <div className="p-2.5 rounded-lg bg-white/5 border border-white/10 text-[11px] text-white/70">
              <span className="block text-white/40 text-[10px] mb-0.5">آخر رندرة مسجلة للمشهد:</span>
              <a
                href={doc.renderedAssetUrl}
                target="_blank"
                rel="noreferrer"
                className="text-[#00B4D8] underline flex items-center gap-1 break-all"
              >
                <span>{doc.renderedAssetUrl}</span>
                <ExternalLink className="w-3 h-3 flex-shrink-0" />
              </a>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
