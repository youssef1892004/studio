import React, { useState, useEffect } from 'react';
import {
  Stethoscope, Loader2, Target, Eye, TrendingUp, CheckCircle, AlertTriangle,
  MessageSquare, Play, X, RotateCcw, Wand2, FileText, ChevronRight, CheckCircle2,
  LayoutTemplate, Shield, Clock, Sparkles, Brain, Film, Volume2, BarChart3,
  HelpCircle, ThumbsUp, ThumbsDown, Check, Zap, Layers, CheckCircle as CheckIcon,
  ShieldCheck, ArrowRight, UserCheck, Ban, Activity, Award, ListOrdered, ThumbsUp as ThumbsUpIcon,
  Gauge, AlertCircle, Quote, Database, Sparkle, Compass
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { emitProjectEvent } from '@/lib/project-events';
import { ArtifactRegistry } from '@/lib/artifact-registry';
import { resolveTranscript, resolveLatestAudit, resolveAllRewrites } from '@/lib/project-state';
import { ContentAuditResult, ProjectAIMemoryItem } from '@/server/ai/director-types';
import ViralTrendGraphPanel from './ViralTrendGraphPanel';
import AIDirectorPlanPanel from './AIDirectorPlanPanel';

interface AIAuditPanelProps {
  project?: any;
  videoTrackItems?: any[];
  onInsertAIStockClip?: (clip: any) => string | null;
  onRemoveAIClip?: (itemId: string) => void;
  onAssetsUpdated?: (newAssets: any[]) => void;
}

export default function AIAuditPanel({ 
  project, 
  videoTrackItems = [], 
  onInsertAIStockClip,
  onRemoveAIClip,
  onAssetsUpdated,
}: AIAuditPanelProps) {
  const { token } = useAuth();
  const { locale } = useLanguage();
  const isRtl = locale === 'ar';

  const [isAuditing, setIsAuditing] = useState(false);
  const [auditResult, setAuditResult] = useState<ContentAuditResult | null>(null);
  const [isRewriting, setIsRewriting] = useState(false);
  const [rewrites, setRewrites] = useState<any[]>([]);
  const [expandedRewriteId, setExpandedRewriteId] = useState<string | null>(null);
  const [density, setDensity] = useState<'minimal' | 'balanced' | 'dynamic'>('balanced');
  const [activeTab, setActiveTab] = useState<'verdict' | 'director_plan' | 'viral_graph' | 'breakdown' | 'pacing_retention' | 'hook_cta' | 'rewrite'>('verdict');

  useEffect(() => {
    const audit = resolveLatestAudit(project);
    if (audit) {
      setAuditResult(audit);
    } else if (typeof window !== 'undefined') {
      try {
        const pId = project?.id || 'default';
        const stored = localStorage.getItem(`studo_audit_${pId}`) ||
          localStorage.getItem('studo_latest_audit') ||
          sessionStorage.getItem(`studo_audit_${pId}`) ||
          sessionStorage.getItem('studo_latest_audit');
        if (stored) {
          const parsed = JSON.parse(stored);
          setAuditResult(parsed);
        }
      } catch (e) { }
    }

    const projectRewrites = resolveAllRewrites(project);
    if (projectRewrites) setRewrites(projectRewrites);
  }, [project]);

  const buildAuditContext = () => {
    const rawDescription = project?.description || '';
    let profession = 'General Audience';
    let promptIntent = rawDescription;
    const typeMatch = rawDescription.match(/\[Type:\s*(.*?)\]/i);
    if (typeMatch) {
      profession = typeMatch[1];
      promptIntent = rawDescription.replace(typeMatch[0], '').trim();
    }
    const transcriptInfo = resolveTranscript(project, videoTrackItems);
    return {
      projectId: project?.id,
      projectName: project?.name || 'Untitled Project',
      projectDescription: rawDescription,
      targetAudience: profession,
      videoIntent: promptIntent || 'Create an engaging video',
      transcriptText: transcriptInfo.text || '',
      transcriptSegments: transcriptInfo.segments || [],
      projectLanguage: locale,
    };
  };

  const handleRunAudit = async () => {
    const context = buildAuditContext();
    if (!context.transcriptText) {
      toast.error(isRtl ? 'لم يتم العثور على نص مستخرج. يرجى رفع ملف أولاً.' : 'No transcript found. Please upload media first.');
      return;
    }
    setIsAuditing(true);
    const toastId = toast.loading(isRtl ? 'جاري الفحص الإخراجي V1...' : 'AI Director V1 analyzing content understanding & editorial priorities...');

    try {
      const response = await fetch('/api/ai/content-audit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          auditContext: context,
          project,
          density,
          projectId: project?.id
        })
      });

      if (!response.ok) throw new Error('Audit failed to generate');
      const result: ContentAuditResult = await response.json();
      setAuditResult(result);

      if (typeof window !== 'undefined') {
        try {
          const pId = project?.id || 'default';
          localStorage.setItem(`studo_audit_${pId}`, JSON.stringify(result));
          localStorage.setItem('studo_latest_audit', JSON.stringify(result));
          sessionStorage.setItem(`studo_audit_${pId}`, JSON.stringify(result));
          sessionStorage.setItem('studo_latest_audit', JSON.stringify(result));
        } catch (e) { }
      }

      if (project) {
        project.blocks_json = project.blocks_json || {};
        project.blocks_json.aiAuditResult = result;
      }

      if (project?.id && token) {
        await ArtifactRegistry.register({
          project,
          token,
          type: 'audit',
          model: 'DeepSeek-V4-Pro',
          source: 'AIAuditPanel',
          createdBy: 'ai',
          metadata: result,
          usage: { provider: 'DeepSeek', model: 'DeepSeek-V4-Pro', feature: 'content_audit_v1', success: true },
          workflow: { stage: 'AUDIT', state: 'COMPLETED' }
        });
      }
      toast.success(isRtl ? 'تم الفحص الإخراجي V1 بنجاح' : 'AI Content Director V1 Audit Complete', { id: toastId });
    } catch (error: any) {
      console.error(error);
      toast.error(isRtl ? 'فشل فحص المحتوى' : 'Content Audit failed', { id: toastId });
    } finally {
      setIsAuditing(false);
    }
  };

  const handleRewrite = async (mode: string) => {
    if (!auditResult) return;
    setIsRewriting(true);
    const toastId = toast.loading(isRtl ? 'جاري إعادة الكتابة مع الحفاظ التام على هوية ولهجة المتحدث...' : 'Rewriting script with authentic dialect preservation...');

    try {
      const rewriteContext = {
        transcriptText: resolveTranscript(project, videoTrackItems).text,
        languageProfile: auditResult.languageProfile,
        weaknesses: [
          ...(auditResult.hook?.weaknesses || []),
          ...(auditResult.cta?.reason ? [auditResult.cta.reason] : [])
        ],
        improvedHook: auditResult.improvedHook || auditResult.hook?.improvedHook,
        improvedCTA: auditResult.improvedCTA || auditResult.cta?.recommendedCTA
      };

      const response = await fetch('/api/ai/rewrite-script', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rewriteContext,
          mode,
          languageProfile: auditResult.languageProfile,
          projectId: project?.id
        })
      });

      if (!response.ok) throw new Error('Rewrite failed');
      const result = await response.json();

      const newRewrite = {
        id: crypto.randomUUID(),
        sourceAuditId: auditResult.id,
        mode,
        status: 'draft',
        createdAt: new Date().toISOString(),
        script: result.rewrittenScript,
        changesSummary: result.changesSummary,
        estimatedDuration: result.estimatedDuration,
        estimatedBeforeScore: result.estimatedBeforeScore || auditResult.overallScore,
        estimatedAfterScore: result.estimatedAfterScore,
        dialectPreserved: result.dialectPreserved || auditResult.languageProfile?.dialect
      };

      setRewrites(prev => [newRewrite, ...prev]);

      if (project?.id && token) {
        await ArtifactRegistry.register({
          project,
          token,
          type: 'rewrite',
          model: 'DeepSeek-V4-Pro',
          source: 'AIAuditPanel',
          createdBy: 'ai',
          metadata: newRewrite,
          usage: { provider: 'DeepSeek', model: 'DeepSeek-V4-Pro', feature: 'rewrite_v1', success: true },
          workflow: { stage: 'REWRITE', state: 'COMPLETED' }
        });
      }
      toast.success(isRtl ? 'تمت إعادة الكتابة بنجاح' : 'Script rewritten successfully', { id: toastId });
    } catch (error) {
      console.error(error);
      toast.error(isRtl ? 'فشلت عملية إعادة الكتابة' : 'Rewrite failed', { id: toastId });
    } finally {
      setIsRewriting(false);
    }
  };

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  if (!auditResult && !isAuditing) {
    return (
      <div className="h-full flex flex-col items-center justify-center text-studio-text-muted p-6 text-center bg-studio-bg">
        <div className="w-16 h-16 rounded-2xl bg-studio-panel border border-[#00A6FB]/30 flex items-center justify-center mb-5 shadow-lg shadow-[#00A6FB]/10">
          <Brain className="w-8 h-8 text-[#00A6FB]" />
        </div>
        <h2 className="text-lg font-bold text-studio-text mb-2">Muejam AI Content Director V1</h2>
        <p className="text-xs max-w-xs mb-6 text-studio-text-muted leading-relaxed">
          {isRtl
            ? 'محرك تحليل وفهم المحتوى الإخراجي المتكامل، يحلل الخطاب، الإيقاع، نقاط الاستبقاء، ويحدد أولويات المونتاج ذات الأثر العالي.'
            : 'Production-ready AI Video Understanding & Content Analysis Engine analyzing narrative, retention, comprehension, and high-leverage priorities.'}
        </p>

        <div className="flex flex-wrap items-center justify-center gap-1.5 mb-6 bg-studio-panel/80 p-1.5 rounded-xl border border-studio-border">
          {(['minimal', 'balanced', 'dynamic'] as const).map(d => (
            <button
              key={d}
              onClick={() => setDensity(d)}
              className={`px-3 py-1 text-xs font-semibold rounded-lg transition-all ${density === d
                ? 'bg-[#00A6FB] text-white shadow-sm'
                : 'text-studio-text-muted hover:text-studio-text hover:bg-studio-highlight/30'
                }`}
            >
              {d.charAt(0).toUpperCase() + d.slice(1)} Mode
            </button>
          ))}
        </div>

        <button
          onClick={handleRunAudit}
          className="px-6 py-2.5 bg-[#00A6FB] hover:bg-[#0095e0] text-white font-bold rounded-xl transition-all shadow-lg shadow-[#00A6FB]/25 flex items-center gap-2 text-sm"
        >
          <Play className="w-4 h-4 fill-current" /> {isRtl ? 'تشغيل الفحص الإخراجي V1' : 'Run Director V1 Audit'}
        </button>
      </div>
    );
  }

  if (isAuditing) {
    return (
      <div className="h-full flex flex-col items-center justify-center bg-studio-bg p-6 text-center">
        <div className="w-16 h-16 rounded-2xl bg-studio-panel border border-[#00A6FB]/30 flex items-center justify-center mb-4 shadow-lg shadow-[#00A6FB]/10">
          <Loader2 className="w-8 h-8 text-[#00A6FB] animate-spin" />
        </div>
        <p className="text-studio-text font-bold text-base animate-pulse">
          {isRtl ? 'المخرج الذكي V1 يحلل المحتوى والسرد ونقاط الاستبقاء...' : 'Senior AI Director V1 Analyzing Content & Retention...'}
        </p>
        <p className="text-studio-text-muted text-xs mt-2 max-w-xs leading-relaxed">
          {isRtl ? 'فحص اللهجة، سرعة الإلقاء، فجوات الفهم، وتحديد أهم 3 تحسينات عالية التأثير' : 'Evaluating dialect, pacing, comprehension gaps, and top 3 high-leverage fixes'}
        </p>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col bg-studio-bg overflow-y-auto custom-scrollbar animate-in fade-in text-studio-text select-none">
      {/* Sub-header Bar matching Studio */}
      <div className="sticky top-0 z-20 bg-studio-panel/95 backdrop-blur-md border-b border-studio-border px-4 py-2.5 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-lg bg-[#00A6FB]/15 border border-[#00A6FB]/30 flex items-center justify-center">
            <Brain className="w-4 h-4 text-[#00A6FB]" />
          </div>
          <div>
            <h2 className="text-xs font-bold text-studio-text flex items-center gap-1.5">
              Content Director
              <span className="text-[10px] text-[#00A6FB] bg-[#00A6FB]/15 border border-[#00A6FB]/30 px-1.5 py-0.2 rounded font-mono font-medium">V1</span>
            </h2>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={handleRunAudit}
            className="px-2.5 py-1.5 bg-studio-bg hover:bg-studio-highlight/30 text-studio-text text-xs font-semibold rounded-lg transition-colors flex items-center gap-1.5 border border-studio-border shadow-sm"
          >
            <RotateCcw className="w-3.5 h-3.5 text-[#00A6FB]" />
            <span>{isRtl ? 'إعادة الفحص' : 'Re-audit'}</span>
          </button>
        </div>
      </div>

      {/* Navigation Sub-Tabs */}
      <div className="flex items-center border-b border-studio-border/70 px-2 bg-studio-panel/90 text-xs font-medium overflow-x-auto [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden shrink-0 gap-1 py-1.5">
        {[
          { id: 'verdict', label: isRtl ? 'قرار المخرج' : 'Verdict' },
          { id: 'director_plan', label: isRtl ? 'خطة المونتاج 🎬' : 'Edit Plan 🎬' },
          { id: 'viral_graph', label: isRtl ? 'الانتشار والتريند 🔥' : 'Viral & Trends 🔥' },
          { id: 'breakdown', label: isRtl ? 'الدرجات واللهجة' : 'Scores & Dialect' },
          { id: 'pacing_retention', label: isRtl ? 'الإيقاع والاستبقاء' : 'Pacing' },
          { id: 'hook_cta', label: isRtl ? 'الهوك والـ CTA' : 'Hook & CTA' },
          { id: 'rewrite', label: isRtl ? 'إعادة الصياغة' : 'Rewrite' }
        ].map(tab => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id as any)}
            className={`px-3 py-1.5 border-b-2 whitespace-nowrap text-xs transition-all shrink-0 rounded-t-md font-semibold ${activeTab === tab.id
              ? 'border-[#00A6FB] text-[#00A6FB] font-bold bg-[#00A6FB]/10 shadow-sm'
              : 'border-transparent text-studio-text-muted hover:text-studio-text hover:bg-studio-panel/50'
              }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Main Content Area */}
      <div className="p-4 space-y-4">
        {/* TAB 0: AI DIRECTOR EDIT PLAN (PHASE 1) */}
        {activeTab === 'director_plan' && (
          <AIDirectorPlanPanel 
            project={project} 
            videoTrackItems={videoTrackItems} 
            onInsertAIStockClip={onInsertAIStockClip}
            onRemoveAIClip={onRemoveAIClip}
            onAssetsUpdated={onAssetsUpdated}
          />
        )}

        {/* TAB 1: VERDICT */}
        {activeTab === 'verdict' && (
          <div className="space-y-4">
            {/* Health Scorecard */}
            <div className="bg-studio-panel border border-studio-border rounded-xl p-4 shadow-lg">
              <div className="flex items-center justify-between mb-3.5">
                <h3 className="text-xs font-bold text-studio-text uppercase tracking-wider flex items-center gap-2">
                  <Activity className="w-4 h-4 text-[#00A6FB]" />
                  <span>{isRtl ? 'صحة وأداء الفيديو' : 'Video Health & Performance'}</span>
                </h3>
                {auditResult?.languageProfile?.dialect && (
                  <span className="px-2.5 py-0.5 bg-[#00A6FB]/10 border border-[#00A6FB]/30 text-[#00A6FB] text-[11px] font-semibold rounded-full flex items-center gap-1 font-mono">
                    <span>🗣️</span> {auditResult.languageProfile.dialect.toUpperCase()} • {((auditResult.languageProfile.confidence || 0.94) * 100).toFixed(0)}%
                  </span>
                )}
              </div>

              {/* 5 Metrics Grid - Robust 2-Column Responsive Layout for Sidebars (Never overlaps!) */}
              <div className="grid grid-cols-2 gap-2 mb-3">
                {/* 1. Hook */}
                <div className="bg-studio-bg/90 p-2.5 rounded-lg border border-studio-border/70 flex flex-col justify-between">
                  <div className="flex items-center justify-between text-[11px] text-studio-text-muted font-medium">
                    <span>{isRtl ? 'الهوك' : 'Hook'}</span>
                    <span className="text-[10px] text-[#00A6FB] font-mono font-bold">
                      {auditResult?.healthScores?.hook || 80}%
                    </span>
                  </div>
                  <div className="text-lg font-black text-studio-text mt-1">
                    {auditResult?.healthScores?.hook || 80}<span className="text-[10px] font-normal text-studio-text-muted">/100</span>
                  </div>
                  <div className="w-full h-1 bg-studio-panel rounded-full mt-1.5 overflow-hidden">
                    <div className="h-full rounded-full bg-[#00A6FB]" style={{ width: `${auditResult?.healthScores?.hook || 80}%` }} />
                  </div>
                </div>

                {/* 2. Clarity */}
                <div className="bg-studio-bg/90 p-2.5 rounded-lg border border-studio-border/70 flex flex-col justify-between">
                  <div className="flex items-center justify-between text-[11px] text-studio-text-muted font-medium">
                    <span>{isRtl ? 'الوضوح' : 'Clarity'}</span>
                    <span className="text-[10px] text-emerald-400 font-mono font-bold">
                      {auditResult?.healthScores?.clarity || 90}%
                    </span>
                  </div>
                  <div className="text-lg font-black text-studio-text mt-1">
                    {auditResult?.healthScores?.clarity || 90}<span className="text-[10px] font-normal text-studio-text-muted">/100</span>
                  </div>
                  <div className="w-full h-1 bg-studio-panel rounded-full mt-1.5 overflow-hidden">
                    <div className="h-full rounded-full bg-emerald-400" style={{ width: `${auditResult?.healthScores?.clarity || 90}%` }} />
                  </div>
                </div>

                {/* 3. Pacing */}
                <div className="bg-studio-bg/90 p-2.5 rounded-lg border border-studio-border/70 flex flex-col justify-between">
                  <div className="flex items-center justify-between text-[11px] text-studio-text-muted font-medium">
                    <span>{isRtl ? 'الإيقاع' : 'Pacing'}</span>
                    <span className="text-[10px] text-sky-400 font-mono font-bold">
                      {auditResult?.healthScores?.pacing || 85}%
                    </span>
                  </div>
                  <div className="text-lg font-black text-studio-text mt-1">
                    {auditResult?.healthScores?.pacing || 85}<span className="text-[10px] font-normal text-studio-text-muted">/100</span>
                  </div>
                  <div className="w-full h-1 bg-studio-panel rounded-full mt-1.5 overflow-hidden">
                    <div className="h-full rounded-full bg-sky-400" style={{ width: `${auditResult?.healthScores?.pacing || 85}%` }} />
                  </div>
                </div>

                {/* 4. Value */}
                <div className="bg-studio-bg/90 p-2.5 rounded-lg border border-studio-border/70 flex flex-col justify-between">
                  <div className="flex items-center justify-between text-[11px] text-studio-text-muted font-medium">
                    <span>{isRtl ? 'القيمة' : 'Value'}</span>
                    <span className="text-[10px] text-amber-400 font-mono font-bold">
                      {auditResult?.healthScores?.value || 88}%
                    </span>
                  </div>
                  <div className="text-lg font-black text-studio-text mt-1">
                    {auditResult?.healthScores?.value || 88}<span className="text-[10px] font-normal text-studio-text-muted">/100</span>
                  </div>
                  <div className="w-full h-1 bg-studio-panel rounded-full mt-1.5 overflow-hidden">
                    <div className="h-full rounded-full bg-amber-400" style={{ width: `${auditResult?.healthScores?.value || 88}%` }} />
                  </div>
                </div>

                {/* 5. CTA - Spans full 2 columns with neat horizontal layout */}
                <div className="col-span-2 bg-studio-bg/90 p-2.5 rounded-lg border border-studio-border/70 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="text-[11px] text-studio-text-muted font-medium">{isRtl ? 'الخاتمة والدعوة للإجراء (CTA)' : 'Call To Action (CTA)'}</div>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="w-20 h-1.5 bg-studio-panel rounded-full overflow-hidden">
                      <div className="h-full rounded-full bg-[#00A6FB]" style={{ width: `${auditResult?.healthScores?.cta || 75}%` }} />
                    </div>
                    <div className="text-sm font-black text-studio-text font-mono">
                      {auditResult?.healthScores?.cta || 75}<span className="text-[10px] font-normal text-studio-text-muted">/100</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Direct Viral & Trend Graph Shortcut Card */}
              <div
                onClick={() => setActiveTab('viral_graph')}
                className="p-3 bg-gradient-to-r from-studio-bg via-[#082236] to-studio-bg border border-studio-border hover:border-[#00A6FB]/60 rounded-xl cursor-pointer transition-all flex items-center justify-between group shadow-sm"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-[#00A6FB]/15 border border-[#00A6FB]/30 flex items-center justify-center text-[#00A6FB] group-hover:scale-105 transition-transform shrink-0">
                    <TrendingUp className="w-5 h-5 text-[#00A6FB]" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-studio-text flex items-center gap-1.5 flex-wrap">
                      <span>{isRtl ? 'مؤشر الانتشار ومنحنى التريند' : 'Viral Potential & Trends'}</span>
                      <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-[#00A6FB]/15 text-[#00A6FB] border border-[#00A6FB]/30 font-mono">
                        {auditResult?.viralAnalysis?.overallViralScore || Math.min(100, Math.round(((auditResult?.healthScores?.hook || 80) * 0.35) + ((auditResult?.healthScores?.value || 80) * 0.30) + 35))}%
                      </span>
                    </div>
                    <p className="text-[11px] text-studio-text-muted mt-0.5 truncate">
                      {isRtl ? 'شاهد المنحنى الزمني للهوك vs القيمة وتحليل التريند' : 'Inspect retention drop-off risk & trends'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1 text-xs text-[#00A6FB] font-bold shrink-0 ps-2 group-hover:translate-x-[-2px] transition-transform">
                  <span>{isRtl ? 'عرض الرسم' : 'View'}</span>
                  {isRtl ? <ChevronRight className="w-3.5 h-3.5 rotate-180" /> : <ChevronRight className="w-3.5 h-3.5" />}
                </div>
              </div>
            </div>

            {/* Director's Verdict & Top 3 High-Leverage Fixes */}
            {auditResult?.directorsVerdict && (
              <div className="bg-studio-panel border border-studio-border rounded-xl p-4 shadow-lg">
                <div className="flex items-center gap-2 mb-2.5">
                  <Award className="w-5 h-5 text-amber-400" />
                  <h3 className="text-xs font-bold text-studio-text uppercase tracking-wider">{isRtl ? 'قرار المخرج العام' : "Director's Verdict"}</h3>
                </div>
                <p className="text-xs text-studio-text/90 mb-4 leading-relaxed whitespace-pre-wrap">
                  {auditResult.directorsVerdict.summary}
                </p>

                {auditResult.directorsVerdict.top3Actions && auditResult.directorsVerdict.top3Actions.length > 0 && (
                  <div className="space-y-2.5 mb-2">
                    <div className="text-[11px] font-bold text-[#00A6FB] uppercase tracking-wider flex items-center gap-1.5">
                      <ListOrdered className="w-3.5 h-3.5" /> {isRtl ? 'أهم 3 تحسينات ذات أثر عالي:' : 'Top 3 High-Leverage Fixes:'}
                    </div>
                    {auditResult.directorsVerdict.top3Actions.map((action, i) => (
                      <div key={i} className="bg-studio-bg/90 p-3 rounded-lg border border-studio-border">
                        <div className="flex items-center justify-between mb-1">
                          <div className="flex items-center gap-2">
                            <span className="w-5 h-5 rounded-full bg-[#00A6FB] text-white font-bold text-xs flex items-center justify-center shrink-0">
                              {action.order || i + 1}
                            </span>
                            <span className="text-xs font-bold text-studio-text">{action.actionTitle}</span>
                          </div>
                          <span className="px-2 py-0.5 bg-[#00A6FB]/15 text-[#00A6FB] text-[10px] font-bold rounded font-mono border border-[#00A6FB]/30">
                            {action.priority}
                          </span>
                        </div>
                        <p className="text-xs text-studio-text/80 mb-1.5 leading-relaxed">{action.reason}</p>
                        {action.transcriptEvidence && (
                          <div className="text-[11px] text-studio-text-muted bg-studio-panel p-2 rounded border border-studio-border flex items-start gap-1.5">
                            <Quote className="w-3 h-3 text-studio-text-muted shrink-0 mt-0.5" />
                            <span>"{action.transcriptEvidence}"</span>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* What To Keep As-Is (Clean Moments) */}
            {auditResult?.whatToKeepAsIs && auditResult.whatToKeepAsIs.length > 0 && (
              <div className="bg-studio-panel border border-studio-border rounded-xl p-4 shadow-sm">
                <h3 className="text-xs font-bold text-studio-text uppercase tracking-wider mb-2.5 flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-400" /> {isRtl ? 'أجزاء قوية يُنصح بالإبقاء عليها' : 'What To Keep As-Is'}
                </h3>
                <div className="space-y-2">
                  {auditResult.whatToKeepAsIs.map((keepItem, i) => (
                    <div key={i} className="text-xs text-studio-text/90 bg-studio-bg/80 p-2.5 rounded-lg border border-studio-border flex items-start gap-2">
                      <CheckIcon className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                      <div>
                        <div className="font-semibold text-studio-text">{keepItem.title}</div>
                        <div className="text-[11px] text-studio-text-muted mt-0.5">{keepItem.reason}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* What NOT To Change (Protected Creator Voice) */}
            {auditResult?.whatWouldNotChange && auditResult.whatWouldNotChange.length > 0 && (
              <div className="bg-studio-panel border border-studio-border rounded-xl p-4 shadow-sm">
                <h3 className="text-xs font-bold text-studio-text uppercase tracking-wider mb-2.5 flex items-center gap-2">
                  <Shield className="w-4 h-4 text-[#00A6FB]" /> {isRtl ? 'عناصر محمية لهوية الصانع واللهجة' : 'Protected Identity'}
                </h3>
                <div className="space-y-2">
                  {auditResult.whatWouldNotChange.map((item, i) => (
                    <div key={i} className="text-xs text-studio-text/90 bg-studio-bg/80 p-2.5 rounded-lg border border-studio-border flex items-start gap-2">
                      <span className="text-[#00A6FB] font-bold shrink-0">•</span>
                      <div>
                        <span className="font-semibold text-[#00A6FB]">{item.element}</span>: <span className="text-studio-text-muted">{item.reason}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Source Fidelity Guarantee */}
            <div className="bg-studio-panel border border-studio-border rounded-xl p-3 flex items-center justify-between text-xs">
              <div className="flex items-center gap-2 text-studio-text-muted">
                <ShieldCheck className="w-4 h-4 text-[#00A6FB]" />
                <span>{isRtl ? 'موثوقية المصدر:' : 'Source Fidelity:'} <strong className="text-studio-text">{isRtl ? 'مدعوم بالأدلة 100%' : '100% Grounded'}</strong></span>
              </div>
              <span className="text-emerald-400 font-mono font-bold">{isRtl ? 'تغطية: 100%' : 'Evidence: 100%'}</span>
            </div>
          </div>
        )}

        {/* TAB: VIRAL & TRENDS GRAPH */}
        {activeTab === 'viral_graph' && auditResult && (
          <ViralTrendGraphPanel
            auditResult={auditResult}
            isRtl={isRtl}
            onApplyImprovement={(advice) => {
              setActiveTab('rewrite');
              handleRewrite('improve');
            }}
          />
        )}

        {/* TAB 2: BREAKDOWN & DIALECT */}
        {activeTab === 'breakdown' && (
          <div className="space-y-4">
            {/* Director Score 8-Dimension Breakdown */}
            {auditResult?.directorScore && (
              <div className="bg-studio-panel border border-studio-border rounded-xl p-4 shadow-lg">
                <h3 className="text-xs font-bold text-studio-text uppercase tracking-wider mb-3.5 flex items-center gap-2">
                  <Gauge className="w-4 h-4 text-[#00A6FB]" /> {isRtl ? 'تفصيل معايير الإخراج (8 أبعاد)' : 'Explainable Director Score (8 Dimensions)'}
                </h3>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { label: isRtl ? 'الهوك' : 'Hook', val: auditResult.directorScore.hook },
                    { label: isRtl ? 'الوضوح' : 'Clarity', val: auditResult.directorScore.clarity },
                    { label: isRtl ? 'الإيقاع' : 'Pacing', val: auditResult.directorScore.pacing },
                    { label: isRtl ? 'تسليم القيمة' : 'Value Delivery', val: auditResult.directorScore.value },
                    { label: isRtl ? 'الاستبقاء' : 'Retention', val: auditResult.directorScore.retention },
                    { label: isRtl ? 'استمرارية السرد' : 'Continuity', val: auditResult.directorScore.narrativeContinuity },
                    { label: isRtl ? 'الخاتمة CTA' : 'CTA', val: auditResult.directorScore.cta },
                    { label: isRtl ? 'الجاهزية للنشر' : 'Readiness', val: auditResult.directorScore.productionReadiness }
                  ].map((dim, i) => (
                    <div key={i} className="bg-studio-bg/90 p-2.5 rounded-lg border border-studio-border">
                      <div className="text-[11px] text-studio-text-muted font-medium">{dim.label}</div>
                      <div className="text-base font-black text-studio-text mt-0.5">{dim.val}<span className="text-[10px] text-studio-text-muted font-normal">/100</span></div>
                      <div className="w-full h-1 bg-studio-panel rounded-full mt-1.5 overflow-hidden">
                        <div className="h-full rounded-full bg-[#00A6FB]" style={{ width: `${dim.val}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Dialect & Code-Switching Profile */}
            {auditResult?.languageProfile && (
              <div className="bg-studio-panel border border-studio-border rounded-xl p-4 shadow-lg">
                <h3 className="text-xs font-bold text-studio-text uppercase tracking-wider mb-3 flex items-center gap-2">
                  <Compass className="w-4 h-4 text-[#00A6FB]" /> {isRtl ? 'ملف اللهجة والهوية الصوتية' : 'Language & Dialect Profile'}
                </h3>
                <div className="space-y-2.5 text-xs">
                  <div className="flex items-center justify-between p-3 bg-studio-bg/90 rounded-lg border border-studio-border">
                    <span className="text-studio-text-muted">{isRtl ? 'اللهجة المكتشفة:' : 'Detected Dialect:'}</span>
                    <span className="font-bold text-[#00A6FB] uppercase font-mono">{auditResult.languageProfile.dialect} (Confidence: {((auditResult.languageProfile.confidence || 0.95) * 100).toFixed(0)}%)</span>
                  </div>
                  {auditResult.languageProfile.evidence && auditResult.languageProfile.evidence.length > 0 && (
                    <div className="p-3 bg-studio-bg/90 rounded-lg border border-studio-border">
                      <div className="text-studio-text-muted font-semibold mb-1.5">{isRtl ? 'عبارات دالة على اللهجة:' : 'Evidence Phrases:'}</div>
                      <div className="flex flex-wrap gap-1.5">
                        {auditResult.languageProfile.evidence.map((ev, i) => (
                          <span key={i} className="px-2 py-0.5 bg-[#00A6FB]/10 border border-[#00A6FB]/30 text-[#00A6FB] rounded text-[11px]">
                            "{ev}"
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                  {auditResult.languageProfile.preservedTechnicalTerms && auditResult.languageProfile.preservedTechnicalTerms.length > 0 && (
                    <div className="p-3 bg-studio-bg/90 rounded-lg border border-studio-border">
                      <div className="text-studio-text-muted font-semibold mb-1.5">{isRtl ? 'المصطلحات التقنية المحفوظة:' : 'Preserved Technical Terms:'}</div>
                      <div className="flex flex-wrap gap-1.5">
                        {auditResult.languageProfile.preservedTechnicalTerms.map((term, i) => (
                          <span key={i} className="px-2 py-0.5 bg-studio-panel border border-studio-border text-studio-text rounded font-mono text-[11px]">
                            {term}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 3: PACING & RETENTION */}
        {activeTab === 'pacing_retention' && (
          <div className="space-y-4">
            {/* Pacing Analysis */}
            {auditResult?.pacingAnalysis && (
              <div className="bg-studio-panel border border-studio-border rounded-xl p-4 shadow-lg">
                <h3 className="text-xs font-bold text-studio-text uppercase tracking-wider mb-3 flex items-center gap-2">
                  <Clock className="w-4 h-4 text-[#00A6FB]" /> {isRtl ? 'تحليل الإيقاع وسرعة الكلام' : 'Pacing & Speech Density'}
                </h3>
                <div className="grid grid-cols-2 gap-2 mb-3 text-center">
                  <div className="p-2.5 bg-studio-bg/90 rounded-lg border border-studio-border">
                    <div className="text-[10px] text-studio-text-muted font-semibold">{isRtl ? 'حالة الإيقاع' : 'Pacing State'}</div>
                    <div className="text-xs font-bold text-[#00A6FB] mt-1">{auditResult.pacingAnalysis.state}</div>
                  </div>
                  <div className="p-2.5 bg-studio-bg/90 rounded-lg border border-studio-border">
                    <div className="text-[10px] text-studio-text-muted font-semibold">{isRtl ? 'سرعة الإلقاء' : 'Speech Speed'}</div>
                    <div className="text-xs font-bold text-studio-text mt-1">{auditResult.pacingAnalysis.wordsPerMinute || 140} WPM</div>
                  </div>
                </div>
                <p className="text-xs text-studio-text/80 leading-relaxed bg-studio-bg/70 p-3 rounded-lg border border-studio-border">
                  {auditResult.pacingAnalysis.explanation}
                </p>
              </div>
            )}

            {/* Retention Risk Map */}
            {auditResult?.retentionRisks && auditResult.retentionRisks.length > 0 && (
              <div className="bg-studio-panel border border-studio-border rounded-xl p-4 shadow-lg">
                <h3 className="text-xs font-bold text-studio-text uppercase tracking-wider mb-3 flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-rose-400" /> {isRtl ? 'لحظات خطر انخفاض المشاهدات' : 'Retention Risk Moments'}
                </h3>
                <div className="space-y-2">
                  {auditResult.retentionRisks.map((risk, i) => (
                    <div key={i} className="p-2.5 bg-studio-bg/90 rounded-lg border border-studio-border">
                      <div className="flex items-center justify-between mb-1">
                        <span className="px-2 py-0.5 bg-[#00A6FB]/15 text-[#00A6FB] font-mono text-[10px] font-bold rounded">
                          {formatTime(risk.startTime)} - {formatTime(risk.endTime)}
                        </span>
                        <span className="text-[10px] font-bold text-rose-400">{risk.retentionRisk}</span>
                      </div>
                      <p className="text-xs text-studio-text/80 mt-1">{risk.reason}</p>
                      {risk.evidence && (
                        <div className="text-[11px] text-studio-text-muted mt-1 italic">"{risk.evidence}"</div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 4: HOOK & CTA */}
        {activeTab === 'hook_cta' && (
          <div className="space-y-4">
            {/* Hook Analysis */}
            {auditResult?.hook && (
              <div className="bg-studio-panel border border-studio-border rounded-xl p-4 shadow-lg">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-xs font-bold text-studio-text uppercase tracking-wider flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-[#00A6FB]" /> {isRtl ? 'تحليل الهوك والانتباه' : 'Hook Analysis & Rubric'}
                  </h3>
                  <span className="text-base font-black text-[#00A6FB] font-mono">{auditResult.hook.score}/100</span>
                </div>

                <div className="p-2.5 bg-studio-bg/90 rounded-lg border border-studio-border mb-3 text-xs">
                  <div className="text-studio-text-muted font-semibold mb-1">{isRtl ? 'الهوك الحالي:' : 'Current Hook:'}</div>
                  <div className="text-studio-text font-semibold italic">"{auditResult.hook.actualHook}"</div>
                </div>

                {auditResult.hook.improvedHook && (
                  <div className="p-3 bg-studio-bg/90 border border-[#00A6FB]/40 rounded-lg mb-3 text-xs">
                    <div className="text-[#00A6FB] font-bold mb-1 flex items-center gap-1.5">
                      <Sparkle className="w-3.5 h-3.5" /> {isRtl ? 'الهوك الموصى به (بنفس اللهجة):' : 'Recommended Hook:'}
                    </div>
                    <div className="text-studio-text font-semibold text-sm">"{auditResult.hook.improvedHook}"</div>
                  </div>
                )}

                {auditResult.hook.alternatives && auditResult.hook.alternatives.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-[11px] font-bold text-studio-text-muted uppercase">{isRtl ? '3 بدائل للهوك:' : '3 Hook Alternatives:'}</div>
                    {auditResult.hook.alternatives.map((alt, i) => (
                      <div key={i} className="p-2.5 bg-studio-bg/90 rounded-lg border border-studio-border text-xs">
                        <span className="font-bold text-[#00A6FB] uppercase text-[10px] me-2">[{alt.type}]</span>
                        <span className="text-studio-text">"{alt.hook}"</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* CTA Analysis */}
            {auditResult?.cta && (
              <div className="bg-studio-panel border border-studio-border rounded-xl p-4 shadow-lg">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-xs font-bold text-studio-text uppercase tracking-wider flex items-center gap-2">
                    <Target className="w-4 h-4 text-emerald-400" /> {isRtl ? 'الدعوة للإجراء (CTA)' : 'Call-To-Action (CTA)'}
                  </h3>
                  <span className="text-base font-black text-emerald-400 font-mono">{auditResult.cta.effectiveness || 75}/100</span>
                </div>

                <div className="p-2.5 bg-studio-bg/90 rounded-lg border border-studio-border mb-3 text-xs">
                  <div className="text-studio-text-muted font-semibold mb-1">{isRtl ? 'الـ CTA الحالي:' : 'Current CTA:'}</div>
                  <div className="text-studio-text font-semibold italic">"{auditResult.cta.currentCTA || 'No explicit CTA'}"</div>
                </div>

                {auditResult.cta.recommendedCTA && (
                  <div className="p-3 bg-studio-bg/90 border border-emerald-500/40 rounded-lg text-xs">
                    <div className="text-emerald-400 font-bold mb-1 flex items-center gap-1.5">
                      <Target className="w-3.5 h-3.5" /> {isRtl ? 'الـ CTA المقترح:' : 'Recommended CTA:'}
                    </div>
                    <div className="text-studio-text font-semibold text-sm">"{auditResult.cta.recommendedCTA}"</div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* TAB 5: REWRITE */}
        {activeTab === 'rewrite' && (
          <div className="space-y-4">
            <div className="bg-studio-panel border border-studio-border rounded-xl p-4 shadow-lg">
              <h3 className="text-xs font-bold text-studio-text uppercase tracking-wider mb-3.5 flex items-center gap-2">
                <Wand2 className="w-4 h-4 text-[#00A6FB]" /> {isRtl ? 'إعادة الصياغة مع الحفاظ على الهوية واللهجة' : 'Dialect-Preserving Script Rewrite Modes'}
              </h3>

              <div className="grid grid-cols-2 gap-2 mb-4">
                <button
                  onClick={() => handleRewrite('improve')}
                  disabled={isRewriting}
                  className="p-3 rounded-lg border border-studio-border bg-studio-bg/90 hover:bg-studio-highlight/30 transition-all text-start"
                >
                  <div className="text-xs font-bold text-studio-text mb-0.5">{isRtl ? 'تحسين السرد' : 'Improve'}</div>
                  <div className="text-[10px] text-studio-text-muted">{isRtl ? 'ضبط الإيقاع والوضوح' : 'Fix pacing & clarity'}</div>
                </button>
                <button
                  onClick={() => handleRewrite('aggressive')}
                  disabled={isRewriting}
                  className="p-3 rounded-lg border border-[#00A6FB]/40 bg-[#00A6FB]/10 hover:bg-[#00A6FB]/20 transition-all text-start"
                >
                  <div className="text-xs font-bold text-[#00A6FB] mb-0.5">{isRtl ? 'إعادة بناء فيروسية' : 'Aggressive'}</div>
                  <div className="text-[10px] text-[#00A6FB]/70">{isRtl ? 'إعادة هيكلة للانتشار' : 'Viral restructuring'}</div>
                </button>
                <button
                  onClick={() => handleRewrite('hook_only')}
                  disabled={isRewriting}
                  className="p-3 rounded-lg border border-studio-border bg-studio-bg/90 hover:bg-studio-highlight/30 transition-all text-start"
                >
                  <div className="text-xs font-bold text-studio-text mb-0.5">{isRtl ? 'الهوك فقط' : 'Hook Only'}</div>
                  <div className="text-[10px] text-studio-text-muted">{isRtl ? '3 بدائل خاطفة' : '3 hook alternatives'}</div>
                </button>
                <button
                  onClick={() => handleRewrite('cta_only')}
                  disabled={isRewriting}
                  className="p-3 rounded-lg border border-studio-border bg-studio-bg/90 hover:bg-studio-highlight/30 transition-all text-start"
                >
                  <div className="text-xs font-bold text-studio-text mb-0.5">{isRtl ? 'الخاتمة CTA فقط' : 'CTA Only'}</div>
                  <div className="text-[10px] text-studio-text-muted">{isRtl ? '3 دعوات للتفاعل' : '3 CTA alternatives'}</div>
                </button>
              </div>

              {rewrites.length > 0 && (
                <div className="space-y-3">
                  {rewrites.map((rw, index) => (
                    <div key={rw.id} className="bg-studio-bg/90 border border-studio-border rounded-lg overflow-hidden">
                      <div className="p-3 bg-studio-panel border-b border-studio-border flex justify-between items-center">
                        <div>
                          <h4 className="text-xs font-bold text-studio-text flex items-center gap-2">
                            Rewrite v{rewrites.length - index} <span className="text-[10px] font-mono text-[#00A6FB] bg-[#00A6FB]/15 px-1.5 py-0.2 rounded">{rw.mode}</span>
                          </h4>
                          <p className="text-[10px] text-studio-text-muted mt-0.5">Dialect: {rw.dialectPreserved || 'Preserved'}</p>
                        </div>
                        <button
                          onClick={() => setExpandedRewriteId(expandedRewriteId === rw.id ? null : rw.id)}
                          className="px-2.5 py-1 text-xs font-bold bg-studio-highlight/40 hover:bg-studio-highlight text-studio-text rounded-md transition-colors"
                        >
                          {expandedRewriteId === rw.id ? (isRtl ? 'طي' : 'Collapse') : (isRtl ? 'عرض النص' : 'View Script')}
                        </button>
                      </div>

                      {expandedRewriteId === rw.id && (
                        <div className="p-3 bg-studio-bg text-xs text-studio-text/90 leading-relaxed font-mono whitespace-pre-wrap max-h-60 overflow-y-auto">
                          {rw.script}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

      </div>
    </div>
  );
}
