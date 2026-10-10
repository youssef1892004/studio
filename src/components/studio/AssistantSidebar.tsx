import React, { useState } from 'react';
import { 
  Sparkles, CheckCircle2, Circle, AlertTriangle, 
  History, Target, Wand2, X, ChevronRight, Activity, 
  ArrowRight, FileText, CheckCircle, Database, LayoutDashboard, DollarSign, BarChart3, Info, GitBranch, Shield
} from 'lucide-react';
import { WorkflowState, WorkflowEvent, WorkflowStatus } from '@/lib/project-events';
import { 
  resolveWorkflow, 
  resolveProjectAssets, 
  resolvePendingTasks, 
  resolveOperationQueue,
  resolveProjectScore,
  getArtifactIndex,
  resolveTranscript
} from '@/lib/project-state';
import { AIArtifact } from '@/lib/ai-artifacts';

interface AssistantSidebarProps {
  project: any;
  isOpen: boolean;
  onClose: () => void;
  onActionClick: (actionId: string) => void;
  videoTrackItems?: any[];
}

export default function AssistantSidebar({ project, isOpen, onClose, onActionClick, videoTrackItems = [] }: AssistantSidebarProps) {
  const [activeTab, setActiveTab] = useState<'overview' | 'tasks' | 'artifacts' | 'activity'>('overview');

  if (!isOpen) return null;

  const blocksJson = project?.blocks_json || {};
  const workflow = resolveWorkflow(project) || { transcript: { status: WorkflowStatus.NOT_STARTED }, audit: { status: WorkflowStatus.BLOCKED }, rewrite: { status: WorkflowStatus.BLOCKED }, voice: { status: WorkflowStatus.BLOCKED }, timeline: { status: WorkflowStatus.BLOCKED }, export: { status: WorkflowStatus.BLOCKED } };
  const activityFeed: WorkflowEvent[] = blocksJson.projectActivity || [];
  const artifacts: AIArtifact[] = blocksJson.aiArtifacts || [];
  
  const currentAudit = blocksJson.aiAuditResult;
  const currentScore = resolveProjectScore(project);
  const operations = resolveOperationQueue(project);
  
  // Find the highest estimated score from rewrites
  const rewrites: any[] = blocksJson.aiRewrites || [];
  let potentialScore = currentScore;
  rewrites.forEach(rw => {
    if (rw.estimatedAfterScore && rw.estimatedAfterScore > potentialScore) {
      potentialScore = rw.estimatedAfterScore;
    }
  });
  
  const scoreImprovement = potentialScore - currentScore;

  // AI Usage Stats
  const aiUsageEvents = blocksJson.aiUsageEvents || [];
  const modelStats = aiUsageEvents.reduce((acc: any, event: any) => {
    const provider = event.provider || 'Other';
    if (!acc[provider]) acc[provider] = 0;
    acc[provider]++;
    return acc;
  }, {});
  
  const estimatedCost = aiUsageEvents.reduce((acc: number, event: any) => {
    return acc + (event.estimatedCost || 0);
  }, 0);

  const formatStatusText = (status: string) => {
    return status.split('_').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
  };

  const pendingTasks = resolvePendingTasks(project);

  const accurateTranscript = resolveTranscript(project, videoTrackItems);
  const getAssistantMessage = () => {
    if (accurateTranscript.status !== 'completed' || !accurateTranscript.text) {
      return {
        situation: "Welcome to Muejam Studio. No transcript found.",
        why: "A transcript is required to analyze your video and generate insights.",
        actionLabel: "Generate Transcript",
        actionId: "transcript",
      };
    }
    if (workflow.audit.status !== WorkflowStatus.COMPLETED) {
      return {
        situation: "Transcript completed successfully.",
        why: "Running an AI Audit will identify weak hooks, off-topic segments, and missing CTAs.",
        actionLabel: "Run AI Audit",
        actionId: "ai_audit",
      };
    }
    if (workflow.rewrite.status !== WorkflowStatus.COMPLETED) {
      return {
        situation: "AI Audit completed. Opportunities found.",
        why: "Improving the script can increase retention and virality.",
        actionLabel: "Generate Rewrite",
        actionId: "ai_audit",
      };
    }
    if (workflow.voice.status !== WorkflowStatus.COMPLETED) {
      return {
        situation: "Rewrite approved.",
        why: "Generating an AI Voice will bring your new script to life.",
        actionLabel: "Generate Voice",
        actionId: "voice",
      };
    }
    return {
      situation: "Voice generated successfully.",
      why: "Adding it to the timeline will sync it with your video.",
      actionLabel: "Add To Timeline",
      actionId: "timeline",
    };
  };

  const assistantMessage = getAssistantMessage();

  return (
    <div className="absolute right-0 top-0 bottom-0 w-[340px] h-full bg-[#0A1118] border-l border-[#1E293B] flex flex-col shadow-2xl z-[60]">
      
      {/* Header */}
      <div className="h-14 px-4 flex items-center justify-between shrink-0 bg-[#0A1118]">
        <h2 className="font-bold text-white flex items-center gap-2 text-sm">
          <Sparkles className="w-4 h-4 text-purple-400" /> AI Assistant
        </h2>
        <button onClick={onClose} className="p-1 hover:bg-slate-800 rounded-lg text-slate-400 hover:text-white transition-colors">
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Tabs */}
      <div className="flex px-4 pt-2 border-b border-[#1E293B] shrink-0 gap-4">
        <button onClick={() => setActiveTab('overview')} className={`pb-2 text-xs font-bold transition-colors ${activeTab === 'overview' ? 'text-white border-b-2 border-blue-500' : 'text-slate-500 hover:text-slate-300'}`}>Overview</button>
        <button onClick={() => setActiveTab('tasks')} className={`pb-2 text-xs font-bold transition-colors ${activeTab === 'tasks' ? 'text-white border-b-2 border-blue-500' : 'text-slate-500 hover:text-slate-300'}`}>Tasks</button>
        <button onClick={() => setActiveTab('artifacts')} className={`pb-2 text-xs font-bold transition-colors ${activeTab === 'artifacts' ? 'text-white border-b-2 border-blue-500' : 'text-slate-500 hover:text-slate-300'}`}>Artifacts</button>
        <button onClick={() => setActiveTab('activity')} className={`pb-2 text-xs font-bold transition-colors ${activeTab === 'activity' ? 'text-white border-b-2 border-blue-500' : 'text-slate-500 hover:text-slate-300'}`}>Activity</button>
      </div>

      {/* Scrollable Content Area */}
      <div className="flex-1 overflow-y-auto custom-scrollbar p-4">
        
        {/* OVERVIEW TAB */}
        {activeTab === 'overview' && (
          <div className="space-y-6 relative animate-in fade-in duration-300">
            
            <ProjectJourneyHeader workflow={workflow} project={project} videoTrackItems={videoTrackItems} onActionClick={onActionClick} />
            <ActiveOperationCard operations={operations} />
            
            <RecommendationCard 
              situation={assistantMessage.situation} 
              why={assistantMessage.why} 
              actionLabel={assistantMessage.actionLabel} 
              onAction={() => onActionClick(assistantMessage.actionId)} 
            />
            
            <KPICard 
              score={potentialScore || currentScore} 
              retention={15} // Placeholder based on rewrite
              virality={8} // Placeholder based on rewrite
              confidence="High" 
            />

          </div>
        )}

        {/* TASKS TAB */}
        {activeTab === 'tasks' && (
          <div className="space-y-4 animate-in fade-in duration-300">
            {pendingTasks.length > 0 ? (
              <>
                <div className="bg-slate-800/40 border border-[#1E293B] rounded-xl p-4">
                  <div className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-1">Next Task</div>
                  <div className="text-lg font-bold text-white mb-2">{pendingTasks[0].label}</div>
                  <div className="flex items-center justify-between mt-3">
                    <div className="flex items-center gap-1">
                      <div className={`w-2 h-2 rounded-full ${pendingTasks[0].priority === 'High' ? 'bg-red-500' : pendingTasks[0].priority === 'Medium' ? 'bg-yellow-500' : 'bg-blue-500'}`} />
                      <span className="text-xs text-slate-400">Priority: {pendingTasks[0].priority}</span>
                    </div>
                    <button 
                      onClick={() => onActionClick(pendingTasks[0].id)}
                      className="px-4 py-1.5 bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold rounded shadow transition-colors"
                    >
                      Open
                    </button>
                  </div>
                </div>

                {pendingTasks.length > 1 && (
                  <div className="mt-6">
                    <div className="text-xs font-bold text-slate-500 uppercase tracking-widest mb-3">Pending Tasks</div>
                    <div className="space-y-2">
                      {pendingTasks.slice(1).map((pt, i) => (
                        <button 
                          key={i}
                          onClick={() => onActionClick(pt.id)}
                          className="w-full flex items-center justify-between p-3 bg-slate-800/20 hover:bg-slate-800/60 border border-[#1E293B] rounded-lg transition-colors group"
                        >
                          <div className="flex items-center gap-2 text-sm text-slate-300">
                            <div className={`w-1.5 h-1.5 rounded-full ${pt.priority === 'High' ? 'bg-red-500' : pt.priority === 'Medium' ? 'bg-yellow-500' : 'bg-blue-500'}`} />
                            {pt.label}
                          </div>
                          <span className="text-[10px] text-slate-500 font-bold group-hover:text-blue-400 transition-colors">OPEN</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="text-center text-slate-500 text-sm mt-8">All AI tasks completed!</div>
            )}
          </div>
        )}

        {/* ARTIFACTS TAB */}
        {activeTab === 'artifacts' && (
          <div className="space-y-4 animate-in fade-in duration-300">
            <h3 className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-3 flex items-center gap-2">
              <GitBranch className="w-4 h-4 text-purple-400" /> Artifact Tree
            </h3>
            
            {artifacts.length === 0 ? (
              <div className="text-center text-slate-500 text-sm mt-8">No AI artifacts generated yet.</div>
            ) : (
              <div className="relative pl-3 border-l-2 border-[#1E293B] ml-2 space-y-4 py-2">
                {artifacts.map((art) => (
                  <div key={art.id} className="relative">
                    <div className={`absolute -left-[19px] top-1.5 w-3 h-3 rounded-full border-2 border-[#0A1118] ${
                      art.status === 'approved' ? 'bg-emerald-500' :
                      art.status === 'rejected' ? 'bg-red-500' :
                      'bg-blue-500'
                    }`} />
                    <div className="bg-slate-800/40 border border-[#1E293B] p-3 rounded-lg hover:border-slate-600 transition-colors cursor-pointer">
                      <div className="flex justify-between items-start mb-1">
                        <span className="text-sm font-bold text-slate-200 capitalize">{art.type}</span>
                        <span className="text-[10px] font-mono text-slate-500">v{art.version}</span>
                      </div>
                      <div className="text-xs text-slate-400 flex items-center justify-between">
                        <span className="capitalize text-slate-500">{art.status}</span>
                        <span className="text-[10px] bg-slate-800 px-1.5 py-0.5 rounded text-slate-400">{art.model}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ACTIVITY TAB (Execution Timeline) */}
        {activeTab === 'activity' && (
          <div className="space-y-6 relative animate-in fade-in duration-300">
             
             {/* AI Cost Monitor */}
             <div className="bg-slate-800/30 rounded-xl p-3 border border-[#1E293B] mb-6">
                <h3 className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-3 flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-emerald-400" /> Usage & Cost
                </h3>
                <div className="space-y-2 mb-3">
                  {Object.keys(modelStats).length === 0 ? (
                    <div className="text-xs text-slate-500 text-center py-2">No usage recorded yet</div>
                  ) : (
                    Object.entries(modelStats).map(([provider, count]) => (
                      <div key={provider} className="flex justify-between items-center text-xs">
                        <span className="text-slate-400">{provider}</span>
                        <span className="text-slate-300 font-medium">{String(count)} requests</span>
                      </div>
                    ))
                  )}
                </div>
                <div className="pt-2 border-t border-slate-700/50 flex justify-between items-center">
                  <span className="text-xs text-slate-500 font-medium flex items-center gap-1">
                    <DollarSign className="w-3 h-3" /> Estimated Cost
                  </span>
                  <span className="text-sm font-bold text-emerald-400">${estimatedCost.toFixed(4)}</span>
                </div>
             </div>

             <h3 className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-3">Execution Timeline</h3>
             
             {activityFeed.length === 0 ? (
               <div className="text-center text-slate-500 text-sm mt-8">No events yet.</div>
             ) : (
               <div className="relative">
                 <div className="absolute left-[39px] top-4 bottom-4 w-px bg-[#1E293B] -z-10" />
                 {activityFeed.map((event, idx) => (
                   <div key={event.id || idx} className="flex gap-4">
                     <div className="text-xs font-mono text-slate-500 mt-0.5 shrink-0 w-8 text-right">
                       {new Date(event.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }).replace(/ AM| PM/i, '')}
                     </div>
                     <div className="mt-1 bg-[#0A1118] py-0.5 shrink-0">
                       <div className={`w-3 h-3 rounded-full border-2 border-[#0A1118] ring-2 ring-[#1E293B] ${
                         event.type.includes('error') || event.type.includes('rejected') ? 'bg-red-500' :
                         event.type.includes('waiting') ? 'bg-yellow-500' :
                         'bg-blue-500'
                       }`} />
                     </div>
                     <div className="flex-1 pb-6">
                       <div className="text-sm font-bold text-slate-300">
                         {formatStatusText(event.type)}
                       </div>
                       
                       <div className="mt-2 flex flex-wrap gap-2">
                         <div className="text-[10px] text-slate-400 bg-slate-800/50 px-2 py-0.5 rounded border border-slate-700">
                           {event.type.includes('transcript') ? 'Deepgram Nova-2' : 
                            event.type.includes('audit') || event.type.includes('rewrite') ? 'DeepSeek-V3' : 
                            event.type.includes('voice') ? 'ElevenLabs' : 'System'}
                         </div>
                       </div>
                     </div>
                   </div>
                 ))}
               </div>
             )}
          </div>
        )}

      </div>
    </div>
  );
}

// Subcomponents

function ProjectJourneyHeader({ workflow, project, videoTrackItems, onActionClick }: any) {
  const accurateTranscript = resolveTranscript(project, videoTrackItems || []);
  const stages = [
    { id: 'import', label: 'Import', s: 'completed' },
    { id: 'transcript', label: 'Transcript', s: accurateTranscript.status === 'completed' && accurateTranscript.text ? 'completed' : 'pending' },
    { id: 'ai_audit', label: 'Audit', s: workflow.audit.status },
    { id: 'ai_audit', label: 'Rewrite', s: workflow.rewrite.status },
    { id: 'ai_review', label: 'Review AI', s: project?.blocks_json?.aiArtifacts?.some((a: any) => a.type === 'directorReview') ? 'completed' : 'pending' },
    { id: 'voice', label: 'Voice', s: workflow.voice.status },
    { id: 'timeline', label: 'Timeline', s: workflow.timeline.status },
    { id: 'export', label: 'Export', s: workflow.export.status }
  ];

  let completedCount = stages.filter(s => s.s === WorkflowStatus.COMPLETED || s.s === 'completed').length;
  let progress = Math.round((completedCount / stages.length) * 100);

  return (
    <div className="bg-slate-800/40 rounded-xl p-4 border border-[#1E293B]">
       <div className="flex justify-between items-center mb-3">
         <span className="text-sm font-bold text-slate-300">Project Journey</span>
         <span className="text-sm font-black text-white">{progress}%</span>
       </div>
       <div className="flex gap-1 mb-4 h-1.5 rounded-full overflow-hidden bg-slate-800">
         <div className="bg-blue-500 h-full transition-all duration-500" style={{ width: `${progress}%` }} />
       </div>
       <div className="space-y-1.5">
         {stages.map((stage, idx) => {
           const isDone = stage.s === WorkflowStatus.COMPLETED || stage.s === 'completed';
           const isRunning = stage.s === WorkflowStatus.RUNNING;
           return (
             <button key={idx} onClick={() => onActionClick(stage.id)} className="w-full flex items-center justify-between text-xs hover:bg-slate-800/50 p-2 rounded transition-colors group">
                <span className={`font-bold flex items-center gap-2 ${isDone ? 'text-slate-300' : isRunning ? 'text-blue-400' : 'text-slate-500'}`}>
                  {isDone ? <CheckCircle2 className="w-4 h-4 text-emerald-500" /> : isRunning ? <Activity className="w-4 h-4 animate-pulse" /> : <Circle className="w-4 h-4" />}
                  {stage.label}
                </span>
                {isRunning && <span className="text-[10px] text-blue-400 font-mono">Running...</span>}
             </button>
           );
         })}
       </div>
    </div>
  );
}

function ActiveOperationCard({ operations }: any) {
  const running = operations.find((o: any) => o.status === 'running');
  if (!running) return null;

  return (
    <div className="bg-blue-900/10 border border-blue-500/30 rounded-xl p-4">
       <div className="flex justify-between items-center mb-3">
         <span className="text-xs font-bold text-blue-400 uppercase tracking-widest flex items-center gap-2">
           <Activity className="w-3.5 h-3.5 animate-pulse" /> Running {running.label}
         </span>
         <span className="text-[10px] text-blue-300 bg-blue-900/30 px-2 py-0.5 rounded border border-blue-500/20">DeepSeek-V3</span>
       </div>
       <div className="flex gap-1 mb-3 h-1.5 rounded-full overflow-hidden bg-slate-800">
         <div className="bg-blue-500 h-full w-2/3 animate-pulse transition-all duration-1000" />
       </div>
       <div className="flex justify-between text-[11px] font-mono text-slate-400">
         <span>Elapsed: 00:09</span>
         <span>Remaining: ~00:04</span>
       </div>
    </div>
  );
}

function RecommendationCard({ situation, why, actionLabel, onAction }: any) {
  return (
    <div className="bg-gradient-to-br from-slate-800 to-slate-900 border border-slate-700 rounded-xl p-4 shadow-lg relative overflow-hidden">
       <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-purple-500 to-blue-500" />
       
       <div className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-1">Current Situation</div>
       <h3 className="text-sm font-bold text-white mb-4">{situation}</h3>
       
       <div className="bg-purple-900/10 border border-purple-500/20 rounded-lg p-3 mb-4">
         <div className="text-xs font-bold text-purple-300 mb-1.5 flex items-center gap-1.5">
           <Info className="w-3.5 h-3.5"/> Why this matters
         </div>
         <p className="text-[11px] text-slate-300 leading-relaxed">{why}</p>
       </div>

       <div className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-2">Recommended Action</div>
       <button 
         onClick={onAction}
         className="w-full py-2.5 bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold rounded-lg transition-colors shadow-lg shadow-blue-900/20 flex items-center justify-center gap-2"
       >
         {actionLabel} <ArrowRight className="w-3.5 h-3.5" />
       </button>
    </div>
  );
}

function KPICard({ score, retention, virality, confidence }: any) {
  return (
    <div className="bg-slate-800/30 border border-[#1E293B] rounded-xl p-4">
      <div className="text-xs font-bold text-slate-500 uppercase tracking-widest mb-4 flex items-center gap-2">
        <Shield className="w-3.5 h-3.5 text-emerald-400"/> AI Metrics & KPIs
      </div>
      <div className="grid grid-cols-2 gap-4">
        <div>
          <div className="text-[10px] text-slate-400 mb-1">Overall Score</div>
          <div className="text-lg font-black text-emerald-400">{score || '-'}</div>
        </div>
        <div>
          <div className="text-[10px] text-slate-400 mb-1">Confidence</div>
          <div className="text-sm font-bold text-blue-400 mt-1">{confidence || '-'}</div>
        </div>
        <div>
          <div className="text-[10px] text-slate-400 mb-1">Retention</div>
          <div className="text-sm font-bold text-emerald-400 mt-1">{retention ? `+${retention}%` : '-'}</div>
        </div>
        <div>
          <div className="text-[10px] text-slate-400 mb-1">Virality</div>
          <div className="text-sm font-bold text-emerald-400 mt-1">{virality ? `+${virality}%` : '-'}</div>
        </div>
      </div>
    </div>
  );
}
