'use client';

import React, { useState, useEffect } from 'react';
import { 
    Type, 
    Palette, 
    LayoutTemplate, 
    Sparkles, 
    Loader2, 
    Plus, 
    Wand2, 
    ChevronDown, 
    ChevronUp, 
    CheckCircle2, 
    Database, 
    Zap, 
    Check, 
    Layers, 
    Clock, 
    ArrowUpRight,
    Sliders,
    Eye
} from 'lucide-react';
import toast from 'react-hot-toast';
import { SceneTitleSuggestion } from '@/server/ai/editing/text/text-editing.types';
import { AITextAssistant } from '../properties-panel/AITextAssistant';
import { CaptionTemplatesSection } from './caption-templates/CaptionTemplatesSection';

interface TextPanelProps {
    onAddText?: (type: string, customStyle?: any, customContent?: string) => void;
    projectId?: string;
    videoTrackItems?: any[];
    onApplyCaptionDesignPlan?: (plan: any, selectedIds?: string[]) => void;
    selectedItem?: any;
    onUpdateText?: (content: string, style: any) => void;
    onSeek?: (time: number) => void;
    onSelectItem?: (id: string) => void;
    onVideoTrackUpdate?: (newItems: any[]) => void;
}

const TextPanel: React.FC<TextPanelProps> = ({ 
    onAddText, 
    projectId, 
    videoTrackItems = [],
    onApplyCaptionDesignPlan,
    selectedItem,
    onUpdateText,
    onSeek,
    onSelectItem,
    onVideoTrackUpdate,
}) => {
    // Top Navigation Tabs
    const [activeCategoryTab, setActiveCategoryTab] = useState<'captions' | 'presets' | 'timeline' | 'ai' | 'all'>('captions');

    // AI Scene Title Generator state
    const [isAiOpen, setIsAiOpen] = useState(false);
    const [sceneTopic, setSceneTopic] = useState('');
    const [titleStyle, setTitleStyle] = useState<'hook' | 'dramatic' | 'minimal' | 'question'>('hook');
    const [isGenerating, setIsGenerating] = useState(false);
    const [suggestions, setSuggestions] = useState<SceneTitleSuggestion[]>([]);

    // Applied caption design persistence metadata
    const [appliedDesignMeta, setAppliedDesignMeta] = useState<any>(null);

    useEffect(() => {
        if (typeof window === 'undefined' || !projectId) return;
        try {
            const raw = localStorage.getItem(`muejam_caption_design_${projectId}`);
            if (raw) {
                setAppliedDesignMeta(JSON.parse(raw));
            }
        } catch (e) {
            // ignore
        }
    }, [projectId, videoTrackItems]);

    // Sleek Pro Video Editor Typography Presets (CapCut / Premiere Pro aesthetic)
    const basicPresets = [
        { 
            type: 'heading',    
            tag: 'H1',
            tagColor: 'from-sky-500 to-indigo-600',
            label: 'عنوان رئيسي جريء (Title)',
            subLabel: 'Cairo Black 900 • 60px',
            content: 'عنوان رئيسي',             
            style: { fontSize: 60, fontWeight: '900', color: '#ffffff', textShadow: { enabled: true, color: 'rgba(0,0,0,0.85)', blur: 12, x: 0, y: 3 } },      
            previewStyle: { fontSize: '18px', fontWeight: '900', color: '#ffffff' } 
        },
        { 
            type: 'subheading', 
            tag: 'H2',
            tagColor: 'from-blue-500 to-cyan-600',
            label: 'عنوان فرعي متناسق (Subtitle)',
            subLabel: 'Cairo Bold 700 • 42px',
            content: 'عنوان فرعي',          
            style: { fontSize: 42, fontWeight: '700', color: '#E4EBF0', textShadow: { enabled: true, color: 'rgba(0,0,0,0.7)', blur: 8, x: 0, y: 2 } },       
            previewStyle: { fontSize: '15px', fontWeight: '700', color: '#E4EBF0' } 
        },
        { 
            type: 'body',       
            tag: 'P',
            tagColor: 'from-slate-500 to-zinc-600',
            label: 'نص فقرة توضيحي (Body Text)',
            subLabel: 'Cairo Regular 400 • 26px',
            content: 'نص فقرة توضيحي', 
            style: { fontSize: 26, fontWeight: '400', color: '#94A3B8' },       
            previewStyle: { fontSize: '13px', fontWeight: '400', color: '#94A3B8' } 
        },
        { 
            type: 'custom',       
            tag: '✦',
            tagColor: 'from-amber-400 to-orange-500',
            label: 'شريط بارز للخطافات (Callout Pill)',
            subLabel: 'Cairo Black 900 • كبسولة بارزة',
            content: 'كابشن بارز ومميز', 
            style: { fontSize: 34, fontWeight: '900', color: '#000000', backgroundColor: '#facc15', backgroundOpacity: 1, padding: 8, borderRadius: 8 },       
            previewStyle: { fontSize: '13px', fontWeight: '900', color: '#000000', backgroundColor: '#facc15', padding: '2px 8px', borderRadius: '6px' } 
        },
    ];

    // Modern Pro Creative Text Cards with Visual Glow & Animations
    const creativePresets = [
        { 
            id: 'neon',
            name: 'Cyber Neon',
            badge: 'NEON',
            content: 'NEON GLOW',
            style: { fontSize: 54, fontWeight: '900', color: '#ffffff', textShadow: { enabled: true, color: '#00f0ff', blur: 18, x: 0, y: 0 } },
            borderGlow: 'hover:border-cyan-400/80 hover:shadow-[0_0_25px_rgba(6,182,212,0.35)]',
            preview: <span className="font-black text-white text-sm tracking-wider drop-shadow-[0_0_8px_#00f0ff]">NEON GLOW</span>,
        },
        { 
            id: 'gradient',
            name: 'Sunset Gradient',
            badge: 'GRADIENT',
            content: 'GRADIENT',
            style: { fontSize: 54, fontWeight: '900', color: '#ec4899', textTransform: 'uppercase' },
            borderGlow: 'hover:border-pink-500/80 hover:shadow-[0_0_25px_rgba(236,72,153,0.35)]',
            preview: <span className="font-black text-sm uppercase bg-gradient-to-r from-pink-500 via-sky-500 to-indigo-400 bg-clip-text text-transparent">GRADIENT</span>,
        },
        { 
            id: 'retro',
            name: '80s Arcade',
            badge: 'RETRO',
            content: 'RETRO VIBE',
            style: { fontSize: 50, fontWeight: 'bold', color: '#fca311', fontFamily: 'Courier New', letterSpacing: 6, textStroke: { enabled: true, color: '#000000', width: 2 } },
            borderGlow: 'hover:border-amber-400/80 hover:shadow-[0_0_25px_rgba(251,191,36,0.35)]',
            preview: <span className="font-mono font-bold text-amber-400 text-xs tracking-widest uppercase">RETRO VIBE</span>,
        },
        { 
            id: 'glitch',
            name: 'Glitch Cyber',
            badge: 'GLITCH',
            content: 'GLITCH',
            style: { fontSize: 54, fontWeight: '900', color: '#ffffff', textShadow: { enabled: true, color: '#ff0055', blur: 0, x: 3, y: 3 } },
            borderGlow: 'hover:border-red-500/80 hover:shadow-[0_0_25px_rgba(239,68,68,0.35)]',
            preview: <span className="font-black text-white text-sm drop-shadow-[2px_2px_0px_#ef4444]">GLITCH</span>,
        },
        { 
            id: 'cinematic',
            name: 'Cinematic Gold',
            badge: 'CINEMA',
            content: 'CINEMATIC',
            style: { fontSize: 48, fontWeight: '700', color: '#fbbf24', textShadow: { enabled: true, color: '#000000', blur: 12, x: 0, y: 4 } },
            borderGlow: 'hover:border-yellow-400/80 hover:shadow-[0_0_25px_rgba(250,204,21,0.35)]',
            preview: <span className="font-serif font-bold text-yellow-300 text-xs tracking-widest uppercase">CINEMA GOLD</span>,
        },
        { 
            id: 'shorts',
            name: 'Reels / Shorts Pop',
            badge: 'SHORTS',
            content: 'REELS POP',
            style: { fontSize: 44, fontWeight: '900', color: '#000000', backgroundColor: '#eab308', backgroundOpacity: 1, padding: 6, borderRadius: 6 },
            borderGlow: 'hover:border-yellow-300/80 hover:shadow-[0_0_25px_rgba(234,179,8,0.35)]',
            preview: <span className="bg-yellow-400 text-black font-black text-xs px-2.5 py-1 rounded-md">REELS POP</span>,
        },
    ];

    // Sleek Social Broadcast Badges
    const socialPresets = [
        { 
            label: 'YouTube Subscribe', 
            content: 'SUBSCRIBE', 
            style: { fontSize: 44, fontWeight: 'bold', color: '#ffffff', backgroundColor: '#dc2626', backgroundOpacity: 1, padding: 8, borderRadius: 20 }, 
            preview: (
                <div className="flex items-center gap-1.5 bg-red-600 px-3.5 py-1.5 rounded-full text-white text-xs font-bold shadow-md">
                    <span>SUBSCRIBE</span>
                    <span className="text-[10px]">🔔</span>
                </div>
            )
        },
        { 
            label: 'Social Follow Handle', 
            content: '@Username', 
            style: { fontSize: 38, fontWeight: '700', color: '#ffffff', backgroundColor: 'rgba(255,255,255,0.15)', backgroundOpacity: 1, padding: 8, borderRadius: 12, textShadow: { enabled: true, color: '#000000', blur: 8, x: 0, y: 2 } }, 
            preview: (
                <div className="flex items-center gap-1.5 bg-white/10 border border-white/20 px-3 py-1.5 rounded-xl text-white text-xs font-semibold backdrop-blur-md">
                    <span>@Username</span>
                    <span className="text-[10px] text-pink-400">✨</span>
                </div>
            )
        },
    ];

    const handleGenerateTitles = async () => {
        setIsGenerating(true);
        try {
            // Gather surrounding context from transcript or text items
            const surroundingContext = videoTrackItems
                .filter(item => item.content || item.name)
                .slice(0, 5)
                .map(item => item.content || item.name)
                .join(' | ');

            const res = await fetch('/api/ai/editing/text/suggest-title', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    projectId,
                    sceneTopic: sceneTopic.trim() || undefined,
                    transcriptSnippet: surroundingContext || undefined,
                    language: 'ar',
                }),
            });

            const data = await res.json();
            if (!res.ok || !data.success) {
                throw new Error(data.error || 'فشل توليد العناوين المقترحة');
            }

            setSuggestions(data.suggestions || []);
            toast.success('تم توليد العناوين المقترحة!');
        } catch (err: any) {
            console.error('[TextPanel] Error generating titles:', err);
            toast.error(err.message || 'حدث خطأ أثناء توليد العناوين');
        } finally {
            setIsGenerating(false);
        }
    };

    const handleAddSuggestionToTimeline = (suggestion: SceneTitleSuggestion) => {
        if (!onAddText) return;
        const style = {
            fontSize: 56,
            fontWeight: '800',
            color: '#ffffff',
            textShadow: { enabled: true, color: '#000000', blur: 8, x: 2, y: 2 },
        };
        onAddText('heading', style, suggestion.title);
        toast.success(`تمت إضافة العنوان "${suggestion.title}" إلى التايملاين`);
    };

    const SectionLabel = ({ icon: Icon, children }: { icon: any; children: React.ReactNode }) => (
        <h2 className="text-xs font-semibold uppercase tracking-wider mb-4 flex items-center gap-2 text-white/50">
            <Icon className="w-4 h-4" /> {children}
        </h2>
    );

    const cardBase = "rounded-xl transition-all bg-studio-bg border border-studio-ui-border hover:border-white/70";

    const activeTextItem = selectedItem && (selectedItem.type === 'text' || selectedItem.type === 'subtitle')
        ? selectedItem
        : videoTrackItems.find((i: any) => (i.type === 'text' || i.type === 'subtitle') && i.content) || {
            id: 'all-captions',
            type: 'text' as const,
            content: 'كابشن الفيديو',
        };

    const appliedTextItems = videoTrackItems.filter(
        (item) => (item.type === 'text' || item.type === 'subtitle') && item.content
    );

    const sampleCaption = appliedTextItems[0];
    const currentAllFontSize = Math.round(
        Number(sampleCaption?.textStyle?.fontSize ?? sampleCaption?.style?.fontSize ?? 36)
    );
    const currentAllY = Math.round(Number(sampleCaption?.transform?.y ?? 85));
    const currentAllBgOpacity = Math.round(
        Number(sampleCaption?.textStyle?.backgroundOpacity ?? 0.75) * 100
    );

    const updateAllCaptions = (updater: (item: any) => any) => {
        if (!onVideoTrackUpdate || appliedTextItems.length === 0) return;
        const nextItems = videoTrackItems.map((item) =>
            item.type === 'subtitle' || item.type === 'text' ? updater(item) : item
        );
        onVideoTrackUpdate(nextItems);
    };

    return (
        <div className="h-full flex flex-col p-4 gap-4 overflow-y-auto custom-scrollbar bg-studio-panel text-white">

            {/* Bulk Control Card for ALL Existing Captions / Text */}
            {appliedTextItems.length > 0 && onVideoTrackUpdate && (
                <div className="shrink-0 rounded-xl bg-[#0b0e14] border border-[#252c3b] p-3 space-y-3" dir="rtl">
                    <div className="flex items-center justify-between">
                        <div className="flex items-center gap-1.5 text-xs font-bold text-white">
                            <Sliders className="w-3.5 h-3.5 text-[#3b82f6]" />
                            <span>تحكم سريع في كل الكابشنات</span>
                        </div>
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[#2563eb]/20 text-[#93c5fd] border border-[#3b82f6]/30">
                            {appliedTextItems.length} مقطع
                        </span>
                    </div>

                    {/* Font Size for ALL */}
                    <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-[11px]">
                            <span className="text-[#94a3b8]">حجم الخط للكل</span>
                            <div className="flex items-center gap-1" dir="ltr">
                                <button
                                    type="button"
                                    onClick={() => {
                                        const next = Math.max(16, currentAllFontSize - 4);
                                        updateAllCaptions((it) => ({
                                            ...it,
                                            textStyle: { ...(it.textStyle || {}), fontSize: next },
                                        }));
                                    }}
                                    className="w-6 h-5 rounded bg-[#181c26] hover:bg-[#252c3b] border border-[#252c3b] text-white text-xs font-bold flex items-center justify-center"
                                >
                                    -
                                </button>
                                <span className="text-[11px] font-mono text-white w-10 text-center">
                                    {currentAllFontSize}px
                                </span>
                                <button
                                    type="button"
                                    onClick={() => {
                                        const next = Math.min(110, currentAllFontSize + 4);
                                        updateAllCaptions((it) => ({
                                            ...it,
                                            textStyle: { ...(it.textStyle || {}), fontSize: next },
                                        }));
                                    }}
                                    className="w-6 h-5 rounded bg-[#181c26] hover:bg-[#252c3b] border border-[#252c3b] text-white text-xs font-bold flex items-center justify-center"
                                >
                                    +
                                </button>
                            </div>
                        </div>
                        <input
                            dir="ltr"
                            type="range"
                            min={16}
                            max={110}
                            step={2}
                            value={currentAllFontSize}
                            onChange={(e) => {
                                const next = parseInt(e.target.value, 10);
                                updateAllCaptions((it) => ({
                                    ...it,
                                    textStyle: { ...(it.textStyle || {}), fontSize: next },
                                }));
                            }}
                            className="w-full h-1.5 accent-[#2563eb] cursor-pointer bg-[#1f242d] rounded-lg appearance-none"
                        />
                    </div>

                    {/* Vertical Position (Y%) for ALL */}
                    <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-[11px]">
                            <span className="text-[#94a3b8]">المكان العمودي للكل</span>
                            <div className="flex items-center gap-1">
                                {[
                                    { label: 'أعلى', y: 18 },
                                    { label: 'وسط', y: 50 },
                                    { label: 'أسفل', y: 85 },
                                ].map((pos) => (
                                    <button
                                        key={pos.y}
                                        type="button"
                                        onClick={() =>
                                            updateAllCaptions((it) => ({
                                                ...it,
                                                transform: { ...(it.transform || { x: 50, scale: 1, rotation: 0 }), y: pos.y },
                                            }))
                                        }
                                        className={`px-2 py-0.5 rounded text-[10px] border transition-colors ${
                                            Math.abs(currentAllY - pos.y) <= 4
                                                ? 'bg-[#2563eb] border-[#3b82f6] text-white font-semibold'
                                                : 'bg-[#181c26] border-[#252c3b] text-[#94a3b8] hover:text-white'
                                        }`}
                                    >
                                        {pos.label}
                                    </button>
                                ))}
                            </div>
                        </div>
                        <input
                            dir="ltr"
                            type="range"
                            min={10}
                            max={95}
                            step={1}
                            value={currentAllY}
                            onChange={(e) => {
                                const nextY = parseInt(e.target.value, 10);
                                updateAllCaptions((it) => ({
                                    ...it,
                                    transform: { ...(it.transform || { x: 50, scale: 1, rotation: 0 }), y: nextY },
                                }));
                            }}
                            className="w-full h-1.5 accent-[#2563eb] cursor-pointer bg-[#1f242d] rounded-lg appearance-none"
                        />
                    </div>

                    {/* Text Color & Background Opacity for ALL */}
                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#1f242d]">
                        <div className="flex items-center gap-1.5">
                            <span className="text-[10px] text-[#94a3b8]">لون النص</span>
                            <input
                                type="color"
                                value={sampleCaption?.textStyle?.color || '#FFFFFF'}
                                onChange={(e) => {
                                    const nextColor = e.target.value;
                                    updateAllCaptions((it) => ({
                                        ...it,
                                        textStyle: { ...(it.textStyle || {}), color: nextColor },
                                    }));
                                }}
                                className="w-6 h-6 rounded border border-[#252c3b] bg-transparent cursor-pointer"
                                title="تغيير لون نص كل الكابشنات"
                            />
                        </div>
                        <div className="flex items-center gap-1.5 flex-1">
                            <span className="text-[10px] text-[#94a3b8] shrink-0">خلفية</span>
                            <input
                                dir="ltr"
                                type="range"
                                min={0}
                                max={100}
                                step={5}
                                value={currentAllBgOpacity}
                                onChange={(e) => {
                                    const alpha = parseInt(e.target.value, 10) / 100;
                                    updateAllCaptions((it) => ({
                                        ...it,
                                        textStyle: {
                                            ...(it.textStyle || {}),
                                            backgroundColor: it.textStyle?.backgroundColor || '#000000',
                                            backgroundOpacity: alpha,
                                        },
                                    }));
                                }}
                                className="flex-1 h-1 accent-[#2563eb] cursor-pointer bg-[#1f242d] rounded-lg appearance-none"
                                title="شفافية خلفية كل الكابشنات"
                            />
                            <span className="text-[10px] font-mono text-[#94a3b8] w-8 text-left" dir="ltr">
                                {currentAllBgOpacity}%
                            </span>
                        </div>
                    </div>
                </div>
            )}

            {/* Quick Category Filter Tabs */}
            <div className="flex items-center gap-1.5 p-1 bg-black/40 border border-white/10 rounded-xl overflow-x-auto no-scrollbar shrink-0 text-xs font-semibold">
                <button
                    type="button"
                    onClick={() => setActiveCategoryTab('captions')}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-all shrink-0 ${
                        activeCategoryTab === 'captions'
                            ? 'bg-gradient-to-r from-sky-600 to-indigo-600 text-white shadow-md'
                            : 'text-gray-400 hover:text-white hover:bg-white/5'
                    }`}
                >
                    <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                    <span>قوالب الكابشن (Remotion)</span>
                </button>
                <button
                    type="button"
                    onClick={() => setActiveCategoryTab('presets')}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-all shrink-0 ${
                        activeCategoryTab === 'presets'
                            ? 'bg-sky-600 text-white shadow-md'
                            : 'text-gray-400 hover:text-white hover:bg-white/5'
                    }`}
                >
                    <Type className="w-3.5 h-3.5" />
                    <span>نصوص وتصاميم</span>
                </button>
                <button
                    type="button"
                    onClick={() => setActiveCategoryTab('timeline')}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-all shrink-0 ${
                        activeCategoryTab === 'timeline'
                            ? 'bg-sky-600 text-white shadow-md'
                            : 'text-gray-400 hover:text-white hover:bg-white/5'
                    }`}
                >
                    <Layers className="w-3.5 h-3.5" />
                    <span>كابشنات التايملاين ({appliedTextItems.length})</span>
                </button>
                <button
                    type="button"
                    onClick={() => setActiveCategoryTab('ai')}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-all shrink-0 ${
                        activeCategoryTab === 'ai'
                            ? 'bg-sky-600 text-white shadow-md'
                            : 'text-gray-400 hover:text-white hover:bg-white/5'
                    }`}
                >
                    <Wand2 className="w-3.5 h-3.5" />
                    <span>الذكاء الاصطناعي</span>
                </button>
                <button
                    type="button"
                    onClick={() => setActiveCategoryTab('all')}
                    className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg transition-all shrink-0 ${
                        activeCategoryTab === 'all'
                            ? 'bg-sky-600 text-white shadow-md'
                            : 'text-gray-400 hover:text-white hover:bg-white/5'
                    }`}
                >
                    <span>الكل</span>
                </button>
            </div>

            {/* TAB: CAPTION TEMPLATES (REMOTION-INSPIRED) */}
            {(activeCategoryTab === 'captions' || activeCategoryTab === 'all') && (
                <div className="shrink-0 space-y-4">
                    <CaptionTemplatesSection
                        timelineItems={videoTrackItems}
                        selectedItem={selectedItem}
                        onApplyCaptionDesignPlan={onApplyCaptionDesignPlan}
                        onAddText={onAddText}
                        onSeek={onSeek}
                        onSelectItem={onSelectItem}
                    />
                </div>
            )}

            {/* TAB: TIMELINE CAPTIONS & PERSISTENCE BANNER */}
            {(activeCategoryTab === 'timeline' || activeCategoryTab === 'all') && (
                <div className="space-y-4">
                    {/* Active Caption Style & Database Persistence Status Banner */}
                    <div className="p-3.5 rounded-xl bg-gradient-to-r from-emerald-950/40 via-teal-950/30 to-black/40 border border-emerald-500/40 text-white space-y-2.5 shadow-xl">
                        <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2 text-xs font-bold text-emerald-300">
                                <span className="relative flex h-2 w-2">
                                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                                  <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                                </span>
                                <Database className="w-4 h-4 text-emerald-400" />
                                <span>مزامنة النصوص مع قاعدة البيانات (DB Synced)</span>
                            </div>
                            <span className="text-[10px] bg-emerald-500/20 text-emerald-300 px-2.5 py-0.5 rounded-full border border-emerald-500/35 flex items-center gap-1 font-semibold">
                                <Check className="w-3 h-3" />
                                محفوظ في قاعدة البيانات
                            </span>
                        </div>

                        <div className="flex items-center justify-between text-xs pt-1.5 border-t border-emerald-500/20">
                            <span className="font-semibold text-white/95 flex items-center gap-1.5">
                                <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                                {appliedDesignMeta?.presetName || appliedDesignMeta?.preset || 'نمط كابشنات موحد'}
                            </span>
                            <span className="text-[11px] text-emerald-200/90 font-mono">
                                {appliedTextItems.length} كابشن في التايملاين
                            </span>
                        </div>

                        <div className="flex items-center justify-between pt-1">
                            <div className="text-[10px] text-gray-400 flex items-center gap-1">
                                <Clock className="w-3 h-3 text-emerald-400/80" />
                                {appliedDesignMeta?.appliedAt 
                                    ? `آخر مزامنة: ${new Date(appliedDesignMeta.appliedAt).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}`
                                    : 'محفوظ ومتاح بالمعاينة'}
                            </div>
                            {appliedTextItems.length > 0 && onSeek && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        const first = appliedTextItems[0];
                                        if (first) {
                                            onSeek(Number(first.start) || 0);
                                            onSelectItem?.(first.id);
                                            toast.success(`تم القفز لأول كابشن في التايملاين لمعاينته على الفيديو 👁️`);
                                        }
                                    }}
                                    className="px-2.5 py-1 bg-emerald-600/30 hover:bg-emerald-600/50 text-emerald-300 text-[10px] font-bold rounded-lg border border-emerald-500/30 flex items-center gap-1.5 transition-all cursor-pointer shadow-sm hover:scale-102"
                                >
                                    <Eye className="w-3 h-3 text-emerald-400" />
                                    <span>معاينة أول كابشن بالفيديو</span>
                                </button>
                            )}
                        </div>
                    </div>

                    {/* Applied Timeline Texts & Captions List with Immediate Canvas Preview Buttons */}
                    {appliedTextItems.length > 0 && (
                        <div className="space-y-2">
                            <div className="flex items-center justify-between">
                                <SectionLabel icon={Layers}>
                                    نصوص التايملاين المحفوظة بالداتابيز ({appliedTextItems.length})
                                </SectionLabel>
                            </div>

                            <div className="space-y-1.5 max-h-56 overflow-y-auto custom-scrollbar pr-0.5">
                                {appliedTextItems.map((item, idx) => {
                                    const isSelected = selectedItem?.id === item.id;
                                    const startSec = Number(item.start) || 0;
                                    const endSec = startSec + (Number(item.duration) || 3);
                                    const formatTime = (s: number) => {
                                        const m = Math.floor(s / 60);
                                        const sec = Math.floor(s % 60);
                                        return `${m}:${sec.toString().padStart(2, '0')}`;
                                    };

                                    return (
                                        <div
                                            key={item.id || idx}
                                            className={`p-2.5 rounded-xl border transition-all text-right flex items-center justify-between gap-2 ${
                                                isSelected 
                                                    ? 'bg-sky-950/40 border-sky-500/80 shadow-md ring-1 ring-sky-500' 
                                                    : 'bg-black/30 border-white/10 hover:border-white/20'
                                            }`}
                                        >
                                            <div className="min-w-0 flex-1">
                                                <div className="flex items-center gap-1.5 mb-1">
                                                    <span className="text-[9px] bg-sky-500/20 text-sky-300 px-1.5 py-0.2 rounded font-mono">
                                                        #{idx + 1}
                                                    </span>
                                                    <span className="text-[10px] text-gray-400 font-mono" dir="ltr">
                                                        [{formatTime(startSec)} - {formatTime(endSec)}]
                                                    </span>
                                                    <span className="text-[9px] text-emerald-400 bg-emerald-950/60 border border-emerald-500/30 px-1 rounded flex items-center gap-0.5">
                                                        <Check className="w-2.5 h-2.5" />
                                                        محفوظ بالداتابيز
                                                    </span>
                                                </div>
                                                <div className="text-xs font-semibold text-white truncate" dir="rtl" title={item.content}>
                                                    {item.content}
                                                </div>
                                            </div>

                                            <div className="flex items-center gap-1 shrink-0">
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        onSeek?.(startSec);
                                                        onSelectItem?.(item.id);
                                                        toast.success(`تم القفز للكابشن #${idx + 1} بالمعاينة`);
                                                    }}
                                                    className="px-2 py-1 bg-white/5 hover:bg-sky-600/40 text-gray-300 hover:text-sky-200 rounded-lg border border-transparent hover:border-sky-500/30 transition-all flex items-center gap-1 text-[10px] cursor-pointer"
                                                    title="معاينة في شاشة الفيديو"
                                                >
                                                    <Eye className="w-3.5 h-3.5 text-sky-400" />
                                                    <span>معاينة</span>
                                                </button>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    )}
                </div>
            )}

            {/* TAB: AI ASSISTANT & TITLE GENERATION */}
            {(activeCategoryTab === 'ai' || activeCategoryTab === 'all') && (
                <div className="space-y-4">
                    {/* AI Caption Designer & Text Assistant */}
                    <div className="shrink-0">
                        <AITextAssistant
                            projectId={projectId}
                            selectedItem={activeTextItem}
                            contextItems={videoTrackItems}
                            onApplyCaptionDesignPlan={onApplyCaptionDesignPlan}
                            onUpdateText={onUpdateText || (() => {})}
                            onSeek={onSeek}
                        />
                    </div>

                    {/* AI Smart Scene Title Generator */}
                    <div className="border border-sky-500/30 bg-sky-950/20 rounded-xl overflow-hidden p-3.5 space-y-3">
                        <button
                            type="button"
                            onClick={() => setIsAiOpen(!isAiOpen)}
                            className="w-full flex items-center justify-between text-left"
                        >
                            <div className="flex items-center gap-2 font-semibold text-xs text-sky-300">
                                <Sparkles className="w-4 h-4 text-sky-400 animate-pulse" />
                                <span>توليد عنوان ذكي للمشهد (AI Smart Title)</span>
                            </div>
                            {isAiOpen ? <ChevronUp className="w-4 h-4 text-sky-400" /> : <ChevronDown className="w-4 h-4 text-sky-400" />}
                        </button>

                        {isAiOpen && (
                            <div className="space-y-3 pt-2 border-t border-sky-500/20">
                                <div>
                                    <label className="text-[11px] text-gray-400 block mb-1">موضوع المشهد أو الفكرة (اختياري)</label>
                                    <input
                                        type="text"
                                        value={sceneTopic}
                                        onChange={(e) => setSceneTopic(e.target.value)}
                                        placeholder="مثال: مقدمة عن الذكاء الاصطناعي، نصائح برمجية..."
                                        className="w-full bg-[#111] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-sky-500"
                                        dir="rtl"
                                    />
                                </div>

                                <div>
                                    <label className="text-[11px] text-gray-400 block mb-1">أسلوب العنوان (Style)</label>
                                    <div className="grid grid-cols-2 gap-1.5 text-xs">
                                        {[
                                            { id: 'hook', label: '🪝 لافت وجذاب' },
                                            { id: 'question', label: '❓ سؤال محفز' },
                                            { id: 'dramatic', label: '🔥 مشوق ودرامي' },
                                            { id: 'minimal', label: '✨ مختصر ومركّز' },
                                        ].map((s) => (
                                            <button
                                                key={s.id}
                                                type="button"
                                                onClick={() => setTitleStyle(s.id as any)}
                                                className={`px-2 py-1.5 rounded text-[11px] transition-all text-center ${
                                                    titleStyle === s.id
                                                        ? 'bg-sky-600 text-white font-medium shadow-sm'
                                                        : 'bg-white/5 text-gray-400 hover:bg-white/10'
                                                }`}
                                            >
                                                {s.label}
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                <button
                                    type="button"
                                    onClick={handleGenerateTitles}
                                    disabled={isGenerating}
                                    className="w-full flex items-center justify-center gap-2 py-2 bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-500 hover:to-indigo-500 disabled:opacity-50 text-white text-xs font-medium rounded-lg shadow transition-all"
                                >
                                    {isGenerating ? (
                                        <>
                                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                            <span>جاري التوليد بالذكاء الاصطناعي...</span>
                                        </>
                                    ) : (
                                        <>
                                            <Wand2 className="w-3.5 h-3.5" />
                                            <span>اقتراح عناوين للمشهد</span>
                                        </>
                                    )}
                                </button>

                                {suggestions.length > 0 && (
                                    <div className="space-y-2 pt-2">
                                        <label className="text-[11px] font-medium text-sky-300 block">العناوين المقترحة (اضغط للإضافة):</label>
                                        {suggestions.map((sug, idx) => (
                                            <div
                                                key={idx}
                                                className="p-2.5 bg-black/40 border border-sky-500/20 rounded-lg hover:border-sky-400/50 transition-all group"
                                            >
                                                <div className="flex items-start justify-between gap-2">
                                                    <div className="flex-1 text-right" dir="rtl">
                                                        <div className="font-bold text-xs text-white group-hover:text-sky-200">{sug.title}</div>
                                                        {sug.subtitle && <div className="text-[11px] text-sky-300 mt-0.5">{sug.subtitle}</div>}
                                                        <div className="text-[10px] text-gray-400 mt-0.5">{sug.explanation}</div>
                                                    </div>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleAddSuggestionToTimeline(sug)}
                                                        className="px-2 py-1 bg-sky-600/80 hover:bg-sky-600 text-white rounded text-[10px] flex items-center gap-1 shrink-0"
                                                        title="إضافة للتايملاين"
                                                    >
                                                        <Plus className="w-3 h-3" />
                                                        <span>إضافة</span>
                                                    </button>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* TAB: TEXT PRESETS (BASICS, CREATIVE, SOCIAL) */}
            {(activeCategoryTab === 'presets' || activeCategoryTab === 'all') && (
                <div className="space-y-6">
                    {/* Basics */}
                    <div>
                        <SectionLabel icon={Type}>Basics • النصوص الأساسية</SectionLabel>
                        <div className="space-y-2">
                            {basicPresets.map((preset, idx) => (
                                <button
                                    key={idx}
                                    type="button"
                                    onClick={() => onAddText?.(preset.type, preset.style, preset.content)}
                                    className="w-full group p-3 rounded-xl bg-gradient-to-r from-white/[0.04] to-white/[0.01] hover:from-white/[0.09] hover:to-white/[0.03] border border-white/10 hover:border-sky-500/50 transition-all flex items-center justify-between text-right"
                                >
                                    <div className="flex items-center gap-3">
                                        <div className={`w-9 h-9 rounded-lg bg-gradient-to-br ${preset.tagColor} flex items-center justify-center font-bold text-white text-xs shadow-md group-hover:scale-105 transition-transform shrink-0`}>
                                            {preset.tag}
                                        </div>
                                        <div className="text-right">
                                            <div className="text-xs font-bold text-white group-hover:text-sky-200 transition-colors">
                                                {preset.label}
                                            </div>
                                            <div className="text-[10px] text-gray-400 mt-0.5">
                                                {preset.subLabel}
                                            </div>
                                        </div>
                                    </div>
                                    <div className="w-7 h-7 rounded-lg bg-white/5 group-hover:bg-sky-600/30 text-gray-400 group-hover:text-sky-300 flex items-center justify-center transition-all border border-transparent group-hover:border-sky-500/30 shrink-0">
                                        <Plus className="w-4 h-4" />
                                    </div>
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Creative */}
                    <div>
                        <SectionLabel icon={Palette}>Creative • أنماط إبداعية متوهجة</SectionLabel>
                        <div className="grid grid-cols-2 gap-2.5">
                            {creativePresets.map((preset) => (
                                <button
                                    key={preset.id}
                                    type="button"
                                    onClick={() => onAddText?.('custom', preset.style, preset.content)}
                                    className={`p-3 rounded-xl bg-black/40 border border-white/10 ${preset.borderGlow} transition-all flex flex-col items-center justify-center gap-2 group h-24 relative overflow-hidden`}
                                >
                                    <div className="absolute top-1.5 right-2 text-[9px] font-semibold text-gray-500 group-hover:text-gray-300 uppercase">
                                        {preset.badge}
                                    </div>
                                    <div className="group-hover:scale-110 transition-transform flex items-center justify-center h-8">
                                        {preset.preview}
                                    </div>
                                    <div className="text-[10px] text-gray-400 group-hover:text-white font-medium">
                                        {preset.name}
                                    </div>
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Social */}
                    <div>
                        <SectionLabel icon={LayoutTemplate}>Social • أزرار وشارات السوشيال ميديا</SectionLabel>
                        <div className="grid grid-cols-2 gap-2.5">
                            {socialPresets.map((preset, idx) => (
                                <button
                                    key={idx}
                                    type="button"
                                    onClick={() => onAddText?.('custom', preset.style, preset.content)}
                                    className="p-3 rounded-xl bg-black/40 border border-white/10 hover:border-white/30 transition-all flex items-center justify-center h-16 group"
                                >
                                    <div className="group-hover:scale-105 transition-transform">
                                        {preset.preview}
                                    </div>
                                </button>
                            ))}
                        </div>
                    </div>
                </div>
            )}

            <div className="mt-auto pt-4 border-t border-studio-ui-border">
                <p className="text-[10px] text-center text-white/35">
                    المزيد من خيارات التعديل المتقدمة متاحة في شريط الخصائص عند تحديد أي نص.
                </p>
            </div>
        </div>
    );
};

export default TextPanel;
