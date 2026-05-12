<<<<<<< HEAD
import React, { useState, useEffect } from 'react';
import { Trash2, Volume2, VolumeX, Gauge, Maximize2, RotateCcw, Type, Heading1, AlignLeft, AlignCenter, AlignRight, Sparkles, MousePointerClick, Clock, Music2, Mic2, Bold, Italic, Underline, Palette, Crop as CropIcon, Scissors } from 'lucide-react';
import { FaTiktok, FaYoutube, FaInstagram, FaLinkedinIn, FaXTwitter, FaBan, FaGlobe } from 'react-icons/fa6';
import { TEXT_COLORS } from '@/lib/constants';
=======
import React, { useState, useEffect } from "react";
import {
  Trash2,
  Volume2,
  VolumeX,
  Gauge,
  Maximize2,
  RotateCcw,
  Type,
  Heading1,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Sparkles,
  MousePointerClick,
  Clock,
  Music2,
  Mic2,
  Bold,
  Italic,
  Underline,
  Palette,
  Crop as CropIcon,
} from "lucide-react";
import {
  FaTiktok,
  FaYoutube,
  FaInstagram,
  FaLinkedinIn,
  FaXTwitter,
  FaBan,
  FaGlobe,
} from "react-icons/fa6";
import { TEXT_COLORS } from "@/lib/constants";
>>>>>>> 5dddf02967b6e38ff806688cf72b0d98e600470c

const VIDEO_FILTERS = {
  cinematic: { contrast: 1.2, saturation: 1.1, brightness: 0.95 },
  vintage: { contrast: 0.9, saturation: 0.7, brightness: 1.05 },
  bw: { saturation: 0, contrast: 1.2 },
};

interface PropertiesPanelProps {
<<<<<<< HEAD
    selectedItem: {
        id: string;
        type: 'video' | 'voice' | 'image' | 'text' | 'scene' | 'music';
        volume?: number;
        playbackRate?: number;
        name?: string;
        content?: string;
        textStyle?: any;
        transform?: { scale: number; x: number; y: number; rotation: number };
        opacity?: number;
        visible?: boolean;
        animation?: {
            in?: any;
            out?: any;
        };
        adjustments?: {
            brightness?: number;
            contrast?: number;
            saturation?: number;
            blur?: number;
            opacity?: number;
        };
        crop?: {
            x: number;
            y: number;
            width: number;
            height: number;
        };
        isMuted?: boolean;
        fadeIn?: number;
        fadeOut?: number;
        trimStart?: number;
        mediaStartOffset?: number;
        duration?: number;
    } | null;
    currentGlobalSpeed: number;
    onUpdateVolume: (val: number) => void;
    onUpdateSpeed: (val: number) => void;
    onDelete: (id?: string) => void;
    onUpdateText?: (content: string, style: any) => void;
    onUpdateTransform?: (transform: { scale: number; x: number; y: number; rotation: number }) => void;
    onUpdateVisibility?: (visible: boolean) => void;
    onUpdateAnimation?: (animationArg: { in?: any; out?: any }) => void;
    onUpdateAdjustments?: (adjustments: { brightness?: number; contrast?: number; saturation?: number; blur?: number; opacity?: number }) => void;
    onUpdateCrop?: (crop: { x: number; y: number; width: number; height: number }) => void;
    onUpdateMute?: (muted: boolean) => void;
    onUpdateFade?: (fadeIn: number, fadeOut: number) => void;
    onUpdateTrimStart?: (trimStart: number) => void;
    onApplyStyleToAllText?: () => void;
    onAnalyzeVideo?: () => void;
    onApplyAutoCut?: () => void;
    onDetachAudio?: () => void;
    onSplitAtPlayhead?: () => void;
    onAutoRemoveSilence?: () => void;
    canvasSettings?: {
        bgColor: string;
        blur: boolean;
        safeZone: string;
        padding: string;
=======
  selectedItem: {
    id: string;
    type: "video" | "voice" | "image" | "text" | "scene" | "music";
    volume?: number;
    playbackRate?: number;
    name?: string;
    content?: string;
    textStyle?: any;
    transform?: { scale: number; x: number; y: number; rotation: number };
    opacity?: number;
    visible?: boolean;
    animation?: {
      in?: any;
      out?: any;
>>>>>>> 5dddf02967b6e38ff806688cf72b0d98e600470c
    };
    adjustments?: {
      brightness?: number;
      contrast?: number;
      saturation?: number;
      blur?: number;
      opacity?: number;
    };
    crop?: {
      x: number;
      y: number;
      width: number;
      height: number;
    };
    isMuted?: boolean;
    fadeIn?: number;
    fadeOut?: number;
    trimStart?: number;
    mediaStartOffset?: number;
    duration?: number;
  } | null;
  currentGlobalSpeed: number;
  onUpdateVolume: (val: number) => void;
  onUpdateSpeed: (val: number) => void;
  onDelete: (id?: string) => void;
  onUpdateText?: (content: string, style: any) => void;
  onUpdateTransform?: (transform: {
    scale: number;
    x: number;
    y: number;
    rotation: number;
  }) => void;
  onUpdateVisibility?: (visible: boolean) => void;
  onUpdateAnimation?: (animationArg: { in?: any; out?: any }) => void;
  onUpdateAdjustments?: (adjustments: {
    brightness?: number;
    contrast?: number;
    saturation?: number;
    blur?: number;
    opacity?: number;
  }) => void;
  onUpdateCrop?: (crop: {
    x: number;
    y: number;
    width: number;
    height: number;
  }) => void;
  onUpdateMute?: (muted: boolean) => void;
  onUpdateFade?: (fadeIn: number, fadeOut: number) => void;
  onUpdateTrimStart?: (trimStart: number) => void;
  onApplyStyleToAllText?: () => void;
  onAnalyzeVideo?: () => void;
  onApplyAutoCut?: () => void;
  canvasSettings?: {
    bgColor: string;
    blur: boolean;
    safeZone: string;
    padding: string;
  };
  onUpdateCanvasSettings?: (settings: any) => void;
}

const AccordionItem = ({
  title,
  isOpen,
  onToggle,
  children,
  icon: Icon,
}: any) => (
  <div className="border-b border-[#333]/50 last:border-0">
    <button
      onClick={onToggle}
      className="w-full flex items-center justify-between py-3 px-4 hover:bg-white/5 transition-colors"
    >
      <div className="flex items-center gap-2 text-xs font-semibold text-gray-300 uppercase tracking-wider">
        {Icon && <Icon size={14} className="" />}
        <span>{title}</span>
      </div>
      <div
        className={`transform transition-transform duration-200 ${isOpen ? "rotate-180" : ""}`}
      >
        <svg width="10" height="6" viewBox="0 0 10 6" fill="none" className="">
          <path
            d="M1 1L5 5L9 1"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </div>
    </button>
    {isOpen && (
      <div className="pb-4 px-4 animate-in slide-in-from-top-1 duration-200">
        {children}
      </div>
    )}
  </div>
);

function num(s: string | number, fallback = 0): number {
  const v = Number(s);
  return Number.isFinite(v) ? v : fallback;
}

const PropertiesPanel: React.FC<PropertiesPanelProps> = ({
<<<<<<< HEAD
    selectedItem, currentGlobalSpeed, onUpdateVolume, onUpdateSpeed, onDelete,
    onUpdateText, onUpdateTransform, onUpdateVisibility,
    onUpdateAnimation, onUpdateAdjustments, onUpdateCrop,
    onUpdateMute, onUpdateFade, onUpdateTrimStart, onApplyStyleToAllText,
    onAnalyzeVideo, onApplyAutoCut, onDetachAudio, onSplitAtPlayhead, onAutoRemoveSilence,
    canvasSettings, onUpdateCanvasSettings
=======
  selectedItem,
  currentGlobalSpeed,
  onUpdateVolume,
  onUpdateSpeed,
  onDelete,
  onUpdateText,
  onUpdateTransform,
  onUpdateVisibility,
  onUpdateAnimation,
  onUpdateAdjustments,
  onUpdateCrop,
  onUpdateMute,
  onUpdateFade,
  onUpdateTrimStart,
  onApplyStyleToAllText,
  onAnalyzeVideo,
  onApplyAutoCut,
  canvasSettings,
  onUpdateCanvasSettings,
>>>>>>> 5dddf02967b6e38ff806688cf72b0d98e600470c
}) => {
  const [animationTab, setAnimationTab] = React.useState<"in" | "out">("in");
  const [openSections, setOpenSections] = React.useState<string[]>([
    "transform",
    "content",
    "typography",
    "crop",
    "style",
    "timing",
    "audio",
    "animation",
    "ai_tools",
  ]);

<<<<<<< HEAD
    const toggleSection = (section: string) => {
        setOpenSections(prev =>
            prev.includes(section) ? prev.filter(s => s !== section) : [...prev, section]
        );
    };

    useEffect(() => {
        const handleFocus = () => {
            const input = document.getElementById('properties-text-editor');
            if (input) {
                input.focus();
                (input as HTMLTextAreaElement).select();
                if (!openSections.includes('content')) {
                    setOpenSections(prev => [...prev, 'content']);
                }
            }
        };
        window.addEventListener('studio:focus-text', handleFocus);
        return () => window.removeEventListener('studio:focus-text', handleFocus);
    }, [openSections]);

    if (!selectedItem) {
        return (
            <div className="h-full w-full bg-[#121212] flex flex-col text-gray-300 select-none border-l border-[#333]/30">
                <div className="h-14 flex items-center justify-between px-4 border-b border-[#333]/50 bg-[#121212]">
                    <div className="flex flex-col justify-center">
                        <h2 className="text-sm font-semibold text-white tracking-wide">Canvas Properties</h2>
                        <span className="text-[10px] text-gray-500 uppercase tracking-wider font-medium">Global Settings</span>
                    </div>
                </div>
                <div className="flex-1 overflow-y-auto custom-scrollbar pb-8">
                    {/* Background */}
                    <AccordionItem title="Background" isOpen={openSections.includes('background') || true} onToggle={() => toggleSection('background')}>
                        <div className="space-y-4 pt-2">
                            {/* Color Picker Box */}
                            <div className="flex gap-2 items-center">
                                <div className="relative flex-1 bg-[#1A1A1A] border border-white/10 rounded-md p-1.5 flex items-center gap-3 overflow-hidden group">
                                    <input 
                                        type="color" 
                                        value={canvasSettings?.bgColor || '#000000'}
                                        onChange={(e) => onUpdateCanvasSettings?.({ ...canvasSettings, bgColor: e.target.value })}
                                        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                                    />
                                    <div className="w-6 h-6 rounded border border-white/20" style={{ backgroundColor: canvasSettings?.bgColor || '#000000' }} />
                                    <span className="text-xs font-mono text-gray-300 pointer-events-none group-hover:text-white transition-colors">{canvasSettings?.bgColor?.toUpperCase() || '#000000'}</span>
                                </div>
                                <button className="p-2 bg-[#1A1A1A] hover:bg-white/10 border border-white/10 rounded-md text-gray-400 hover:text-white transition-colors">
                                    <Palette size={16} />
                                </button>
                                <button 
                                    onClick={() => onUpdateCanvasSettings?.({ ...canvasSettings, bgColor: 'transparent' })}
                                    className="p-2 border border-white/10 rounded-md hover:bg-white/10 transition-colors"
                                    title="Transparent"
                                >
                                    <div className="w-4 h-4" style={{ backgroundImage: 'conic-gradient(#808080 25%, transparent 25%, transparent 50%, #808080 50%, #808080 75%, transparent 75%)', backgroundSize: '8px 8px' }} />
                                </button>
                            </div>

                            {/* Color Swatches */}
                            <div className="flex gap-2 justify-between">
                                {['#000000', '#FFFFFF', '#EF4444', '#F59E0B', '#10B981', '#3B82F6', '#8B5CF6'].map(color => (
                                    <button 
                                        key={color}
                                        onClick={() => onUpdateCanvasSettings?.({ ...canvasSettings, bgColor: color })}
                                        className={`w-6 h-6 rounded-sm border ${canvasSettings?.bgColor === color ? 'border-primary shadow-[0_0_0_1px_rgba(var(--primary),0.5)]' : 'border-white/20'}`}
                                        style={{ backgroundColor: color }}
                                    />
                                ))}
                            </div>

                            {/* Canvas Blur */}
                            <div className="pt-2">
                                <label className="flex items-center gap-1 text-[11px] text-gray-400 font-medium mb-2">
                                    Canvas Blur
                                    <div className="w-3 h-3 rounded-full border border-gray-500 flex items-center justify-center text-[8px] cursor-help" title="Fills background with a blurred version of your video">?</div>
                                </label>
                                <div className="flex gap-2">
                                    <button 
                                        onClick={() => onUpdateCanvasSettings?.({ ...canvasSettings, blur: true })}
                                        className={`px-4 py-1.5 rounded-md text-xs font-medium transition-colors ${canvasSettings?.blur ? 'bg-[#333] text-white' : 'hover:bg-[#222] text-gray-400'}`}
                                    >
                                        On
                                    </button>
                                    <button 
                                        onClick={() => onUpdateCanvasSettings?.({ ...canvasSettings, blur: false })}
                                        className={`px-4 py-1.5 rounded-md text-xs font-medium transition-colors ${!canvasSettings?.blur ? 'bg-[#333] text-white' : 'hover:bg-[#222] text-gray-400'}`}
                                    >
                                        Off
                                    </button>
                                </div>
                            </div>
                        </div>
                    </AccordionItem>

                    {/* Safe Zones */}
                    <AccordionItem title="Safe Zones" isOpen={openSections.includes('safeZones') || true} onToggle={() => toggleSection('safeZones')}>
                        <div className="flex flex-wrap gap-2 pt-1">
                            {[
                                { id: 'none', icon: <FaBan size={16} title="None" /> },
                                { id: 'all', icon: <FaGlobe size={16} title="All Platforms" /> },
                                { id: 'tiktok', icon: <FaTiktok size={16} title="TikTok" /> },
                                { id: 'youtube', icon: <FaYoutube size={16} title="YouTube Shorts" /> },
                                { id: 'instagram', icon: <FaInstagram size={16} title="Instagram Reels" /> },
                                { id: 'linkedin', icon: <FaLinkedinIn size={16} title="LinkedIn" /> },
                                { id: 'x', icon: <FaXTwitter size={16} title="X (Twitter)" /> },
                            ].map(opt => (
                                <button
                                    key={opt.id}
                                    onClick={() => onUpdateCanvasSettings?.({ ...canvasSettings, safeZone: opt.id })}
                                    className={`flex items-center justify-center h-8 w-10 rounded-md transition-colors ${canvasSettings?.safeZone === opt.id ? 'bg-[#333] text-white shadow-sm' : 'hover:bg-white/5 text-gray-400 hover:text-gray-200'}`}
                                >
                                    {opt.icon}
                                </button>
                            ))}
                        </div>
                    </AccordionItem>

                    {/* Expand Padding */}
                    <AccordionItem title="Expand Padding" isOpen={openSections.includes('padding') || true} onToggle={() => toggleSection('padding')}>
                        <div className="flex gap-3 justify-between pt-1 opacity-70 hover:opacity-100 transition-opacity">
                            {['top', 'bottom', 'left', 'right', 'center'].map(p => (
                                <button 
                                    key={p}
                                    title={`Padding: ${p}`}
                                    onClick={() => onUpdateCanvasSettings?.({ ...canvasSettings, padding: canvasSettings?.padding === p ? 'none' : p })}
                                    className={`w-8 h-8 rounded flex items-center justify-center transition-colors ${canvasSettings?.padding === p ? 'bg-[#333] shadow-sm' : 'hover:bg-white/5'}`}
                                >
                                    <div className="w-5 h-5 border border-gray-400 relative flex flex-col justify-between overflow-hidden">
                                        {p === 'top' && <div className="w-full h-2 bg-gray-300" />}
                                        {p === 'bottom' && <div className="w-full h-2 bg-gray-300 absolute bottom-0" />}
                                        {p === 'left' && <div className="w-2 h-full bg-gray-300 absolute left-0" />}
                                        {p === 'right' && <div className="w-2 h-full bg-gray-300 absolute right-0" />}
                                        {p === 'center' && <div className="w-2.5 h-2.5 bg-gray-300 m-auto absolute inset-0 rounded-[1px]" />}
                                    </div>
                                </button>
                            ))}
                        </div>
                    </AccordionItem>
                </div>
            </div>
        );
    }

    return (
        <div className="h-full w-full bg-[#121212] flex flex-col text-gray-300 select-none border-l border-[#333]/30">
            {/* Header */}
            <div className="h-14 flex items-center justify-between px-4 border-b border-[#333]/50 bg-[#121212]">
                <div className="flex flex-col justify-center">
                    <h2 className="text-sm font-semibold text-white tracking-wide">Properties</h2>
                    <span className="text-[10px] text-gray-500 uppercase tracking-wider font-medium">
                        {selectedItem.type} • {selectedItem.name || selectedItem.id.substring(0, 8)}
                    </span>
                </div>
                <div className="flex items-center gap-2">
                    <button
                        onClick={() => onDelete(selectedItem.id)}
                        className="p-1.5 hover:bg-red-500/10 text-gray-400 hover:text-red-400 rounded-md transition-colors"
                        title="Delete Item"
                    >
                        <Trash2 size={16} />
                    </button>
                </div>
            </div>

            {/* Content */}
            <div className="flex-1 overflow-y-auto custom-scrollbar pb-8">

                {/* ══════════════ 1. TEXT CONTROLS ══════════════ */}
                {selectedItem.type === 'text' && onUpdateText && (() => {
                    const ts = selectedItem.textStyle || {};
                    const upd = (patch: any) => onUpdateText(selectedItem.content!, { ...ts, ...patch });
                    return (
                        <>
                            {/* CONTENT */}
                            <AccordionItem title="Content" isOpen={openSections.includes('content')} onToggle={() => toggleSection('content')} icon={Type}>
                                <textarea
                                    id="properties-text-editor"
                                    value={selectedItem.content || ''}
                                    onChange={(e) => onUpdateText(e.target.value, ts)}
                                    className="w-full bg-[#1A1A1A] border border-white/10 rounded-lg p-3 text-sm text-gray-100 focus:outline-none focus:border-primary/50 resize-none placeholder-gray-600 transition-all"
                                    rows={3}
                                    placeholder="Edit text content..."
                                    dir={ts.direction || 'rtl'}
                                />
                            </AccordionItem>

                            {/* TYPOGRAPHY */}
                            <AccordionItem title="Typography" isOpen={openSections.includes('typography')} onToggle={() => toggleSection('typography')} icon={Heading1}>
                                <div className="space-y-4 pt-1">

                                    {/* Font Family */}
                                    <div className="space-y-1.5">
                                        <label className="text-[10px] uppercase text-gray-500 font-semibold tracking-wider">Font</label>
                                        <select
                                            value={ts.fontFamily || 'Cairo'}
                                            onChange={(e) => upd({ fontFamily: e.target.value })}
                                            className="w-full bg-[#1A1A1A] border border-white/5 focus:border-primary/50 text-sm text-gray-200 rounded-md p-2 outline-none transition-all cursor-pointer"
                                            style={{ fontFamily: ts.fontFamily || 'Cairo' }}
                                        >
                                            <optgroup label="── Arabic ──">
                                                {[['Cairo','Cairo'],['Tajawal','Tajawal'],['Amiri','Amiri'],['Noto Kufi Arabic','Noto Kufi Arabic'],['Reem Kufi','Reem Kufi']].map(([label, val]) => (
                                                    <option key={val} value={val} style={{ fontFamily: val }}>{label}</option>
                                                ))}
                                            </optgroup>
                                            <optgroup label="── English ──">
                                                {[['Inter','Inter'],['Poppins','Poppins'],['Roboto','Roboto'],['Oswald','Oswald'],['Bebas Neue','Bebas Neue']].map(([label, val]) => (
                                                    <option key={val} value={val} style={{ fontFamily: val }}>{label}</option>
                                                ))}
                                            </optgroup>
                                        </select>
                                    </div>

                                    {/* Font Size */}
                                    <div className="space-y-2">
                                        <div className="flex justify-between items-center text-xs">
                                            <span className="text-gray-400 font-medium">Size</span>
                                            <span className="text-gray-500 font-mono text-[10px] bg-white/5 px-1.5 py-0.5 rounded">{ts.fontSize || 24}px</span>
                                        </div>
                                        <input type="range" min="12" max="200" value={ts.fontSize || 24}
                                            onChange={(e) => upd({ fontSize: parseInt(e.target.value) })}
                                            className="w-full h-1.5 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-primary" />
                                    </div>

                                    {/* Weight + Align */}
                                    <div className="grid grid-cols-2 gap-2">
                                        <div className="flex bg-[#1A1A1A] rounded-md p-1 border border-white/5">
                                            {['normal', 'bold'].map((w) => (
                                                <button key={w} onClick={() => upd({ fontWeight: w })}
                                                    className={`flex-1 py-1.5 text-[10px] uppercase rounded transition-all ${ts.fontWeight === w ? 'bg-primary text-white font-bold shadow-sm' : 'text-gray-500 hover:text-white'}`}>
                                                    {w === 'normal' ? 'Reg' : 'Bold'}
                                                </button>
                                            ))}
                                        </div>
                                        <div className="flex bg-[#1A1A1A] rounded-md p-1 border border-white/5">
                                            {[{val:'left',icon:<AlignLeft size={14}/>},{val:'center',icon:<AlignCenter size={14}/>},{val:'right',icon:<AlignRight size={14}/>}].map(opt => (
                                                <button key={opt.val} onClick={() => upd({ textAlign: opt.val })}
                                                    className={`flex-1 flex justify-center items-center rounded transition-all ${ts.textAlign === opt.val ? 'bg-primary text-white shadow-sm' : 'text-gray-500 hover:text-white'}`}>
                                                    {opt.icon}
                                                </button>
                                            ))}
                                        </div>
                                    </div>

                                    {/* Italic + Underline */}
                                    <div className="flex gap-2">
                                        <button onClick={() => upd({ fontStyle: ts.fontStyle === 'italic' ? 'normal' : 'italic' })}
                                            className={`flex-1 py-1.5 rounded-md border text-xs transition-all flex justify-center items-center ${ts.fontStyle === 'italic' ? 'bg-primary/20 border-primary text-primary' : 'bg-[#1A1A1A] border-white/5 text-gray-500 hover:border-white/10'}`}>
                                            <Italic size={14} />
                                        </button>
                                        <button onClick={() => upd({ textDecoration: ts.textDecoration === 'underline' ? 'none' : 'underline' })}
                                            className={`flex-1 py-1.5 rounded-md border text-xs transition-all flex justify-center items-center ${ts.textDecoration === 'underline' ? 'bg-primary/20 border-primary text-primary' : 'bg-[#1A1A1A] border-white/5 text-gray-500 hover:border-white/10'}`}>
                                            <Underline size={14} />
                                        </button>
                                    </div>

                                    {/* Line Height + Letter Spacing */}
                                    <div className="space-y-3 pt-2 border-t border-white/5">
                                        <div className="space-y-2">
                                            <div className="flex justify-between items-center text-xs">
                                                <span className="text-gray-400 font-medium">Line Height</span>
                                                <span className="text-gray-500 font-mono text-[10px] bg-white/5 px-1.5 py-0.5 rounded">{(ts.lineHeight || 1.4).toFixed(1)}</span>
                                            </div>
                                            <input type="range" min="0.8" max="3" step="0.1" value={ts.lineHeight || 1.4}
                                                onChange={(e) => upd({ lineHeight: parseFloat(e.target.value) })}
                                                className="w-full h-1.5 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-primary" />
                                        </div>
                                        <div className="space-y-2">
                                            <div className="flex justify-between items-center text-xs">
                                                <span className="text-gray-400 font-medium">Letter Spacing</span>
                                                <span className="text-gray-500 font-mono text-[10px] bg-white/5 px-1.5 py-0.5 rounded">{ts.letterSpacing || 0}px</span>
                                            </div>
                                            <input type="range" min="-5" max="20" step="0.5" value={ts.letterSpacing || 0}
                                                onChange={(e) => upd({ letterSpacing: parseFloat(e.target.value) })}
                                                className="w-full h-1.5 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-primary" />
                                        </div>
                                    </div>

                                    {/* Text Transform + Direction */}
                                    <div className="grid grid-cols-2 gap-2 pt-2 border-t border-white/5">
                                        <div className="space-y-1.5">
                                            <label className="text-[10px] uppercase text-gray-500 font-semibold tracking-wider">Transform</label>
                                            <div className="flex bg-[#1A1A1A] rounded-md p-1 border border-white/5">
                                                {[{val:'none',label:'—'},{val:'uppercase',label:'AA'},{val:'lowercase',label:'aa'},{val:'capitalize',label:'Aa'}].map(opt => (
                                                    <button key={opt.val} onClick={() => upd({ textTransform: opt.val })}
                                                        className={`flex-1 text-[9px] py-1.5 rounded transition-all font-mono ${ts.textTransform === opt.val || (!ts.textTransform && opt.val === 'none') ? 'bg-primary text-white' : 'text-gray-500 hover:text-white'}`}>
                                                        {opt.label}
                                                    </button>
                                                ))}
                                            </div>
                                        </div>
                                        <div className="space-y-1.5">
                                            <label className="text-[10px] uppercase text-gray-500 font-semibold tracking-wider">Direction</label>
                                            <div className="flex bg-[#1A1A1A] rounded-md p-1 border border-white/5">
                                                {[{val:'ltr',label:'LTR'},{val:'rtl',label:'RTL'}].map(opt => (
                                                    <button key={opt.val} onClick={() => upd({ direction: opt.val })}
                                                        className={`flex-1 text-[10px] py-1.5 rounded transition-all font-medium ${ts.direction === opt.val || (!ts.direction && opt.val === 'rtl') ? 'bg-primary text-white' : 'text-gray-500 hover:text-white'}`}>
                                                        {opt.label}
                                                    </button>
                                                ))}
                                            </div>
                                        </div>
                                    </div>

                                    {/* Opacity */}
                                    <div className="space-y-2 pt-2 border-t border-white/5">
                                        <div className="flex justify-between items-center text-xs">
                                            <span className="text-gray-400 font-medium">Opacity</span>
                                            <span className="text-gray-500 font-mono text-[10px] bg-white/5 px-1.5 py-0.5 rounded">{Math.round((ts.opacity ?? 1) * 100)}%</span>
                                        </div>
                                        <input type="range" min="0" max="1" step="0.01" value={ts.opacity ?? 1}
                                            onChange={(e) => upd({ opacity: parseFloat(e.target.value) })}
                                            className="w-full h-1.5 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-primary" />
                                    </div>

                                    {/* Color */}
                                    <div className="space-y-2 pt-2 border-t border-white/5">
                                        <span className="text-[10px] uppercase text-gray-500 font-semibold tracking-wider">Color</span>
                                        <div className="flex flex-wrap gap-2">
                                            {TEXT_COLORS.map((color) => (
                                                <button key={color} onClick={() => upd({ color })}
                                                    className={`w-6 h-6 rounded-md border border-white/10 transition-all ${ts.color === color ? 'ring-2 ring-primary ring-offset-2 ring-offset-[#121212] scale-110' : 'hover:scale-105'}`}
                                                    style={{ backgroundColor: color }} />
                                            ))}
                                            <div className="relative w-6 h-6 rounded-md overflow-hidden border border-white/10 cursor-pointer hover:scale-105 transition-all">
                                                <div className="absolute inset-0 bg-gradient-to-br from-red-500 to-blue-500 pointer-events-none" />
                                                <input type="color" value={ts.color || '#ffffff'} onChange={(e) => upd({ color: e.target.value })}
                                                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10" />
                                            </div>
                                        </div>
                                    </div>

                                    {/* Apply to All Text */}
                                    {onApplyStyleToAllText && (
                                        <div className="pt-4 border-t border-white/5 mt-4">
                                            <button 
                                                onClick={onApplyStyleToAllText}
                                                className="w-full py-2 bg-[#1A1A1A] hover:bg-[#222] border border-white/10 hover:border-primary/50 text-xs font-medium text-gray-300 hover:text-white rounded-lg transition-all flex items-center justify-center gap-2 group"
                                            >
                                                <Sparkles className="w-3.5 h-3.5 text-primary group-hover:scale-110 transition-transform" />
                                                Apply to All Text Tracks
                                            </button>
                                            <p className="text-[9px] text-gray-500 text-center mt-1.5">
                                                Copies current Typography & Effects to all text items on timeline
                                            </p>
                                        </div>
                                    )}

                                </div>
                            </AccordionItem>

                            {/* TEXT EFFECTS */}
                            <AccordionItem title="Text Effects" isOpen={openSections.includes('textfx')} onToggle={() => toggleSection('textfx')} icon={Palette}>
                                <div className="space-y-5 pt-1">

                                    {/* Background */}
                                    <div className="space-y-2">
                                        <span className="text-[10px] uppercase text-gray-500 font-semibold tracking-wider">Background</span>
                                        <div className="flex items-center gap-3">
                                            <div className="relative w-8 h-8 rounded-md overflow-hidden border border-white/10 cursor-pointer flex-shrink-0">
                                                <input type="color" value={ts.backgroundColor || '#000000'} onChange={(e) => upd({ backgroundColor: e.target.value })}
                                                    className="absolute inset-0 w-[150%] h-[150%] -top-1/4 -left-1/4 opacity-0 cursor-pointer" />
                                                <div className="absolute inset-0 rounded" style={{ backgroundColor: ts.backgroundColor || '#000000' }} />
                                            </div>
                                            <input type="range" min="0" max="1" step="0.01"
                                                value={ts.backgroundOpacity ?? 0}
                                                onChange={(e) => upd({ backgroundOpacity: parseFloat(e.target.value) })}
                                                className="flex-1 h-1.5 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-primary" />
                                            <span className="text-[10px] text-gray-500 font-mono w-8 text-right">{Math.round((ts.backgroundOpacity ?? 0) * 100)}%</span>
                                        </div>
                                    </div>

                                    {/* Shadow */}
                                    <div className="space-y-2 border-t border-white/5 pt-3">
                                        <div className="flex items-center justify-between">
                                            <span className="text-[10px] uppercase text-gray-500 font-semibold tracking-wider">Shadow</span>
                                            <button onClick={() => upd({ textShadow: { ...(ts.textShadow || {color:'#000000',blur:4,x:2,y:2}), enabled: !ts.textShadow?.enabled } })}
                                                className={`h-5 w-9 rounded-full transition-colors relative ${ts.textShadow?.enabled ? 'bg-primary' : 'bg-[#333]'}`}>
                                                <div className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform shadow-sm ${ts.textShadow?.enabled ? 'translate-x-4' : 'translate-x-0.5'}`} />
                                            </button>
                                        </div>
                                        {ts.textShadow?.enabled && (
                                            <div className="space-y-3 pl-1 animate-in fade-in slide-in-from-top-1 duration-200">
                                                <div className="flex items-center gap-2">
                                                    <div className="relative w-7 h-7 rounded overflow-hidden border border-white/10 flex-shrink-0 cursor-pointer">
                                                        <input type="color" value={ts.textShadow?.color || '#000000'} onChange={(e) => upd({ textShadow: { ...ts.textShadow!, color: e.target.value } })}
                                                            className="absolute inset-0 w-[150%] h-[150%] -top-1/4 -left-1/4 opacity-0 cursor-pointer" />
                                                        <div className="absolute inset-0" style={{ backgroundColor: ts.textShadow?.color || '#000000' }} />
                                                    </div>
                                                    <span className="text-[10px] text-gray-500">Color</span>
                                                </div>
                                                {[{key:'blur',label:'Blur',min:0,max:20},{key:'x',label:'X',min:-20,max:20},{key:'y',label:'Y',min:-20,max:20}].map(({key,label,min,max}) => (
                                                    <div key={key} className="space-y-1">
                                                        <div className="flex justify-between text-[10px] text-gray-500">
                                                            <span>{label}</span><span>{(ts.textShadow as any)?.[key] ?? 0}px</span>
                                                        </div>
                                                        <input type="range" min={min} max={max} step="0.5" value={(ts.textShadow as any)?.[key] ?? 0}
                                                            onChange={(e) => upd({ textShadow: { ...ts.textShadow!, [key]: parseFloat(e.target.value) } })}
                                                            className="w-full h-1.5 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-primary" />
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </div>

                                    {/* Stroke */}
                                    <div className="space-y-2 border-t border-white/5 pt-3">
                                        <div className="flex items-center justify-between">
                                            <span className="text-[10px] uppercase text-gray-500 font-semibold tracking-wider">Stroke</span>
                                            <button onClick={() => upd({ textStroke: { ...(ts.textStroke || {color:'#000000',width:1}), enabled: !ts.textStroke?.enabled } })}
                                                className={`h-5 w-9 rounded-full transition-colors relative ${ts.textStroke?.enabled ? 'bg-primary' : 'bg-[#333]'}`}>
                                                <div className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform shadow-sm ${ts.textStroke?.enabled ? 'translate-x-4' : 'translate-x-0.5'}`} />
                                            </button>
                                        </div>
                                        {ts.textStroke?.enabled && (
                                            <div className="space-y-3 pl-1 animate-in fade-in slide-in-from-top-1 duration-200">
                                                <div className="flex items-center gap-2">
                                                    <div className="relative w-7 h-7 rounded overflow-hidden border border-white/10 flex-shrink-0 cursor-pointer">
                                                        <input type="color" value={ts.textStroke?.color || '#000000'} onChange={(e) => upd({ textStroke: { ...ts.textStroke!, color: e.target.value } })}
                                                            className="absolute inset-0 w-[150%] h-[150%] -top-1/4 -left-1/4 opacity-0 cursor-pointer" />
                                                        <div className="absolute inset-0" style={{ backgroundColor: ts.textStroke?.color || '#000000' }} />
                                                    </div>
                                                    <span className="text-[10px] text-gray-500">Color</span>
                                                </div>
                                                <div className="space-y-1">
                                                    <div className="flex justify-between text-[10px] text-gray-500">
                                                        <span>Width</span><span>{ts.textStroke?.width ?? 1}px</span>
                                                    </div>
                                                    <input type="range" min="0.5" max="10" step="0.5" value={ts.textStroke?.width ?? 1}
                                                        onChange={(e) => upd({ textStroke: { ...ts.textStroke!, width: parseFloat(e.target.value) } })}
                                                        className="w-full h-1.5 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-primary" />
                                                </div>
                                            </div>
                                        )}
                                    </div>

                                </div>
                            </AccordionItem>
                        </>
                    );
                })()}

                {/* 2. MEDIA CONTROLS (Video, Image, Scene) */}
                {(selectedItem.type === 'video' || selectedItem.type === 'image' || selectedItem.type === 'scene') && (
                    <>
                        {/* Transform */}
                        {onUpdateTransform && (
                            <AccordionItem
                                title="Transform"
                                isOpen={openSections.includes('transform')}
                                onToggle={() => toggleSection('transform')}
                                icon={Maximize2}
                            >
                                <div className="space-y-4 pt-1">
                                    <div className="space-y-2">
                                        <div className="flex justify-between items-center text-xs">
                                            <span className="text-gray-400 font-medium">Scale</span>
                                            <span className="text-gray-500 font-mono text-[10px] bg-white/5 px-1.5 py-0.5 rounded">{Math.round((selectedItem.transform?.scale || 1) * 100)}%</span>
                                        </div>
                                        <input
                                            type="range"
                                            min="0.1"
                                            max="5"
                                            step="0.1"
                                            value={selectedItem.transform?.scale || 1}
                                            onChange={(e) => onUpdateTransform({ ...(selectedItem.transform || { x: 0, y: 0, rotation: 0 }), scale: parseFloat(e.target.value) })}
                                            className="w-full h-1.5 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-primary hover:accent-primary/90 transition-all"
                                        />
                                    </div>

                                    <div className="grid grid-cols-2 gap-3">
                                        <div className="space-y-1.5">
                                            <label className="text-[10px] uppercase text-gray-500 font-semibold tracking-wider px-0.5">X Pos</label>
                                            <input
                                                type="number"
                                                value={Math.round(selectedItem.transform?.x || 0)}
                                                onChange={(e) => onUpdateTransform({ ...(selectedItem.transform || { scale: 1, y: 0, rotation: 0 }), x: parseFloat(e.target.value) })}
                                                className="w-full bg-[#1A1A1A] border border-white/5 focus:border-primary/50 text-xs text-white rounded-md py-1.5 px-2 outline-none transition-all font-mono"
                                            />
                                        </div>
                                        <div className="space-y-1.5">
                                            <label className="text-[10px] uppercase text-gray-500 font-semibold tracking-wider px-0.5">Y Pos</label>
                                            <input
                                                type="number"
                                                value={Math.round(selectedItem.transform?.y || 0)}
                                                onChange={(e) => onUpdateTransform({ ...(selectedItem.transform || { scale: 1, x: 0, rotation: 0 }), y: parseFloat(e.target.value) })}
                                                className="w-full bg-[#1A1A1A] border border-white/5 focus:border-primary/50 text-xs text-white rounded-md py-1.5 px-2 outline-none transition-all font-mono"
                                            />
                                        </div>
                                    </div>

                                    <button
                                        onClick={() => onUpdateTransform({ ...(selectedItem.transform || { x: 50, y: 50, rotation: 0 }), scale: 1, x: 50, y: 50, rotation: 0 })}
                                        className="w-full py-1.5 text-[10px] font-medium text-gray-400 bg-white/5 hover:bg-white/10 border border-transparent hover:border-white/10 rounded-md transition-all flex items-center justify-center gap-1.5 mt-2"
                                    >
                                        <RotateCcw size={10} /> Reset Position
                                    </button>
                                </div>
                            </AccordionItem>
                        )}

                        {/* Crop */}
                        {onUpdateCrop && (selectedItem.type === 'video' || selectedItem.type === 'image') && (
                            <AccordionItem
                                title="Crop"
                                isOpen={openSections.includes('crop')}
                                onToggle={() => toggleSection('crop')}
                                icon={CropIcon}
                            >
                                <div className="space-y-4 pt-1">
                                    <div className="grid grid-cols-2 gap-3">
                                        {(['top', 'bottom', 'left', 'right'] as const).map((side) => {
                                            const getValue = () => {
                                                if (side === 'top') return selectedItem.crop?.y || 0;
                                                if (side === 'bottom') return 100 - (selectedItem.crop?.y || 0) - (selectedItem.crop?.height || 100);
                                                if (side === 'left') return selectedItem.crop?.x || 0;
                                                if (side === 'right') return 100 - (selectedItem.crop?.x || 0) - (selectedItem.crop?.width || 100);
                                                return 0;
                                            };
                                            const updateCrop = (val: number) => {
                                                const value = Math.min(80, Math.max(0, val));
                                                const current = selectedItem.crop || { x: 0, y: 0, width: 100, height: 100 };
                                                let next = { ...current };
                                                if (side === 'top') { next.y = value; next.height = 100 - value - (100 - current.y - current.height); }
                                                else if (side === 'bottom') { next.height = 100 - current.y - value; }
                                                else if (side === 'left') { next.x = value; next.width = 100 - value - (100 - current.x - current.width); }
                                                else if (side === 'right') { next.width = 100 - current.x - value; }
                                                onUpdateCrop(next);
                                            };
                                            return (
                                                <div key={side} className="space-y-1.5">
                                                    <label className="text-[10px] uppercase text-gray-500 font-semibold tracking-wider px-0.5">{side}</label>
                                                    <input
                                                        type="number"
                                                        min="0"
                                                        max="80"
                                                        value={Math.round(getValue())}
                                                        onChange={(e) => updateCrop(parseInt(e.target.value) || 0)}
                                                        className="w-full bg-[#1A1A1A] border border-white/5 focus:border-primary/50 text-xs text-white rounded-md py-1.5 px-2 outline-none transition-all font-mono"
                                                    />
                                                </div>
                                            );
                                        })}
                                    </div>
                                    <button
                                        onClick={() => onUpdateCrop({ x: 0, y: 0, width: 100, height: 100 })}
                                        className="w-full py-1.5 text-[10px] font-medium text-gray-400 bg-white/5 hover:bg-white/10 border border-transparent hover:border-white/10 rounded-md transition-all flex items-center justify-center gap-1.5"
                                    >
                                        <RotateCcw size={10} /> Reset Crop
                                    </button>
                                </div>
                            </AccordionItem>
                        )}

                        {/* Style */}
                        {onUpdateAdjustments && (
                            <AccordionItem
                                title="Style"
                                isOpen={openSections.includes('style')}
                                onToggle={() => toggleSection('style')}
                                icon={Palette} // Changed to Palette for "Style"
                            >
                                <div className="space-y-5 pt-1">
                                    <div className="space-y-2">
                                        <div className="flex justify-between items-center text-xs">
                                            <span className="text-gray-400 font-medium">Opacity</span>
                                            <span className="text-gray-500 font-mono text-[10px] bg-white/5 px-1.5 py-0.5 rounded">{Math.round((selectedItem.adjustments?.opacity ?? selectedItem.opacity ?? 1) * 100)}%</span>
                                        </div>
                                        <input
                                            type="range"
                                            min="0"
                                            max="1"
                                            step="0.01"
                                            value={selectedItem.adjustments?.opacity ?? selectedItem.opacity ?? 1}
                                            onChange={(e) => onUpdateAdjustments({ ...selectedItem.adjustments, opacity: parseFloat(e.target.value) })}
                                            className="w-full h-1.5 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-primary hover:accent-primary/90 transition-all"
                                        />
                                    </div>

                                    <div className="h-px bg-white/5" />

                                    <div className="space-y-2">
                                        <span className="text-[10px] uppercase text-gray-500 font-semibold tracking-wider">Filters</span>
                                        <div className="grid grid-cols-3 gap-2">
                                            {(['cinematic', 'vintage', 'bw'] as const).map(filter => (
                                                <button
                                                    key={filter}
                                                    onClick={() => onUpdateAdjustments({ ...selectedItem.adjustments, ...VIDEO_FILTERS[filter] })}
                                                    className="px-2 py-2 bg-[#1A1A1A] hover:bg-[#252525] border border-white/5 hover:border-primary/30 rounded-md text-[10px] uppercase text-gray-400 hover:text-white transition-all text-center"
                                                >
                                                    {filter}
                                                </button>
                                            ))}
                                        </div>
                                    </div>

                                    <div className="space-y-4">
                                        {['Brightness', 'Contrast', 'Saturation', 'Blur'].map((key) => {
                                            const lowerKey = key.toLowerCase() as keyof typeof selectedItem.adjustments;
                                            const val = selectedItem.adjustments?.[lowerKey] ?? (lowerKey === 'blur' ? 0 : 1);
                                            const min = lowerKey === 'blur' ? 0 : (lowerKey === 'saturation' ? 0 : 0.5);
                                            const max = lowerKey === 'blur' ? 10 : (lowerKey === 'saturation' ? 2 : 1.5);
                                            const step = lowerKey === 'blur' ? 0.5 : 0.05;

                                            return (
                                                <div key={key} className="space-y-2">
                                                    <div className="flex justify-between items-center text-xs">
                                                        <span className="text-gray-400">{key}</span>
                                                        <span className="text-[10px] text-gray-500 font-mono">
                                                            {lowerKey === 'blur' ? `${val}px` : `${Math.round(val * 100)}%`}
                                                        </span>
                                                    </div>
                                                    <input
                                                        type="range"
                                                        min={min}
                                                        max={max}
                                                        step={step}
                                                        value={val}
                                                        onChange={(e) => onUpdateAdjustments({ ...selectedItem.adjustments, [lowerKey]: parseFloat(e.target.value) })}
                                                        className="w-full h-1.5 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-primary"
                                                    />
                                                </div>
                                            );
                                        })}
                                        <button
                                            onClick={() => onUpdateAdjustments({ brightness: 1, contrast: 1, saturation: 1, blur: 0, opacity: 1 })}
                                            className="w-full py-1.5 text-[10px] font-medium text-gray-400 bg-white/5 hover:bg-white/10 border border-transparent hover:border-white/10 rounded-md transition-all flex items-center justify-center gap-1.5"
                                        >
                                            <RotateCcw size={10} /> Reset Color
                                        </button>
                                    </div>
                                </div>
                            </AccordionItem>
                        )}

                        {/* AI Video Tools */}
                        {(selectedItem.type === 'video' || (selectedItem as any).transcript) && (
                            <AccordionItem
                                title="AI Assistant"
                                isOpen={openSections.includes('ai_tools')}
                                onToggle={() => toggleSection('ai_tools')}
                                icon={Sparkles}
                            >
                                <div className="space-y-4 pt-1">
                                    {(selectedItem as any).transcriptStatus === 'processing' ? (
                                        <div className="flex items-center gap-2 text-xs text-yellow-500 bg-yellow-500/10 p-2 rounded border border-yellow-500/20">
                                            <div className="w-3 h-3 rounded-full border-2 border-yellow-500 border-t-transparent animate-spin" />
                                            Extracting Transcript...
                                        </div>
                                    ) : (selectedItem as any).transcript ? (
                                        <div className="space-y-3">
                                            <div className="text-xs text-green-400 bg-green-400/10 p-2 rounded border border-green-400/20">
                                                Transcript extracted successfully!
                                            </div>
                                            
                                            {/* AI Analysis View */}
                                            {(selectedItem as any).aiAnalysis ? (
                                                <div className="space-y-3 pt-2">
                                                    <div className="p-3 bg-primary/10 border border-primary/30 rounded-lg text-xs leading-relaxed text-gray-300">
                                                        <strong className="text-white block mb-1">AI Review:</strong>
                                                        {(selectedItem as any).aiAnalysis.feedback}
                                                    </div>
                                                    
                                                    {((selectedItem as any).aiAnalysis.stumblesToCut?.length > 0) && (
                                                        <div className="p-3 bg-red-500/10 border border-red-500/30 rounded-lg">
                                                            <div className="flex items-center justify-between mb-2">
                                                                <h4 className="text-white text-xs font-bold">Stumbles Found</h4>
                                                                <span className="text-[10px] bg-red-500 text-white px-1.5 rounded-full">{(selectedItem as any).aiAnalysis.stumblesToCut.length}</span>
                                                            </div>
                                                            <ul className="text-[10px] text-red-200 space-y-1 max-h-32 overflow-y-auto mb-3 custom-scrollbar pr-1">
                                                                {(selectedItem as any).aiAnalysis.stumblesToCut.map((st: any, i: number) => (
                                                                    <li key={i} className="flex justify-between items-start gap-2 border-b border-red-500/20 pb-1">
                                                                        <span className="line-clamp-2">"{st.text}"</span>
                                                                        <span className="font-mono text-red-400 whitespace-nowrap">{st.start.toFixed(1)}s</span>
                                                                    </li>
                                                                ))}
                                                            </ul>
                                                            <button
                                                                onClick={() => onApplyAutoCut?.()}
                                                                className="w-full py-1.5 flex items-center justify-center gap-2 bg-red-500 hover:bg-red-400 text-white text-xs font-bold rounded shadow shadow-red-500/20 transition-all active:scale-95"
                                                            >
                                                                Auto-Cut All Stumbles
                                                            </button>
                                                        </div>
                                                    )}
                                                </div>
                                            ) : (
                                                <button
                                                    onClick={() => onAnalyzeVideo?.()}
                                                    className="w-full py-2.5 flex items-center justify-center gap-2 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white text-xs font-bold rounded-lg shadow-lg shadow-blue-500/20 transition-all active:scale-95"
                                                >
                                                    <Sparkles size={14} /> Analyze & Detect Breaks
                                                </button>
                                            )}
                                        </div>
                                    ) : (
                                        <div className="text-xs text-gray-500 bg-white/5 p-2 rounded text-center">
                                            No transcript available. Upload a new video to extract text automatically.
                                        </div>
                                    )}
                                </div>
                            </AccordionItem>
                        )}

                        {/* Timing */}
                        <AccordionItem
                            title="Timing"
                            isOpen={openSections.includes('timing')}
                            onToggle={() => toggleSection('timing')}
                            icon={Clock}
                        >
                            <div className="space-y-5 pt-1">
                                {(selectedItem.type === 'video' || selectedItem.type === 'scene') && (
                                    <div className="space-y-2">
                                        <div className="flex justify-between items-center text-xs">
                                            <span className="text-gray-400 font-medium">Speed</span>
                                            <span className="text-gray-500 font-mono text-[10px] bg-white/5 px-1.5 py-0.5 rounded">{(selectedItem.playbackRate ?? currentGlobalSpeed ?? 1)}x</span>
                                        </div>
                                        <div className="flex bg-[#1A1A1A] rounded-md p-1 border border-white/5">
                                            {[0.5, 1, 1.5, 2].map(rate => (
                                                <button
                                                    key={rate}
                                                    onClick={() => onUpdateSpeed(rate)}
                                                    className={`flex-1 text-[10px] py-1.5 rounded-md transition-all font-medium ${(selectedItem.playbackRate === rate || (!selectedItem.playbackRate && rate === 1))
                                                            ? 'bg-primary text-white shadow-sm'
                                                            : 'text-gray-500 hover:text-white hover:bg-white/5'
                                                        }`}
                                                >
                                                    {rate}x
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                )}

                                {onUpdateVolume && (typeof selectedItem.volume !== 'undefined') && (
                                    <div className="space-y-2">
                                        <div className="flex justify-between items-center text-xs">
                                            <span className="text-gray-400 font-medium">Volume</span>
                                            <span className="text-gray-500 font-mono text-[10px] bg-white/5 px-1.5 py-0.5 rounded">{Math.round((selectedItem.volume ?? 1) * 100)}%</span>
                                        </div>
                                        <input
                                            type="range"
                                            min="0"
                                            max="1"
                                            step="0.05"
                                            value={selectedItem.volume ?? 1}
                                            onChange={(e) => onUpdateVolume(parseFloat(e.target.value))}
                                            className="w-full h-1.5 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-primary"
                                        />
                                        {selectedItem.type === 'video' && onDetachAudio && (
                                            <button
                                                onClick={onDetachAudio}
                                                className="w-full mt-4 flex items-center justify-center gap-2 py-2 bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-400 border border-indigo-500/20 rounded-lg text-xs font-medium transition-colors"
                                            >
                                                <Scissors className="w-3.5 h-3.5" /> Detach Audio
                                            </button>
                                        )}
                                    </div>
                                )}
                            </div>
                        </AccordionItem>
                    </>
                )}

                {/* 3. AUDIO ONLY (Voice/Music) */}
                {(selectedItem.type === 'voice' || selectedItem.type === 'music') && (
                    <AccordionItem
                        title="Audio Settings"
                        isOpen={openSections.includes('audio')}
                        onToggle={() => toggleSection('audio')}
                        icon={selectedItem.type === 'voice' ? Mic2 : Music2}
                    >
                        <div className="space-y-5 pt-1">
                            <div className="flex items-center justify-between">
                                <span className="text-xs text-gray-400 flex items-center gap-2">
                                    {selectedItem.isMuted ? <VolumeX size={14} /> : <Volume2 size={14} />}
                                    Mute Track
                                </span>
                                <button
                                    onClick={() => onUpdateMute?.(!selectedItem.isMuted)}
                                    className={`h-5 w-9 rounded-full transition-colors relative ${selectedItem.isMuted ? 'bg-red-500/80' : 'bg-[#333]'}`}
                                >
                                    <div className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform shadow-sm ${selectedItem.isMuted ? 'translate-x-4' : 'translate-x-0.5'}`} />
                                </button>
                            </div>

                            <div className="space-y-2">
                                <div className="flex justify-between items-center text-xs">
                                    <span className="text-gray-400 font-medium">Volume</span>
                                    <span className="text-gray-500 font-mono text-[10px] bg-white/5 px-1.5 py-0.5 rounded">{Math.round((selectedItem.volume ?? 1) * 100)}%</span>
                                </div>
                                <input
                                    type="range"
                                    min="0"
                                    max="1"
                                    step="0.05"
                                    value={selectedItem.volume ?? 1}
                                    onChange={(e) => onUpdateVolume(parseFloat(e.target.value))}
                                    className="w-full h-1.5 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-primary"
                                />
                            </div>

                            {selectedItem.type === 'voice' && (
                                <div className="space-y-2">
                                    <div className="flex justify-between items-center text-xs">
                                        <span className="text-gray-400 font-medium">Speed</span>
                                        <span className="text-gray-500 font-mono text-[10px] bg-white/5 px-1.5 py-0.5 rounded">{(selectedItem.playbackRate ?? 1).toFixed(1)}x</span>
                                    </div>
                                    <input
                                        type="range"
                                        min="0.5"
                                        max="2"
                                        step="0.1"
                                        value={selectedItem.playbackRate ?? 1}
                                        onChange={(e) => onUpdateSpeed(parseFloat(e.target.value))}
                                        className="w-full h-1.5 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-primary"
                                    />
                                </div>
                            )}

                            {/* Quick Actions */}
                            <div className="space-y-3 pt-2 border-t border-white/5">
                                <span className="text-[10px] uppercase text-gray-500 font-semibold tracking-wider">Quick Actions</span>
                                
                                <button
                                    onClick={() => onSplitAtPlayhead?.()}
                                    className="w-full flex items-center justify-center gap-2 py-2 bg-[#1A1A1A] hover:bg-white/5 border border-white/5 rounded-lg text-xs font-medium text-gray-300 hover:text-white transition-colors"
                                >
                                    <Scissors className="w-3.5 h-3.5 text-primary" /> Cut at Playhead (Remove Noise)
                                </button>

                                <button
                                    onClick={() => onAutoRemoveSilence?.()}
                                    className="w-full flex items-center justify-center gap-2 py-2 bg-indigo-500/10 hover:bg-indigo-500/20 border border-indigo-500/20 rounded-lg text-xs font-medium text-indigo-400 transition-colors"
                                >
                                    <Sparkles className="w-3.5 h-3.5" /> Auto-Remove Silence (AI)
                                </button>
                            </div>

                            {/* Fade In/Out */}
                            <div className="space-y-3 pt-2 border-t border-white/5">
                                <span className="text-[10px] uppercase text-gray-500 font-semibold tracking-wider">Fades</span>
                                <div className="grid grid-cols-2 gap-3">
                                    <div className="space-y-1.5">
                                        <label className="text-[10px] text-gray-400">In (sec)</label>
                                        <input
                                            type="number"
                                            min="0"
                                            max={Math.max(0, (selectedItem.duration ?? 30) - 0.05)}
                                            step="0.1"
                                            value={selectedItem.fadeIn ?? 0}
                                            onChange={(e) => onUpdateFade?.(num(e.target.value) || 0, selectedItem.fadeOut ?? 0)}
                                            className="w-full bg-[#1A1A1A] border border-white/5 text-xs text-white rounded-md py-1.5 px-2 outline-none"
                                        />
                                    </div>
                                    <div className="space-y-1.5">
                                        <label className="text-[10px] text-gray-400">Out (sec)</label>
                                        <input
                                            type="number"
                                            min="0"
                                            max={Math.max(0, (selectedItem.duration ?? 30) - 0.05)}
                                            step="0.1"
                                            value={selectedItem.fadeOut ?? 0}
                                            onChange={(e) => onUpdateFade?.(selectedItem.fadeIn ?? 0, num(e.target.value) || 0)}
                                            className="w-full bg-[#1A1A1A] border border-white/5 text-xs text-white rounded-md py-1.5 px-2 outline-none"
                                        />
                                    </div>
                                </div>
                            </div>
                        </div>
                    </AccordionItem>
                )}

                {/* 4. ANIMATION (Generic) */}
                {onUpdateAnimation && (
                    <AccordionItem
                        title="Animations"
                        isOpen={openSections.includes('animation')}
                        onToggle={() => toggleSection('animation')}
                        icon={Sparkles}
                    >
                        <div className="space-y-4 pt-1">
                            <div className="flex bg-[#1A1A1A] rounded-md p-1 border border-white/5">
                                {(['in', 'out'] as const).map((tab) => (
                                    <button
                                        key={tab}
                                        onClick={() => setAnimationTab(tab)}
                                        className={`flex-1 py-1.5 text-xs rounded-md transition-all capitalize font-medium ${animationTab === tab ? 'bg-primary text-white shadow-sm' : 'text-gray-500 hover:text-white'}`}
                                    >
                                        {tab}
                                    </button>
                                ))}
                            </div>

                            <div className="space-y-3">
                                <div className="space-y-1.5">
                                    <label className="text-[10px] uppercase text-gray-500 font-semibold tracking-wider px-0.5">Type</label>
                                    <select
                                        value={selectedItem.animation?.[animationTab]?.type || 'none'}
                                        onChange={(e) => {
                                            const newType = e.target.value as any;
                                            const currentAnim = selectedItem.animation?.[animationTab] || { duration: 0.5 };
                                            onUpdateAnimation({
                                                ...selectedItem.animation,
                                                [animationTab]: newType === 'none' ? { type: 'none' } : { ...currentAnim, type: newType }
                                            });
                                        }}
                                        className="w-full bg-[#1A1A1A] border border-white/5 focus:border-primary/50 text-xs text-gray-200 rounded-md p-2 outline-none transition-all cursor-pointer"
                                    >
                                        <option value="none">None</option>
                                        <option value="fade">Fade</option>
                                        <option value="slide">Slide</option>
                                        <option value="scale">Scale</option>
                                        <option value="pop">Pop</option>
                                    </select>
                                </div>

                                {selectedItem.animation?.[animationTab]?.type && selectedItem.animation?.[animationTab]?.type !== 'none' && (
                                    <div className="space-y-3 pt-3 border-t border-white/5 animate-in fade-in slide-in-from-top-1 duration-200">
                                        {(selectedItem.animation?.[animationTab]?.type === 'slide') && (
                                            <div className="space-y-1.5">
                                                <label className="text-[10px] uppercase text-gray-500 font-semibold tracking-wider px-0.5">Direction</label>
                                                <div className="grid grid-cols-4 gap-2">
                                                    {['up', 'down', 'left', 'right'].map((dir) => (
                                                        <button
                                                            key={dir}
                                                            onClick={() => onUpdateAnimation({ ...selectedItem.animation, [animationTab]: { ...selectedItem.animation?.[animationTab], direction: dir } })}
                                                            className={`py-1.5 text-[10px] rounded-md border transition-all uppercase ${selectedItem.animation?.[animationTab]?.direction === dir ? 'bg-primary/20 border-primary text-primary font-medium' : 'bg-[#1A1A1A] border-white/5 text-gray-500 hover:border-white/10 hover:text-gray-300'}`}
                                                        >
                                                            {dir}
                                                        </button>
                                                    ))}
                                                </div>
                                            </div>
                                        )}

                                        <div className="space-y-2">
                                            <div className="flex justify-between items-center text-xs">
                                                <span className="text-gray-400 font-medium">Duration</span>
                                                <span className="text-gray-500 font-mono text-[10px] bg-white/5 px-1.5 py-0.5 rounded">{selectedItem.animation?.[animationTab]?.duration || 0.5}s</span>
                                            </div>
                                            <input
                                                type="range"
                                                min="0.1"
                                                max="2"
                                                step="0.1"
                                                value={selectedItem.animation?.[animationTab]?.duration || 0.5}
                                                onChange={(e) => onUpdateAnimation({ ...selectedItem.animation, [animationTab]: { ...selectedItem.animation?.[animationTab], duration: parseFloat(e.target.value) } })}
                                                className="w-full h-1.5 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-primary hover:accent-primary/90 transition-all"
                                            />
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>
                    </AccordionItem>
                )}

            </div>
        </div>
=======
  const toggleSection = (section: string) => {
    setOpenSections((prev) =>
      prev.includes(section)
        ? prev.filter((s) => s !== section)
        : [...prev, section],
>>>>>>> 5dddf02967b6e38ff806688cf72b0d98e600470c
    );
  };

  useEffect(() => {
    const handleFocus = () => {
      const input = document.getElementById("properties-text-editor");
      if (input) {
        input.focus();
        (input as HTMLTextAreaElement).select();
        if (!openSections.includes("content")) {
          setOpenSections((prev) => [...prev, "content"]);
        }
      }
    };
    window.addEventListener("studio:focus-text", handleFocus);
    return () => window.removeEventListener("studio:focus-text", handleFocus);
  }, [openSections]);

  if (!selectedItem) {
    return (
      <div className="h-full w-full bg-[#03131F] flex flex-col gap-4 text-gray-300 select-none border-l border-[#333]/30 pt-2">
        <div className="h-18 flex items-center justify-between border-b border-[#333]/50 p-2">
          <div className="flex flex-col justify-center">
            <h2 className="text-sm font-semibold text-white tracking-wide">
              Canvas Properties
            </h2>
            <span className="text-[10px]  uppercase tracking-wider font-medium ">
              Global Settings
            </span>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto custom-scrollbar pb-8">
          {/* Background */}
          <AccordionItem
            title="Background"
            isOpen={openSections.includes("background") || true}
            onToggle={() => toggleSection("background")}
          >
            <div className="space-y-4 pt-2">
              {/* Color Picker Box */}
              <div className="flex gap-2 items-center">
                <div className="relative flex-1 bg-[#4b5a65] border border-white/10 rounded-md p-1.5 flex items-center gap-3 overflow-hidden group">
                  <input
                    type="color"
                    value={canvasSettings?.bgColor || "#000000"}
                    onChange={(e) =>
                      onUpdateCanvasSettings?.({
                        ...canvasSettings,
                        bgColor: e.target.value,
                      })
                    }
                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                  />
                  <div
                    className="w-6 h-6 rounded border border-white/20"
                    style={{
                      backgroundColor: canvasSettings?.bgColor || "#000000",
                    }}
                  />
                  <span className="text-xs font-mono text-gray-300 pointer-events-none group-hover:text-white transition-colors">
                    {canvasSettings?.bgColor?.toUpperCase() || "#000000"}
                  </span>
                </div>
                <button className="p-2 bg-[#4b5a65] hover:bg-white/10 border border-white/10 rounded-md  hover:text-white transition-colors">
                  <Palette size={16} />
                </button>
                <button
                  onClick={() =>
                    onUpdateCanvasSettings?.({
                      ...canvasSettings,
                      bgColor: "transparent",
                    })
                  }
                  className="p-2 border border-white/10 rounded-md hover:bg-white/10 transition-colors"
                  title="Transparent"
                >
                  <div
                    className="w-4 h-4"
                    style={{
                      backgroundImage:
                        "conic-gradient(#808080 25%, transparent 25%, transparent 50%, #808080 50%, #808080 75%, transparent 75%)",
                      backgroundSize: "8px 8px",
                    }}
                  />
                </button>
              </div>

              {/* Color Swatches */}
              <div className="flex gap-2 justify-between">
                {[
                  "#000000",
                  "#FFFFFF",
                  "#EF4444",
                  "#F59E0B",
                  "#10B981",
                  "#3B82F6",
                  "#8B5CF6",
                ].map((color) => (
                  <button
                    key={color}
                    onClick={() =>
                      onUpdateCanvasSettings?.({
                        ...canvasSettings,
                        bgColor: color,
                      })
                    }
                    className={`w-6 h-6 rounded-sm border ${canvasSettings?.bgColor === color ? "border-primary shadow-[0_0_0_1px_rgba(var(--primary),0.5)]" : "border-white/20"}`}
                    style={{ backgroundColor: color }}
                  />
                ))}
              </div>

              {/* Canvas Blur */}
              <div className="pt-2">
                <label className="flex items-center gap-1 text-[11px]  font-medium mb-2">
                  Canvas Blur
                  <div
                    className="w-3 h-3 rounded-full border border-gray-500 flex items-center justify-center text-[8px] cursor-help"
                    title="Fills background with a blurred version of your video"
                  >
                    ?
                  </div>
                </label>
                <div className="flex gap-2">
                  <button
                    onClick={() =>
                      onUpdateCanvasSettings?.({
                        ...canvasSettings,
                        blur: true,
                      })
                    }
                    className={`px-4 py-1.5 rounded-md text-xs font-medium transition-colors ${canvasSettings?.blur ? "bg-[#4b5a65] text-white" : "hover:bg-[#5c6b77] "}`}
                  >
                    On
                  </button>
                  <button
                    onClick={() =>
                      onUpdateCanvasSettings?.({
                        ...canvasSettings,
                        blur: false,
                      })
                    }
                    className={`px-4 py-1.5 rounded-md text-xs font-medium transition-colors ${!canvasSettings?.blur ? "bg-[#4b5a65] text-white" : "hover:bg-[#5c6b77] "}`}
                  >
                    Off
                  </button>
                </div>
              </div>
            </div>
          </AccordionItem>

          {/* Safe Zones */}
          <AccordionItem
            title="Safe Zones"
            isOpen={openSections.includes("safeZones") || true}
            onToggle={() => toggleSection("safeZones")}
          >
            <div className="flex flex-wrap gap-2 pt-1">
              {[
                { id: "none", icon: <FaBan size={16} title="None" /> },
                {
                  id: "all",
                  icon: <FaGlobe size={16} title="All Platforms" />,
                },
                { id: "tiktok", icon: <FaTiktok size={16} title="TikTok" /> },
                {
                  id: "youtube",
                  icon: <FaYoutube size={16} title="YouTube Shorts" />,
                },
                {
                  id: "instagram",
                  icon: <FaInstagram size={16} title="Instagram Reels" />,
                },
                {
                  id: "linkedin",
                  icon: <FaLinkedinIn size={16} title="LinkedIn" />,
                },
                { id: "x", icon: <FaXTwitter size={16} title="X (Twitter)" /> },
              ].map((opt) => (
                <button
                  key={opt.id}
                  onClick={() =>
                    onUpdateCanvasSettings?.({
                      ...canvasSettings,
                      safeZone: opt.id,
                    })
                  }
                  className={`flex items-center justify-center h-8 w-10 rounded-md transition-colors ${canvasSettings?.safeZone === opt.id ? "bg-[#4b5a65] text-white shadow-sm" : "hover:bg-white/5  hover:text-gray-200"}`}
                >
                  {opt.icon}
                </button>
              ))}
            </div>
          </AccordionItem>

          {/* Expand Padding */}
          <AccordionItem
            title="Expand Padding"
            isOpen={openSections.includes("padding") || true}
            onToggle={() => toggleSection("padding")}
          >
            <div className="flex gap-3 justify-between pt-1 transition-opacity">
              {["top", "bottom", "left", "right", "center"].map((p) => (
                <button
                  key={p}
                  title={`Padding: ${p}`}
                  onClick={() =>
                    onUpdateCanvasSettings?.({
                      ...canvasSettings,
                      padding: canvasSettings?.padding === p ? "none" : p,
                    })
                  }
                  className={`w-8 h-8 rounded flex items-center justify-center transition-colors ${canvasSettings?.padding === p ? "bg-[#4b5a65] shadow-sm" : "hover:bg-white/5"}`}
                >
                  <div className="w-5 h-5 border border-gray-400 relative flex flex-col justify-between overflow-hidden">
                    {p === "top" && <div className="w-full h-2 bg-gray-300" />}
                    {p === "bottom" && (
                      <div className="w-full h-2 bg-gray-300 absolute bottom-0" />
                    )}
                    {p === "left" && (
                      <div className="w-2 h-full bg-gray-300 absolute left-0" />
                    )}
                    {p === "right" && (
                      <div className="w-2 h-full bg-gray-300 absolute right-0" />
                    )}
                    {p === "center" && (
                      <div className="w-2.5 h-2.5 bg-gray-300 m-auto absolute inset-0 rounded-[1px]" />
                    )}
                  </div>
                </button>
              ))}
            </div>
          </AccordionItem>
        </div>
      </div>
    );
  }

  return (
    <div className="pb-20 w-full bg-[#03131F] flex flex-col text-gray-300 select-none border-l border-[#333]/30">
      {/* Header */}
      <div className="h-14 flex items-center justify-between px-4 border-b border-[#333]/50 bg-[#03131F]">
        <div className="flex flex-col justify-center">
          <h2 className="text-sm font-semibold text-white tracking-wide">
            Properties
          </h2>
          <span className="text-[10px]  uppercase tracking-wider font-medium">
            {selectedItem.type} •{" "}
            {selectedItem.name || selectedItem.id.substring(0, 8)}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => onDelete(selectedItem.id)}
            className="p-1.5 hover:bg-red-500/10  hover:text-red-400 rounded-md transition-colors"
            title="Delete Item"
          >
            <Trash2 size={16} />
          </button>
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto custom-scrollbar pb-8">
        {/* ══════════════ 1. TEXT CONTROLS ══════════════ */}
        {selectedItem.type === "text" &&
          onUpdateText &&
          (() => {
            const ts = selectedItem.textStyle || {};
            const upd = (patch: any) =>
              onUpdateText(selectedItem.content!, { ...ts, ...patch });
            return (
              <>
                {/* CONTENT */}
                <AccordionItem
                  title="Content"
                  isOpen={openSections.includes("content")}
                  onToggle={() => toggleSection("content")}
                  icon={Type}
                >
                  <textarea
                    id="properties-text-editor"
                    value={selectedItem.content || ""}
                    onChange={(e) => onUpdateText(e.target.value, ts)}
                    className="w-full bg-[#4b5a65] border border-white/10 rounded-lg p-3 text-sm text-gray-100 focus:outline-none focus:border-primary/50 resize-none placeholder-gray-600 transition-all"
                    rows={3}
                    placeholder="Edit text content..."
                    dir={ts.direction || "rtl"}
                  />
                </AccordionItem>

                {/* TYPOGRAPHY */}
                <AccordionItem
                  title="Typography"
                  isOpen={openSections.includes("typography")}
                  onToggle={() => toggleSection("typography")}
                  icon={Heading1}
                >
                  <div className="space-y-4 pt-1">
                    {/* Font Family */}
                    <div className="space-y-1.5">
                      <label className="text-[10px] uppercase  font-semibold tracking-wider">
                        Font
                      </label>
                      <select
                        value={ts.fontFamily || "Cairo"}
                        onChange={(e) => upd({ fontFamily: e.target.value })}
                        className="w-full bg-[#4b5a65] border border-white/5 focus:border-primary/50 text-sm text-gray-200 rounded-md p-2 outline-none transition-all cursor-pointer"
                        style={{ fontFamily: ts.fontFamily || "Cairo" }}
                      >
                        <optgroup label="── Arabic ──">
                          {[
                            ["Cairo", "Cairo"],
                            ["Tajawal", "Tajawal"],
                            ["Amiri", "Amiri"],
                            ["Noto Kufi Arabic", "Noto Kufi Arabic"],
                            ["Reem Kufi", "Reem Kufi"],
                          ].map(([label, val]) => (
                            <option
                              key={val}
                              value={val}
                              style={{ fontFamily: val }}
                            >
                              {label}
                            </option>
                          ))}
                        </optgroup>
                        <optgroup label="── English ──">
                          {[
                            ["Inter", "Inter"],
                            ["Poppins", "Poppins"],
                            ["Roboto", "Roboto"],
                            ["Oswald", "Oswald"],
                            ["Bebas Neue", "Bebas Neue"],
                          ].map(([label, val]) => (
                            <option
                              key={val}
                              value={val}
                              style={{ fontFamily: val }}
                            >
                              {label}
                            </option>
                          ))}
                        </optgroup>
                      </select>
                    </div>

                    {/* Font Size */}
                    <div className="space-y-2">
                      <div className="flex justify-between items-center text-xs">
                        <span className=" font-medium">Size</span>
                        <span className=" font-mono text-[10px] bg-white/5 px-1.5 py-0.5 rounded">
                          {ts.fontSize || 24}px
                        </span>
                      </div>
                      <input
                        type="range"
                        min="12"
                        max="200"
                        value={ts.fontSize || 24}
                        onChange={(e) =>
                          upd({ fontSize: parseInt(e.target.value) })
                        }
                        className="w-full h-1.5 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-primary"
                      />
                    </div>

                    {/* Weight + Align */}
                    <div className="grid grid-cols-2 gap-2">
                      <div className="flex bg-[#4b5a65] rounded-md p-1 border border-white/5">
                        {["normal", "bold"].map((w) => (
                          <button
                            key={w}
                            onClick={() => upd({ fontWeight: w })}
                            className={`flex-1 py-1.5 text-[10px] uppercase rounded transition-all ${ts.fontWeight === w ? "bg-primary text-white font-bold shadow-sm" : " hover:text-white"}`}
                          >
                            {w === "normal" ? "Reg" : "Bold"}
                          </button>
                        ))}
                      </div>
                      <div className="flex bg-[#4b5a65] rounded-md p-1 border border-white/5">
                        {[
                          { val: "left", icon: <AlignLeft size={14} /> },
                          { val: "center", icon: <AlignCenter size={14} /> },
                          { val: "right", icon: <AlignRight size={14} /> },
                        ].map((opt) => (
                          <button
                            key={opt.val}
                            onClick={() => upd({ textAlign: opt.val })}
                            className={`flex-1 flex justify-center items-center rounded transition-all ${ts.textAlign === opt.val ? "bg-primary text-white shadow-sm" : " hover:text-white"}`}
                          >
                            {opt.icon}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Italic + Underline */}
                    <div className="flex gap-2">
                      <button
                        onClick={() =>
                          upd({
                            fontStyle:
                              ts.fontStyle === "italic" ? "normal" : "italic",
                          })
                        }
                        className={`flex-1 py-1.5 rounded-md border text-xs transition-all flex justify-center items-center ${ts.fontStyle === "italic" ? "bg-primary/20 border-primary" : "bg-[#4b5a65] border-white/5 hover:border-white/10"}`}
                      >
                        <Italic size={14} />
                      </button>
                      <button
                        onClick={() =>
                          upd({
                            textDecoration:
                              ts.textDecoration === "underline"
                                ? "none"
                                : "underline",
                          })
                        }
                        className={`flex-1 py-1.5 rounded-md border text-xs transition-all flex justify-center items-center ${ts.textDecoration === "underline" ? "bg-primary/20 border-primary " : "bg-[#4b5a65] border-white/5 hover:border-white/10"}`}
                      >
                        <Underline size={14} />
                      </button>
                    </div>

                    {/* Line Height + Letter Spacing */}
                    <div className="space-y-3 pt-2 border-t border-white/5">
                      <div className="space-y-2">
                        <div className="flex justify-between items-center text-xs">
                          <span className=" font-medium">Line Height</span>
                          <span className=" font-mono text-[10px] bg-white/5 px-1.5 py-0.5 rounded">
                            {(ts.lineHeight || 1.4).toFixed(1)}
                          </span>
                        </div>
                        <input
                          type="range"
                          min="0.8"
                          max="3"
                          step="0.1"
                          value={ts.lineHeight || 1.4}
                          onChange={(e) =>
                            upd({ lineHeight: parseFloat(e.target.value) })
                          }
                          className="w-full h-1.5 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-primary"
                        />
                      </div>
                      <div className="space-y-2">
                        <div className="flex justify-between items-center text-xs">
                          <span className=" font-medium">Letter Spacing</span>
                          <span className=" font-mono text-[10px] bg-white/5 px-1.5 py-0.5 rounded">
                            {ts.letterSpacing || 0}px
                          </span>
                        </div>
                        <input
                          type="range"
                          min="-5"
                          max="20"
                          step="0.5"
                          value={ts.letterSpacing || 0}
                          onChange={(e) =>
                            upd({ letterSpacing: parseFloat(e.target.value) })
                          }
                          className="w-full h-1.5 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-primary"
                        />
                      </div>
                    </div>

                    {/* Text Transform + Direction */}
                    <div className="grid grid-cols-2 gap-2 pt-2 border-t border-white/5">
                      <div className="space-y-1.5">
                        <label className="text-[10px] uppercase  font-semibold tracking-wider">
                          Transform
                        </label>
                        <div className="flex bg-[#4b5a65] rounded-md p-1 border border-white/5">
                          {[
                            { val: "none", label: "—" },
                            { val: "uppercase", label: "AA" },
                            { val: "lowercase", label: "aa" },
                            { val: "capitalize", label: "Aa" },
                          ].map((opt) => (
                            <button
                              key={opt.val}
                              onClick={() => upd({ textTransform: opt.val })}
                              className={`flex-1 text-[9px] py-1.5 rounded transition-all font-mono ${ts.textTransform === opt.val || (!ts.textTransform && opt.val === "none") ? "bg-primary text-white" : " hover:text-white"}`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-[10px] uppercase  font-semibold tracking-wider">
                          Direction
                        </label>
                        <div className="flex bg-[#4b5a65] rounded-md p-1 border border-white/5">
                          {[
                            { val: "ltr", label: "LTR" },
                            { val: "rtl", label: "RTL" },
                          ].map((opt) => (
                            <button
                              key={opt.val}
                              onClick={() => upd({ direction: opt.val })}
                              className={`flex-1 text-[10px] py-1.5 rounded transition-all font-medium ${ts.direction === opt.val || (!ts.direction && opt.val === "rtl") ? "bg-primary text-white" : " hover:text-white"}`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* Opacity */}
                    <div className="space-y-2 pt-2 border-t border-white/5">
                      <div className="flex justify-between items-center text-xs">
                        <span className=" font-medium">Opacity</span>
                        <span className=" font-mono text-[10px] bg-white/5 px-1.5 py-0.5 rounded">
                          {Math.round((ts.opacity ?? 1) * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max="1"
                        step="0.01"
                        value={ts.opacity ?? 1}
                        onChange={(e) =>
                          upd({ opacity: parseFloat(e.target.value) })
                        }
                        className="w-full h-1.5 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-primary"
                      />
                    </div>

                    {/* Color */}
                    <div className="space-y-2 pt-2 border-t border-white/5">
                      <span className="text-[10px] uppercase  font-semibold tracking-wider">
                        Color
                      </span>
                      <div className="flex flex-wrap gap-2">
                        {TEXT_COLORS.map((color) => (
                          <button
                            key={color}
                            onClick={() => upd({ color })}
                            className={`w-6 h-6 rounded-md border border-white/10 transition-all ${ts.color === color ? "ring-2 ring-primary ring-offset-2 ring-offset-[#03131F] scale-110" : "hover:scale-105"}`}
                            style={{ backgroundColor: color }}
                          />
                        ))}
                        <div className="relative w-6 h-6 rounded-md overflow-hidden border border-white/10 cursor-pointer hover:scale-105 transition-all">
                          <div className="absolute inset-0 bg-gradient-to-br from-red-500 to-blue-500 pointer-events-none" />
                          <input
                            type="color"
                            value={ts.color || "#ffffff"}
                            onChange={(e) => upd({ color: e.target.value })}
                            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                          />
                        </div>
                      </div>
                    </div>

                    {/* Apply to All Text */}
                    {onApplyStyleToAllText && (
                      <div className="pt-4 border-t border-white/5 mt-4">
                        <button
                          onClick={onApplyStyleToAllText}
                          className="w-full py-2 bg-[#4b5a65] hover:bg-[#5c6b77] border border-white/10 hover:border-primary/50 text-xs font-medium text-gray-300 hover:text-white rounded-lg transition-all flex items-center justify-center gap-2 group"
                        >
                          <Sparkles className="w-3.5 h-3.5  group-hover:scale-110 transition-transform" />
                          Apply to All Text Tracks
                        </button>
                        <p className="text-[9px]  text-center mt-1.5">
                          Copies current Typography & Effects to all text items
                          on timeline
                        </p>
                      </div>
                    )}
                  </div>
                </AccordionItem>

                {/* TEXT EFFECTS */}
                <AccordionItem
                  title="Text Effects"
                  isOpen={openSections.includes("textfx")}
                  onToggle={() => toggleSection("textfx")}
                  icon={Palette}
                >
                  <div className="space-y-5 pt-1">
                    {/* Background */}
                    <div className="space-y-2">
                      <span className="text-[10px] uppercase  font-semibold tracking-wider">
                        Background
                      </span>
                      <div className="flex items-center gap-3">
                        <div className="relative w-8 h-8 rounded-md overflow-hidden border border-white/10 cursor-pointer flex-shrink-0">
                          <input
                            type="color"
                            value={ts.backgroundColor || "#000000"}
                            onChange={(e) =>
                              upd({ backgroundColor: e.target.value })
                            }
                            className="absolute inset-0 w-[150%] h-[150%] -top-1/4 -left-1/4 opacity-0 cursor-pointer"
                          />
                          <div
                            className="absolute inset-0 rounded"
                            style={{
                              backgroundColor: ts.backgroundColor || "#000000",
                            }}
                          />
                        </div>
                        <input
                          type="range"
                          min="0"
                          max="1"
                          step="0.01"
                          value={ts.backgroundOpacity ?? 0}
                          onChange={(e) =>
                            upd({
                              backgroundOpacity: parseFloat(e.target.value),
                            })
                          }
                          className="flex-1 h-1.5 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-primary"
                        />
                        <span className="text-[10px]  font-mono w-8 text-right">
                          {Math.round((ts.backgroundOpacity ?? 0) * 100)}%
                        </span>
                      </div>
                    </div>

                    {/* Shadow */}
                    <div className="space-y-2 border-t border-white/5 pt-3">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] uppercase  font-semibold tracking-wider">
                          Shadow
                        </span>
                        <button
                          onClick={() =>
                            upd({
                              textShadow: {
                                ...(ts.textShadow || {
                                  color: "#000000",
                                  blur: 4,
                                  x: 2,
                                  y: 2,
                                }),
                                enabled: !ts.textShadow?.enabled,
                              },
                            })
                          }
                          className={`h-5 w-9 rounded-full transition-colors relative ${ts.textShadow?.enabled ? "bg-primary" : "bg-[#333]"}`}
                        >
                          <div
                            className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform shadow-sm ${ts.textShadow?.enabled ? "translate-x-4" : "translate-x-0.5"}`}
                          />
                        </button>
                      </div>
                      {ts.textShadow?.enabled && (
                        <div className="space-y-3 pl-1 animate-in fade-in slide-in-from-top-1 duration-200">
                          <div className="flex items-center gap-2">
                            <div className="relative w-7 h-7 rounded overflow-hidden border border-white/10 flex-shrink-0 cursor-pointer">
                              <input
                                type="color"
                                value={ts.textShadow?.color || "#000000"}
                                onChange={(e) =>
                                  upd({
                                    textShadow: {
                                      ...ts.textShadow!,
                                      color: e.target.value,
                                    },
                                  })
                                }
                                className="absolute inset-0 w-[150%] h-[150%] -top-1/4 -left-1/4 opacity-0 cursor-pointer"
                              />
                              <div
                                className="absolute inset-0"
                                style={{
                                  backgroundColor:
                                    ts.textShadow?.color || "#000000",
                                }}
                              />
                            </div>
                            <span className="text-[10px] ">Color</span>
                          </div>
                          {[
                            { key: "blur", label: "Blur", min: 0, max: 20 },
                            { key: "x", label: "X", min: -20, max: 20 },
                            { key: "y", label: "Y", min: -20, max: 20 },
                          ].map(({ key, label, min, max }) => (
                            <div key={key} className="space-y-1">
                              <div className="flex justify-between text-[10px] ">
                                <span>{label}</span>
                                <span>
                                  {(ts.textShadow as any)?.[key] ?? 0}px
                                </span>
                              </div>
                              <input
                                type="range"
                                min={min}
                                max={max}
                                step="0.5"
                                value={(ts.textShadow as any)?.[key] ?? 0}
                                onChange={(e) =>
                                  upd({
                                    textShadow: {
                                      ...ts.textShadow!,
                                      [key]: parseFloat(e.target.value),
                                    },
                                  })
                                }
                                className="w-full h-1.5 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-primary"
                              />
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Stroke */}
                    <div className="space-y-2 border-t border-white/5 pt-3">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] uppercase  font-semibold tracking-wider">
                          Stroke
                        </span>
                        <button
                          onClick={() =>
                            upd({
                              textStroke: {
                                ...(ts.textStroke || {
                                  color: "#000000",
                                  width: 1,
                                }),
                                enabled: !ts.textStroke?.enabled,
                              },
                            })
                          }
                          className={`h-5 w-9 rounded-full transition-colors relative ${ts.textStroke?.enabled ? "bg-primary" : "bg-[#333]"}`}
                        >
                          <div
                            className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform shadow-sm ${ts.textStroke?.enabled ? "translate-x-4" : "translate-x-0.5"}`}
                          />
                        </button>
                      </div>
                      {ts.textStroke?.enabled && (
                        <div className="space-y-3 pl-1 animate-in fade-in slide-in-from-top-1 duration-200">
                          <div className="flex items-center gap-2">
                            <div className="relative w-7 h-7 rounded overflow-hidden border border-white/10 flex-shrink-0 cursor-pointer">
                              <input
                                type="color"
                                value={ts.textStroke?.color || "#000000"}
                                onChange={(e) =>
                                  upd({
                                    textStroke: {
                                      ...ts.textStroke!,
                                      color: e.target.value,
                                    },
                                  })
                                }
                                className="absolute inset-0 w-[150%] h-[150%] -top-1/4 -left-1/4 opacity-0 cursor-pointer"
                              />
                              <div
                                className="absolute inset-0"
                                style={{
                                  backgroundColor:
                                    ts.textStroke?.color || "#000000",
                                }}
                              />
                            </div>
                            <span className="text-[10px] ">Color</span>
                          </div>
                          <div className="space-y-1">
                            <div className="flex justify-between text-[10px] ">
                              <span>Width</span>
                              <span>{ts.textStroke?.width ?? 1}px</span>
                            </div>
                            <input
                              type="range"
                              min="0.5"
                              max="10"
                              step="0.5"
                              value={ts.textStroke?.width ?? 1}
                              onChange={(e) =>
                                upd({
                                  textStroke: {
                                    ...ts.textStroke!,
                                    width: parseFloat(e.target.value),
                                  },
                                })
                              }
                              className="w-full h-1.5 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-primary"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </AccordionItem>
              </>
            );
          })()}

        {/* 2. MEDIA CONTROLS (Video, Image, Scene) */}
        {(selectedItem.type === "video" ||
          selectedItem.type === "image" ||
          selectedItem.type === "scene") && (
          <>
            {/* Transform */}
            {onUpdateTransform && (
              <AccordionItem
                title="Transform"
                isOpen={openSections.includes("transform")}
                onToggle={() => toggleSection("transform")}
                icon={Maximize2}
              >
                <div className="space-y-4 pt-1">
                  <div className="space-y-2">
                    <div className="flex justify-between items-center text-xs">
                      <span className=" font-medium">Scale</span>
                      <span className=" font-mono text-[10px] bg-white/5 px-1.5 py-0.5 rounded">
                        {Math.round((selectedItem.transform?.scale || 1) * 100)}
                        %
                      </span>
                    </div>
                    <input
                      type="range"
                      min="0.1"
                      max="5"
                      step="0.1"
                      value={selectedItem.transform?.scale || 1}
                      onChange={(e) =>
                        onUpdateTransform({
                          ...(selectedItem.transform || {
                            x: 0,
                            y: 0,
                            rotation: 0,
                          }),
                          scale: parseFloat(e.target.value),
                        })
                      }
                      className="w-full h-1.5 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-primary hover:accent-primary/90 transition-all"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label className="text-[10px] uppercase  font-semibold tracking-wider px-0.5">
                        X Pos
                      </label>
                      <input
                        type="number"
                        value={Math.round(selectedItem.transform?.x || 0)}
                        onChange={(e) =>
                          onUpdateTransform({
                            ...(selectedItem.transform || {
                              scale: 1,
                              y: 0,
                              rotation: 0,
                            }),
                            x: parseFloat(e.target.value),
                          })
                        }
                        className="w-full bg-[#4b5a65] border border-white/5 focus:border-primary/50 text-xs text-white rounded-md py-1.5 px-2 outline-none transition-all font-mono"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-[10px] uppercase  font-semibold tracking-wider px-0.5">
                        Y Pos
                      </label>
                      <input
                        type="number"
                        value={Math.round(selectedItem.transform?.y || 0)}
                        onChange={(e) =>
                          onUpdateTransform({
                            ...(selectedItem.transform || {
                              scale: 1,
                              x: 0,
                              rotation: 0,
                            }),
                            y: parseFloat(e.target.value),
                          })
                        }
                        className="w-full bg-[#4b5a65] border border-white/5 focus:border-primary/50 text-xs text-white rounded-md py-1.5 px-2 outline-none transition-all font-mono"
                      />
                    </div>
                  </div>

                  <button
                    onClick={() =>
                      onUpdateTransform({
                        ...(selectedItem.transform || {
                          x: 50,
                          y: 50,
                          rotation: 0,
                        }),
                        scale: 1,
                        x: 50,
                        y: 50,
                        rotation: 0,
                      })
                    }
                    className="w-full py-1.5 text-[10px] font-medium  bg-white/5 hover:bg-white/10 border border-transparent hover:border-white/10 rounded-md transition-all flex items-center justify-center gap-1.5 mt-2"
                  >
                    <RotateCcw size={10} /> Reset Position
                  </button>
                </div>
              </AccordionItem>
            )}

            {/* Crop */}
            {onUpdateCrop &&
              (selectedItem.type === "video" ||
                selectedItem.type === "image") && (
                <AccordionItem
                  title="Crop"
                  isOpen={openSections.includes("crop")}
                  onToggle={() => toggleSection("crop")}
                  icon={CropIcon}
                >
                  <div className="space-y-4 pt-1">
                    <div className="grid grid-cols-2 gap-3">
                      {(["top", "bottom", "left", "right"] as const).map(
                        (side) => {
                          const getValue = () => {
                            if (side === "top")
                              return selectedItem.crop?.y || 0;
                            if (side === "bottom")
                              return (
                                100 -
                                (selectedItem.crop?.y || 0) -
                                (selectedItem.crop?.height || 100)
                              );
                            if (side === "left")
                              return selectedItem.crop?.x || 0;
                            if (side === "right")
                              return (
                                100 -
                                (selectedItem.crop?.x || 0) -
                                (selectedItem.crop?.width || 100)
                              );
                            return 0;
                          };
                          const updateCrop = (val: number) => {
                            const value = Math.min(80, Math.max(0, val));
                            const current = selectedItem.crop || {
                              x: 0,
                              y: 0,
                              width: 100,
                              height: 100,
                            };
                            let next = { ...current };
                            if (side === "top") {
                              next.y = value;
                              next.height =
                                100 -
                                value -
                                (100 - current.y - current.height);
                            } else if (side === "bottom") {
                              next.height = 100 - current.y - value;
                            } else if (side === "left") {
                              next.x = value;
                              next.width =
                                100 - value - (100 - current.x - current.width);
                            } else if (side === "right") {
                              next.width = 100 - current.x - value;
                            }
                            onUpdateCrop(next);
                          };
                          return (
                            <div key={side} className="space-y-1.5">
                              <label className="text-[10px] uppercase  font-semibold tracking-wider px-0.5">
                                {side}
                              </label>
                              <input
                                type="number"
                                min="0"
                                max="80"
                                value={Math.round(getValue())}
                                onChange={(e) =>
                                  updateCrop(parseInt(e.target.value) || 0)
                                }
                                className="w-full bg-[#4b5a65] border border-white/5 focus:border-primary/50 text-xs text-white rounded-md py-1.5 px-2 outline-none transition-all font-mono"
                              />
                            </div>
                          );
                        },
                      )}
                    </div>
                    <button
                      onClick={() =>
                        onUpdateCrop({ x: 0, y: 0, width: 100, height: 100 })
                      }
                      className="w-full py-1.5 text-[10px] font-medium  bg-white/5 hover:bg-white/10 border border-transparent hover:border-white/10 rounded-md transition-all flex items-center justify-center gap-1.5"
                    >
                      <RotateCcw size={10} /> Reset Crop
                    </button>
                  </div>
                </AccordionItem>
              )}

            {/* Style */}
            {onUpdateAdjustments && (
              <AccordionItem
                title="Style"
                isOpen={openSections.includes("style")}
                onToggle={() => toggleSection("style")}
                icon={Palette} // Changed to Palette for "Style"
              >
                <div className="space-y-5 pt-1">
                  <div className="space-y-2">
                    <div className="flex justify-between items-center text-xs">
                      <span className=" font-medium">Opacity</span>
                      <span className=" font-mono text-[10px] bg-white/5 px-1.5 py-0.5 rounded">
                        {Math.round(
                          (selectedItem.adjustments?.opacity ??
                            selectedItem.opacity ??
                            1) * 100,
                        )}
                        %
                      </span>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="1"
                      step="0.01"
                      value={
                        selectedItem.adjustments?.opacity ??
                        selectedItem.opacity ??
                        1
                      }
                      onChange={(e) =>
                        onUpdateAdjustments({
                          ...selectedItem.adjustments,
                          opacity: parseFloat(e.target.value),
                        })
                      }
                      className="w-full h-1.5 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-primary hover:accent-primary/90 transition-all"
                    />
                  </div>

                  <div className="h-px bg-white/5" />

                  <div className="space-y-2">
                    <span className="text-[10px] uppercase  font-semibold tracking-wider">
                      Filters
                    </span>
                    <div className="grid grid-cols-3 gap-2">
                      {(["cinematic", "vintage", "bw"] as const).map(
                        (filter) => (
                          <button
                            key={filter}
                            onClick={() =>
                              onUpdateAdjustments({
                                ...selectedItem.adjustments,
                                ...VIDEO_FILTERS[filter],
                              })
                            }
                            className="px-2 py-2 bg-[#4b5a65] hover:bg-[#252525] border border-white/5 hover:border-primary/30 rounded-md text-[10px] uppercase  hover:text-white transition-all text-center"
                          >
                            {filter}
                          </button>
                        ),
                      )}
                    </div>
                  </div>

                  <div className="space-y-4">
                    {["Brightness", "Contrast", "Saturation", "Blur"].map(
                      (key) => {
                        const lowerKey =
                          key.toLowerCase() as keyof typeof selectedItem.adjustments;
                        const val =
                          selectedItem.adjustments?.[lowerKey] ??
                          (lowerKey === "blur" ? 0 : 1);
                        const min =
                          lowerKey === "blur"
                            ? 0
                            : lowerKey === "saturation"
                              ? 0
                              : 0.5;
                        const max =
                          lowerKey === "blur"
                            ? 10
                            : lowerKey === "saturation"
                              ? 2
                              : 1.5;
                        const step = lowerKey === "blur" ? 0.5 : 0.05;

                        return (
                          <div key={key} className="space-y-2">
                            <div className="flex justify-between items-center text-xs">
                              <span className="">{key}</span>
                              <span className="text-[10px]  font-mono">
                                {lowerKey === "blur"
                                  ? `${val}px`
                                  : `${Math.round(val * 100)}%`}
                              </span>
                            </div>
                            <input
                              type="range"
                              min={min}
                              max={max}
                              step={step}
                              value={val}
                              onChange={(e) =>
                                onUpdateAdjustments({
                                  ...selectedItem.adjustments,
                                  [lowerKey]: parseFloat(e.target.value),
                                })
                              }
                              className="w-full h-1.5 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-primary"
                            />
                          </div>
                        );
                      },
                    )}
                    <button
                      onClick={() =>
                        onUpdateAdjustments({
                          brightness: 1,
                          contrast: 1,
                          saturation: 1,
                          blur: 0,
                          opacity: 1,
                        })
                      }
                      className="w-full py-1.5 text-[10px] font-medium  bg-white/5 hover:bg-white/10 border border-transparent hover:border-white/10 rounded-md transition-all flex items-center justify-center gap-1.5"
                    >
                      <RotateCcw size={10} /> Reset Color
                    </button>
                  </div>
                </div>
              </AccordionItem>
            )}

            {/* AI Video Tools */}
            {(selectedItem.type === "video" ||
              (selectedItem as any).transcript) && (
              <AccordionItem
                title="AI Assistant"
                isOpen={openSections.includes("ai_tools")}
                onToggle={() => toggleSection("ai_tools")}
                icon={Sparkles}
              >
                <div className="space-y-4 pt-1">
                  {(selectedItem as any).transcriptStatus === "processing" ? (
                    <div className="flex items-center gap-2 text-xs text-yellow-500 bg-yellow-500/10 p-2 rounded border border-yellow-500/20">
                      <div className="w-3 h-3 rounded-full border-2 border-yellow-500 border-t-transparent animate-spin" />
                      Extracting Transcript...
                    </div>
                  ) : (selectedItem as any).transcript ? (
                    <div className="space-y-3">
                      <div className="text-xs text-green-400 bg-green-400/10 p-2 rounded border border-green-400/20">
                        Transcript extracted successfully!
                      </div>

                      {/* AI Analysis View */}
                      {(selectedItem as any).aiAnalysis ? (
                        <div className="space-y-3 pt-2">
                          <div className="p-3 bg-primary/10 border border-primary/30 rounded-lg text-xs leading-relaxed text-gray-300">
                            <strong className="text-white block mb-1">
                              AI Review:
                            </strong>
                            {(selectedItem as any).aiAnalysis.feedback}
                          </div>

                          {(selectedItem as any).aiAnalysis.stumblesToCut
                            ?.length > 0 && (
                            <div className="p-3 bg-red-500/10 border border-red-500/30 rounded-lg">
                              <div className="flex items-center justify-between mb-2">
                                <h4 className="text-white text-xs font-bold">
                                  Stumbles Found
                                </h4>
                                <span className="text-[10px] bg-red-500 text-white px-1.5 rounded-full">
                                  {
                                    (selectedItem as any).aiAnalysis
                                      .stumblesToCut.length
                                  }
                                </span>
                              </div>
                              <ul className="text-[10px] text-red-200 space-y-1 max-h-32 overflow-y-auto mb-3 custom-scrollbar pr-1">
                                {(
                                  selectedItem as any
                                ).aiAnalysis.stumblesToCut.map(
                                  (st: any, i: number) => (
                                    <li
                                      key={i}
                                      className="flex justify-between items-start gap-2 border-b border-red-500/20 pb-1"
                                    >
                                      <span className="line-clamp-2">
                                        "{st.text}"
                                      </span>
                                      <span className="font-mono text-red-400 whitespace-nowrap">
                                        {st.start.toFixed(1)}s
                                      </span>
                                    </li>
                                  ),
                                )}
                              </ul>
                              <button
                                onClick={() => onApplyAutoCut?.()}
                                className="w-full py-1.5 flex items-center justify-center gap-2 bg-red-500 hover:bg-red-400 text-white text-xs font-bold rounded shadow shadow-red-500/20 transition-all active:scale-95"
                              >
                                Auto-Cut All Stumbles
                              </button>
                            </div>
                          )}
                        </div>
                      ) : (
                        <button
                          onClick={() => onAnalyzeVideo?.()}
                          className="w-full py-2.5 flex items-center justify-center gap-2 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white text-xs font-bold rounded-lg shadow-lg shadow-blue-500/20 transition-all active:scale-95"
                        >
                          <Sparkles size={14} /> Analyze & Detect Breaks
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="text-xs  bg-white/5 p-2 rounded text-center">
                      No transcript available. Upload a new video to extract
                      text automatically.
                    </div>
                  )}
                </div>
              </AccordionItem>
            )}

            {/* Timing */}
            <AccordionItem
              title="Timing"
              isOpen={openSections.includes("timing")}
              onToggle={() => toggleSection("timing")}
              icon={Clock}
            >
              <div className="space-y-5 pt-1">
                {(selectedItem.type === "video" ||
                  selectedItem.type === "scene") && (
                  <div className="space-y-2">
                    <div className="flex justify-between items-center text-xs">
                      <span className=" font-medium">Speed</span>
                      <span className=" font-mono text-[10px] bg-white/5 px-1.5 py-0.5 rounded">
                        {selectedItem.playbackRate ?? currentGlobalSpeed ?? 1}x
                      </span>
                    </div>
                    <div className="flex bg-[#4b5a65] rounded-md p-1 border border-white/5">
                      {[0.5, 1, 1.5, 2].map((rate) => (
                        <button
                          key={rate}
                          onClick={() => onUpdateSpeed(rate)}
                          className={`flex-1 text-[10px] py-1.5 rounded-md transition-all font-medium ${
                            selectedItem.playbackRate === rate ||
                            (!selectedItem.playbackRate && rate === 1)
                              ? "bg-primary text-white shadow-sm"
                              : " hover:text-white hover:bg-white/5"
                          }`}
                        >
                          {rate}x
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {onUpdateVolume &&
                  typeof selectedItem.volume !== "undefined" && (
                    <div className="space-y-2">
                      <div className="flex justify-between items-center text-xs">
                        <span className=" font-medium">Volume</span>
                        <span className=" font-mono text-[10px] bg-white/5 px-1.5 py-0.5 rounded">
                          {Math.round((selectedItem.volume ?? 1) * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max="1"
                        step="0.05"
                        value={selectedItem.volume ?? 1}
                        onChange={(e) =>
                          onUpdateVolume(parseFloat(e.target.value))
                        }
                        className="w-full h-1.5 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-primary"
                      />
                    </div>
                  )}
              </div>
            </AccordionItem>
          </>
        )}

        {/* 3. AUDIO ONLY (Voice/Music) */}
        {(selectedItem.type === "voice" || selectedItem.type === "music") && (
          <AccordionItem
            title="Audio Settings"
            isOpen={openSections.includes("audio")}
            onToggle={() => toggleSection("audio")}
            icon={selectedItem.type === "voice" ? Mic2 : Music2}
          >
            <div className="space-y-5 pt-1">
              <div className="flex items-center justify-between">
                <span className="text-xs  flex items-center gap-2">
                  {selectedItem.isMuted ? (
                    <VolumeX size={14} />
                  ) : (
                    <Volume2 size={14} />
                  )}
                  Mute Track
                </span>
                <button
                  onClick={() => onUpdateMute?.(!selectedItem.isMuted)}
                  className={`h-5 w-9 rounded-full transition-colors relative ${selectedItem.isMuted ? "bg-red-500/80" : "bg-[#4b5a65]"}`}
                >
                  <div
                    className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform shadow-sm ${selectedItem.isMuted ? "translate-x-4" : "translate-x-0.5"}`}
                  />
                </button>
              </div>

              <div className="space-y-2">
                <div className="flex justify-between items-center text-xs">
                  <span className=" font-medium">Volume</span>
                  <span className=" font-mono text-[10px] bg-white/5 px-1.5 py-0.5 rounded">
                    {Math.round((selectedItem.volume ?? 1) * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.05"
                  value={selectedItem.volume ?? 1}
                  onChange={(e) => onUpdateVolume(parseFloat(e.target.value))}
                  className="w-full h-1.5 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-primary"
                />
              </div>

              {selectedItem.type === "voice" && (
                <div className="space-y-2">
                  <div className="flex justify-between items-center text-xs">
                    <span className=" font-medium">Speed</span>
                    <span className=" font-mono text-[10px] bg-white/5 px-1.5 py-0.5 rounded">
                      {(selectedItem.playbackRate ?? 1).toFixed(1)}x
                    </span>
                  </div>
                  <input
                    type="range"
                    min="0.5"
                    max="2"
                    step="0.1"
                    value={selectedItem.playbackRate ?? 1}
                    onChange={(e) => onUpdateSpeed(parseFloat(e.target.value))}
                    className="w-full h-1.5 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-primary"
                  />
                </div>
              )}

              {/* Fade In/Out */}
              <div className="space-y-3 pt-2 border-t border-white/5">
                <span className="text-[10px] uppercase  font-semibold tracking-wider">
                  Fades
                </span>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-[10px] ">In (sec)</label>
                    <input
                      type="number"
                      min="0"
                      max={Math.max(0, (selectedItem.duration ?? 30) - 0.05)}
                      step="0.1"
                      value={selectedItem.fadeIn ?? 0}
                      onChange={(e) =>
                        onUpdateFade?.(
                          num(e.target.value) || 0,
                          selectedItem.fadeOut ?? 0,
                        )
                      }
                      className="w-full bg-[#4b5a65] border border-white/5 text-xs text-white rounded-md py-1.5 px-2 outline-none"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-[10px] ">Out (sec)</label>
                    <input
                      type="number"
                      min="0"
                      max={Math.max(0, (selectedItem.duration ?? 30) - 0.05)}
                      step="0.1"
                      value={selectedItem.fadeOut ?? 0}
                      onChange={(e) =>
                        onUpdateFade?.(
                          selectedItem.fadeIn ?? 0,
                          num(e.target.value) || 0,
                        )
                      }
                      className="w-full bg-[#4b5a65] border border-white/5 text-xs text-white rounded-md py-1.5 px-2 outline-none"
                    />
                  </div>
                </div>
              </div>
            </div>
          </AccordionItem>
        )}

        {/* 4. ANIMATION (Generic) */}
        {onUpdateAnimation && (
          <AccordionItem
            title="Animations"
            isOpen={openSections.includes("animation")}
            onToggle={() => toggleSection("animation")}
            icon={Sparkles}
          >
            <div className="space-y-4 pt-1">
              <div className="flex bg-[#4b5a65] rounded-md p-1 border border-white/5">
                {(["in", "out"] as const).map((tab) => (
                  <button
                    key={tab}
                    onClick={() => setAnimationTab(tab)}
                    className={`flex-1 py-1.5 text-xs rounded-md transition-all capitalize font-medium ${animationTab === tab ? "bg-primary text-white shadow-sm" : " hover:text-white"}`}
                  >
                    {tab}
                  </button>
                ))}
              </div>

              <div className="space-y-3">
                <div className="space-y-1.5">
                  <label className="text-[10px] uppercase  font-semibold tracking-wider px-0.5">
                    Type
                  </label>
                  <select
                    value={
                      selectedItem.animation?.[animationTab]?.type || "none"
                    }
                    onChange={(e) => {
                      const newType = e.target.value as any;
                      const currentAnim = selectedItem.animation?.[
                        animationTab
                      ] || { duration: 0.5 };
                      onUpdateAnimation({
                        ...selectedItem.animation,
                        [animationTab]:
                          newType === "none"
                            ? { type: "none" }
                            : { ...currentAnim, type: newType },
                      });
                    }}
                    className="w-full bg-[#4b5a65] border border-white/5 focus:border-primary/50 text-xs text-gray-200 rounded-md p-2 outline-none transition-all cursor-pointer"
                  >
                    <option value="none">None</option>
                    <option value="fade">Fade</option>
                    <option value="slide">Slide</option>
                    <option value="scale">Scale</option>
                    <option value="pop">Pop</option>
                  </select>
                </div>

                {selectedItem.animation?.[animationTab]?.type &&
                  selectedItem.animation?.[animationTab]?.type !== "none" && (
                    <div className="space-y-3 pt-3 border-t border-white/5 animate-in fade-in slide-in-from-top-1 duration-200">
                      {selectedItem.animation?.[animationTab]?.type ===
                        "slide" && (
                        <div className="space-y-1.5">
                          <label className="text-[10px] uppercase  font-semibold tracking-wider px-0.5">
                            Direction
                          </label>
                          <div className="grid grid-cols-4 gap-2">
                            {["up", "down", "left", "right"].map((dir) => (
                              <button
                                key={dir}
                                onClick={() =>
                                  onUpdateAnimation({
                                    ...selectedItem.animation,
                                    [animationTab]: {
                                      ...selectedItem.animation?.[animationTab],
                                      direction: dir,
                                    },
                                  })
                                }
                                className={`py-1.5 text-[10px] rounded-md border transition-all uppercase ${selectedItem.animation?.[animationTab]?.direction === dir ? "bg-primary/20 border-primary  font-medium" : "bg-[#4b5a65] border-white/5  hover:border-white/10 hover:text-gray-300"}`}
                              >
                                {dir}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      <div className="space-y-2">
                        <div className="flex justify-between items-center text-xs">
                          <span className=" font-medium">Duration</span>
                          <span className=" font-mono text-[10px] bg-white/5 px-1.5 py-0.5 rounded">
                            {selectedItem.animation?.[animationTab]?.duration ||
                              0.5}
                            s
                          </span>
                        </div>
                        <input
                          type="range"
                          min="0.1"
                          max="2"
                          step="0.1"
                          value={
                            selectedItem.animation?.[animationTab]?.duration ||
                            0.5
                          }
                          onChange={(e) =>
                            onUpdateAnimation({
                              ...selectedItem.animation,
                              [animationTab]: {
                                ...selectedItem.animation?.[animationTab],
                                duration: parseFloat(e.target.value),
                              },
                            })
                          }
                          className="w-full h-1.5 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-primary hover:accent-primary/90 transition-all"
                        />
                      </div>
                    </div>
                  )}
              </div>
            </div>
          </AccordionItem>
        )}
      </div>
    </div>
  );
};

export default PropertiesPanel;
