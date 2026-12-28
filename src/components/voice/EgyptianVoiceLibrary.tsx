'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  CheckCircle2,
  Clock,
  Globe,
  Heart,
  Loader2,
  Mic,
  Pause,
  Play,
  Search,
  ShieldCheck,
  Sliders,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import {
  CATALOG_BUCKET_LABELS,
  NARRATION_PRESETS,
  STANDARD_AUDITION_SETTINGS,
  STANDARD_EGYPTIAN_AUDITION_SCRIPT,
  toVoicePreviewProxyUrl,
  type EgyptianCatalogVoice,
  type VoiceStyleFilterTag,
} from '@/lib/voice/egyptian-voice-catalog';
import type {
  NarrationControlSettings,
  NarrationPresetId,
  ProjectVoiceSettings,
} from '@/lib/types';

export interface EgyptianVoiceLibraryPanelProps {
  projectId?: string;
  uiLocale: 'ar' | 'en';
  authToken?: string | null;
  initialVoiceSettings?: ProjectVoiceSettings | null;
  selectedVoiceId?: string;
  targetSceneId?: string;
  targetSceneTitle?: string;
  compact?: boolean;
  onVoiceSelected?: (
    voice: EgyptianCatalogVoice,
    settings: ProjectVoiceSettings
  ) => void;
  onVoiceSettingsSaved?: (settings: ProjectVoiceSettings) => void;
}

const STYLE_FILTERS: Array<{ id: VoiceStyleFilterTag; ar: string; en: string }> = [
  { id: 'advertisement', ar: 'إعلاني', en: 'Advertisement' },
  { id: 'documentary', ar: 'وثائقي', en: 'Documentary' },
  { id: 'conversational', ar: 'حواري', en: 'Conversational' },
  { id: 'corporate', ar: 'مؤسسي', en: 'Corporate' },
  { id: 'energetic', ar: 'حماسي', en: 'Energetic' },
  { id: 'calm', ar: 'هادئ', en: 'Calm' },
  { id: 'deep', ar: 'عميق', en: 'Deep' },
];

export const EgyptianVoiceLibraryPanel: React.FC<EgyptianVoiceLibraryPanelProps> = ({
  projectId,
  uiLocale,
  authToken,
  initialVoiceSettings,
  selectedVoiceId: propSelectedVoiceId,
  targetSceneId,
  targetSceneTitle,
  compact = false,
  onVoiceSelected,
  onVoiceSettingsSaved,
}) => {
  const isAr = uiLocale === 'ar';

  const [curatedVoices, setCuratedVoices] = useState<EgyptianCatalogVoice[]>([]);
  const [liveVoices, setLiveVoices] = useState<EgyptianCatalogVoice[]>([]);
  const [favoriteIds, setFavoriteIds] = useState<Set<string>>(new Set());
  const [availabilitySummary, setAvailabilitySummary] = useState<{
    voiceLimit: number;
    voiceSlotsUsed: number;
    remainingSlots: number;
    tier: string;
  } | null>(null);

  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingLive, setIsLoadingLive] = useState(false);
  const [activeSourceTab, setActiveSourceTab] = useState<'curated' | 'discover'>('curated');
  const [genderFilter, setGenderFilter] = useState<'all' | 'male' | 'female'>('all');
  const [styleFilter, setStyleFilter] = useState<VoiceStyleFilterTag | 'all'>('all');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showControlsDrawer, setShowControlsDrawer] = useState(false);

  const [projectSettings, setProjectSettings] = useState<ProjectVoiceSettings>(() => ({
    defaultVoiceId:
      propSelectedVoiceId ||
      initialVoiceSettings?.defaultVoiceId ||
      'BAcyfIOQmiuLCZbzasVg',
    defaultVoiceName: initialVoiceSettings?.defaultVoiceName,
    defaultPublicOwnerId: initialVoiceSettings?.defaultPublicOwnerId,
    narrationControls: initialVoiceSettings?.narrationControls || STANDARD_AUDITION_SETTINGS,
    perSceneOverrides: initialVoiceSettings?.perSceneOverrides || {},
  }));

  const [auditionGeneratingId, setAuditionGeneratingId] = useState<string | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);
  const [playingTrackKey, setPlayingTrackKey] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const activeEffectiveVoiceId = useMemo(() => {
    if (targetSceneId && projectSettings.perSceneOverrides?.[targetSceneId]?.voiceId) {
      return projectSettings.perSceneOverrides[targetSceneId].voiceId;
    }
    return projectSettings.defaultVoiceId || propSelectedVoiceId || '';
  }, [targetSceneId, projectSettings, propSelectedVoiceId]);

  const loadCatalog = useCallback(
    async (includeLive = false) => {
      if (includeLive) setIsLoadingLive(true);
      else setIsLoading(true);
      try {
        const qs = new URLSearchParams();
        if (projectId) qs.set('projectId', projectId);
        if (includeLive) qs.set('includeLive', 'true');
        const res = await fetch(`/api/voice/egyptian-catalog?${qs.toString()}`, {
          headers: authToken ? { Authorization: `Bearer ${authToken}` } : undefined,
        });
        const data = await res.json();
        if (res.ok && data?.success) {
          if (Array.isArray(data.curatedVoices)) {
            setCuratedVoices(data.curatedVoices);
          }
          if (includeLive && Array.isArray(data.liveDiscoveredVoices)) {
            setLiveVoices(data.liveDiscoveredVoices);
          }
          if (Array.isArray(data.favoriteIds)) {
            setFavoriteIds(new Set(data.favoriteIds));
          }
          if (data.availabilitySummary) {
            setAvailabilitySummary(data.availabilitySummary);
          }
          if (data.projectVoiceSettings && !initialVoiceSettings) {
            setProjectSettings(data.projectVoiceSettings);
          }
        }
      } catch (err) {
        console.warn('[EgyptianVoiceLibrary] Load error:', err);
      } finally {
        setIsLoading(false);
        setIsLoadingLive(false);
      }
    },
    [projectId, authToken, initialVoiceSettings]
  );

  useEffect(() => {
    void loadCatalog(false);
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
    };
  }, [loadCatalog]);

  useEffect(() => {
    if (initialVoiceSettings) {
      setProjectSettings((prev) => ({
        ...prev,
        ...initialVoiceSettings,
      }));
    }
  }, [initialVoiceSettings]);

  const stopPlayback = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    setPlayingTrackKey(null);
  }, []);

  const togglePlayUrl = useCallback(
    (trackKey: string, rawUrl?: string | null) => {
      if (!rawUrl) {
        toast.error(isAr ? 'لا يتوفر مقطع معاينة لهذا الصوت.' : 'No preview clip available.');
        return;
      }
      if (playingTrackKey === trackKey) {
        stopPlayback();
        return;
      }
      stopPlayback();
      const src = toVoicePreviewProxyUrl(rawUrl);
      const audio = new Audio(src);
      audioRef.current = audio;
      setPlayingTrackKey(trackKey);
      audio.onended = () => setPlayingTrackKey(null);
      audio.onerror = () => {
        setPlayingTrackKey(null);
        toast.error(
          isAr ? 'تعذّر تشغيل العينة الصوتية.' : 'Unable to play audio sample.'
        );
      };
      audio.play().catch(() => {
        setPlayingTrackKey(null);
      });
    },
    [isAr, playingTrackKey, stopPlayback]
  );

  const persistProjectSettings = useCallback(
    async (next: ProjectVoiceSettings, pickedVoice?: EgyptianCatalogVoice) => {
      setProjectSettings(next);
      onVoiceSettingsSaved?.(next);
      if (pickedVoice) onVoiceSelected?.(pickedVoice, next);

      if (!projectId) return;
      setSavingSettings(true);
      try {
        const res = await fetch(
          `/api/projects/${encodeURIComponent(projectId)}/voice-settings`,
          {
            method: 'PUT',
            headers: {
              'Content-Type': 'application/json',
              ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
            },
            body: JSON.stringify({ voiceSettings: next }),
          }
        );
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err?.error || `Save failed (${res.status})`);
        }
        toast.success(
          pickedVoice
            ? isAr
              ? `تم اختيار الصوت "${pickedVoice.displayNameAr}" وحفظه للمشروع`
              : `Selected "${pickedVoice.displayNameEn}" and saved for project`
            : isAr
              ? 'تم حفظ إعدادات الأداء الصوتي للمشروع'
              : 'Saved project narration controls'
        );
      } catch (err: any) {
        toast.error(err?.message || (isAr ? 'تعذّر حفظ إعدادات الصوت' : 'Save failed'));
      } finally {
        setSavingSettings(false);
      }
    },
    [authToken, isAr, onVoiceSelected, onVoiceSettingsSaved, projectId]
  );

  const handleSelectVoice = useCallback(
    async (voice: EgyptianCatalogVoice) => {
      // Ensure discovered live voices get added to internal catalog table when selected
      if (activeSourceTab === 'discover') {
        await fetch('/api/voice/egyptian-catalog', {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          },
          body: JSON.stringify({ action: 'add_to_catalog', voice }),
        }).catch(() => {});
      }

      if (targetSceneId) {
        const nextOverrides = {
          ...(projectSettings.perSceneOverrides || {}),
          [targetSceneId]: {
            voiceId: voice.voiceId,
            voiceName: voice.name,
            publicOwnerId: voice.publicOwnerId,
            controls: projectSettings.narrationControls,
          },
        };
        await persistProjectSettings(
          {
            ...projectSettings,
            perSceneOverrides: nextOverrides,
          },
          voice
        );
      } else {
        await persistProjectSettings(
          {
            ...projectSettings,
            defaultVoiceId: voice.voiceId,
            defaultVoiceName: voice.name,
            defaultPublicOwnerId: voice.publicOwnerId,
          },
          voice
        );
      }
    },
    [activeSourceTab, authToken, persistProjectSettings, projectSettings, targetSceneId]
  );

  const handleToggleFavorite = useCallback(
    async (voiceId: string) => {
      const nextFav = !favoriteIds.has(voiceId);
      setFavoriteIds((prev) => {
        const copy = new Set(prev);
        if (nextFav) copy.add(voiceId);
        else copy.delete(voiceId);
        return copy;
      });
      try {
        await fetch('/api/voice/egyptian-catalog', {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          },
          body: JSON.stringify({ action: 'favorite', voiceId, isFavorite: nextFav }),
        });
      } catch {}
    },
    [authToken, favoriteIds]
  );

  const handleCurationDecision = useCallback(
    async (voiceId: string, nextStatus: 'approved' | 'rejected' | 'auditioned') => {
      try {
        const res = await fetch('/api/voice/egyptian-catalog', {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          },
          body: JSON.stringify({
            action: 'curation_status',
            voiceId,
            curationStatus: nextStatus,
          }),
        });
        const data = await res.json();
        if (res.ok && data?.success) {
          setCuratedVoices((prev) =>
            prev.map((v) => (v.voiceId === voiceId ? { ...v, curationStatus: nextStatus } : v))
          );
          toast.success(
            nextStatus === 'approved'
              ? isAr
                ? 'تم اعتماد الصوت في الكتالوج المصري'
                : 'Approved for curated Egyptian catalog'
              : isAr
                ? 'تم تحديث حالة التقييم'
                : 'Updated curation status'
          );
        }
      } catch {}
    },
    [authToken, isAr]
  );

  const handleGenerateAudition = useCallback(
    async (voice: EgyptianCatalogVoice) => {
      if (activeSourceTab === 'discover') {
        await fetch('/api/voice/egyptian-catalog', {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          },
          body: JSON.stringify({ action: 'add_to_catalog', voice }),
        }).catch(() => {});
      }

      setAuditionGeneratingId(voice.voiceId);
      try {
        const res = await fetch('/api/voice/egyptian-catalog/audition', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          },
          body: JSON.stringify({ voiceId: voice.voiceId }),
        });
        const data = await res.json();
        if (!res.ok || !data?.success) {
          throw new Error(
            (isAr ? data?.messageAr : data?.error) ||
              data?.error ||
              (isAr ? 'تعذّر توليد عينة الاختبار' : 'Failed to generate audition sample')
          );
        }
        const updatedVoice = data.voice as EgyptianCatalogVoice;
        setCuratedVoices((prev) => {
          const exists = prev.some((v) => v.voiceId === updatedVoice.voiceId);
          return exists
            ? prev.map((v) => (v.voiceId === updatedVoice.voiceId ? updatedVoice : v))
            : [updatedVoice, ...prev];
        });
        toast.success(
          data.reused
            ? isAr
              ? 'تم تحميل عينة الاختبار المحفوظة'
              : 'Loaded cached Egyptian audition'
            : isAr
              ? 'تم توليد وحفظ عينة الاختبار المصرية'
              : 'Generated & cached Egyptian audition sample'
        );
        togglePlayUrl(`audition:${voice.voiceId}`, data.auditionUrl || data.proxyUrl);
      } catch (err: any) {
        toast.error(err?.message || 'Audition error');
      } finally {
        setAuditionGeneratingId(null);
      }
    },
    [activeSourceTab, authToken, isAr, togglePlayUrl]
  );

  const shortlistAuditionVoices = useMemo(
    () =>
      curatedVoices.filter(
        (v) =>
          v.shortlistRound === 1 ||
          Boolean(v.auditionAudioUrl) ||
          v.curationStatus === 'approved'
      ),
    [curatedVoices]
  );

  const activePool = activeSourceTab === 'curated' ? curatedVoices : liveVoices;
  const filteredVoices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activePool.filter((v) => {
      if (genderFilter !== 'all' && v.gender !== genderFilter) return false;
      if (styleFilter !== 'all' && !v.styleTags.includes(styleFilter)) return false;
      if (favoritesOnly && !favoriteIds.has(v.voiceId)) return false;
      if (!q) return true;
      return (
        v.name.toLowerCase().includes(q) ||
        v.displayNameAr.toLowerCase().includes(q) ||
        v.descriptionAr.toLowerCase().includes(q) ||
        v.descriptionEn.toLowerCase().includes(q) ||
        (v.useCase || '').toLowerCase().includes(q)
      );
    });
  }, [activePool, genderFilter, styleFilter, favoritesOnly, favoriteIds, searchQuery]);

  const applyPreset = (presetId: NarrationPresetId) => {
    const def = NARRATION_PRESETS[presetId];
    if (!def) return;
    setProjectSettings((prev) => ({
      ...prev,
      narrationControls: {
        ...prev.narrationControls,
        ...def.controls,
      },
    }));
  };

  const updateControl = <K extends keyof NarrationControlSettings>(
    key: K,
    value: NarrationControlSettings[K]
  ) => {
    setProjectSettings((prev) => ({
      ...prev,
      narrationControls: {
        ...(prev.narrationControls || {}),
        [key]: value,
      },
    }));
  };

  const currentControls = projectSettings.narrationControls || STANDARD_AUDITION_SETTINGS;

  return (
    <div
      dir={isAr ? 'rtl' : 'ltr'}
      data-testid="egyptian-voice-library"
      className="flex flex-col gap-3 text-white"
    >
      {/* Target Scope Banner (Project Default vs Per-Scene Override) */}
      {targetSceneId && (
        <div className="p-2.5 rounded-xl bg-cyan-500/10 border border-cyan-400/30 flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <Mic className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
            <span className="truncate">
              {isAr
                ? `تخصيص صوت المشهد: ${targetSceneTitle || targetSceneId}`
                : `Voice override for scene: ${targetSceneTitle || targetSceneId}`}
            </span>
          </div>
          {projectSettings.perSceneOverrides?.[targetSceneId] && (
            <button
              type="button"
              onClick={() => {
                const copy = { ...(projectSettings.perSceneOverrides || {}) };
                delete copy[targetSceneId];
                void persistProjectSettings({ ...projectSettings, perSceneOverrides: copy });
              }}
              className="px-2 py-0.5 rounded bg-white/10 hover:bg-white/20 text-[11px] shrink-0"
            >
              {isAr ? 'استخدام الافتراضي' : 'Reset to Default'}
            </button>
          )}
        </div>
      )}

      {/* Fair Egyptian Audition Comparison Strip */}
      {shortlistAuditionVoices.length > 0 && (
        <div className="p-3 rounded-2xl bg-gradient-to-br from-[#0E1B30] to-[#08101E] border border-cyan-400/25 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-cyan-300" />
              <span className="text-xs font-bold text-white">
                {isAr
                  ? 'مقارنة عادلة لعينات الأداء المصرية (نفس النص والإعدادات)'
                  : 'Fair Egyptian Audition Comparison (Same Commercial Script)'}
              </span>
            </div>
            {availabilitySummary && (
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/5 border border-white/10 text-gray-300">
                {isAr
                  ? `السعة المتاحة: ${availabilitySummary.remainingSlots} من ${availabilitySummary.voiceLimit}`
                  : `Available Voice Slots: ${availabilitySummary.remainingSlots}/${availabilitySummary.voiceLimit}`}
              </span>
            )}
          </div>

          <p
            dir="rtl"
            className="text-[11px] text-cyan-100/90 bg-black/30 border border-white/10 rounded-xl px-3 py-2 leading-relaxed"
          >
            “{STANDARD_EGYPTIAN_AUDITION_SCRIPT}”
          </p>

          <div className="flex flex-wrap gap-1.5">
            {shortlistAuditionVoices.map((v) => {
              const key = `audition:${v.voiceId}`;
              const isPlaying = playingTrackKey === key;
              const isSelected = activeEffectiveVoiceId === v.voiceId;
              const isBusy = auditionGeneratingId === v.voiceId;
              return (
                <div
                  key={v.voiceId}
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs transition-all ${
                    isSelected
                      ? 'bg-cyan-500/20 border-cyan-400 text-white'
                      : 'bg-white/5 border-white/10 text-gray-200'
                  }`}
                >
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() =>
                      v.auditionAudioUrl
                        ? togglePlayUrl(key, v.auditionAudioUrl)
                        : void handleGenerateAudition(v)
                    }
                    className="flex items-center gap-1.5 hover:text-cyan-200"
                    title={isAr ? 'تشغيل عينة الاختبار' : 'Play standardized audition'}
                  >
                    {isBusy ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-300" />
                    ) : isPlaying ? (
                      <Pause className="w-3.5 h-3.5 text-cyan-300" />
                    ) : (
                      <Play className="w-3.5 h-3.5 text-cyan-300" />
                    )}
                    <span className="font-semibold">
                      {isAr ? v.displayNameAr.split('—')[0].trim() : v.displayNameEn.split('—')[0].trim()}
                    </span>
                    <span className="text-[10px] text-gray-400">
                      ({v.gender === 'male' ? (isAr ? 'رجالي' : 'M') : isAr ? 'نسائي' : 'F'})
                    </span>
                  </button>
                  {v.auditionDurationSec && (
                    <span className="text-[10px] font-mono text-gray-400">
                      {v.auditionDurationSec.toFixed(1)}s
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleSelectVoice(v)}
                    className={`ms-1 px-1.5 py-0.5 rounded text-[10px] font-bold ${
                      isSelected
                        ? 'bg-cyan-400 text-[#05101F]'
                        : 'bg-white/10 hover:bg-cyan-500/30 text-gray-200'
                    }`}
                  >
                    {isSelected ? (isAr ? 'محدد' : 'Active') : isAr ? 'اختر' : 'Select'}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Source Tabs + Search + Narration Controls Button */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 p-1 rounded-xl bg-black/40 border border-white/10">
          <button
            type="button"
            onClick={() => setActiveSourceTab('curated')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              activeSourceTab === 'curated'
                ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/35'
                : 'text-gray-400 hover:text-white'
            }`}
          >
            {isAr ? `المكتبة المصرية (${curatedVoices.length})` : `Curated Egyptian (${curatedVoices.length})`}
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveSourceTab('discover');
              if (liveVoices.length === 0) void loadCatalog(true);
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors ${
              activeSourceTab === 'discover'
                ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/35'
                : 'text-gray-400 hover:text-white'
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            <span>{isAr ? 'استكشاف أصوات مصرية' : 'Discover More'}</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => setShowControlsDrawer((v) => !v)}
          className={`px-3 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-colors ${
            showControlsDrawer
              ? 'bg-violet-500/20 border-violet-400/40 text-violet-200'
              : 'bg-white/5 hover:bg-white/10 border-white/10 text-gray-200'
          }`}
        >
          <Sliders className="w-3.5 h-3.5" />
          <span>{isAr ? 'ضبط الأداء والسرعة' : 'Delivery Controls'}</span>
        </button>
      </div>

      {/* Collapsible Narration Presets & Controls */}
      {showControlsDrawer && (
        <div className="p-3.5 rounded-2xl bg-[#070E1B] border border-violet-400/30 space-y-3">
          <div className="text-xs font-bold text-violet-200">
            {isAr ? 'أنماط الأداء التجاري المصري' : 'Commercial Egyptian Delivery Presets'}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(Object.keys(NARRATION_PRESETS) as NarrationPresetId[]).map((pid) => {
              const p = NARRATION_PRESETS[pid];
              const isActive = currentControls.presetId === pid;
              return (
                <button
                  key={pid}
                  type="button"
                  onClick={() => applyPreset(pid)}
                  className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-medium transition-colors ${
                    isActive
                      ? 'bg-violet-500/25 border-violet-400 text-white'
                      : 'bg-white/5 border-white/10 text-gray-300 hover:border-white/25'
                  }`}
                >
                  {isAr ? p.labelAr : p.labelEn}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[11px]">
            <label className="space-y-1">
              <div className="flex justify-between text-gray-300">
                <span>{isAr ? 'الثبات والاتزان' : 'Stability'}</span>
                <span className="font-mono text-cyan-300">{(currentControls.stability ?? 0.48).toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={0.15}
                max={0.95}
                step={0.05}
                value={currentControls.stability ?? 0.48}
                onChange={(e) => updateControl('stability', Number(e.target.value))}
                className="w-full accent-cyan-400"
              />
            </label>

            <label className="space-y-1">
              <div className="flex justify-between text-gray-300">
                <span>{isAr ? 'تطابق النبرة' : 'Similarity Clarity'}</span>
                <span className="font-mono text-cyan-300">{(currentControls.similarityBoost ?? 0.78).toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={0.3}
                max={0.98}
                step={0.02}
                value={currentControls.similarityBoost ?? 0.78}
                onChange={(e) => updateControl('similarityBoost', Number(e.target.value))}
                className="w-full accent-cyan-400"
              />
            </label>

            <label className="space-y-1">
              <div className="flex justify-between text-gray-300">
                <span>{isAr ? 'الحدة التعبيرية' : 'Emotional Intensity'}</span>
                <span className="font-mono text-cyan-300">{(currentControls.style ?? 0.25).toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={0}
                max={0.85}
                step={0.05}
                value={currentControls.style ?? 0.25}
                onChange={(e) => updateControl('style', Number(e.target.value))}
                className="w-full accent-violet-400"
              />
            </label>

            <label className="space-y-1">
              <div className="flex justify-between text-gray-300">
                <span>{isAr ? 'سرعة الإلقاء' : 'Speaking Speed'}</span>
                <span className="font-mono text-cyan-300">{(currentControls.speed ?? 1.0).toFixed(2)}x</span>
              </div>
              <input
                type="range"
                min={0.8}
                max={1.18}
                step={0.02}
                value={currentControls.speed ?? 1.0}
                onChange={(e) => updateControl('speed', Number(e.target.value))}
                className="w-full accent-cyan-400"
              />
            </label>
          </div>

          {projectId && (
            <div className="flex justify-end">
              <button
                type="button"
                disabled={savingSettings}
                onClick={() => void persistProjectSettings(projectSettings)}
                className="px-3.5 py-1.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-[#05101E] text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
              >
                {savingSettings && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{isAr ? 'حفظ الإعدادات للمشروع' : 'Save Project Defaults'}</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Search & Filters */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[180px]">
            <Search className="w-3.5 h-3.5 text-gray-400 absolute top-1/2 -translate-y-1/2 start-3" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={isAr ? 'ابحث باسم الصوت أو الأسلوب...' : 'Search by voice name or style...'}
              className="w-full ps-9 pe-3 py-1.5 rounded-xl bg-[#070E1B] border border-white/10 focus:border-cyan-400 text-xs text-white placeholder-gray-500 outline-none"
            />
          </div>

          <div className="flex items-center gap-1">
            {(['all', 'male', 'female'] as const).map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setGenderFilter(g)}
                className={`px-2.5 py-1.5 rounded-xl border text-xs font-medium transition-colors ${
                  genderFilter === g
                    ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                    : 'bg-white/5 border-white/10 text-gray-400 hover:text-white'
                }`}
              >
                {g === 'all'
                  ? isAr
                    ? 'الكل'
                    : 'All'
                  : g === 'male'
                    ? isAr
                      ? 'رجالي'
                      : 'Male'
                    : isAr
                      ? 'نسائي'
                      : 'Female'}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setFavoritesOnly((f) => !f)}
            className={`px-2.5 py-1.5 rounded-xl border text-xs font-medium flex items-center gap-1 transition-colors ${
              favoritesOnly
                ? 'bg-rose-500/20 border-rose-400 text-rose-200'
                : 'bg-white/5 border-white/10 text-gray-400 hover:text-white'
            }`}
          >
            <Heart className={`w-3.5 h-3.5 ${favoritesOnly ? 'fill-rose-400 text-rose-400' : ''}`} />
            <span>{isAr ? 'المفضلة' : 'Favorites'}</span>
          </button>
        </div>

        <div className="flex flex-wrap gap-1">
          <button
            type="button"
            onClick={() => setStyleFilter('all')}
            className={`px-2 py-0.5 rounded-lg text-[11px] border ${
              styleFilter === 'all'
                ? 'bg-white/15 border-white/30 text-white'
                : 'bg-white/5 border-white/10 text-gray-400 hover:text-gray-200'
            }`}
          >
            {isAr ? 'كل الأساليب' : 'All Styles'}
          </button>
          {STYLE_FILTERS.map((sf) => (
            <button
              key={sf.id}
              type="button"
              onClick={() => setStyleFilter(sf.id)}
              className={`px-2 py-0.5 rounded-lg text-[11px] border transition-colors ${
                styleFilter === sf.id
                  ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200'
                  : 'bg-white/5 border-white/10 text-gray-400 hover:text-gray-200'
              }`}
            >
              {isAr ? sf.ar : sf.en}
            </button>
          ))}
        </div>
      </div>

      {/* Voices List */}
      {isLoading || (activeSourceTab === 'discover' && isLoadingLive) ? (
        <div className="py-10 flex flex-col items-center justify-center gap-2 text-xs text-gray-400">
          <Loader2 className="w-5 h-5 animate-spin text-cyan-400" />
          <span>
            {activeSourceTab === 'discover'
              ? isAr
                ? 'جاري استكشاف الأصوات المصرية الموثوقة...'
                : 'Discovering verified Egyptian Arabic voices...'
              : isAr
                ? 'جاري تحميل المكتبة الصوتية...'
                : 'Loading Egyptian voice library...'}
          </span>
        </div>
      ) : filteredVoices.length === 0 ? (
        <div className="py-8 text-center text-xs text-gray-400">
          {isAr ? 'لا توجد أصوات مطابقة للتصفية الحالية.' : 'No voices match the current filters.'}
        </div>
      ) : (
        <div className={compact ? 'space-y-2.5' : 'grid grid-cols-1 sm:grid-cols-2 gap-3'}>
          {filteredVoices.map((voice) => {
            const isSelected = activeEffectiveVoiceId === voice.voiceId;
            const isFav = favoriteIds.has(voice.voiceId);
            const previewKey = `preview:${voice.voiceId}`;
            const auditionKey = `audition:${voice.voiceId}`;
            const bucketLabel = CATALOG_BUCKET_LABELS[voice.catalogBucket];
            const isGeneratingAud = auditionGeneratingId === voice.voiceId;

            return (
              <div
                key={voice.voiceId}
                data-testid={`voice-card-${voice.voiceId}`}
                className={`p-3 rounded-2xl border transition-all space-y-2.5 ${
                  isSelected
                    ? 'bg-cyan-500/12 border-cyan-400 shadow-lg shadow-cyan-950/40'
                    : 'bg-[#08101E] border-white/10 hover:border-white/25'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs sm:text-sm font-bold text-white" dir="auto">
                        {voice.name}
                      </span>
                      {voice.isEgyptianVerified && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-400/30 inline-flex items-center gap-1">
                          <ShieldCheck className="w-2.5 h-2.5" />
                          <span>{isAr ? 'مصري معتمد' : 'Egyptian AR'}</span>
                        </span>
                      )}
                      {voice.curationStatus === 'approved' && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-cyan-500/20 text-cyan-200 border border-cyan-400/40 inline-flex items-center gap-0.5">
                          <CheckCircle2 className="w-2.5 h-2.5" />
                          <span>{isAr ? 'معتمد' : 'Approved'}</span>
                        </span>
                      )}
                      {voice.curationStatus === 'auditioned' && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-200 border border-amber-400/30">
                          {isAr ? 'جاهز للمراجعة' : 'Auditioned'}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-gray-400">
                      <span>{voice.gender === 'male' ? (isAr ? 'رجالي' : 'Male') : isAr ? 'نسائي' : 'Female'}</span>
                      {voice.age && (
                        <>
                          <span>•</span>
                          <span>
                            {voice.age === 'young'
                              ? isAr
                                ? 'شاب'
                                : 'Young'
                              : voice.age === 'middle_aged'
                                ? isAr
                                  ? 'متوسط العمر'
                                  : 'Middle-aged'
                                : isAr
                                  ? 'كبير'
                                  : 'Mature'}
                          </span>
                        </>
                      )}
                      {bucketLabel && (
                        <>
                          <span>•</span>
                          <span className="text-cyan-300/90">
                            {isAr ? bucketLabel.ar : bucketLabel.en}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleToggleFavorite(voice.voiceId)}
                    aria-label={isAr ? 'إضافة للمفضلة' : 'Toggle favorite'}
                    className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-gray-400 hover:text-rose-300 shrink-0"
                  >
                    <Heart
                      className={`w-3.5 h-3.5 ${isFav ? 'fill-rose-400 text-rose-400' : ''}`}
                    />
                  </button>
                </div>

                <p className="text-[11px] text-gray-300 leading-relaxed line-clamp-2" dir="auto">
                  {isAr ? voice.descriptionAr || voice.description : voice.descriptionEn || voice.description}
                </p>

                {/* Availability & Commercial Terms Metadata */}
                <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-gray-400">
                  {typeof voice.noticePeriod === 'number' ? (
                    <span className="px-1.5 py-0.5 rounded bg-white/5 inline-flex items-center gap-1">
                      <Clock className="w-2.5 h-2.5 text-emerald-300" />
                      {isAr ? `إشعار ${voice.noticePeriod} يوم` : `${voice.noticePeriod}d notice`}
                    </span>
                  ) : (
                    <span className="px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-300">
                      {isAr ? 'بلا فترة إشعار محددة' : 'Unspecified notice'}
                    </span>
                  )}
                  <span className="px-1.5 py-0.5 rounded bg-white/5">
                    {voice.enrolledInAccount
                      ? isAr
                        ? 'مفعّل للاستخدام الفوري'
                        : 'Ready in Workspace'
                      : isAr
                        ? 'يُفعّل تلقائياً عند الاستخدام'
                        : 'Auto-activated on use'}
                  </span>
                  {voice.liveModerationEnabled && (
                    <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-200">
                      {isAr ? 'إشراف مباشر' : 'Moderated'}
                    </span>
                  )}
                </div>

                {/* Style Tags */}
                <div className="flex flex-wrap gap-1">
                  {voice.styleTags.map((tag) => {
                    const label = STYLE_FILTERS.find((f) => f.id === tag);
                    return (
                      <span
                        key={tag}
                        className="text-[10px] px-1.5 py-0.5 rounded bg-white/5 text-gray-300"
                      >
                        {isAr ? label?.ar || tag : label?.en || tag}
                      </span>
                    );
                  })}
                </div>

                {/* Audio Players + Select / Approve Actions */}
                <div className="pt-1 flex flex-wrap items-center justify-between gap-2 border-t border-white/10">
                  <div className="flex items-center gap-1.5">
                    {voice.previewUrl && (
                      <button
                        type="button"
                        onClick={() => togglePlayUrl(previewKey, voice.previewUrl)}
                        className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium flex items-center gap-1 transition-colors ${
                          playingTrackKey === previewKey
                            ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                            : 'bg-white/5 hover:bg-white/10 border-white/10 text-gray-200'
                        }`}
                      >
                        {playingTrackKey === previewKey ? (
                          <Pause className="w-3 h-3" />
                        ) : (
                          <Volume2 className="w-3 h-3" />
                        )}
                        <span>{isAr ? 'معاينة' : 'Preview'}</span>
                      </button>
                    )}

                    {voice.auditionAudioUrl ? (
                      <button
                        type="button"
                        onClick={() => togglePlayUrl(auditionKey, voice.auditionAudioUrl)}
                        className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium flex items-center gap-1 transition-colors ${
                          playingTrackKey === auditionKey
                            ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                            : 'bg-emerald-500/10 hover:bg-emerald-500/20 border-emerald-400/30 text-emerald-200'
                        }`}
                      >
                        {playingTrackKey === auditionKey ? (
                          <Pause className="w-3 h-3" />
                        ) : (
                          <Play className="w-3 h-3" />
                        )}
                        <span>{isAr ? 'اختبار مصري' : 'Egyptian Sample'}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={isGeneratingAud}
                        onClick={() => void handleGenerateAudition(voice)}
                        className="px-2.5 py-1 rounded-lg border border-white/10 bg-white/5 hover:bg-white/10 text-[11px] text-gray-300 flex items-center gap-1 disabled:opacity-50"
                      >
                        {isGeneratingAud ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Mic className="w-3 h-3" />
                        )}
                        <span>{isAr ? 'عينة مصري' : 'Audition'}</span>
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    {activeSourceTab === 'curated' && voice.curationStatus !== 'approved' && (
                      <button
                        type="button"
                        onClick={() => void handleCurationDecision(voice.voiceId, 'approved')}
                        title={
                          isAr
                            ? 'اعتماد الصوت بعد الاستماع إليه'
                            : 'Approve voice after listening'
                        }
                        className="px-2 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/30 text-[10px] font-semibold text-emerald-200"
                      >
                        {isAr ? 'اعتماد' : 'Approve'}
                      </button>
                    )}

                    <button
                      type="button"
                      data-testid={`select-voice-${voice.voiceId}`}
                      onClick={() => void handleSelectVoice(voice)}
                      className={`px-3 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 transition-all ${
                        isSelected
                          ? 'bg-cyan-400 text-[#05101E]'
                          : 'bg-gradient-to-r from-[#00B4D8] to-blue-600 hover:from-[#00C4EB] hover:to-blue-500 text-white'
                      }`}
                    >
                      {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                      <span>
                        {isSelected
                          ? isAr
                            ? 'مختار'
                            : 'Selected'
                          : isAr
                            ? 'اختيار الصوت'
                            : 'Select Voice'}
                      </span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export interface EgyptianVoiceLibraryModalProps extends EgyptianVoiceLibraryPanelProps {
  isOpen: boolean;
  onClose: () => void;
}

export const EgyptianVoiceLibraryModal: React.FC<EgyptianVoiceLibraryModalProps> = ({
  isOpen,
  onClose,
  uiLocale,
  ...panelProps
}) => {
  const isAr = uiLocale === 'ar';
  if (!isOpen || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
      data-testid="egyptian-voice-library-modal"
    >
      <div
        dir={isAr ? 'rtl' : 'ltr'}
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-4xl max-h-[90vh] rounded-t-2xl sm:rounded-2xl bg-[#0A1324] border border-cyan-400/25 shadow-2xl flex flex-col overflow-hidden"
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
          <div className="flex items-center gap-2">
            <Mic className="w-4 h-4 text-cyan-400" />
            <h2 className="text-sm font-bold text-white">
              {isAr
                ? 'مكتبة الأصوات المصرية الاحترافية'
                : 'Egyptian Arabic Voice Library'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isAr ? 'إغلاق' : 'Close'}
            className="p-1.5 rounded-lg bg-white/5 hover:bg-white/15 text-gray-300 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-3.5 sm:p-5">
          <EgyptianVoiceLibraryPanel
            {...panelProps}
            uiLocale={uiLocale}
            onVoiceSelected={(v, s) => {
              panelProps.onVoiceSelected?.(v, s);
              onClose();
            }}
          />
        </div>
      </div>
    </div>,
    document.body
  );
};
