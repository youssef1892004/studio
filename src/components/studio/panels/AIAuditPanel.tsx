import React, { useState, useEffect } from 'react';
import { Stethoscope, Loader2, Target, Eye, TrendingUp, CheckCircle, AlertTriangle, MessageSquare, Play, X, RotateCcw, Wand2, FileText, ChevronRight, CheckCircle2, LayoutTemplate, Shield, Clock, Sparkles } from 'lucide-react';
import toast from 'react-hot-toast';
import { executeGraphQL, UPDATE_PROJECT_BLOCKS } from '@/lib/graphql';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { emitProjectEvent } from '@/lib/project-events';
import { ArtifactRegistry } from '@/lib/artifact-registry';
import { resolveTranscript, resolveLatestAudit, resolveAllRewrites } from '@/lib/project-state';
import { diffWords } from 'diff';

interface AIAuditPanelProps {
  project?: any;
  videoTrackItems?: any[];
}

export default function AIAuditPanel({ project, videoTrackItems = [] }: AIAuditPanelProps) {
  const { token } = useAuth();
  const { locale } = useLanguage();
  const isRtl = locale === 'ar';
  const [isAuditing, setIsAuditing] = useState(false);
  const [auditResult, setAuditResult] = useState<any>(null);
  const [isRewriting, setIsRewriting] = useState(false);
  const [rewrites, setRewrites] = useState<any[]>([]);
  const [expandedRewriteId, setExpandedRewriteId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'preview' | 'compare'>('preview');

  useEffect(() => {
    const audit = resolveLatestAudit(project);
    if (audit) setAuditResult(audit);
    
    const projectRewrites = resolveAllRewrites(project);
    if (projectRewrites) setRewrites(projectRewrites);
  }, [project]);

  const buildAuditContext = () => {
    const rawDescription = project?.description || '';
    let profession = 'General';
    let promptIntent = rawDescription;
    const typeMatch = rawDescription.match(/\[Type:\s*(.*?)\]/i);
    if (typeMatch) {
      profession = typeMatch[1];
      promptIntent = rawDescription.replace(typeMatch[0], '').trim();
    }
    return {
      projectName: project?.name || 'Untitled',
      targetAudience: profession,
      videoIntent: promptIntent || 'Create an engaging video',
      transcriptText: resolveTranscript(project, videoTrackItems).text || '',
      projectLanguage: locale,
    };
  };

  const handleRunAudit = async () => {
    const context = buildAuditContext();
    if (!context.transcriptText) {
      toast.error(isRtl ? 'لم يتم العثور على نص مستخرج.' : 'No transcript found.');
      return;
    }
    setIsAuditing(true);
    const toastId = toast.loading(isRtl ? 'جاري الفحص بالذكاء الاصطناعي...' : 'AI Audit in progress...');

    try {
      const response = await fetch('/api/ai/content-audit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ auditContext: context })
      });
      if (!response.ok) throw new Error('Audit failed to generate');
      const result = await response.json();
      setAuditResult(result);

      if (project?.id && token) {
        const newArtifact = await ArtifactRegistry.register({
          project,
          token,
          type: 'audit',
          model: 'DeepSeek-V3',
          source: 'AIAuditPanel',
          createdBy: 'ai',
          metadata: result,
          parentId: resolveTranscript(project, videoTrackItems).source === 'aiArtifacts' ? project.blocks_json?.currentSelections?.transcriptId : undefined,
          usage: { provider: 'DeepSeek', model: 'DeepSeek-V3', feature: 'audit', success: true },
          workflow: { stage: 'AUDIT', state: 'COMPLETED' }
        });
      }
      toast.success(isRtl ? 'تم الانتهاء من الفحص' : 'Audit completed', { id: toastId });
    } catch (error) {
      console.error(error);
      toast.error(isRtl ? 'فشل فحص المحتوى' : 'Content Audit failed', { id: toastId });
    } finally {
      setIsAuditing(false);
    }
  };

  const handleRewrite = async (mode: string) => {
    if (!auditResult) return;
    setIsRewriting(true);
    const toastId = toast.loading(isRtl ? 'جاري إعادة الكتابة...' : 'Rewriting script...');
    try {
      const rewriteContext = {
        transcriptText: resolveTranscript(project, videoTrackItems).text,
        weaknesses: [
          ...(auditResult.hook?.weaknesses || []),
          ...(auditResult.value?.weaknesses || []),
          ...(auditResult.cta?.weaknesses || [])
        ],
        recommendations: [
          ...(auditResult.hook?.suggestions || []),
          ...(auditResult.value?.suggestions || []),
          ...(auditResult.cta?.suggestions || [])
        ],
        improvedHook: auditResult.improvedHook,
        improvedCTA: auditResult.improvedCTA
      };
      const response = await fetch('/api/ai/rewrite-script', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rewriteContext, mode })
      });
      if (!response.ok) throw new Error('Rewrite failed');
      const result = await response.json();
      
      const newRewrite = {
        id: crypto.randomUUID(),
        sourceAuditId: auditResult.id,
        sourceAuditVersion: auditResult.createdAt,
        mode,
        status: "draft",
        createdAt: new Date().toISOString(),
        script: result.rewrittenScript,
        changesSummary: result.changesSummary,
        estimatedDuration: result.estimatedDuration,
        estimatedBeforeScore: result.estimatedBeforeScore || auditResult.overallScore,
        estimatedAfterScore: result.estimatedAfterScore
      };

      const newRewritesList = [newRewrite, ...rewrites];
      setRewrites(newRewritesList);

      if (project?.id && token) {
        await ArtifactRegistry.register({
          project,
          token,
          type: 'rewrite',
          model: 'DeepSeek-V3',
          source: 'AIAuditPanel',
          createdBy: 'ai',
          metadata: newRewrite,
          derivedFrom: project.blocks_json?.currentSelections?.auditId,
          usage: { provider: 'DeepSeek', model: 'DeepSeek-V3', feature: 'rewrite', success: true },
          workflow: { stage: 'REWRITE', state: 'COMPLETED' }
        });
      }
      toast.success(isRtl ? 'تمت إعادة الكتابة' : 'Script rewritten successfully', { id: toastId });
    } catch (error) {
      console.error(error);
      toast.error(isRtl ? 'فشلت عملية إعادة الكتابة' : 'Rewrite failed', { id: toastId });
    } finally {
      setIsRewriting(false);
    }
  };

  const handleApproveRewrite = async (rewriteId: string) => {
    if (!project?.id || !token) return;
    const hasApproved = rewrites.some(r => r.status === 'approved');
    setRewrites(prev => prev.map(rw => rw.id === rewriteId ? { ...rw, status: 'approved', selectedForVoice: !hasApproved } : rw));
    
    const artifacts = project.blocks_json?.aiArtifacts || [];
    const artifact = artifacts.find((a: any) => a.id === rewriteId || a.metadata?.id === rewriteId);
    if (artifact) {
      await ArtifactRegistry.updateStatus(project, token, artifact.id, 'approved');
    }
    await emitProjectEvent('rewrite_approved', { rewriteId }, project, token);
    toast.success(isRtl ? 'تم اعتماد النص بنجاح' : 'Rewrite approved');
  };

  const handleRejectRewrite = async (rewriteId: string) => {
    if (!project?.id || !token) return;
    setRewrites(prev => prev.map(rw => rw.id === rewriteId ? { ...rw, status: 'rejected', selectedForVoice: false } : rw));
    await emitProjectEvent('rewrite_rejected', { rewriteId }, project, token);
    toast.error(isRtl ? 'تم رفض النص' : 'Rewrite rejected');
  };

  const getConfidenceLevel = (score: number) => score > 80 ? 'High' : score > 50 ? 'Medium' : 'Low';
  const getConfidenceColor = (score: number) => score > 80 ? 'text-emerald-400' : score > 50 ? 'text-yellow-400' : 'text-red-400';

  if (!auditResult && !isAuditing) {
    return (
      <div className="h-full flex flex-col items-center justify-center text-slate-400 p-8 text-center bg-[#020617]">
        <div className="w-20 h-20 rounded-full bg-blue-900/20 flex items-center justify-center mb-6 shadow-[0_0_50px_rgba(56,189,248,0.1)]">
          <Stethoscope className="w-10 h-10 text-[#38BDF8]" />
        </div>
        <h2 className="text-xl font-bold text-white mb-2">AI Content Audit</h2>
        <p className="text-sm max-w-sm mb-8 text-slate-400">
          Analyze your script's hook, call to action, and alignment with your initial video goals to predict viral potential.
        </p>
        <button onClick={handleRunAudit} className="px-8 py-3 bg-[#00A6FB] text-white font-bold rounded-xl hover:bg-[#0095e0] transition-colors shadow-lg shadow-[#00A6FB]/20 flex items-center gap-2">
          <Play className="w-5 h-5 fill-current" /> Run Full Audit
        </button>
      </div>
    );
  }

  if (isAuditing) {
    return (
      <div className="h-full flex flex-col items-center justify-center bg-[#020617]">
        <Loader2 className="w-12 h-12 text-[#38BDF8] animate-spin mb-4" />
        <p className="text-slate-300 font-medium animate-pulse text-lg">Analyzing Script Psychology...</p>
        <p className="text-slate-500 text-sm mt-2">Checking Hook, Value Delivery, and CTA</p>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col bg-[#020617] overflow-y-auto custom-scrollbar animate-in fade-in">
      <div className="sticky top-0 z-10 bg-[#020617]/90 backdrop-blur-md border-b border-[#1E293B] p-4 flex items-center justify-between">
        <div>
          <h2 className="text-xl font-bold text-white flex items-center gap-2">
            <Stethoscope className="w-5 h-5 text-[#38BDF8]" /> Audit Results
          </h2>
        </div>
        <button onClick={handleRunAudit} className="px-4 py-2 bg-slate-800 text-slate-200 text-sm font-bold rounded-lg hover:bg-slate-700 transition-colors flex items-center gap-2 border border-slate-700">
          <RotateCcw className="w-4 h-4" /> Re-run Audit
        </button>
      </div>

      <div className="p-6 space-y-6">
        
        {/* P8 - AI Metrics KPI Card */}
        <div className="bg-slate-800/30 border border-[#1E293B] rounded-xl p-5">
           <h3 className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-4 flex items-center gap-2">
             <LayoutTemplate className="w-4 h-4 text-blue-400" /> AI Metrics
           </h3>
           <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
              <div>
                <div className="text-[10px] text-slate-500 uppercase tracking-wider mb-1">Overall Score</div>
                <div className="text-2xl font-black text-emerald-400">{auditResult.overallScore}</div>
              </div>
              <div>
                <div className="text-[10px] text-slate-500 uppercase tracking-wider mb-1">Retention</div>
                <div className="text-xl font-bold text-purple-400">{auditResult.estimatedRetention ? `+${auditResult.estimatedRetention}%` : '-'}</div>
              </div>
              <div>
                <div className="text-[10px] text-slate-500 uppercase tracking-wider mb-1">Virality</div>
                <div className="text-xl font-bold text-green-400">{auditResult.estimatedVirality ? `+${auditResult.estimatedVirality}%` : '-'}</div>
              </div>
              <div>
                <div className="text-[10px] text-slate-500 uppercase tracking-wider mb-1">Duration</div>
                <div className="text-xl font-bold text-blue-400">{auditResult.estimatedDuration || 42} sec</div>
              </div>
              <div>
                <div className="text-[10px] text-slate-500 uppercase tracking-wider mb-1">Overall Confidence</div>
                <div className={`text-xl font-bold ${getConfidenceColor(auditResult.overallScore)}`}>
                  {getConfidenceLevel(auditResult.overallScore)}
                </div>
              </div>
           </div>
        </div>

        {/* P7 - AI Confidence Categories */}
        <div className="bg-slate-800/20 border border-slate-700/50 rounded-xl p-5">
           <h3 className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-4 flex items-center gap-2">
             <Shield className="w-4 h-4 text-purple-400" /> Confidence Analysis
           </h3>
           <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <div>
                <div className="text-xs text-slate-400 mb-1">Hook</div>
                <div className={`text-sm font-bold ${getConfidenceColor(auditResult.hook?.score || 0)}`}>{getConfidenceLevel(auditResult.hook?.score || 0)}</div>
                <div className="text-[10px] text-slate-500 mt-1">{auditResult.hook?.score > 80 ? 'Strong opening identified' : 'Needs improvement'}</div>
              </div>
              <div>
                <div className="text-xs text-slate-400 mb-1">Value</div>
                <div className={`text-sm font-bold ${getConfidenceColor(auditResult.value?.score || 0)}`}>{getConfidenceLevel(auditResult.value?.score || 0)}</div>
                <div className="text-[10px] text-slate-500 mt-1">Core message clarity</div>
              </div>
              <div>
                <div className="text-xs text-slate-400 mb-1">CTA</div>
                <div className={`text-sm font-bold ${getConfidenceColor(auditResult.cta?.score || 0)}`}>{getConfidenceLevel(auditResult.cta?.score || 0)}</div>
                <div className="text-[10px] text-slate-500 mt-1">Call to action effectiveness</div>
              </div>
              <div>
                <div className="text-xs text-slate-400 mb-1">Off-topic</div>
                <div className="text-sm font-bold text-blue-400">{auditResult.offTopicSegments?.length ? 'Low' : 'High'}</div>
                <div className="text-[10px] text-slate-500 mt-1">Script focus stability</div>
              </div>
           </div>
        </div>

        <div className="grid md:grid-cols-2 gap-6">
          <SectionCard title="The Hook" score={auditResult.hook?.score} data={auditResult.hook} icon={<Target className="w-5 h-5 text-blue-400" />} color="blue" />
          <SectionCard title="Call to Action" score={auditResult.cta?.score} data={auditResult.cta} icon={<MessageSquare className="w-5 h-5 text-pink-400" />} color="pink" />
        </div>

        {/* Rewrite Engine Section */}
        <div className="mt-8 pt-8 border-t border-[#1E293B]">
          <h2 className="text-xl font-bold text-white mb-4 flex items-center gap-2">
            <Wand2 className="w-5 h-5 text-purple-400" /> AI Script Rewrite Engine
          </h2>
          
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-8">
            <button onClick={() => handleRewrite('improve')} disabled={isRewriting} className="p-4 rounded-xl border border-slate-700 bg-slate-800/50 hover:bg-slate-800 transition-all">
              <div className="text-sm font-bold text-white mb-1">Improve</div>
              <div className="text-[10px] text-slate-400">Fix weaknesses</div>
            </button>
            <button onClick={() => handleRewrite('aggressive')} disabled={isRewriting} className="p-4 rounded-xl border border-purple-900/50 bg-purple-900/20 hover:bg-purple-900/40 transition-all">
              <div className="text-sm font-bold text-purple-300 mb-1">Aggressive</div>
              <div className="text-[10px] text-purple-400/70">Full rewrite</div>
            </button>
            <button onClick={() => handleRewrite('hook_only')} disabled={isRewriting} className="p-4 rounded-xl border border-yellow-900/50 bg-yellow-900/20 hover:bg-yellow-900/40 transition-all">
              <div className="text-sm font-bold text-yellow-300 mb-1">Hook Only</div>
              <div className="text-[10px] text-yellow-400/70">Apply new hook</div>
            </button>
            <button onClick={() => handleRewrite('cta_only')} disabled={isRewriting} className="p-4 rounded-xl border border-emerald-900/50 bg-emerald-900/20 hover:bg-emerald-900/40 transition-all">
              <div className="text-sm font-bold text-emerald-300 mb-1">CTA Only</div>
              <div className="text-[10px] text-emerald-400/70">Apply new CTA</div>
            </button>
          </div>

          {/* P5 - Review Center */}
          {rewrites.length > 0 && (
            <div className="space-y-6">
              <h3 className="text-sm font-bold text-slate-400 uppercase tracking-widest mb-4">Review Center</h3>
              {rewrites.map((rw: any, index: number) => (
                <div key={rw.id} className="bg-[#0b1220] border border-[#1E293B] rounded-xl overflow-hidden shadow-lg animate-in fade-in">
                  
                  {/* Card Header */}
                  <div className="p-5 border-b border-[#1E293B] flex justify-between items-start bg-slate-800/20">
                     <div>
                       <h3 className="text-lg font-bold text-white flex items-center gap-2">
                         Rewrite v{rewrites.length - index} <span className="text-[10px] font-mono text-slate-500 uppercase px-2 py-0.5 bg-slate-800 rounded">{rw.mode}</span>
                       </h3>
                       <p className="text-xs text-slate-400 mt-1">Generated by DeepSeek-V3 • {new Date(rw.createdAt).toLocaleString()}</p>
                     </div>
                     <div className="flex gap-2">
                       {rw.status === 'draft' && <span className="px-3 py-1 bg-blue-900/30 text-blue-400 rounded-full text-xs font-bold border border-blue-900/50">Draft</span>}
                       {rw.status === 'approved' && <span className="px-3 py-1 bg-green-900/30 text-green-400 rounded-full text-xs font-bold border border-green-900/50 flex items-center gap-1"><CheckCircle className="w-3 h-3" /> Approved</span>}
                       {rw.status === 'rejected' && <span className="px-3 py-1 bg-red-900/30 text-red-400 rounded-full text-xs font-bold border border-red-900/50 flex items-center gap-1"><X className="w-3 h-3" /> Rejected</span>}
                     </div>
                  </div>

                  {/* Metrics KPI row for this rewrite */}
                  <div className="grid grid-cols-2 md:grid-cols-5 gap-px bg-[#1E293B]">
                     <div className="bg-[#0b1220] p-4 text-center">
                        <div className="text-[10px] text-slate-500 uppercase tracking-wider mb-1">Estimated Score</div>
                        <div className="text-sm font-black text-emerald-400">{rw.estimatedBeforeScore} → {rw.estimatedAfterScore}</div>
                     </div>
                     <div className="bg-[#0b1220] p-4 text-center">
                        <div className="text-[10px] text-slate-500 uppercase tracking-wider mb-1">Reading Time</div>
                        <div className="text-sm font-bold text-slate-300">{rw.estimatedDuration} sec</div>
                     </div>
                     <div className="bg-[#0b1220] p-4 text-center">
                        <div className="text-[10px] text-slate-500 uppercase tracking-wider mb-1">Retention</div>
                        <div className="text-sm font-bold text-purple-400">+{Math.floor((rw.estimatedAfterScore - rw.estimatedBeforeScore) * 0.8)}%</div>
                     </div>
                     <div className="bg-[#0b1220] p-4 text-center">
                        <div className="text-[10px] text-slate-500 uppercase tracking-wider mb-1">Virality</div>
                        <div className="text-sm font-bold text-blue-400">+{Math.floor((rw.estimatedAfterScore - rw.estimatedBeforeScore) * 0.6)}%</div>
                     </div>
                     <div className="bg-[#0b1220] p-4 text-center">
                        <div className="text-[10px] text-slate-500 uppercase tracking-wider mb-1">Confidence</div>
                        <div className="text-sm font-bold text-emerald-400">High</div>
                     </div>
                  </div>

                  {/* Actions & Expanded Content */}
                  <div className="p-5 bg-slate-900/50">
                    <div className="flex flex-wrap gap-2 mb-4 pb-4 border-b border-slate-800">
                      <button onClick={() => { setExpandedRewriteId(expandedRewriteId === rw.id ? null : rw.id); setViewMode('preview'); }} className={`px-4 py-2 rounded-lg text-sm font-bold transition-colors ${expandedRewriteId === rw.id && viewMode === 'preview' ? 'bg-slate-700 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}`}>Preview</button>
                      <button onClick={() => { setExpandedRewriteId(expandedRewriteId === rw.id ? null : rw.id); setViewMode('compare'); }} className={`px-4 py-2 rounded-lg text-sm font-bold transition-colors ${expandedRewriteId === rw.id && viewMode === 'compare' ? 'bg-slate-700 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}`}>Compare</button>
                      
                      <div className="flex-1" />
                      
                      {rw.status === 'draft' && (
                        <>
                          <button onClick={() => handleRejectRewrite(rw.id)} className="px-4 py-2 bg-red-900/20 text-red-400 rounded-lg text-sm font-bold border border-red-900/50 hover:bg-red-900/40">Reject</button>
                          <button onClick={() => handleApproveRewrite(rw.id)} className="px-4 py-2 bg-emerald-600 text-white rounded-lg text-sm font-bold hover:bg-emerald-500 shadow-lg shadow-emerald-900/20">Approve</button>
                        </>
                      )}
                    </div>

                    {expandedRewriteId === rw.id && (
                      <div className="animate-in slide-in-from-top-2 duration-200">
                        {viewMode === 'preview' ? (
                          <div>
                            <div className="text-xs font-bold text-slate-500 mb-2">AI Rewrite Preview</div>
                            <div className="bg-black/40 rounded-lg p-4 text-slate-300 text-sm leading-relaxed border border-slate-800 h-64 overflow-y-auto custom-scrollbar">
                              {rw.script}
                            </div>
                          </div>
                        ) : (
                          <div>
                            <div className="text-xs font-bold text-slate-500 mb-2 flex justify-between items-center">
                              <span>Visual Diff</span>
                              <div className="flex gap-3 text-[10px]">
                                <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-emerald-500"/> Added</span>
                                <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-red-500"/> Removed</span>
                              </div>
                            </div>
                            <VisualDiff original={resolveTranscript(project, videoTrackItems).text || ''} rewrite={rw.script} />
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

      </div>
    </div>
  );
}

// Subcomponents

function VisualDiff({ original, rewrite }: { original: string, rewrite: string }) {
  const diffParts = diffWords(original || '', rewrite || '');
  
  return (
    <div className="bg-black/40 rounded-lg p-4 text-slate-300 text-sm leading-relaxed border border-slate-800 h-64 overflow-y-auto custom-scrollbar font-mono">
      {diffParts.map((part, i) => {
        if (part.added) return <span key={i} className="bg-emerald-900/60 text-emerald-300 px-1 mx-0.5 rounded border border-emerald-700/50">{part.value}</span>;
        if (part.removed) return <span key={i} className="bg-red-900/40 text-red-400 px-1 mx-0.5 rounded line-through opacity-70 border border-red-900/50">{part.value}</span>;
        
        let val = part.value;
        if (val.length > 80) {
           val = val.substring(0, 30) + ' ... \n[unchanged block collapsed]\n ... ' + val.substring(val.length - 30);
        }
        return <span key={i} className="opacity-50 whitespace-pre-wrap">{val}</span>;
      })}
    </div>
  );
}

function SectionCard({ title, score, data, icon, color }: any) {
  if (!data) return null;
  const isGood = score >= 80;
  const isWarning = score >= 60 && score < 80;
  const isDanger = score < 60;
  
  let scoreColorClass = 'text-green-400';
  if (isWarning) scoreColorClass = 'text-yellow-400';
  if (isDanger) scoreColorClass = 'text-red-400';

  return (
    <div className="bg-slate-800/20 border border-slate-700/50 rounded-2xl p-5 hover:bg-slate-800/40 transition-colors">
      <div className="flex justify-between items-start mb-4">
        <h3 className={`text-sm font-bold flex items-center gap-2 text-${color}-400`}>
          {icon} {title}
        </h3>
        <div className={`text-xl font-black ${scoreColorClass}`}>{score}/100</div>
      </div>

      <div className="space-y-4">
        {data.weaknesses?.length > 0 && (
          <div>
            <h4 className="text-xs font-bold text-slate-500 uppercase tracking-widest mb-2 flex items-center gap-2">
              <AlertTriangle className="w-3 h-3 text-red-400" /> Weaknesses
            </h4>
            <ul className="space-y-1">
              {data.weaknesses.map((item: string, i: number) => (
                <li key={i} className="text-sm text-slate-300 pl-4 relative before:content-[''] before:absolute before:left-0 before:top-2 before:w-1.5 before:h-1.5 before:bg-red-500/50 before:rounded-full">
                  {item}
                </li>
              ))}
            </ul>
          </div>
        )}

        {data.suggestions?.length > 0 && (
          <div className="pt-2 border-t border-slate-700/50">
            <h4 className="text-xs font-bold text-slate-500 uppercase tracking-widest mb-2 flex items-center gap-2">
              <Sparkles className="w-3 h-3 text-emerald-400" /> Recommendations
            </h4>
            <ul className="space-y-1">
              {data.suggestions.map((item: string, i: number) => (
                <li key={i} className="text-sm text-emerald-100/70 pl-4 relative before:content-[''] before:absolute before:left-0 before:top-2 before:w-1.5 before:h-1.5 before:bg-emerald-500/50 before:rounded-full">
                  {item}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
