import React, { useState } from 'react';
import { UIDecision, DecisionStatus } from '@/lib/decision-framework/types';
import { Check, X, SkipForward, Undo2, Code, Shield, Sparkles, Target, AlertCircle } from 'lucide-react';

interface DecisionCardProps {
  decision: UIDecision;
  onApprove: (id: string) => void;
  onReject: (id: string) => void;
  onSkip: (id: string) => void;
  onUndo: (id: string) => void;
}

export default function DecisionCard({ decision, onApprove, onReject, onSkip, onUndo }: DecisionCardProps) {
  const [showJson, setShowJson] = useState(false);

  const StatusBadge = () => {
    switch(decision.status) {
      case 'approved': return <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 flex items-center gap-1"><Check className="w-3 h-3"/> معتمد</span>;
      case 'rejected': return <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-red-500/20 text-red-400 border border-red-500/30 flex items-center gap-1"><X className="w-3 h-3"/> مرفوض</span>;
      case 'skipped': return <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-500/20 text-slate-400 border border-slate-500/30 flex items-center gap-1"><SkipForward className="w-3 h-3"/> قيد التخطي</span>;
      default: return <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-yellow-500/20 text-yellow-400 border border-yellow-500/30 flex items-center gap-1"><AlertCircle className="w-3 h-3"/> قيد الانتظار</span>;
    }
  };

  const getConfidenceColor = (score: number) => {
    if (score > 90) return 'text-emerald-400';
    if (score > 70) return 'text-blue-400';
    if (score > 50) return 'text-yellow-400';
    return 'text-red-400';
  };

  return (
    <div className={`bg-[#0A1118] border ${decision.status === 'pending' ? 'border-blue-500/30' : 'border-[#1E293B]'} rounded-xl overflow-hidden shadow-lg transition-all text-right`} dir="rtl">
      
      {/* Header */}
      <div className="flex justify-between items-center p-4 border-b border-[#1E293B] bg-slate-900/30">
        <div className="flex items-center gap-3">
          <StatusBadge />
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <Target className="w-4 h-4 text-blue-400" />
            "{decision.target.join(', ')}"
          </h3>
        </div>
        <button onClick={() => setShowJson(!showJson)} className="text-slate-500 hover:text-slate-300 transition-colors p-1 rounded-lg hover:bg-slate-800">
          <Code className="w-4 h-4" />
        </button>
      </div>

      {showJson && (
        <div className="p-4 bg-black/50 border-b border-[#1E293B] text-[10px] font-mono text-slate-400 overflow-x-auto text-left" dir="ltr">
          <pre>{JSON.stringify(decision, null, 2)}</pre>
        </div>
      )}

      {/* Body */}
      <div className="p-4 space-y-4">
        
        {/* Reason */}
        <div className="bg-slate-800/20 rounded-lg p-3 border border-slate-800/50">
          <p className="text-sm text-slate-300 leading-relaxed">{decision.reason}</p>
        </div>

        {/* Evidence */}
        {decision.evidence && decision.evidence.length > 0 && (
          <div>
            <div className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-2 flex items-center gap-1">
              <Sparkles className="w-3 h-3" /> الأدلة والقرائن
            </div>
            <div className="flex flex-wrap gap-2">
              {decision.evidence.map((ev, i) => (
                <span key={i} className="px-2 py-1 bg-purple-500/10 text-purple-300 rounded text-xs border border-purple-500/20">
                  {ev === 'High model confidence' ? 'ثقة عالية من الذكاء الاصطناعي' : ev}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Confidence Breakdown */}
        <div>
          <div className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-2 flex items-center gap-1">
            <Shield className="w-3 h-3" /> تحليل نسبة الثقة
          </div>
          <div className="grid grid-cols-4 gap-2 text-center">
            <div className="bg-[#0A1118] p-2 rounded-lg border border-[#1E293B]">
              <div className="text-[9px] text-slate-500 uppercase">الإجمالي</div>
              <div className={`text-sm font-black ${getConfidenceColor(decision.confidence.overall)}`}>{decision.confidence.overall}%</div>
            </div>
            <div className="bg-[#0A1118] p-2 rounded-lg border border-[#1E293B]">
              <div className="text-[9px] text-slate-500 uppercase">الدلالي</div>
              <div className={`text-sm font-bold ${getConfidenceColor(decision.confidence.semantic || 0)}`}>{decision.confidence.semantic || 0}%</div>
            </div>
            <div className="bg-[#0A1118] p-2 rounded-lg border border-[#1E293B]">
              <div className="text-[9px] text-slate-500 uppercase">القواعد</div>
              <div className={`text-sm font-bold ${getConfidenceColor(decision.confidence.rules || 0)}`}>{decision.confidence.rules || 0}%</div>
            </div>
            <div className="bg-[#0A1118] p-2 rounded-lg border border-[#1E293B]">
              <div className="text-[9px] text-slate-500 uppercase">السجل</div>
              <div className={`text-sm font-bold ${getConfidenceColor(decision.confidence.history || 0)}`}>{decision.confidence.history || 0}%</div>
            </div>
          </div>
        </div>

        {/* Recommendations */}
        {decision.recommendations && decision.recommendations.length > 0 && (
          <div>
            <div className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-2">التوصيات المقترحة</div>
            
            <div className="bg-blue-500/10 border border-blue-500/30 p-3 rounded-lg mb-2 flex items-center gap-3">
              <div className="w-8 h-8 rounded-full bg-blue-500/20 flex items-center justify-center text-xl">
                {decision.recommendations[0].asset === 'Trophy' ? '🏆' : decision.recommendations[0].asset === 'Star' ? '⭐' : '✨'}
              </div>
              <div>
                <div className="text-xs font-bold text-blue-300">الموصى به: {decision.recommendations[0].asset}</div>
                <div className="text-[10px] text-blue-400/70">الحركة: {decision.recommendations[0].animation || 'Pop'}</div>
              </div>
            </div>

            {decision.recommendations.length > 1 && (
              <div className="flex flex-wrap gap-2">
                <span className="text-[10px] font-bold text-slate-500 uppercase pt-1">البدائل:</span>
                {decision.recommendations.slice(1).map((rec, i) => (
                  <span key={i} className="text-xs bg-slate-800 text-slate-300 px-2 py-1 rounded border border-[#1E293B]">
                    {rec.asset}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Footer Actions */}
      <div className="p-3 border-t border-[#1E293B] bg-slate-900/50 flex gap-2 justify-end">
        {decision.status !== 'pending' ? (
          <button onClick={() => onUndo(decision.id)} className="px-4 py-1.5 bg-slate-800 text-slate-300 rounded-lg text-xs font-bold border border-[#1E293B] hover:bg-slate-700 flex items-center gap-1">
            <Undo2 className="w-3.5 h-3.5" /> تراجع
          </button>
        ) : (
          <>
            <button onClick={() => onSkip(decision.id)} className="px-4 py-1.5 bg-slate-800 text-slate-300 rounded-lg text-xs font-bold border border-[#1E293B] hover:bg-slate-700">
              تخطي
            </button>
            <button onClick={() => onReject(decision.id)} className="px-4 py-1.5 bg-red-900/20 text-red-400 rounded-lg text-xs font-bold border border-red-900/50 hover:bg-red-900/40">
              رفض
            </button>
            <button onClick={() => onApprove(decision.id)} className="px-4 py-1.5 bg-emerald-600 text-white rounded-lg text-xs font-bold hover:bg-emerald-500 shadow-lg shadow-emerald-900/20">
              اعتماد
            </button>
          </>
        )}
      </div>

    </div>
  );
}
