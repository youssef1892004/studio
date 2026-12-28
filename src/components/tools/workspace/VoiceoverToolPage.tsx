'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Download,
  Globe,
  Mic,
  Pause,
  Play,
  Search,
  Sparkles,
  Volume2,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { getProjectsByUserId } from '@/lib/graphql';
import type { AiToolGenerationRecord } from '@/server/tools/tool-generations-db';
import { AIToolLayout } from './AIToolLayout';
import {
  AIToolContextPanel,
  AIToolEmptyState,
  AIToolHero,
  AIToolHistoryPanel,
  AIToolInputCard,
  AIToolPrimaryButton,
  AIToolResultPanel,
  AIToolSectionLabel,
  type AIToolPreset,
} from './AIToolPrimitives';

interface UnifiedVoice {
  voiceId: string;
  name: string;
  language: string;
  accent: string;
  gender: string;
  category: string;
  description: string;
  previewUrl: string;
  publicOwnerId?: string;
}

function toDisplayAudioUrl(raw: string): string {
  if (!raw) return '';
  if (raw.startsWith('data:') || raw.startsWith('blob:') || raw.startsWith('/')) return raw;
  if (raw.includes('wasabisys.com') || raw.includes('amazonaws.com')) {
    return `/api/asset-proxy?url=${encodeURIComponent(raw)}`;
  }
  return raw;
}

export const VoiceoverToolPage: React.FC<{
  locale: 'ar' | 'en';
  currentProjectId?: string | null;
  devLedgerBanner?: React.ReactNode;
}> = ({ locale, currentProjectId, devLedgerBanner }) => {
  const isAr = locale === 'ar';
  const auth = useAuth();
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);

  const [text, setText] = useState('');
  const [voices, setVoices] = useState<UnifiedVoice[]>([]);
  const [loadingVoices, setLoadingVoices] = useState(true);
  const [selectedVoiceId, setSelectedVoiceId] = useState('');
  const [previewingId, setPreviewingId] = useState<string | null>(null);

  // Voice Discovery Filters (populated dynamically from real ElevenLabs metadata)
  const [voiceSearch, setVoiceSearch] = useState('');
  const [langFilter, setLangFilter] = useState<string>('all');
  const [accentFilter, setAccentFilter] = useState<string>('all');
  const [genderFilter, setGenderFilter] = useState<string>('all');

  // Supported ElevenLabs Generation Controls
  const [language, setLanguage] = useState<'ar' | 'en'>(locale);
  const [stability, setStability] = useState(0.5);
  const [similarityBoost, setSimilarityBoost] = useState(0.75);
  const [styleExaggeration, setStyleExaggeration] = useState(0.15);
  const [speed, setSpeed] = useState(1.0);

  // Project destination & DB history
  const [projects, setProjects] = useState<Array<{ id: string; name: string }>>([]);
  const [projectId, setProjectId] = useState(currentProjectId || '');
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resultAudioUrl, setResultAudioUrl] = useState<string | null>(null);
  const [resultMeta, setResultMeta] = useState<{ voiceName?: string; durationSec?: number; credits?: number } | null>(null);
  const [history, setHistory] = useState<AiToolGenerationRecord[]>([]);

  const loadHistory = async () => {
    try {
      const r = await fetch('/api/tools/generations?toolId=tts-voiceover&limit=12');
      const d = await r.json().catch(() => ({}));
      if (r.ok && Array.isArray(d?.generations)) setHistory(d.generations);
    } catch {}
  };

  useEffect(() => {
    void loadHistory();
  }, []);

  useEffect(() => {
    if (!auth?.user?.id || !auth?.token) return;
    getProjectsByUserId(auth.user.id, auth.token)
      .then((rows) => {
        const list = (rows || []).map((p) => ({ id: p.id, name: p.name }));
        setProjects(list);
        if (!projectId && list.length > 0) setProjectId(list[0].id);
      })
      .catch(() => {});
  }, [auth?.user?.id, auth?.token, projectId]);

  // Fetch real ElevenLabs + Egyptian catalog + curated voices
  useEffect(() => {
    let active = true;
    setLoadingVoices(true);
    fetch('/api/voice/library')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data) return;
        const map = new Map<string, UnifiedVoice>();

        for (const v of Array.isArray(data.egyptianVoices) ? data.egyptianVoices : []) {
          const id = String(v.voiceId || v.id || '');
          if (!id) continue;
          map.set(id, {
            voiceId: id,
            name: String((isAr ? v.displayNameAr : v.displayNameEn) || v.name || id),
            language: 'Arabic',
            accent: String(v.dialect || v.accent || 'Egyptian Arabic'),
            gender: String(v.gender || ''),
            category: 'Egyptian Curated',
            description: String(v.descriptionAr || v.description || ''),
            previewUrl: String(v.previewUrl || v.auditionUrl || ''),
            publicOwnerId: v.publicOwnerId,
          });
        }

        for (const v of Array.isArray(data.curatedArabicVoices) ? data.curatedArabicVoices : []) {
          const id = String(v.voiceId || '');
          if (!id || map.has(id)) continue;
          map.set(id, {
            voiceId: id,
            name: String(v.name || id),
            language: 'Arabic',
            accent: String(v.accent || v.dialect || 'Modern Standard Arabic'),
            gender: String(v.gender || ''),
            category: 'Curated Arabic',
            description: String(v.description || ''),
            previewUrl: String(v.previewUrl || ''),
            publicOwnerId: v.publicOwnerId,
          });
        }

        for (const v of Array.isArray(data.voices) ? data.voices : []) {
          const id = String(v.voiceId || v.voice_id || '');
          if (!id || map.has(id)) continue;
          const labels = (v.labels || {}) as Record<string, string>;
          const rawAccent = String(labels.accent || v.accent || '').trim();
          const rawLang = String(labels.language || v.language || (rawAccent.toLowerCase().includes('arab') ? 'Arabic' : 'English')).trim();
          map.set(id, {
            voiceId: id,
            name: String(v.name || id),
            language: rawLang || 'Multilingual',
            accent: rawAccent || 'Standard',
            gender: String(labels.gender || v.gender || ''),
            category: String(v.category || 'ElevenLabs'),
            description: String(labels.description || labels.use_case || v.description || ''),
            previewUrl: String(v.previewUrl || v.preview_url || ''),
            publicOwnerId: v.publicOwnerId,
          });
        }

        const list = Array.from(map.values());
        setVoices(list);
        if (list.length > 0 && !selectedVoiceId) setSelectedVoiceId(list[0].voiceId);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingVoices(false);
      });
    return () => {
      active = false;
    };
  }, [isAr, selectedVoiceId]);

  const availableLanguages = useMemo(
    () => Array.from(new Set(voices.map((v) => v.language).filter(Boolean))).sort(),
    [voices]
  );
  const availableAccents = useMemo(
    () =>
      Array.from(
        new Set(
          voices
            .filter((v) => langFilter === 'all' || v.language === langFilter)
            .map((v) => v.accent)
            .filter(Boolean)
        )
      ).sort(),
    [voices, langFilter]
  );
  const availableGenders = useMemo(
    () => Array.from(new Set(voices.map((v) => v.gender).filter(Boolean))).sort(),
    [voices]
  );

  const filteredVoices = useMemo(() => {
    const q = voiceSearch.trim().toLowerCase();
    return voices.filter((v) => {
      if (langFilter !== 'all' && v.language !== langFilter) return false;
      if (accentFilter !== 'all' && v.accent !== accentFilter) return false;
      if (genderFilter !== 'all' && v.gender !== genderFilter) return false;
      if (
        q &&
        !v.name.toLowerCase().includes(q) &&
        !v.accent.toLowerCase().includes(q) &&
        !v.description.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [voices, langFilter, accentFilter, genderFilter, voiceSearch]);

  const selectedVoice = useMemo(
    () => voices.find((v) => v.voiceId === selectedVoiceId) || null,
    [voices, selectedVoiceId]
  );

  const togglePreview = (voice: UnifiedVoice, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!voice.previewUrl) return;
    if (previewingId === voice.voiceId) {
      previewAudioRef.current?.pause();
      setPreviewingId(null);
      return;
    }
    if (!previewAudioRef.current) {
      previewAudioRef.current = new Audio();
      previewAudioRef.current.onended = () => setPreviewingId(null);
    }
    previewAudioRef.current.src = toDisplayAudioUrl(voice.previewUrl);
    previewAudioRef.current.play().catch(() => setPreviewingId(null));
    setPreviewingId(voice.voiceId);
  };

  const handleGenerate = async () => {
    const cleanText = text.trim();
    if (!cleanText) {
      setError(isAr ? 'اكتب النص المطلوب تحويله إلى صوت.' : 'Enter narration text first.');
      return;
    }
    if (!selectedVoiceId) {
      setError(isAr ? 'اختر صوتاً أولاً.' : 'Select a voice first.');
      return;
    }
    setGenerating(true);
    setError(null);
    try {
      let playableUrl = '';
      let rawAssetUrl = '';
      let durationSec: number | undefined;
      let creditsUsed = 0;

      if (projectId) {
        // Real Studio /api/voice/generate (full credit reservation, settlement, durable S3 storage!)
        const res = await fetch('/api/voice/generate', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(auth?.token ? { Authorization: `Bearer ${auth.token}` } : {}),
          },
          body: JSON.stringify({
            text: cleanText,
            voiceId: selectedVoiceId,
            voiceName: selectedVoice?.name,
            publicOwnerId: selectedVoice?.publicOwnerId,
            projectId,
            narrationControls: {
              stability,
              similarityBoost,
              style: styleExaggeration,
              speed,
              languageCode: language,
            },
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data?.message || data?.error || `HTTP ${res.status}`);
        }
        rawAssetUrl = String(data.url || data.audioUrl || data.asset?.url || '');
        playableUrl = toDisplayAudioUrl(rawAssetUrl);
        durationSec = Number(data.duration || data.durationSec || 0) || undefined;
        creditsUsed = Number(data.creditsUsed || 0);
      } else {
        // Standalone ElevenLabs TTS (uses `text`, NOT `scriptText`!)
        const res = await fetch('/api/demo/prompt-first/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: cleanText,
            voiceId: selectedVoiceId,
            voiceName: selectedVoice?.name,
            publicOwnerId: selectedVoice?.publicOwnerId,
            language,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || (!data?.audioDataUrl && !data?.audioUrl)) {
          throw new Error(data?.error || `HTTP ${res.status}`);
        }
        rawAssetUrl = String(data.audioUrl || data.audioDataUrl);
        playableUrl = toDisplayAudioUrl(rawAssetUrl);
        durationSec = Number(data.durationSec || 0) || undefined;
      }

      setResultAudioUrl(playableUrl);
      setResultMeta({ voiceName: selectedVoice?.name, durationSec, credits: creditsUsed });

      // Persist generation record in PostgreSQL ai_tool_generations
      await fetch('/api/tools/generations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          toolId: 'tts-voiceover',
          projectId: projectId || null,
          title: cleanText.slice(0, 80),
          inputJson: {
            text: cleanText,
            voiceId: selectedVoiceId,
            voiceName: selectedVoice?.name,
            language,
            accent: selectedVoice?.accent,
            stability,
            similarityBoost,
            style: styleExaggeration,
            speed,
          },
          outputJson: { durationSec, voiceName: selectedVoice?.name },
          assetUrls: rawAssetUrl && !rawAssetUrl.startsWith('data:') ? [rawAssetUrl] : [],
          creditsUsed,
          provider: 'elevenlabs',
          model: 'eleven_multilingual_v2',
        }),
      }).catch(() => {});
      await loadHistory();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setGenerating(false);
    }
  };

  const presets: AIToolPreset[] = [
    {
      id: 'ad-ar',
      label: isAr ? 'إعلان قصير بالعربية' : 'Arabic Commercial Read',
      onSelect: () => {
        setLanguage('ar');
        setText('مرحباً بكم في معجم ستوديو. حوّل أفكارك إلى فيديوهات احترافية خلال دقائق.');
      },
    },
    {
      id: 'en-intro',
      label: isAr ? 'مقدمة إنجليزية احترافية' : 'English Product Intro',
      onSelect: () => {
        setLanguage('en');
        setText('Welcome to Muejam Studio. Turn your ideas into studio-grade videos in minutes.');
      },
    },
  ];

  return (
    <AIToolLayout
      locale={locale}
      activeToolId="tts-voiceover"
      devLedgerBanner={devLedgerBanner}
      contextPanel={
        <AIToolContextPanel
          locale={locale}
          aboutText={
            isAr
              ? 'استوديو التعليق الصوتي المدعوم بـ ElevenLabs: تصفح الأصوات حسب اللغة واللهجة والنوع، استمع للمعاينة، واضبط الثبات والسرعة مع حفظ تلقائي.'
              : 'ElevenLabs-powered voiceover studio: filter voices by language, accent, and gender, audition previews, tune stability/similarity/speed, and save outputs to your account.'
          }
          presets={presets}
          tips={
            isAr
              ? [
                  'اختر مشروعاً لحفظ الملف الصوتي مباشرةً في أصول المشروع.',
                  'استخدم الفاصلة والنقطة لضبط الوقفات الطبيعية.',
                  'استمع لعينة الصوت قبل توليد النصوص الطويلة.',
                ]
              : [
                  'Select a project to save generated MP3s directly to project assets.',
                  'Use punctuation for natural pacing and pauses.',
                  'Preview voices before generating longer narrations.',
                ]
          }
        />
      }
    >
      <div data-testid="tool-page-tts-voiceover" className="space-y-5">
        <AIToolHero
          locale={locale}
          toolTitle={isAr ? 'التعليق الصوتي (ElevenLabs)' : 'AI Voiceover (ElevenLabs)'}
          toolDescription={
            isAr
              ? 'اكتشف الأصوات العربية والإنجليزية بلهجاتها، عاينها، وولّد تعليقاً صوتياً احترافياً.'
              : 'Browse Arabic & English voices by accent, preview samples, and generate studio narration.'
          }
          icon={<Mic className="w-6 h-6" />}
        />

        <AIToolInputCard>
          {/* 1. Text Input */}
          <div className="space-y-2">
            <AIToolSectionLabel icon={<Volume2 className="w-4 h-4" />}>
              {isAr ? '1. النص' : '1. Narration Script'}
            </AIToolSectionLabel>
            <div className="rounded-xl border border-sky-400/20 bg-[#061326] focus-within:border-cyan-400/70 transition">
              <textarea
                rows={4}
                maxLength={3000}
                value={text}
                data-testid="voiceover-text-input"
                onChange={(e) => {
                  setText(e.target.value);
                  if (error) setError(null);
                }}
                placeholder={isAr ? 'اكتب النص المطلوب قراءته...' : 'Type what you want the voice to say...'}
                className="w-full resize-none bg-transparent px-4 py-3 text-sm text-white placeholder:text-slate-500 focus:outline-none leading-relaxed"
              />
              <div className="flex justify-end px-3 pb-2 text-[11px] font-mono text-slate-400 tabular-nums">
                {text.length} / 3,000
              </div>
            </div>
          </div>

          {/* 2. Voice Discovery Filters & Cards */}
          <div className="space-y-3">
            <AIToolSectionLabel icon={<Globe className="w-4 h-4" />}>
              {isAr ? `2. اختيار الصوت (${filteredVoices.length})` : `2. Select Voice (${filteredVoices.length})`}
            </AIToolSectionLabel>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              <div className="relative">
                <Search className={`w-3.5 h-3.5 text-slate-400 absolute top-1/2 -translate-y-1/2 ${isAr ? 'right-3' : 'left-3'}`} />
                <input
                  type="text"
                  value={voiceSearch}
                  onChange={(e) => setVoiceSearch(e.target.value)}
                  placeholder={isAr ? 'بحث بالاسم أو اللهجة...' : 'Search name or accent...'}
                  className={`w-full rounded-xl border border-sky-400/20 bg-[#061326] ${isAr ? 'pr-8 pl-3' : 'pl-8 pr-3'} py-2 text-xs text-white focus:border-cyan-400/60 focus:outline-none`}
                />
              </div>

              <select
                value={langFilter}
                onChange={(e) => {
                  setLangFilter(e.target.value);
                  setAccentFilter('all');
                }}
                className="rounded-xl border border-sky-400/20 bg-[#061326] px-3 py-2 text-xs text-white focus:border-cyan-400/60 focus:outline-none"
              >
                <option value="all">{isAr ? 'كل اللغات' : 'All languages'}</option>
                {availableLanguages.map((l) => (
                  <option key={l} value={l}>{l}</option>
                ))}
              </select>

              <select
                value={accentFilter}
                onChange={(e) => setAccentFilter(e.target.value)}
                className="rounded-xl border border-sky-400/20 bg-[#061326] px-3 py-2 text-xs text-white focus:border-cyan-400/60 focus:outline-none"
              >
                <option value="all">{isAr ? 'كل اللهجات' : 'All accents'}</option>
                {availableAccents.map((a) => (
                  <option key={a} value={a}>{a}</option>
                ))}
              </select>

              <select
                value={genderFilter}
                onChange={(e) => setGenderFilter(e.target.value)}
                className="rounded-xl border border-sky-400/20 bg-[#061326] px-3 py-2 text-xs text-white focus:border-cyan-400/60 focus:outline-none"
              >
                <option value="all">{isAr ? 'الكل (النوع)' : 'All genders'}</option>
                {availableGenders.map((g) => (
                  <option key={g} value={g}>{g}</option>
                ))}
              </select>
            </div>

            {loadingVoices ? (
              <p className="text-xs text-slate-400 py-4">{isAr ? 'جارٍ تحميل أصوات ElevenLabs...' : 'Loading ElevenLabs voices...'}</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-64 overflow-y-auto pr-1">
                {filteredVoices.slice(0, 24).map((v) => {
                  const active = selectedVoiceId === v.voiceId;
                  return (
                    <div
                      key={v.voiceId}
                      onClick={() => setSelectedVoiceId(v.voiceId)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => e.key === 'Enter' && setSelectedVoiceId(v.voiceId)}
                      className={`cursor-pointer rounded-xl border p-3 transition flex flex-col justify-between gap-2 ${
                        active
                          ? 'border-cyan-400 bg-[#0E2B4E]/90 shadow-[0_0_16px_rgba(14,165,233,0.2)]'
                          : 'border-sky-400/15 bg-[#061326] hover:border-sky-400/40'
                      }`}
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-white truncate">{v.name}</span>
                          {active && <Check className="w-3.5 h-3.5 text-cyan-300 shrink-0" />}
                        </div>
                        <div className="flex flex-wrap gap-1 text-[10px]">
                          <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-cyan-200">{v.language}</span>
                          {v.accent && (
                            <span className="rounded bg-slate-800 px-1.5 py-0.5 text-slate-300 truncate max-w-[120px]">
                              {v.accent}
                            </span>
                          )}
                          {v.gender && (
                            <span className="rounded bg-slate-800 px-1.5 py-0.5 text-slate-300">{v.gender}</span>
                          )}
                        </div>
                        {v.description && (
                          <p className="text-[10px] text-slate-400 line-clamp-1">{v.description}</p>
                        )}
                      </div>

                      {v.previewUrl && (
                        <button
                          type="button"
                          onClick={(e) => togglePreview(v, e)}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-cyan-300 hover:text-cyan-200 self-start"
                        >
                          {previewingId === v.voiceId ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                          <span>{previewingId === v.voiceId ? (isAr ? 'إيقاف' : 'Stop') : isAr ? 'معاينة' : 'Preview'}</span>
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* 3. Voice Controls & Project */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 pt-2 border-t border-sky-400/10">
            <label className="block space-y-1">
              <div className="flex justify-between text-[11px]"><span className="text-slate-300">{isAr ? 'الثبات' : 'Stability'}</span><span className="font-mono text-cyan-300">{stability.toFixed(2)}</span></div>
              <input type="range" min={0} max={1} step={0.05} value={stability} onChange={(e) => setStability(Number(e.target.value))} className="w-full accent-[#0EA5E9]" />
            </label>
            <label className="block space-y-1">
              <div className="flex justify-between text-[11px]"><span className="text-slate-300">{isAr ? 'التشابه' : 'Similarity'}</span><span className="font-mono text-cyan-300">{similarityBoost.toFixed(2)}</span></div>
              <input type="range" min={0} max={1} step={0.05} value={similarityBoost} onChange={(e) => setSimilarityBoost(Number(e.target.value))} className="w-full accent-[#0EA5E9]" />
            </label>
            <label className="block space-y-1">
              <div className="flex justify-between text-[11px]"><span className="text-slate-300">{isAr ? 'الأسلوب' : 'Style'}</span><span className="font-mono text-cyan-300">{styleExaggeration.toFixed(2)}</span></div>
              <input type="range" min={0} max={1} step={0.05} value={styleExaggeration} onChange={(e) => setStyleExaggeration(Number(e.target.value))} className="w-full accent-[#0EA5E9]" />
            </label>
            <label className="block space-y-1">
              <div className="flex justify-between text-[11px]"><span className="text-slate-300">{isAr ? 'السرعة' : 'Speed'}</span><span className="font-mono text-cyan-300">{speed.toFixed(2)}x</span></div>
              <input type="range" min={0.75} max={1.25} step={0.05} value={speed} onChange={(e) => setSpeed(Number(e.target.value))} className="w-full accent-[#0EA5E9]" />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-bold text-slate-200">{isAr ? 'لغة التوليد' : 'Output Language'}</span>
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value as 'ar' | 'en')}
                className="w-full rounded-xl border border-sky-400/20 bg-[#061326] px-3 py-2.5 text-xs text-white focus:border-cyan-400/70 focus:outline-none"
              >
                <option value="ar">{isAr ? 'العربية' : 'Arabic'}</option>
                <option value="en">{isAr ? 'الإنجليزية' : 'English'}</option>
              </select>
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-bold text-slate-200">{isAr ? 'حفظ في مشروع (اختياري)' : 'Save to Project (optional)'}</span>
              <select
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                className="w-full rounded-xl border border-sky-400/20 bg-[#061326] px-3 py-2.5 text-xs text-white focus:border-cyan-400/70 focus:outline-none"
              >
                <option value="">{isAr ? 'بدون مشروع (توليد مستقل)' : 'No project (standalone)'}</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </label>
          </div>

          {error && (
            <div role="alert" className="flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <AIToolPrimaryButton
            type="button"
            data-testid="voiceover-generate-btn"
            loading={generating}
            disabled={!text.trim() || !selectedVoiceId}
            onClick={() => void handleGenerate()}
          >
            {!generating && <Sparkles className="w-4 h-4 shrink-0" />}
            <span>
              {generating
                ? isAr ? 'جارٍ توليد التعليق الصوتي...' : 'Generating voiceover...'
                : isAr ? 'توليد التعليق الصوتي' : 'Generate Voiceover'}
            </span>
          </AIToolPrimaryButton>
        </AIToolInputCard>

        {resultAudioUrl ? (
          <AIToolResultPanel
            testId="voiceover-result"
            title={
              <>
                <Volume2 className="w-4 h-4 text-cyan-400" />
                <span>{resultMeta?.voiceName || (isAr ? 'التعليق الصوتي الجاهز' : 'Generated Voiceover')}</span>
              </>
            }
            actions={
              <a
                href={resultAudioUrl}
                download="muejam-voiceover.mp3"
                className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/20 bg-[#08182E] hover:bg-[#102746] px-3 py-1.5 text-xs text-slate-200"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{isAr ? 'تحميل MP3' : 'Download MP3'}</span>
              </a>
            }
          >
            <audio controls src={resultAudioUrl} className="w-full" />
            {resultMeta?.durationSec && (
              <p className="text-[11px] font-mono text-slate-400">
                {isAr ? `المدة: ${resultMeta.durationSec.toFixed(2)} ثانية` : `Duration: ${resultMeta.durationSec.toFixed(2)}s`}
              </p>
            )}
          </AIToolResultPanel>
        ) : null}

        <AIToolHistoryPanel title={isAr ? 'التوليدات الصوتية السابقة' : 'Previous Voiceovers'}>
          {history.length === 0 ? (
            <AIToolEmptyState
              icon={<Mic className="w-6 h-6" />}
              title={isAr ? 'لا توجد ملفات صوتية محفوظة بعد.' : 'No saved voiceovers yet.'}
            />
          ) : (
            <div className="space-y-2.5">
              {history.map((item) => {
                const audioSrc = item.assetUrls[0] ? toDisplayAudioUrl(item.assetUrls[0]) : '';
                return (
                  <div key={item.id} className="rounded-xl border border-sky-400/15 bg-[#061326] p-3.5 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-white truncate">{item.title}</span>
                      <span className="text-[10px] text-slate-400 shrink-0">
                        {String(item.outputJson?.voiceName || '')}
                      </span>
                    </div>
                    {audioSrc && <audio controls src={audioSrc} className="w-full h-9" />}
                  </div>
                );
              })}
            </div>
          )}
        </AIToolHistoryPanel>
      </div>
    </AIToolLayout>
  );
};
