'use client';
import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Sparkles, Play, Pause, Plus, RefreshCw, X, Sliders, Check } from 'lucide-react';
import { MotionGraphicsDocument } from '@/lib/motion-graphics/types';
import { BUILTIN_MOTION_TEMPLATES, BuiltinMotionTemplate } from '@/lib/motion-graphics/templates';
import { MotionGraphicsPreviewFrame } from './MotionGraphicsPreviewFrame';
import { TimelineItem } from '@/lib/types';
import { v4 as uuidv4 } from 'uuid';

export interface MotionGraphicsGeneratorModalProps {
  isOpen: boolean;
  onClose: () => void;
  onInsertScene: (item: TimelineItem) => void;
  aspectRatio?: '16:9' | '9:16' | '1:1';
}

export const MotionGraphicsGeneratorModal: React.FC<MotionGraphicsGeneratorModalProps> = ({
  isOpen,
  onClose,
  onInsertScene,
  aspectRatio = '16:9',
}) => {
  const [isMounted, setIsMounted] = useState(false);
  const [selectedTemplate, setSelectedTemplate] = useState<BuiltinMotionTemplate>(BUILTIN_MOTION_TEMPLATES[0]);
  const [currentDoc, setCurrentDoc] = useState<MotionGraphicsDocument>(BUILTIN_MOTION_TEMPLATES[0].defaultDoc);
  const [prompt, setPrompt] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [duration, setDuration] = useState(5.0);
  const [activeCategory, setActiveCategory] = useState<string>('all');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setIsMounted(true);
  }, []);

  // Escape key handler to close modal
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  // Single authoritative requestAnimationFrame playback clock
  useEffect(() => {
    if (!isPlaying) return;
    let animId: number;
    let lastNow = performance.now();

    const tick = (now: number) => {
      const deltaSec = Math.max(0, (now - lastNow) / 1000);
      lastNow = now;

      setCurrentTime((prev) => {
        const next = prev + deltaSec;
        if (next >= duration) {
          setIsPlaying(false);
          return duration;
        }
        return next;
      });

      animId = requestAnimationFrame(tick);
    };

    animId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(animId);
  }, [isPlaying, duration]);

  const handleTogglePlay = () => {
    if (!isPlaying && currentTime >= duration - 0.01) {
      setCurrentTime(0);
      setIsPlaying(true);
    } else {
      setIsPlaying((prev) => !prev);
    }
  };

  // When selected template changes, update doc
  const handleSelectTemplate = (template: BuiltinMotionTemplate) => {
    setSelectedTemplate(template);
    setCurrentDoc(JSON.parse(JSON.stringify(template.defaultDoc)));
    setDuration(template.duration);
    setCurrentTime(0);
    setIsPlaying(true);
    setErrorMsg(null);
  };

  // Generate via AI API
  const handleGenerate = async () => {
    if (!prompt.trim()) return;
    setIsGenerating(true);
    setErrorMsg(null);

    try {
      const res = await fetch('/api/ai/motion-graphics', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt,
          duration,
          aspectRatio,
          templateId: selectedTemplate.id,
        }),
      });

      const data = await res.json();
      if (data.success && data.document) {
        setCurrentDoc(data.document);
        setDuration(data.document.duration || duration);
        setCurrentTime(0);
        setIsPlaying(true);
      } else {
        setErrorMsg(data.error || 'Failed to generate animation');
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Network error during generation');
    } finally {
      setIsGenerating(false);
    }
  };

  // Insert into Timeline
  const handleInsert = () => {
    const newItem: TimelineItem = {
      id: uuidv4(),
      type: 'scene',
      start: 0,
      duration: currentDoc.duration || duration,
      content: currentDoc.name || 'Motion Graphics Scene',
      motionGraphics: currentDoc,
      visible: true,
      transform: {
        x: currentDoc.width / 2,
        y: currentDoc.height / 2,
        scale: 1,
        rotation: 0,
      },
    };

    onInsertScene(newItem);
    onClose();
  };

  if (!isOpen || !isMounted || typeof document === 'undefined') return null;

  const categories = [
    { id: 'all', label: 'All Presets' },
    { id: 'titles', label: 'Titles & Typography' },
    { id: 'split_screen', label: 'Split Screen' },
    { id: 'product', label: 'Product & UI' },
    { id: 'saas', label: 'SaaS' },
    { id: 'infographics', label: 'Infographics' },
    { id: 'branding', label: 'Branding' },
    { id: 'outros', label: 'Outros' },
  ];

  const filteredTemplates = activeCategory === 'all'
    ? BUILTIN_MOTION_TEMPLATES
    : BUILTIN_MOTION_TEMPLATES.filter((t) => t.category === activeCategory);

  return createPortal(
    <div
      className="fixed inset-0 z-[9999999] flex items-center justify-center bg-black/80 backdrop-blur-md p-4 animate-in fade-in duration-200"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        className="relative flex flex-col w-full max-w-5xl h-[88vh] bg-[#0B132B] border border-white/10 rounded-2xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10 bg-[#070D1D]/70">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-[#00B4D8] to-[#0077B6] flex items-center justify-center text-white shadow-lg shadow-[#00B4D8]/20">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-white flex items-center gap-2">
                AI Motion Graphics Engine
                <span className="text-[11px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full bg-[#00B4D8]/20 text-[#00B4D8] border border-[#00B4D8]/30">
                  HTML · CSS · WebGPU
                </span>
              </h2>
              <p className="text-xs text-white/50">Generate editable kinetic typography, product showcases, UI cards, and logo reveals</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-white/60 hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body Grid */}
        <div className="flex-1 grid grid-cols-12 overflow-hidden">
          {/* Left Column: Prompt & Presets (5 cols) */}
          <div className="col-span-5 flex flex-col border-r border-white/10 bg-[#090F21]/40 overflow-y-auto p-5 space-y-5">
            {/* AI Prompt Input */}
            <div className="space-y-2">
              <label className="text-xs font-semibold text-white/70 flex items-center justify-between">
                <span>Describe Your Animation</span>
                <span className="text-[10px] text-[#00B4D8]">Natural Language</span>
              </label>
              <textarea
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="e.g. A blue headline slides in from the left, a SaaS product card pops in, followed by glowing feature icons..."
                rows={3}
                className="w-full text-xs text-white bg-black/40 border border-white/10 rounded-xl p-3 focus:outline-none focus:border-[#00B4D8] transition-colors resize-none placeholder-white/30"
              />
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-white/60">Duration:</span>
                  <select
                    value={duration}
                    onChange={(e) => setDuration(Number(e.target.value))}
                    className="text-xs bg-black/50 border border-white/10 rounded-lg px-2 py-1 text-white focus:outline-none focus:border-[#00B4D8]"
                  >
                    <option value={3}>3.0s</option>
                    <option value={5}>5.0s</option>
                    <option value={8}>8.0s</option>
                    <option value={10}>10.0s</option>
                  </select>
                </div>
                <button
                  onClick={handleGenerate}
                  disabled={isGenerating || !prompt.trim()}
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-gradient-to-r from-[#00B4D8] to-[#0077B6] hover:from-[#0096C7] hover:to-[#023E8A] text-white transition-all shadow-md shadow-[#00B4D8]/20 flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isGenerating ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Generating...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Generate Scene</span>
                    </>
                  )}
                </button>
              </div>
              {errorMsg && (
                <div className="p-2.5 rounded-lg bg-red-500/10 border border-red-500/20 text-[11px] text-red-400">
                  {errorMsg}
                </div>
              )}
            </div>

            {/* Presets Categorization */}
            <div className="space-y-3 pt-2">
              <label className="text-xs font-semibold text-white/70">Or Start from Built-In Templates</label>
              <div className="flex flex-wrap gap-1.5">
                {categories.map((cat) => (
                  <button
                    key={cat.id}
                    onClick={() => setActiveCategory(cat.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-all ${
                      activeCategory === cat.id
                        ? 'bg-[#00B4D8] text-black font-semibold'
                        : 'bg-white/5 text-white/60 hover:text-white hover:bg-white/10'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>

              {/* Template Cards */}
              <div className="space-y-2 max-h-[38vh] overflow-y-auto pr-1">
                {filteredTemplates.map((template) => {
                  const isSelected = selectedTemplate.id === template.id;
                  return (
                    <div
                      key={template.id}
                      onClick={() => handleSelectTemplate(template)}
                      className={`p-3 rounded-xl border cursor-pointer transition-all ${
                        isSelected
                          ? 'bg-[#00B4D8]/15 border-[#00B4D8] shadow-md shadow-[#00B4D8]/10'
                          : 'bg-white/[0.03] border-white/5 hover:border-white/20 hover:bg-white/[0.06]'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-xs font-semibold text-white">{template.name}</span>
                        <span className="text-[10px] text-[#00B4D8] font-mono">{template.duration}s</span>
                      </div>
                      <p className="text-[11px] text-white/50 line-clamp-2">{template.description}</p>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Right Column: Live Interactive Preview & Scrub (7 cols) */}
          <div className="col-span-7 flex flex-col bg-black/60 p-5 justify-between">
            {/* Viewport Frame */}
            <div className="flex-1 flex flex-col items-center justify-center">
              <div className="w-full max-w-xl aspect-video bg-[#050A14] rounded-xl border border-white/15 overflow-hidden shadow-2xl relative flex items-center justify-center">
                <MotionGraphicsPreviewFrame
                  document={currentDoc}
                  currentTime={currentTime}
                  isPlaying={isPlaying}
                  externalClock={true}
                  className="w-full h-full"
                />
              </div>
            </div>

            {/* Controls Bar */}
            <div className="bg-[#090F21]/80 border border-white/10 rounded-xl p-3.5 space-y-3 mt-4">
              <div className="flex items-center justify-between text-xs text-white/70">
                <div className="flex items-center gap-3">
                  <button
                    onClick={handleTogglePlay}
                    className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center text-white transition-colors"
                  >
                    {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                  </button>
                  <span className="font-mono text-xs text-white">
                    {currentTime.toFixed(2)}s / {duration.toFixed(2)}s
                  </span>
                </div>
                <div className="text-[11px] text-white/40">
                  {currentDoc.elements.length} animated elements
                </div>
              </div>

              {/* Scrub Slider */}
              <input
                type="range"
                min={0}
                max={duration}
                step={0.033}
                value={currentTime}
                onChange={(e) => {
                  setIsPlaying(false);
                  setCurrentTime(Number(e.target.value));
                }}
                className="w-full accent-[#00B4D8] h-1.5 bg-white/10 rounded-lg cursor-pointer"
              />
            </div>

            {/* Footer Actions */}
            <div className="flex items-center justify-between pt-4 border-t border-white/10 mt-3">
              <div className="text-xs text-white/50 flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 text-emerald-400" />
                <span>Deterministic frame seeking & GPU export ready</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl text-xs font-medium text-white/70 hover:text-white hover:bg-white/10 transition-colors"
                >
                  Cancel
                </button>
                <button
                  onClick={handleInsert}
                  className="px-5 py-2 rounded-xl text-xs font-semibold bg-[#00B4D8] hover:bg-[#0096C7] text-black transition-all shadow-lg shadow-[#00B4D8]/20 flex items-center gap-1.5"
                >
                  <Plus className="w-4 h-4" />
                  <span>Insert into Timeline</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
