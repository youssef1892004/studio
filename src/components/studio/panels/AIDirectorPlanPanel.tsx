import React, { useState, useEffect } from 'react';
import { 
  Film, Sparkles, Volume2, ArrowRightLeft, Scissors, Type, 
  Check, X, Loader2, Play, Sliders, ShieldCheck, Clock, 
  Layers, AlertCircle, Info, RefreshCw, Search, ChevronDown, 
  ChevronUp, ExternalLink, CheckCircle2, Shield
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

  // Restore stored plan from localStorage if available
  useEffect(() => {
    if (typeof window !== 'undefined' && project?.id) {
      try {
        const stored = localStorage.getItem(`muejam_edit_plan_${project.id}`);
        if (stored) {
          setPlan(JSON.parse(stored));
        }
      } catch (e) {}
    }
  }, [project?.id]);

  const handleAnalyze = async () => {
    setIsLoading(true);
    const toastId = toast.loading(
      isRtl ? 'المخرج الذكي يحلل النص والتوقيتات...' : 'AI Director analyzing narrative & timing signals...'
    );

    try {
      const transcriptInfo = resolveTranscript(project, videoTrackItems);

      const response = await fetch('/api/ai/editing/analyze-plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: project?.id,
          project,
          videoTrackItems,
          transcriptText: transcriptInfo.text || '',
          transcriptSegments: transcriptInfo.segments || [],
          density,
          mode: 'suggest',
        }),
      });

      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.error || 'Failed to generate plan');
      }

      setPlan(data.plan);
      if (typeof window !== 'undefined' && project?.id) {
        localStorage.setItem(`muejam_edit_plan_${project.id}`, JSON.stringify(data.plan));
      }
      toast.success(
        isRtl ? `تم توليد ${data.plan.suggestions.length} اقتراح إخراجي بدقة` : `Generated ${data.plan.suggestions.length} editorial suggestions`,
        { id: toastId }
      );
    } catch (err: any) {
      console.error('[AIDirectorPlanPanel] Analysis error:', err);
      toast.error(err.message || 'Failed to analyze project', { id: toastId });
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
      const res = await fetch('/api/ai/editing/search-candidates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          suggestion: sug,
          targetAspectRatio: project?.metadata?.aspectRatio || '16:9',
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
        setCandidatesMap(prev => ({ ...prev, [sug.id]: data.candidates || [] }));
        if (data.candidates && data.candidates.length > 0) {
          setSelectedCandidateMap(prev => ({ ...prev, [sug.id]: data.candidates[0].item.id }));
        }
      }
    } catch (err: any) {
      console.error('[AIDirectorPlanPanel] Error finding stock candidates:', err);
      toast.error(err.message || 'Error finding stock candidates');
    } finally {
      setLoadingCandidates(prev => ({ ...prev, [sug.id]: false }));
    }
  };

  const handleSelectCandidate = (suggestionId: string, candidateId: string) => {
    setSelectedCandidateMap(prev => ({ ...prev, [suggestionId]: candidateId }));
    toast.success(
      isRtl ? 'تم تحديد لقطة الستوك المفضلة' : 'Preferred stock candidate selected',
      { icon: '🎬', duration: 2000 }
    );
  };

  const getTypeBadge = (type: EditSuggestion['type']) => {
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
                {isRtl ? 'المخرج الذكي (Phase 1)' : 'AI Director (Phase 1)'}
                <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 font-medium">
                  {isRtl ? 'ذكاء السرد' : 'Intelligence Engine'}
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
          className="w-full py-2 px-3 bg-gradient-to-r from-[#00A6FB] to-[#0080C0] hover:brightness-110 disabled:opacity-50 text-white font-bold text-xs rounded-lg transition-all flex items-center justify-center gap-2 shadow-sm"
        >
          {isLoading ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>{isRtl ? 'جاري تحليل السرد والتوقيتات...' : 'Analyzing Project Signals...'}</span>
            </>
          ) : (
            <>
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>{isRtl ? 'توليد خطة المونتاج الذكية' : 'Generate AI Edit Plan'}</span>
            </>
          )}
        </button>
      </div>

      {/* Plan Summary Metrics */}
      {plan && (
        <div className="grid grid-cols-4 gap-1.5 bg-studio-panel/70 border border-studio-border rounded-xl p-2.5 text-center">
          <div className="flex flex-col">
            <span className="text-base font-bold text-[#00A6FB]">{plan.summary.totalSuggestions}</span>
            <span className="text-[9px] text-studio-text-muted">{isRtl ? 'اقتراحات' : 'Total'}</span>
          </div>
          <div className="flex flex-col">
            <span className="text-base font-bold text-cyan-400">{plan.summary.brollCount}</span>
            <span className="text-[9px] text-studio-text-muted">{isRtl ? 'B-Roll' : 'B-Roll'}</span>
          </div>
          <div className="flex flex-col">
            <span className="text-base font-bold text-purple-400">{plan.summary.sfxCount}</span>
            <span className="text-[9px] text-studio-text-muted">{isRtl ? 'مؤثرات' : 'SFX'}</span>
          </div>
          <div className="flex flex-col">
            <span className="text-base font-bold text-emerald-400">{plan.summary.transitionCount}</span>
            <span className="text-[9px] text-studio-text-muted">{isRtl ? 'انتقالات' : 'Transitions'}</span>
          </div>
        </div>
      )}

      {/* Suggestions List */}
      {plan ? (
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between px-1">
            <span className="text-[11px] font-bold text-studio-text flex items-center gap-1.5">
              <Sliders className="w-3 h-3 text-[#00A6FB]" />
              {isRtl ? 'اقتراحات التحرير الإخراجية' : 'Editorial Suggestions'}
            </span>
            <span className="text-[10px] text-studio-text-muted">
              {isRtl ? `${plan.scenes.length} مشاهد سردية` : `${plan.scenes.length} semantic scenes`}
            </span>
          </div>

          {plan.suggestions.length === 0 ? (
            <div className="bg-studio-panel border border-studio-border rounded-xl p-6 text-center text-xs text-studio-text-muted">
              {isRtl 
                ? 'لم يتم رصد فجوات تحريرية حرجة. التايم لاين الحالي متوازن جيداً.' 
                : 'No critical editing gaps detected. Current timeline coverage is balanced.'}
            </div>
          ) : (
            plan.suggestions.map((sug) => {
              const badge = getTypeBadge(sug.type);
              const BadgeIcon = badge.icon;
              const currentStatus = localStatuses[sug.id] || sug.status;

              return (
                <div
                  key={sug.id}
                  className={`bg-studio-panel border rounded-xl p-3 flex flex-col gap-2 transition-all ${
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

                  {/* Intent & Reason */}
                  <div>
                    <h4 className="text-xs font-bold text-studio-text leading-snug">
                      {sug.intent}
                    </h4>
                    <p className="text-[11px] text-studio-text-muted leading-relaxed mt-1">
                      {sug.reason}
                    </p>
                  </div>

                  {/* Search Concepts Tags */}
                  {sug.search.queries.length > 0 && (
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
                                <div className="grid grid-cols-2 gap-2">
                                  {candidatesMap[sug.id].map((candidate) => {
                                    const isSelected = selectedCandidateMap[sug.id] === candidate.item.id;
                                    return (
                                      <div
                                        key={candidate.item.id}
                                        onClick={() => handleSelectCandidate(sug.id, candidate.item.id)}
                                        className={`group relative rounded-lg border p-1.5 flex flex-col gap-1 cursor-pointer transition-all ${
                                          isSelected
                                            ? 'bg-[#00A6FB]/10 border-[#00A6FB] ring-1 ring-[#00A6FB]'
                                            : 'bg-studio-panel border-studio-border hover:border-studio-border-hover'
                                        }`}
                                      >
                                        {/* Thumbnail with duration / score overlay */}
                                        <div className="relative aspect-video rounded-md overflow-hidden bg-black/40">
                                          <img
                                            src={candidate.item.thumbnailUrl}
                                            alt={candidate.item.title}
                                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                                          />
                                          <div className="absolute top-1 left-1 bg-black/70 backdrop-blur-sm px-1 py-0.2 rounded text-[8px] font-mono text-white flex items-center gap-0.5">
                                            {candidate.item.duration ? `${candidate.item.duration}s` : 'IMG'}
                                          </div>
                                          <div className="absolute top-1 right-1 bg-emerald-500/80 backdrop-blur-sm px-1 py-0.2 rounded text-[8px] font-bold text-white">
                                            {Math.round(candidate.score * 100)}% Match
                                          </div>
                                          {isSelected && (
                                            <div className="absolute inset-0 bg-[#00A6FB]/20 flex items-center justify-center">
                                              <CheckCircle2 className="w-5 h-5 text-white drop-shadow-md" />
                                            </div>
                                          )}
                                        </div>

                                        {/* Title & External Link */}
                                        <div className="flex items-start justify-between gap-1 mt-0.5">
                                          <span className="text-[10px] font-medium text-studio-text line-clamp-1">
                                            {candidate.item.title}
                                          </span>
                                          <a
                                            href={candidate.item.sourcePageUrl}
                                            target="_blank"
                                            rel="noreferrer"
                                            onClick={(e) => e.stopPropagation()}
                                            className="text-studio-text-muted hover:text-[#00A6FB]"
                                            title={isRtl ? 'عرض المصدر على Pixabay' : 'View on Pixabay'}
                                          >
                                            <ExternalLink className="w-2.5 h-2.5" />
                                          </a>
                                        </div>

                                        {/* Primary Match Reason */}
                                        {candidate.matchReasons.length > 0 && (
                                          <span className="text-[9px] text-studio-text-muted/80 line-clamp-1 italic">
                                            • {candidate.matchReasons[0]}
                                          </span>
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
                          {isRtl ? 'المرحلة 1: ذكاء فقط' : 'Phase 1: Suggestions'}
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
              {isRtl ? 'المخرج الذكي للتحرير (Phase 1)' : 'AI Video Editing Director (Phase 1)'}
            </h4>
            <p className="text-[11px] text-studio-text-muted leading-relaxed mt-1 max-w-xs">
              {isRtl 
                ? 'يقوم بتحليل النص التراكمي، الفواصل الزمنية، وتغطية المشاهد لتوليد اقتراحات تحريرية حكيمة ومبررة بدون التعديل المباشر على التايم لاين.'
                : 'Analyzes transcript timing, silence cadence, and visual coverage to generate reasoned editorial suggestions without mutating your timeline.'}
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
    </div>
  );
}
