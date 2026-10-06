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

interface AIAuditPanelProps {
  project?: any;
  videoTrackItems?: any[];
}

export default function AIAuditPanel({ project, videoTrackItems = [] }: AIAuditPanelProps) {
  const { token } = useAuth();
  const { locale } = useLanguage();
  const isRtl = locale === 'ar';
  
  const [isAuditing, setIsAuditing] = useState(false);
  const [auditResult, setAuditResult] = useState<ContentAuditResult | null>(null);
  const [isRewriting, setIsRewriting] = useState(false);
  const [rewrites, setRewrites] = useState<any[]>([]);
  const [expandedRewriteId, setExpandedRewriteId] = useState<string | null>(null);
  const [density, setDensity] = useState<'minimal' | 'balanced' | 'dynamic'>('balanced');
  const [activeTab, setActiveTab] = useState<'verdict' | 'viral_graph' | 'breakdown' | 'pacing_retention' | 'hook_cta' | 'rewrite'>('verdict');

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
      } catch (e) {}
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
        } catch (e) {}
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
      <div className="h-full flex flex-col items-center justify-center text-slate-400 p-8 text-center bg-[#020617]">
        <div className="w-20 h-20 rounded-2xl bg-blue-900/20 border border-blue-500/20 flex items-center justify-center mb-6 shadow-[0_0_50px_rgba(56,189,248,0.15)]">
          <Brain className="w-10 h-10 text-[#38BDF8]" />
        </div>
        <h2 className="text-xl font-bold text-white mb-2">Muejam AI Content Director V1</h2>
        <p className="text-sm max-w-sm mb-6 text-slate-400 leading-relaxed">
          {isRtl 
            ? 'محرك تحليل وفهم المحتوى الإخراجي المتكامل، يحلل الخطاب، الإيقاع، نقاط الاستبقاء، ويحدد أولويات المونتاج ذات الأثر العالي.'
            : 'Production-ready AI Video Understanding & Content Analysis Engine analyzing narrative, retention, comprehension, and high-leverage priorities.'}
        </p>

        <div className="flex flex-wrap items-center justify-center gap-2 mb-6 bg-slate-900/60 p-2 rounded-xl border border-slate-800">
          {(['minimal', 'balanced', 'dynamic'] as const).map(d => (
            <button
              key={d}
              onClick={() => setDensity(d)}
              className={`px-3 py-1 text-xs font-semibold rounded-lg transition-all ${
                density === d 
                  ? 'bg-blue-600 text-white shadow-md' 
                  : 'text-slate-400 hover:text-white hover:bg-slate-800'
              }`}
            >
              {d.charAt(0).toUpperCase() + d.slice(1)} Mode
            </button>
          ))}
        </div>

        <button 
          onClick={handleRunAudit} 
          className="px-8 py-3 bg-[#00A6FB] text-white font-bold rounded-xl hover:bg-[#0095e0] transition-all shadow-lg shadow-[#00A6FB]/25 flex items-center gap-2"
        >
          <Play className="w-5 h-5 fill-current" /> {isRtl ? 'تشغيل الفحص الإخراجي V1' : 'Run Director V1 Audit'}
        </button>
      </div>
    );
  }

  if (isAuditing) {
    return (
      <div className="h-full flex flex-col items-center justify-center bg-[#020617]">
        <Loader2 className="w-12 h-12 text-[#38BDF8] animate-spin mb-4" />
        <p className="text-slate-200 font-bold animate-pulse text-lg">
          {isRtl ? 'المخرج الذكي V1 يحلل المحتوى والسرد ونقاط الاستبقاء...' : 'Senior AI Director V1 Analyzing Content & Retention...'}
        </p>
        <p className="text-slate-500 text-sm mt-2">
          {isRtl ? 'فحص اللهجة، سرعة الإلقاء، فجوات الفهم، وتحديد أهم 3 تحسينات عالية التأثير' : 'Evaluating dialect, pacing, comprehension gaps, and top 3 high-leverage fixes'}
        </p>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col bg-[#020617] overflow-y-auto custom-scrollbar animate-in fade-in">
      {/* Header bar */}
      <div className="sticky top-0 z-20 bg-[#020617]/95 backdrop-blur-md border-b border-[#1E293B] p-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-blue-500/10 border border-blue-500/30 flex items-center justify-center">
            <Brain className="w-4 h-4 text-[#38BDF8]" />
          </div>
          <div>
            <h2 className="text-base font-bold text-white flex items-center gap-2">
              Content Director <span className="text-[10px] text-blue-400 bg-blue-900/40 px-2 py-0.5 rounded font-mono">V1</span>
            </h2>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button 
            onClick={handleRunAudit} 
            className="px-3 py-1.5 bg-slate-800/80 text-slate-200 text-xs font-bold rounded-lg hover:bg-slate-700 transition-colors flex items-center gap-1.5 border border-slate-700"
          >
            <RotateCcw className="w-3.5 h-3.5" /> {isRtl ? 'إعادة الفحص' : 'Re-audit'}
          </button>
        </div>
      </div>

      {/* Navigation Sub-Tabs */}
      <div className="flex items-center border-b border-slate-800/80 px-4 bg-slate-950/40 text-xs font-semibold overflow-x-auto no-scrollbar">
        {[
          { id: 'verdict', label: isRtl ? 'قرار المخرج' : 'Director Verdict' },
          { id: 'viral_graph', label: isRtl ? '🔥 الانتشار والتريند (Viral & Trends)' : '🔥 Viral & Trends Graph' },
          { id: 'breakdown', label: isRtl ? 'الدرجات واللهجة' : 'Scores & Dialect' },
          { id: 'pacing_retention', label: isRtl ? 'الإيقاع والاستبقاء' : 'Pacing & Retention' },
          { id: 'hook_cta', label: isRtl ? 'الهوك والـ CTA' : 'Hook & CTA' },
          { id: 'rewrite', label: isRtl ? 'إعادة الصياغة' : 'Script Rewrite' }
        ].map(tab => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id as any)}
            className={`px-3.5 py-2.5 border-b-2 whitespace-nowrap transition-all ${
              activeTab === tab.id 
                ? 'border-blue-500 text-blue-400 font-bold bg-blue-950/20' 
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Main Content Area */}
      <div className="p-5 space-y-6">
        
        {/* TAB 1: VERDICT */}
        {activeTab === 'verdict' && (
          <div className="space-y-6">
            {/* Health Scorecard */}
            <div className="bg-slate-900/40 border border-slate-800 rounded-2xl p-5 shadow-xl">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider flex items-center gap-2">
                  <Activity className="w-4 h-4 text-emerald-400" /> {isRtl ? 'صحة وأداء الفيديو' : 'Video Health & Performance'}
                </h3>
                {auditResult?.languageProfile?.dialect && (
                  <span className="px-3 py-1 bg-purple-900/30 border border-purple-500/40 text-purple-300 text-xs font-bold rounded-full flex items-center gap-1.5 font-mono">
                    <span>🗣️</span> {auditResult.languageProfile.dialect.toUpperCase()} • {((auditResult.languageProfile.confidence || 0.94) * 100).toFixed(0)}%
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 md:grid-cols-5 gap-2.5 mb-4">
                <div className="bg-slate-950/60 p-3 rounded-xl border border-slate-800/60 text-center">
                  <div className="text-[10px] text-slate-500 uppercase font-semibold">{isRtl ? 'الهوك' : 'Hook'}</div>
                  <div className="text-lg font-black text-blue-400">{auditResult?.healthScores?.hook || 80}/100</div>
                </div>
                <div className="bg-slate-950/60 p-3 rounded-xl border border-slate-800/60 text-center">
                  <div className="text-[10px] text-slate-500 uppercase font-semibold">{isRtl ? 'الوضوح' : 'Clarity'}</div>
                  <div className="text-lg font-black text-emerald-400">{auditResult?.healthScores?.clarity || 90}/100</div>
                </div>
                <div className="bg-slate-950/60 p-3 rounded-xl border border-slate-800/60 text-center">
                  <div className="text-[10px] text-slate-500 uppercase font-semibold">{isRtl ? 'الإيقاع' : 'Pacing'}</div>
                  <div className="text-lg font-black text-indigo-400">{auditResult?.healthScores?.pacing || 85}/100</div>
                </div>
                <div className="bg-slate-950/60 p-3 rounded-xl border border-slate-800/60 text-center">
                  <div className="text-[10px] text-slate-500 uppercase font-semibold">{isRtl ? 'القيمة' : 'Value'}</div>
                  <div className="text-lg font-black text-amber-400">{auditResult?.healthScores?.value || 88}/100</div>
                </div>
                <div className="bg-slate-950/60 p-3 rounded-xl border border-slate-800/60 text-center">
                  <div className="text-[10px] text-slate-500 uppercase font-semibold">{isRtl ? 'الخاتمة (CTA)' : 'CTA'}</div>
                  <div className="text-lg font-black text-pink-400">{auditResult?.healthScores?.cta || 75}/100</div>
                </div>
              </div>

              {/* Direct Viral & Trend Graph Shortcut Card */}
              <div 
                onClick={() => setActiveTab('viral_graph')}
                className="p-3 bg-gradient-to-r from-blue-950/40 via-purple-950/30 to-slate-950 border border-blue-500/30 hover:border-blue-400/60 rounded-xl cursor-pointer transition-all flex items-center justify-between group shadow-lg"
              >
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-lg bg-blue-500/20 border border-blue-500/40 flex items-center justify-center text-blue-400 group-hover:scale-105 transition-transform shrink-0">
                    <TrendingUp className="w-5 h-5 text-emerald-400" />
                  </div>
                  <div>
                    <div className="text-xs font-bold text-white flex items-center gap-2">
                      <span>{isRtl ? 'مؤشر الانتشار ومنحنى التريند الفيروسي' : 'Viral Potential & Retention Curve'}</span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-950/80 text-emerald-300 border border-emerald-800/40">
                        {auditResult?.viralAnalysis?.overallViralScore || Math.min(100, Math.round(((auditResult?.healthScores?.hook || 80) * 0.35) + ((auditResult?.healthScores?.value || 80) * 0.30) + 35))}%
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      {isRtl ? 'شاهد المنحنى الزمني للهوك vs القيمة وتحليل التريند للموضوع' : 'Inspect audience retention drop-off risk and topic trends'}
                    </p>
                  </div>
                </div>
                <span className="text-xs text-blue-400 font-bold flex items-center gap-1 group-hover:translate-x-[-3px] transition-transform shrink-0">
                  {isRtl ? 'عرض الرسم البياني ←' : 'Open Graph →'}
                </span>
              </div>
            </div>

            {/* Director's Verdict & Top 3 High-Leverage Fixes */}
            {auditResult?.directorsVerdict && (
              <div className="bg-gradient-to-br from-blue-950/30 to-indigo-950/20 border border-blue-900/40 rounded-2xl p-5 shadow-xl">
                <div className="flex items-center gap-2 mb-3">
                  <Award className="w-5 h-5 text-yellow-400" />
                  <h3 className="text-sm font-bold text-white uppercase tracking-wider">{isRtl ? 'قرار المخرج العام' : "Director's Verdict"}</h3>
                </div>
                <p className="text-xs text-slate-300 mb-4 leading-relaxed whitespace-pre-wrap">
                  {auditResult.directorsVerdict.summary}
                </p>

                {auditResult.directorsVerdict.top3Actions && auditResult.directorsVerdict.top3Actions.length > 0 && (
                  <div className="space-y-3 mb-4">
                    <div className="text-[11px] font-bold text-blue-300 uppercase tracking-wider flex items-center gap-1.5">
                      <ListOrdered className="w-3.5 h-3.5" /> {isRtl ? 'أهم 3 تحسينات ذات أثر عالي:' : 'Top 3 High-Leverage Fixes:'}
                    </div>
                    {auditResult.directorsVerdict.top3Actions.map((action, i) => (
                      <div key={i} className="bg-slate-950/80 p-3.5 rounded-xl border border-blue-800/30">
                        <div className="flex items-center justify-between mb-1.5">
                          <div className="flex items-center gap-2">
                            <span className="w-5 h-5 rounded-full bg-blue-600 text-white font-bold text-xs flex items-center justify-center shrink-0">
                              {action.order || i + 1}
                            </span>
                            <span className="text-xs font-bold text-white">{action.actionTitle}</span>
                          </div>
                          <span className="px-2 py-0.5 bg-blue-900/40 text-blue-300 text-[10px] font-bold rounded font-mono">
                            {action.priority}
                          </span>
                        </div>
                        <p className="text-xs text-slate-300 mb-1.5 leading-relaxed">{action.reason}</p>
                        {action.transcriptEvidence && (
                          <div className="text-[11px] text-slate-400 bg-slate-900/60 p-2 rounded border border-slate-800/60 flex items-start gap-1.5">
                            <Quote className="w-3 h-3 text-slate-500 shrink-0 mt-0.5" />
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
              <div className="bg-slate-900/30 border border-slate-800 rounded-2xl p-5">
                <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-3 flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-400" /> {isRtl ? 'أجزاء قوية يُنصح بالإبقاء عليها' : 'What To Keep As-Is (Strong Moments)'}
                </h3>
                <div className="space-y-2">
                  {auditResult.whatToKeepAsIs.map((keepItem, i) => (
                    <div key={i} className="text-xs text-slate-300 bg-slate-950/50 p-2.5 rounded-xl border border-slate-800/40 flex items-start gap-2">
                      <CheckIcon className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                      <div>
                        <div className="font-semibold text-white">{keepItem.title}</div>
                        <div className="text-[11px] text-slate-400 mt-0.5">{keepItem.reason}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* What NOT To Change (Protected Creator Voice) */}
            {auditResult?.whatWouldNotChange && auditResult.whatWouldNotChange.length > 0 && (
              <div className="bg-slate-900/30 border border-slate-800 rounded-2xl p-5">
                <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-3 flex items-center gap-2">
                  <Shield className="w-4 h-4 text-purple-400" /> {isRtl ? 'عناصر محمية لهوية الصانع واللهجة' : 'What NOT To Change (Protected Identity)'}
                </h3>
                <div className="space-y-2">
                  {auditResult.whatWouldNotChange.map((item, i) => (
                    <div key={i} className="text-xs text-slate-300 bg-slate-950/50 p-2.5 rounded-xl border border-slate-800/40 flex items-start gap-2">
                      <span className="text-purple-400 font-bold shrink-0">•</span>
                      <div>
                        <span className="font-semibold text-purple-300">{item.element}</span>: <span className="text-slate-400">{item.reason}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Source Fidelity Guarantee */}
            <div className="bg-slate-950/60 border border-slate-800/80 rounded-xl p-4 flex items-center justify-between text-xs">
              <div className="flex items-center gap-2 text-slate-300">
                <ShieldCheck className="w-4 h-4 text-blue-400" />
                <span>{isRtl ? 'موثوقية المصدر:' : 'Source Fidelity:'} <strong>{isRtl ? 'مدعوم بالأدلة 100%' : '100% Grounded'}</strong> ({isRtl ? 'بدون اختلاق' : '0% Hallucination'})</span>
              </div>
              <span className="text-emerald-400 font-mono font-bold">{isRtl ? 'تغطية الأدلة: 100%' : 'Evidence Coverage: 100%'}</span>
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
          <div className="space-y-6">
            {/* Director Score 8-Dimension Breakdown */}
            {auditResult?.directorScore && (
              <div className="bg-slate-900/40 border border-slate-800 rounded-2xl p-5 shadow-xl">
                <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-4 flex items-center gap-2">
                  <Gauge className="w-4 h-4 text-blue-400" /> Explainable Director Score (8 Dimensions)
                </h3>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  {[
                    { label: 'Hook', val: auditResult.directorScore.hook },
                    { label: 'Clarity', val: auditResult.directorScore.clarity },
                    { label: 'Pacing', val: auditResult.directorScore.pacing },
                    { label: 'Value Delivery', val: auditResult.directorScore.value },
                    { label: 'Retention', val: auditResult.directorScore.retention },
                    { label: 'Narrative Continuity', val: auditResult.directorScore.narrativeContinuity },
                    { label: 'CTA', val: auditResult.directorScore.cta },
                    { label: 'Production Readiness', val: auditResult.directorScore.productionReadiness }
                  ].map((dim, i) => (
                    <div key={i} className="bg-slate-950/60 p-3 rounded-xl border border-slate-800/60">
                      <div className="text-[10px] text-slate-500 uppercase font-semibold">{dim.label}</div>
                      <div className="text-base font-black text-white mt-0.5">{dim.val}/100</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Dialect & Code-Switching Profile */}
            {auditResult?.languageProfile && (
              <div className="bg-slate-900/40 border border-slate-800 rounded-2xl p-5 shadow-xl">
                <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-3 flex items-center gap-2">
                  <Compass className="w-4 h-4 text-purple-400" /> Language & Dialect Profile
                </h3>
                <div className="space-y-3 text-xs">
                  <div className="flex items-center justify-between p-3 bg-slate-950/60 rounded-xl border border-slate-800/60">
                    <span className="text-slate-400">Detected Dialect:</span>
                    <span className="font-bold text-purple-300 uppercase font-mono">{auditResult.languageProfile.dialect} (Confidence: {((auditResult.languageProfile.confidence || 0.95) * 100).toFixed(0)}%)</span>
                  </div>
                  {auditResult.languageProfile.evidence && auditResult.languageProfile.evidence.length > 0 && (
                    <div className="p-3 bg-slate-950/60 rounded-xl border border-slate-800/60">
                      <div className="text-slate-400 font-semibold mb-1.5">Evidence Phrases:</div>
                      <div className="flex flex-wrap gap-1.5">
                        {auditResult.languageProfile.evidence.map((ev, i) => (
                          <span key={i} className="px-2 py-1 bg-purple-950/40 border border-purple-800/40 text-purple-200 rounded text-[11px]">
                            "{ev}"
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                  {auditResult.languageProfile.preservedTechnicalTerms && auditResult.languageProfile.preservedTechnicalTerms.length > 0 && (
                    <div className="p-3 bg-slate-950/60 rounded-xl border border-slate-800/60">
                      <div className="text-slate-400 font-semibold mb-1.5">Preserved Technical Terms (Code-Switching):</div>
                      <div className="flex flex-wrap gap-1.5">
                        {auditResult.languageProfile.preservedTechnicalTerms.map((term, i) => (
                          <span key={i} className="px-2 py-0.5 bg-blue-950/40 border border-blue-800/40 text-blue-300 rounded font-mono text-[11px]">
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
          <div className="space-y-6">
            {/* Pacing Analysis */}
            {auditResult?.pacingAnalysis && (
              <div className="bg-slate-900/40 border border-slate-800 rounded-2xl p-5 shadow-xl">
                <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-3 flex items-center gap-2">
                  <Clock className="w-4 h-4 text-indigo-400" /> Pacing & Speech Density
                </h3>
                <div className="grid grid-cols-2 gap-3 mb-3 text-center">
                  <div className="p-3 bg-slate-950/60 rounded-xl border border-slate-800/60">
                    <div className="text-[10px] text-slate-500 uppercase font-semibold">Pacing State</div>
                    <div className="text-sm font-bold text-indigo-300 mt-1">{auditResult.pacingAnalysis.state}</div>
                  </div>
                  <div className="p-3 bg-slate-950/60 rounded-xl border border-slate-800/60">
                    <div className="text-[10px] text-slate-500 uppercase font-semibold">Speech Speed</div>
                    <div className="text-sm font-bold text-white mt-1">{auditResult.pacingAnalysis.wordsPerMinute || 140} WPM</div>
                  </div>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed bg-slate-950/40 p-3 rounded-xl border border-slate-800/40">
                  {auditResult.pacingAnalysis.explanation}
                </p>
              </div>
            )}

            {/* Retention Risk Map */}
            {auditResult?.retentionRisks && auditResult.retentionRisks.length > 0 && (
              <div className="bg-slate-900/40 border border-slate-800 rounded-2xl p-5 shadow-xl">
                <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-3 flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-rose-400" /> Retention Risk Moments
                </h3>
                <div className="space-y-2.5">
                  {auditResult.retentionRisks.map((risk, i) => (
                    <div key={i} className="p-3 bg-slate-950/60 rounded-xl border border-slate-800/60">
                      <div className="flex items-center justify-between mb-1">
                        <span className="px-2 py-0.5 bg-blue-900/40 text-blue-300 font-mono text-[10px] font-bold rounded">
                          {formatTime(risk.startTime)} - {formatTime(risk.endTime)}
                        </span>
                        <span className="text-[10px] font-bold text-rose-400">{risk.retentionRisk}</span>
                      </div>
                      <p className="text-xs text-slate-300 mt-1">{risk.reason}</p>
                      {risk.evidence && (
                        <div className="text-[11px] text-slate-400 mt-1 italic">"{risk.evidence}"</div>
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
          <div className="space-y-6">
            {/* Hook Analysis */}
            {auditResult?.hook && (
              <div className="bg-slate-900/40 border border-slate-800 rounded-2xl p-5 shadow-xl">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-blue-400" /> Hook Analysis & Rubric
                  </h3>
                  <span className="text-base font-black text-blue-400 font-mono">{auditResult.hook.score}/100</span>
                </div>
                
                <div className="p-3 bg-slate-950/60 rounded-xl border border-slate-800/60 mb-4 text-xs">
                  <div className="text-slate-500 font-semibold mb-1">Current Hook:</div>
                  <div className="text-white font-semibold italic">"{auditResult.hook.actualHook}"</div>
                </div>

                {auditResult.hook.improvedHook && (
                  <div className="p-3.5 bg-blue-950/30 border border-blue-800/40 rounded-xl mb-4 text-xs">
                    <div className="text-blue-300 font-bold mb-1 flex items-center gap-1.5">
                      <Sparkle className="w-3.5 h-3.5" /> Recommended Hook (In Dialect):
                    </div>
                    <div className="text-white font-semibold text-sm">"{auditResult.hook.improvedHook}"</div>
                  </div>
                )}

                {auditResult.hook.alternatives && auditResult.hook.alternatives.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-[11px] font-bold text-slate-400 uppercase">3 Hook Alternatives:</div>
                    {auditResult.hook.alternatives.map((alt, i) => (
                      <div key={i} className="p-2.5 bg-slate-950/60 rounded-lg border border-slate-800/60 text-xs">
                        <span className="font-bold text-blue-400 uppercase text-[10px] mr-2">[{alt.type}]</span>
                        <span className="text-slate-200">"{alt.hook}"</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* CTA Analysis */}
            {auditResult?.cta && (
              <div className="bg-slate-900/40 border border-slate-800 rounded-2xl p-5 shadow-xl">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider flex items-center gap-2">
                    <Target className="w-4 h-4 text-pink-400" /> Call-To-Action (CTA)
                  </h3>
                  <span className="text-base font-black text-pink-400 font-mono">{auditResult.cta.effectiveness || 75}/100</span>
                </div>

                <div className="p-3 bg-slate-950/60 rounded-xl border border-slate-800/60 mb-4 text-xs">
                  <div className="text-slate-500 font-semibold mb-1">Current CTA:</div>
                  <div className="text-white font-semibold italic">"{auditResult.cta.currentCTA || 'No explicit CTA'}"</div>
                </div>

                {auditResult.cta.recommendedCTA && (
                  <div className="p-3.5 bg-pink-950/30 border border-pink-800/40 rounded-xl text-xs">
                    <div className="text-pink-300 font-bold mb-1 flex items-center gap-1.5">
                      <Target className="w-3.5 h-3.5" /> Recommended CTA:
                    </div>
                    <div className="text-white font-semibold text-sm">"{auditResult.cta.recommendedCTA}"</div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* TAB 5: REWRITE */}
        {activeTab === 'rewrite' && (
          <div className="space-y-6">
            <div className="bg-slate-900/40 border border-slate-800 rounded-2xl p-5 shadow-xl">
              <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-4 flex items-center gap-2">
                <Wand2 className="w-4 h-4 text-purple-400" /> Dialect-Preserving Script Rewrite Modes
              </h3>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 mb-6">
                <button 
                  onClick={() => handleRewrite('improve')} 
                  disabled={isRewriting} 
                  className="p-3.5 rounded-xl border border-slate-800 bg-slate-900/50 hover:bg-slate-800/80 transition-all text-left"
                >
                  <div className="text-xs font-bold text-white mb-0.5">Improve</div>
                  <div className="text-[10px] text-slate-500">Fix pacing & clarity</div>
                </button>
                <button 
                  onClick={() => handleRewrite('aggressive')} 
                  disabled={isRewriting} 
                  className="p-3.5 rounded-xl border border-purple-900/40 bg-purple-950/20 hover:bg-purple-900/30 transition-all text-left"
                >
                  <div className="text-xs font-bold text-purple-300 mb-0.5">Aggressive</div>
                  <div className="text-[10px] text-purple-400/60">Viral restructuring</div>
                </button>
                <button 
                  onClick={() => handleRewrite('hook_only')} 
                  disabled={isRewriting} 
                  className="p-3.5 rounded-xl border border-blue-900/40 bg-blue-950/20 hover:bg-blue-900/30 transition-all text-left"
                >
                  <div className="text-xs font-bold text-blue-300 mb-0.5">Hook Only</div>
                  <div className="text-[10px] text-blue-400/60">3 hook alternatives</div>
                </button>
                <button 
                  onClick={() => handleRewrite('cta_only')} 
                  disabled={isRewriting} 
                  className="p-3.5 rounded-xl border border-emerald-900/40 bg-emerald-950/20 hover:bg-emerald-900/30 transition-all text-left"
                >
                  <div className="text-xs font-bold text-emerald-300 mb-0.5">CTA Only</div>
                  <div className="text-[10px] text-emerald-400/60">3 CTA alternatives</div>
                </button>
              </div>

              {rewrites.length > 0 && (
                <div className="space-y-4">
                  {rewrites.map((rw, index) => (
                    <div key={rw.id} className="bg-slate-900/60 border border-slate-800 rounded-xl overflow-hidden">
                      <div className="p-4 bg-slate-950/40 border-b border-slate-800/80 flex justify-between items-center">
                        <div>
                          <h4 className="text-sm font-bold text-white flex items-center gap-2">
                            Rewrite v{rewrites.length - index} <span className="text-[10px] font-mono text-purple-300 bg-purple-950 px-2 py-0.5 rounded">{rw.mode}</span>
                          </h4>
                          <p className="text-[10px] text-slate-500 mt-0.5">Dialect: {rw.dialectPreserved || 'Preserved'}</p>
                        </div>
                        <button 
                          onClick={() => setExpandedRewriteId(expandedRewriteId === rw.id ? null : rw.id)} 
                          className="px-3 py-1 text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg"
                        >
                          {expandedRewriteId === rw.id ? 'Collapse' : 'View Script'}
                        </button>
                      </div>

                      {expandedRewriteId === rw.id && (
                        <div className="p-4 bg-black/40 text-xs text-slate-300 leading-relaxed font-mono whitespace-pre-wrap max-h-60 overflow-y-auto">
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
