import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { 
  Film, Sparkles, Volume2, ArrowRightLeft, Scissors, Type, 
  Check, X, Loader2, Play, Sliders, ShieldCheck, Clock, 
  Layers, AlertCircle, Info, RefreshCw, Search, ChevronDown, 
  ChevronUp, ExternalLink, CheckCircle2, Shield, Eye
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useLanguage } from '@/contexts/LanguageContext';
import { resolveTranscript } from '@/lib/project-state';
import { EditPlan, EditSuggestion } from '@/server/ai/editing/editing-intelligence.types';
import { RankedStockCandidate } from '@/server/ai/editing/search/stock-candidate.types';

interface AIDirectorPlanPanelProps {
  project?: any;
  videoTrackItems?: any[];
}

export default function AIDirectorPlanPanel({
  project,
  videoTrackItems = [],
}: AIDirectorPlanPanelProps) {
  const { locale } = useLanguage();
  const isRtl = locale === 'ar';

  const [isLoading, setIsLoading] = useState(false);
  const [density, setDensity] = useState<'minimal' | 'balanced' | 'dynamic'>('balanced');
  const [plan, setPlan] = useState<EditPlan | null>(null);
  const [localStatuses, setLocalStatuses] = useState<Record<string, 'suggested' | 'accepted' | 'rejected'>>({});

  // Phase 2B: Stock Media Candidate Presentation State
  const [candidatesMap, setCandidatesMap] = useState<Record<string, RankedStockCandidate[]>>({});
  const [loadingCandidates, setLoadingCandidates] = useState<Record<string, boolean>>({});
  const [expandedCandidates, setExpandedCandidates] = useState<Record<string, boolean>>({});
  const [selectedCandidateMap, setSelectedCandidateMap] = useState<Record<string, string>>({});
  const [brandNotices, setBrandNotices] = useState<Record<string, string>>({});
  const [previewCandidate, setPreviewCandidate] = useState<RankedStockCandidate | null>(null);

  // Escape key listener for closing preview modal
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && previewCandidate) {
        setPreviewCandidate(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [previewCandidate]);

  // Restore stored plan from localStorage if available
  useEffect(() => {
    if (typeof window !== 'undefined' && project?.id) {
      try {
        const stored = localStorage.getItem(`muejam_edit_plan_${project.id}`);
        if (stored) {
          setPlan(JSON.parse(stored));
        }
      } catch (e) {
        console.warn('Failed to parse cached edit plan from localStorage', e);
      }
    }
  }, [project?.id]);

  const handleAnalyze = async () => {
    if (!project?.id) {
      toast.error(isRtl ? 'لم يتم العثور على المشروع' : 'Project not found');
      return;
    }

    setIsLoading(true);
    try {
      const resolved = resolveTranscript(project);
      const transcriptText = resolved.segments && resolved.segments.length > 0
        ? resolved.segments.map((s: any) => s.text).join(' ')
        : (project.script_text || '');

      const res = await fetch('/api/ai/editing/analyze-plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: project.id,
          mode: 'suggest',
          density,
          transcriptText,
          transcriptSegments: resolved.segments,
          videoTrackItems,
          project,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to analyze project editing plan');
      }

      setPlan(data.plan);
      setCandidatesMap({});
      setExpandedCandidates({});
      setSelectedCandidateMap({});
      setBrandNotices({});

      if (typeof window !== 'undefined') {
        localStorage.setItem(`muejam_edit_plan_${project.id}`, JSON.stringify(data.plan));
      }

      toast.success(
        isRtl 
          ? `تم توليد ${data.plan.suggestions.length} اقتراح إخراجي بدقة` 
          : `Generated ${data.plan.suggestions.length} editorial suggestions`
      );
    } catch (err: any) {
      console.error('[AIDirectorPlanPanel] Error generating plan:', err);
      toast.error(err.message || 'Error running AI Director');
    } finally {
      setIsLoading(false);
    }
  };

  const handleAccept = (suggestionId: string) => {
    setLocalStatuses(prev => ({ ...prev, [suggestionId]: 'accepted' }));
    toast.success(
      isRtl 
        ? 'تم قبول الاقتراح (المرحلة 1: ذكاء إخراجي — التطبيق التلقائي في المرحلة 2)' 
        : 'Suggestion accepted (Phase 1 Intelligence — Auto-apply arrives in Phase 2)',
      { duration: 3000 }
    );
  };

  const handleReject = (suggestionId: string) => {
    setLocalStatuses(prev => ({ ...prev, [suggestionId]: 'rejected' }));
    toast(
      isRtl ? 'تم رفض الاقتراح وتحديث تفضيلات التحرير' : 'Suggestion dismissed',
      { icon: '✕' }
    );
  };

  const handleToggleCandidates = async (sug: EditSuggestion) => {
    const isCurrentlyExpanded = expandedCandidates[sug.id];
    if (isCurrentlyExpanded) {
      setExpandedCandidates(prev => ({ ...prev, [sug.id]: false }));
      return;
    }

    setExpandedCandidates(prev => ({ ...prev, [sug.id]: true }));

    // If already fetched, don't re-fetch
    if (candidatesMap[sug.id] || brandNotices[sug.id]) {
      return;
    }

    setLoadingCandidates(prev => ({ ...prev, [sug.id]: true }));
    try {
      const orientation = project?.metadata?.aspectRatio === '9:16' ? 'vertical' : 'horizontal';
      const targetAspectRatio = project?.metadata?.aspectRatio || '16:9';

      const res = await fetch('/api/ai/editing/search-assets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          suggestionId: sug.id,
          query: {
            queries: sug.search?.queries || [sug.intent],
            mediaType: sug.search?.mediaType === 'image' ? 'image' : 'video',
            orientation,
          },
          targetDuration: sug.suggestedDuration || sug.duration || 4.5,
          intent: sug.intent,
          visualTreatment: sug.visualTreatment,
          targetAspectRatio,
          previouslyUsedAssetIds: Object.values(selectedCandidateMap),
          maxCandidates: 4,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to search stock media candidates');
      }

      if (data.isBrandAsset) {
        setBrandNotices(prev => ({ ...prev, [sug.id]: data.brandAssetNotice }));
      } else {
        const candidates = data.rankedAssets || data.candidates || [];
        setCandidatesMap(prev => ({ ...prev, [sug.id]: candidates }));
        if (candidates.length > 0) {
          setSelectedCandidateMap(prev => ({ ...prev, [sug.id]: candidates[0].item.id }));
        }
      }
    } catch (err: any) {
      console.error('[AIDirectorPlanPanel] Error finding stock candidates:', err);
      toast.error(err.message || 'Error finding stock candidates');
    } finally {
      setLoadingCandidates(prev => ({ ...prev, [sug.id]: false }));
    }
  };

  /**
   * Phase 2B Selection Handler:
   * STRICT GUARD: Does NOT modify the timeline. Marks candidate as selected for Phase 2C.
   */
  const handleSelectCandidate = (suggestionId: string, candidate: RankedStockCandidate) => {
    setSelectedCandidateMap(prev => ({ ...prev, [suggestionId]: candidate.item.id }));
    toast.success(
      isRtl ? `تم اختيار اللقطة (${candidate.score}% مطابقة) للمرحلة 2C` : `Selected candidate (${candidate.score}% match) for Phase 2C`,
      { icon: '🎬', duration: 2500 }
    );
  };

  const getSuggestionBadge = (type: EditSuggestion['type']) => {
    switch (type) {
      case 'visual_broll':
        return {
          icon: Film,
          label: isRtl ? 'لقطة B-Roll' : 'B-Roll',
          color: 'bg-cyan-500/15 text-cyan-400 border-cyan-500/30',
        };
      case 'sound_effect':
        return {
          icon: Volume2,
          label: isRtl ? 'مؤثر صوتي' : 'SFX',
          color: 'bg-purple-500/15 text-purple-400 border-purple-500/30',
        };
      case 'transition':
        return {
          icon: ArrowRightLeft,
          label: isRtl ? 'انتقال مشهد' : 'Transition',
          color: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
        };
      case 'pacing_cut':
        return {
          icon: Scissors,
          label: isRtl ? 'قص صمت' : 'Pacing Cut',
          color: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
        };
      case 'text_emphasis':
        return {
          icon: Type,
          label: isRtl ? 'نص بارز' : 'Text Hook',
          color: 'bg-pink-500/15 text-pink-400 border-pink-500/30',
        };
      default:
        return {
          icon: Sparkles,
          label: isRtl ? 'تحسين' : 'Edit',
          color: 'bg-blue-500/15 text-blue-400 border-blue-500/30',
        };
    }
  };

  return (
    <div className="h-full flex flex-col bg-studio-bg overflow-y-auto custom-scrollbar p-3 gap-3 text-studio-text select-none">
      {/* Top Banner & Control Bar */}
      <div className="bg-studio-panel border border-studio-border rounded-xl p-3 flex flex-col gap-2.5 shadow-sm">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-[#00A6FB]/15 border border-[#00A6FB]/30 flex items-center justify-center">
              <Sparkles className="w-4 h-4 text-[#00A6FB]" />
            </div>
            <div>
              <h3 className="text-xs font-bold text-studio-text flex items-center gap-1.5">
                {isRtl ? 'المخرج الذكي (Phase 1 & 2)' : 'AI Director (Phase 1 & 2)'}
                <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 font-medium">
                  {isRtl ? 'ستوك ذكي' : 'Stock Intelligence'}
                </span>
              </h3>
            </div>
          </div>

          {/* Density Selector */}
          <div className="flex items-center gap-1 bg-studio-bg p-0.5 rounded-lg border border-studio-border text-[10px]">
            {(['minimal', 'balanced', 'dynamic'] as const).map(d => (
              <button
                key={d}
                onClick={() => setDensity(d)}
                className={`px-2 py-1 rounded transition-colors capitalize ${
                  density === d
                    ? 'bg-[#00A6FB] text-white font-bold shadow-xs'
                    : 'text-studio-text-muted hover:text-studio-text'
                }`}
              >
                {d === 'minimal' ? (isRtl ? 'متحفظ' : 'Minimal') :
                 d === 'balanced' ? (isRtl ? 'متوازن' : 'Balanced') :
                 (isRtl ? 'نشط' : 'Dynamic')}
              </button>
            ))}
          </div>
        </div>

        {/* Action Button */}
        <button
          onClick={handleAnalyze}
          disabled={isLoading}
          className="w-full py-2 bg-[#00A6FB] hover:bg-[#0090DA] text-white font-bold text-xs rounded-lg transition-all flex items-center justify-center gap-2 shadow-xs disabled:opacity-50"
        >
          {isLoading ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>{isRtl ? 'جاري فحص السرد واللقطات...' : 'Analyzing narrative & footage...'}</span>
            </>
          ) : (
            <>
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{isRtl ? 'توليد خطة إخراجية ذكية' : 'Generate AI Editing Plan'}</span>
            </>
          )}
        </button>
      </div>

      {/* Plan Output Content */}
      {plan ? (
        <div className="flex flex-col gap-2.5">
          {/* Summary Metric Ribbon */}
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="bg-studio-panel border border-studio-border rounded-lg p-2 flex flex-col items-center">
              <span className="text-[10px] text-studio-text-muted">{isRtl ? 'إجمالي الاقتراحات' : 'Total Edits'}</span>
              <span className="text-base font-extrabold text-studio-text mt-0.5">{plan.summary.totalSuggestions}</span>
            </div>
            <div className="bg-studio-panel border border-studio-border rounded-lg p-2 flex flex-col items-center">
              <span className="text-[10px] text-cyan-400">{isRtl ? 'لقطات B-Roll' : 'B-Roll Shots'}</span>
              <span className="text-base font-extrabold text-cyan-400 mt-0.5">{plan.summary.brollCount}</span>
            </div>
            <div className="bg-studio-panel border border-studio-border rounded-lg p-2 flex flex-col items-center">
              <span className="text-[10px] text-emerald-400">{isRtl ? 'تغطية مرئية' : 'Coverage'}</span>
              <span className="text-base font-extrabold text-emerald-400 mt-0.5">{Math.round((plan.summary.estimatedCoverage ?? 0.65) * 100)}%</span>
            </div>
          </div>

          {/* Silence & Pacing Banner */}
          {(plan.summary.silencePointsIdentified ?? 0) > 0 && (
            <div className="bg-amber-500/10 border border-amber-500/20 rounded-lg p-2.5 flex items-center justify-between text-xs text-amber-300">
              <div className="flex items-center gap-2">
                <Scissors className="w-4 h-4 text-amber-400" />
                <span>
                  {isRtl 
                    ? `تم رصد ${plan.summary.silencePointsIdentified} نقطة صمت يمكن تهذيبها لتحسين وتيرة الفيديو` 
                    : `Detected ${plan.summary.silencePointsIdentified} pause points for pacing optimization`}
                </span>
              </div>
            </div>
          )}

          {/* List of Suggestions */}
          {plan.suggestions.length === 0 ? (
            <div className="bg-studio-panel border border-studio-border rounded-xl p-4 text-center text-xs text-studio-text-muted">
              {isRtl ? 'المشروع الحالي في حالة إخراجية مثالية.' : 'Current project already exhibits balanced editing pacing.'}
            </div>
          ) : (
            plan.suggestions.map((sug) => {
              const badge = getSuggestionBadge(sug.type);
              const BadgeIcon = badge.icon;
              const currentStatus = localStatuses[sug.id] || sug.status;

              return (
                <div
                  key={sug.id}
                  className={`bg-studio-panel border rounded-xl p-3 flex flex-col gap-2.5 transition-all ${
                    currentStatus === 'rejected' 
                      ? 'opacity-40 border-studio-border' 
                      : currentStatus === 'accepted'
                      ? 'border-emerald-500/40 bg-emerald-500/[0.03]'
                      : 'border-studio-border hover:border-studio-border-hover'
                  }`}
                >
                  {/* Card Header: Type Badge, Timing Pill, Priority */}
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${badge.color}`}>
                        <BadgeIcon className="w-3 h-3" />
                        {badge.label}
                      </span>
                      <span className="text-[10px] font-mono text-studio-text-muted bg-studio-bg px-1.5 py-0.5 rounded border border-studio-border flex items-center gap-1">
                        <Clock className="w-2.5 h-2.5" />
                        {sug.start.toFixed(1)}s (+{sug.duration.toFixed(1)}s)
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] font-medium text-studio-text-muted">
                        {Math.round(sug.confidence * 100)}%
                      </span>
                      {sug.priority === 'critical' && (
                        <span className="text-[9px] px-1 py-0.2 rounded bg-red-500/15 text-red-400 font-bold border border-red-500/30">
                          {isRtl ? 'حرج' : 'P0'}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Intent & Reason Presentation */}
                  <div>
                    {sug.type === 'visual_broll' ? (
                      <div className="flex flex-col gap-0.5">
                        <span className="text-[10px] font-bold text-[#00A6FB] uppercase tracking-wider">
                          {isRtl ? 'لقطة B-roll:' : 'B-roll:'}
                        </span>
                        <h4 className="text-xs font-bold text-studio-text leading-snug">
                          {sug.intent}
                        </h4>
                      </div>
                    ) : (
                      <h4 className="text-xs font-bold text-studio-text leading-snug">
                        {sug.intent}
                      </h4>
                    )}
                    <p className="text-[11px] text-studio-text-muted leading-relaxed mt-1">
                      {sug.reason}
                    </p>
                  </div>

                  {/* Search Concepts Tags */}
                  {sug.search?.queries && sug.search.queries.length > 0 && (
                    <div className="flex flex-wrap gap-1 mt-0.5">
                      {sug.search.queries.map((q, qIdx) => (
                        <span
                          key={qIdx}
                          className="text-[9px] px-1.5 py-0.5 rounded bg-studio-bg border border-studio-border text-studio-text-muted"
                        >
                          #{q}
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Phase 2B: Candidate Presentation / Sponsor Asset Notice */}
                  {sug.type === 'visual_broll' && (
                    <div className="mt-1 flex flex-col gap-1.5">
                      {sug.assetSource === 'brand_asset' || sug.assetSource === 'existing_project_asset' ? (
                        <div className="bg-amber-500/10 border border-amber-500/25 rounded-lg p-2 flex items-center gap-2 text-[11px] text-amber-300">
                          <Shield className="w-4 h-4 text-amber-400 shrink-0" />
                          <div>
                            <span className="font-semibold block">{isRtl ? 'هوية الراعي / العلامة التجارية' : 'Sponsor / Brand Identity Asset'}</span>
                            <span className="text-[10px] text-amber-300/80 block">
                              {isRtl 
                                ? 'يتم تطبيق الشعار الرسمي للشركة من أصول المشروع (تم تخطي البحث في ستوك فيديو تلقائياً)' 
                                : 'Uses official company logo from project assets (stock media search skipped).'}
                            </span>
                          </div>
                        </div>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => handleToggleCandidates(sug)}
                            className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-studio-bg hover:bg-studio-panel-header border border-studio-border text-[11px] text-studio-text-muted hover:text-studio-text transition-colors"
                          >
                            <span className="flex items-center gap-1.5 font-medium">
                              <Search className="w-3 h-3 text-[#00A6FB]" />
                              {isRtl ? 'عرض لقطات ستوك المقترحة (Phase 2B)' : 'Stock Media Candidates (Phase 2B)'}
                              {candidatesMap[sug.id]?.length > 0 && (
                                <span className="px-1.5 py-0.2 rounded-full bg-[#00A6FB]/20 text-[#00A6FB] text-[9px] font-bold">
                                  {candidatesMap[sug.id].length}
                                </span>
                              )}
                            </span>
                            {expandedCandidates[sug.id] ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                          </button>

                          {expandedCandidates[sug.id] && (
                            <div className="flex flex-col gap-2 p-2 bg-studio-bg/60 rounded-xl border border-studio-border">
                              {loadingCandidates[sug.id] ? (
                                <div className="flex items-center justify-center py-4 gap-2 text-xs text-studio-text-muted">
                                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#00A6FB]" />
                                  <span>{isRtl ? 'جاري جلب وترتيب أفضل اللقطات...' : 'Searching and ranking stock candidates...'}</span>
                                </div>
                              ) : brandNotices[sug.id] ? (
                                <div className="text-[11px] text-amber-300 p-2 bg-amber-500/10 rounded-lg border border-amber-500/20">
                                  {brandNotices[sug.id]}
                                </div>
                              ) : (candidatesMap[sug.id] || []).length === 0 ? (
                                <div className="text-center py-3 text-[11px] text-studio-text-muted">
                                  {isRtl ? 'لم يتم العثور على لقطات مطابقة.' : 'No stock candidates found.'}
                                </div>
                              ) : (
                                <div className="flex flex-col gap-2">
                                  {candidatesMap[sug.id].map((candidate) => {
                                    const isSelected = selectedCandidateMap[sug.id] === candidate.item.id;
                                    const resText = `${candidate.item.width || 1920}x${candidate.item.height || 1080}`;
                                    const durationText = candidate.item.duration ? `${candidate.item.duration.toFixed(1)}s` : 'Static';

                                    return (
                                      <div
                                        key={candidate.item.id}
                                        className={`rounded-lg border p-2 flex flex-col gap-2 transition-all ${
                                          isSelected
                                            ? 'bg-[#00A6FB]/10 border-[#00A6FB] ring-1 ring-[#00A6FB]'
                                            : 'bg-studio-panel border-studio-border hover:border-studio-border-hover'
                                        }`}
                                      >
                                        <div className="flex items-start gap-2.5">
                                          {/* [Thumbnail] */}
                                          <div className="relative w-28 aspect-video rounded-md overflow-hidden bg-black/50 shrink-0">
                                            <img
                                              src={candidate.item.thumbnailUrl}
                                              alt={candidate.item.title}
                                              className="w-full h-full object-cover"
                                            />
                                            <div className="absolute bottom-1 left-1 bg-black/80 px-1 py-0.2 rounded text-[8px] font-mono text-white">
                                              {durationText}
                                            </div>
                                            {isSelected && (
                                              <div className="absolute top-1 right-1 bg-[#00A6FB] rounded-full p-0.5 shadow">
                                                <CheckCircle2 className="w-3.5 h-3.5 text-white" />
                                              </div>
                                            )}
                                          </div>

                                          {/* Candidate Details & Scores */}
                                          <div className="flex-1 min-w-0 flex flex-col justify-between">
                                            <div>
                                              <div className="flex items-center justify-between gap-1">
                                                <span className="text-[11px] font-bold text-studio-text truncate">
                                                  {candidate.item.title}
                                                </span>
                                                <span className="text-[10px] font-extrabold text-emerald-400 bg-emerald-500/10 px-1.5 py-0.5 rounded border border-emerald-500/20 shrink-0">
                                                  Score: {candidate.score}
                                                </span>
                                              </div>

                                              <div className="flex items-center gap-2 text-[10px] text-studio-text-muted mt-1 font-mono">
                                                <span>Duration: {durationText}</span>
                                                <span>•</span>
                                                <span>{resText}</span>
                                              </div>

                                              {/* Pixabay Source Attribution Requirement */}
                                              <div className="flex items-center gap-1 mt-1 text-[9px] text-studio-text-muted">
                                                <span>Source:</span>
                                                <a
                                                  href={candidate.item.sourcePageUrl}
                                                  target="_blank"
                                                  rel="noreferrer"
                                                  className="text-[#00A6FB] hover:underline flex items-center gap-0.5"
                                                  title="Pixabay Terms: View asset on Pixabay"
                                                >
                                                  Pixabay <ExternalLink className="w-2.5 h-2.5" />
                                                </a>
                                              </div>
                                            </div>

                                            {/* Action Buttons: [Preview] [Use This] */}
                                            <div className="flex items-center gap-2 mt-2 pt-1 border-t border-studio-border/40">
                                              <button
                                                type="button"
                                                onClick={() => setPreviewCandidate(candidate)}
                                                className="px-2 py-0.5 text-[10px] rounded bg-studio-bg hover:bg-studio-panel-header border border-studio-border text-studio-text flex items-center gap-1 transition-colors"
                                              >
                                                <Eye className="w-3 h-3 text-[#00A6FB]" />
                                                {isRtl ? 'معاينة' : 'Preview'}
                                              </button>

                                              <button
                                                type="button"
                                                onClick={() => handleSelectCandidate(sug.id, candidate)}
                                                className={`px-2.5 py-0.5 text-[10px] font-semibold rounded transition-all flex items-center gap-1 ${
                                                  isSelected
                                                    ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                                                    : 'bg-[#00A6FB] hover:bg-[#0090DA] text-white'
                                                }`}
                                              >
                                                {isSelected ? (
                                                  <>
                                                    <Check className="w-3 h-3" />
                                                    {isRtl ? 'تم الاختيار (Phase 2C)' : 'Selected for Phase 2C'}
                                                  </>
                                                ) : (
                                                  <>
                                                    <Check className="w-3 h-3" />
                                                    {isRtl ? 'استخدم هذا' : 'Use This'}
                                                  </>
                                                )}
                                              </button>
                                            </div>
                                          </div>
                                        </div>

                                        {/* Match Reasons */}
                                        {candidate.matchReasons.length > 0 && (
                                          <div className="text-[9px] text-studio-text-muted/80 bg-studio-bg px-2 py-1 rounded border border-studio-border/40 italic">
                                            {candidate.matchReasons.join(' • ')}
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  )}

                  {/* Card Action Controls */}
                  <div className="flex items-center justify-between pt-1 border-t border-studio-border/50">
                    <div className="flex items-center gap-1.5 text-[10px] text-studio-text-muted">
                      {currentStatus === 'accepted' ? (
                        <span className="text-emerald-400 font-semibold flex items-center gap-1">
                          <Check className="w-3 h-3" />
                          {isRtl ? 'تم القبول (المرحلة 1)' : 'Accepted (Phase 1)'}
                        </span>
                      ) : currentStatus === 'rejected' ? (
                        <span className="text-red-400 font-semibold flex items-center gap-1">
                          <X className="w-3 h-3" />
                          {isRtl ? 'مستبعد' : 'Dismissed'}
                        </span>
                      ) : (
                        <span className="text-studio-text-muted/70 flex items-center gap-1">
                          <ShieldCheck className="w-3 h-3 text-[#00A6FB]" />
                          {isRtl ? 'المرحلة 1: اقتراحات' : 'Phase 1: Suggestions'}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => handleReject(sug.id)}
                        disabled={currentStatus === 'rejected'}
                        className="px-2 py-1 text-[10px] text-studio-text-muted hover:text-red-400 hover:bg-red-500/10 rounded transition-colors border border-transparent hover:border-red-500/20"
                        title={isRtl ? 'استبعاد الاقتراح' : 'Dismiss'}
                      >
                        {isRtl ? 'استبعاد' : 'Reject'}
                      </button>

                      <button
                        onClick={() => handleAccept(sug.id)}
                        disabled={currentStatus === 'accepted'}
                        className={`px-2.5 py-1 text-[10px] font-semibold rounded transition-all flex items-center gap-1 ${
                          currentStatus === 'accepted'
                            ? 'bg-emerald-500/20 text-emerald-400 cursor-default'
                            : 'bg-[#00A6FB]/15 hover:bg-[#00A6FB]/25 text-[#00A6FB] border border-[#00A6FB]/30'
                        }`}
                      >
                        <Check className="w-3 h-3" />
                        {isRtl ? 'قبول' : 'Accept'}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      ) : (
        /* Initial Onboarding View */
        <div className="bg-studio-panel border border-studio-border rounded-xl p-5 text-center flex flex-col items-center justify-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-[#00A6FB]/15 border border-[#00A6FB]/30 flex items-center justify-center text-[#00A6FB]">
            <Film className="w-6 h-6" />
          </div>
          <div>
            <h4 className="text-xs font-bold text-studio-text">
              {isRtl ? 'المخرج الذكي للتحرير (Phase 1 & 2)' : 'AI Video Editing Director (Phase 1 & 2)'}
            </h4>
            <p className="text-[11px] text-studio-text-muted leading-relaxed mt-1 max-w-xs">
              {isRtl 
                ? 'تحليل إخراجي شامل مع جلب وترتيب لقطات ستوك ميديا بدقة عبر Phase 2A & 2B دون أي تعديل على التايم لاين.'
                : 'Comprehensive narrative analysis and intelligent stock media retrieval & ranking via Phase 2A & 2B with zero timeline mutation.'}
            </p>
          </div>
          <button
            onClick={handleAnalyze}
            disabled={isLoading}
            className="px-4 py-2 bg-[#00A6FB] hover:bg-[#0090DA] text-white font-bold text-xs rounded-lg transition-colors flex items-center gap-1.5 shadow-sm"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            {isRtl ? 'بدء الفحص وتوليد الاقتراحات' : 'Start Director Analysis'}
          </button>
        </div>
      )}

      {/* Interactive Stock Preview Modal (Portaled directly to document.body to escape sidebar clipping) */}
      {previewCandidate && typeof document !== 'undefined' && createPortal(
        <div 
          className="fixed inset-0 z-[99999] bg-black/85 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-200"
          onClick={() => setPreviewCandidate(null)}
        >
          <div 
            className="bg-studio-panel border border-studio-border rounded-2xl max-w-2xl w-full overflow-hidden shadow-2xl flex flex-col relative animate-in zoom-in-95 duration-150 mx-4"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between p-3.5 border-b border-studio-border bg-studio-panel-header/50">
              <span className="text-xs font-bold text-studio-text truncate max-w-md">
                {previewCandidate.item.title}
              </span>
              <button 
                onClick={() => setPreviewCandidate(null)}
                className="text-studio-text-muted hover:text-white p-1 rounded-md transition-colors hover:bg-white/10"
                title={isRtl ? 'إغلاق المعاينة' : 'Close preview (Esc)'}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="relative aspect-video bg-black flex items-center justify-center overflow-hidden">
              {previewCandidate.item.mediaType === 'video' ? (
                <video 
                  src={previewCandidate.item.previewUrl || previewCandidate.item.downloadUrl} 
                  controls 
                  autoPlay 
                  loop 
                  className="w-full h-full object-contain"
                />
              ) : (
                <img 
                  src={previewCandidate.item.previewUrl || previewCandidate.item.downloadUrl} 
                  alt={previewCandidate.item.title}
                  className="w-full h-full object-contain"
                />
              )}
            </div>

            <div className="p-3.5 flex flex-col gap-2.5 bg-studio-bg/70">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/20">
                  Score: {previewCandidate.score} / 100
                </span>
                <span className="text-studio-text-muted font-mono text-[11px]">
                  {previewCandidate.item.duration ? `${previewCandidate.item.duration}s` : 'Static'} • {previewCandidate.item.width}x{previewCandidate.item.height}
                </span>
              </div>

              {previewCandidate.matchReasons.length > 0 && (
                <div className="text-[11px] text-studio-text-muted bg-studio-panel/60 p-2 rounded-lg border border-studio-border/60">
                  {previewCandidate.matchReasons.join(' • ')}
                </div>
              )}

              <div className="flex items-center justify-between pt-2 border-t border-studio-border/60">
                <a
                  href={previewCandidate.item.sourcePageUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs text-[#00A6FB] hover:underline flex items-center gap-1 font-medium"
                >
                  Source: Pixabay <ExternalLink className="w-3 h-3" />
                </a>

                <button
                  onClick={() => {
                    toast.success(isRtl ? 'تم اختيار اللقطة للمرحلة 2C' : 'Candidate marked for Phase 2C');
                    setPreviewCandidate(null);
                  }}
                  className="px-3.5 py-1.5 bg-[#00A6FB] hover:bg-[#0090DA] text-white text-xs font-bold rounded-lg transition-colors flex items-center gap-1.5 shadow-sm"
                >
                  <Check className="w-3.5 h-3.5" />
                  {isRtl ? 'استخدم هذا (Phase 2C)' : 'Use This (Phase 2C)'}
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
