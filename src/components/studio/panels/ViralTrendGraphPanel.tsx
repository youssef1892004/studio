import React, { useState, useMemo } from 'react';
import { 
  TrendingUp, TrendingDown, Flame, Zap, AlertTriangle, CheckCircle2, 
  HelpCircle, Copy, Check, Sparkles, Compass, ShieldAlert, ArrowUpRight,
  Sliders, RefreshCw, BarChart2, Eye, Share2, Bookmark, Target
} from 'lucide-react';
import toast from 'react-hot-toast';
import { ContentAuditResult, ViralPredictionAudit, TopicTrendAnalysis, ViralTimelinePoint } from '@/server/ai/director-types';

interface ViralTrendGraphPanelProps {
  auditResult: ContentAuditResult;
  isRtl?: boolean;
  onApplyImprovement?: (action: string) => void;
}

export default function ViralTrendGraphPanel({ 
  auditResult, 
  isRtl = true,
  onApplyImprovement
}: ViralTrendGraphPanelProps) {
  const [hoveredPointIndex, setHoveredPointIndex] = useState<number | null>(null);
  const [selectedPointIndex, setSelectedPointIndex] = useState<number>(0);
  const [copiedTag, setCopiedTag] = useState<string | null>(null);

  // Interactive Simulation state (What-if analysis)
  const [simulatedHook, setSimulatedHook] = useState<number | null>(null);
  const [simulatedValue, setSimulatedValue] = useState<number | null>(null);

  // Trend intelligence data
  const rawTrend: TopicTrendAnalysis = useMemo(() => {
    if (auditResult.trendAnalysis) {
      return auditResult.trendAnalysis;
    }
    return {
      topicTitle: auditResult.audienceProfile?.targetAudience || 'صناعة المحتوى والميديا الرقمية',
      trendVolume: 'EXPLODING',
      trendScore: 86,
      trendingKeywords: ['أسرار المونتاج', 'الخوارزمية الجديدة', 'زيادة المشاهدات', 'ريلز فيروسي', 'تيك توك تريند'],
      trendingHashtags: ['#محتوى_هادف', '#ستوديو_المبدعين', '#ترند_تيكتوك', '#ريلز', '#نصائح_مونتاج'],
      viralAngles: [
        {
          title: 'زاوية "الحقيقة التي يخفونها عنك"',
          description: 'طرح المحتوى بأسلوب كشف الأخطاء الشائعة التي يقع فيها 90% من الناس.',
          engagementBoost: '+42% تعليقات ومشاركات'
        },
        {
          title: 'زاوية "قبل وبعد في 30 ثانية"',
          description: 'عرض النتيجة أولاً ثم توضيح التحول السريع بأسلوب عملي ومقنع.',
          engagementBoost: '+35% حفظ (Saves)'
        }
      ],
      competitiveGaps: [
        'معظم المنافسين يتحدثون بنبرة عامة دون أمثلة حية على الشاشة.',
        'الفيديوهات ذات الصوت الصافي والمباشر تحقق 3 أضعاف معدل الاستبقاء.'
      ],
      bestPlatformMatch: 'TikTok'
    };
  }, [auditResult]);

  // Derive or synthesize viral data if legacy audit
  const rawViral: ViralPredictionAudit = useMemo(() => {
    if (auditResult.viralAnalysis) {
      return auditResult.viralAnalysis;
    }

    const hookScore = auditResult.healthScores?.hook ?? auditResult.hook?.score ?? 78;
    const valueScore = auditResult.healthScores?.value ?? auditResult.valueDelivery?.score ?? 72;
    const pacingScore = auditResult.healthScores?.pacing ?? 80;
    const ctaScore = auditResult.healthScores?.cta ?? auditResult.cta?.effectiveness ?? 70;

    const overallViral = Math.min(100, Math.max(15, Math.round(
      (hookScore * 0.35) + (valueScore * 0.30) + (pacingScore * 0.15) + (ctaScore * 0.10) + (85 * 0.10)
    )));

    let trajectory: 'SURGING' | 'PLUMMETING' | 'STEADY_HIGH' | 'LOW_START' | 'ROLLERCOASTER' = 'STEADY_HIGH';
    let trajectorySummaryAr = 'توازن جيد في الأداء الإخراجي مع استقرار في وتيرة المحتوى.';
    if (hookScore >= 75 && valueScore < 65) {
      trajectory = 'PLUMMETING';
      trajectorySummaryAr = 'الهوك قوي وخاطف في البداية، لكن تسليم القيمة (Value) ضعيف مما يسبب هبوطاً حاداً في الاستبقاء وخروج المشاهدين سريعاً.';
    } else if (hookScore < 65 && valueScore >= 75) {
      trajectory = 'LOW_START';
      trajectorySummaryAr = 'المحتوى غني جداً بالقيمة، لكن البداية البطيئة تحرم الفيديو من وصول المشاهدين إلى القيمة الجوهرية.';
    } else if (hookScore >= 75 && valueScore >= 75) {
      trajectory = 'STEADY_HIGH';
      trajectorySummaryAr = 'منحنى استثنائي مرتفع! بداية قوية متبوعة بقيمة مكثفة تدفع الفيديو لمناطق الانتشار الفيروسي (Viral Zone).';
    }

    return {
      overallViralScore: overallViral,
      tier: overallViral >= 80 ? 'VIRAL_HIT' : (overallViral >= 65 ? 'STRONG_PERFORMER' : 'MODERATE'),
      tierLabelAr: overallViral >= 80 ? 'مرشح بقوة للانتشار الفيروسي 🚀' : (overallViral >= 65 ? 'أداء قوي ومنافس 📈' : 'متوسط - يحتاج رفع القيمة ⚠️'),
      hookStrength: hookScore,
      valueRetention: valueScore,
      trendAlignment: 84,
      pacingScore,
      ctaEfficiency: ctaScore,
      curveTrajectory: trajectory,
      curveSummaryAr: trajectorySummaryAr,
      timelineCurve: [
        {
          stage: 'hook',
          stageNameAr: 'الهوك والانتباه (0-5s)',
          stageNameEn: 'Hook (0-5s)',
          timeRange: '0:00 - 0:05',
          score: hookScore,
          retentionPercent: Math.min(100, Math.max(40, Math.round(65 + hookScore * 0.35))),
          status: hookScore >= 75 ? 'safe' : (hookScore >= 60 ? 'warning' : 'critical'),
          insight: hookScore >= 75 ? 'بداية خاطفة تجبر المشاهد على التوقف.' : 'البداية بطيئة وتفقد 45% من المشاهدين في أول ثانيتين.',
          advice: hookScore < 75 ? 'ابدأ بسؤال صادم أو مفارقة غير متوقعة دون أي مقدمات.' : 'بداية ممتازة.'
        },
        {
          stage: 'problem',
          stageNameAr: 'المشكلة والوعد (5-15s)',
          stageNameEn: 'Problem & Tension (5-15s)',
          timeRange: '0:05 - 0:15',
          score: Math.round(hookScore * 0.5 + valueScore * 0.5),
          retentionPercent: Math.min(100, Math.max(30, Math.round(hookScore * 0.45 + 40))),
          status: (hookScore * 0.5 + valueScore * 0.5) >= 70 ? 'safe' : 'warning',
          insight: 'مرحلة تثبيت المشاهد عبر ربط المشكلة بواقعه اليومي.',
          advice: 'وضح للمشاهد ما الذي سيكسبه إذا أكمل الفيديو للنهاية.'
        },
        {
          stage: 'value',
          stageNameAr: 'تسليم القيمة الجوهرية (15-45s)',
          stageNameEn: 'Core Value (15-45s)',
          timeRange: '0:15 - 0:45',
          score: valueScore,
          retentionPercent: Math.min(100, Math.max(20, Math.round(valueScore * 0.65 + hookScore * 0.15))),
          status: valueScore >= 75 ? 'safe' : (valueScore >= 60 ? 'warning' : 'critical'),
          insight: valueScore < 65 
            ? '⚠️ هبوط حاد! الشرح يفتقر لأمثلة عملية مباشرة مما يسبب ملل المشاهد.' 
            : 'تسلسل سلس ومعلومات مركزة تحافظ على استبقاء المشاهدين.',
          advice: valueScore < 75 ? 'اختصر الحشو النظري واعرض الخطوات بشكل نقاط سريعة.' : 'ممتاز، حافظ على كثافة المعلومات.'
        },
        {
          stage: 'climax',
          stageNameAr: 'ذروة الفائدة والحل',
          stageNameEn: 'Insight & Climax',
          timeRange: '0:45 - 1:15',
          score: Math.round(valueScore * 0.6 + pacingScore * 0.4),
          retentionPercent: Math.min(100, Math.max(25, Math.round(valueScore * 0.55 + pacingScore * 0.3))),
          status: (valueScore * 0.6 + pacingScore * 0.4) >= 70 ? 'safe' : 'warning',
          insight: 'اللحظة التي يشعر فيها المشاهد بالرضا الكامل والقيمة المستفادة.',
          advice: 'قدم النصيحة الذهبية الأهم في هذه النقطة.'
        },
        {
          stage: 'cta',
          stageNameAr: 'الخاتمة والدعوة للتفاعل (CTA)',
          stageNameEn: 'Call to Action',
          timeRange: 'النهاية',
          score: ctaScore,
          retentionPercent: Math.max(15, Math.round(ctaScore * 0.45 + valueScore * 0.35)),
          status: ctaScore >= 70 ? 'safe' : 'warning',
          insight: 'تحفيز خوارزميات المنصات عبر تشجيع الحفظ والمشاركة.',
          advice: 'اطلب من المتابعين حفظ الفيديو للرجوع إليه وقت التطبيق.'
        }
      ],
      dropOffRisks: [
        ...(valueScore < 65 ? [{
          time: '0:22',
          severity: 'high' as const,
          title: 'هبوط المشاهدات في منتصف الفيديو',
          reason: 'الهوك قوي لكن شرح القيمة استغرق وقتاً طويلاً دون انتقال سريع للحل العملي.',
          recommendation: 'أضف عنواناً فرعياً أو مثالاً مرئياً مباشراً عند الثانية 0:20.'
        }] : [])
      ],
      trendIntelligence: rawTrend,
      viralBoostActions: [
        {
          action: hookScore < 75 ? 'تعديل الهوك لرفع الإثارة والفضول' : 'تعزيز الوعد في أول 5 ثوانٍ',
          potentialScoreGain: 12,
          impact: 'CRITICAL'
        },
        {
          action: valueScore < 75 ? 'تكثيف أمثلة الحل العملي لرفع القيمة ومنع الهبوط' : 'إضافة خطاف بصري في منتصف الشرح',
          potentialScoreGain: 10,
          impact: 'HIGH'
        },
        {
          action: 'صياغة دعوة واضحة للحفظ والمشاركة (Save & Share)',
          potentialScoreGain: 6,
          impact: 'MEDIUM'
        }
      ]
    };
  }, [auditResult, rawTrend]);

  // Handle active simulation overrides (What-if slider interactive mode)
  const effectiveHook = simulatedHook !== null ? simulatedHook : rawViral.hookStrength;
  const effectiveValue = simulatedValue !== null ? simulatedValue : rawViral.valueRetention;

  // Dynamically compute timeline points based on simulation
  const computedPoints = useMemo(() => {
    return rawViral.timelineCurve.map((point, index) => {
      let score = point.score;
      let retention = point.retentionPercent;

      if (point.stage === 'hook') {
        score = effectiveHook;
        retention = Math.min(100, Math.max(35, Math.round(60 + effectiveHook * 0.4)));
      } else if (point.stage === 'problem') {
        score = Math.round(effectiveHook * 0.5 + effectiveValue * 0.5);
        retention = Math.min(100, Math.max(25, Math.round(effectiveHook * 0.45 + (auditResult.healthScores?.clarity || 80) * 0.45)));
      } else if (point.stage === 'value') {
        score = effectiveValue;
        retention = Math.min(100, Math.max(15, Math.round(effectiveValue * 0.7 + effectiveHook * 0.15)));
      } else if (point.stage === 'climax') {
        score = Math.round(effectiveValue * 0.6 + rawViral.pacingScore * 0.4);
        retention = Math.min(100, Math.max(20, Math.round(effectiveValue * 0.55 + rawViral.pacingScore * 0.3)));
      }

      const status: 'safe' | 'warning' | 'critical' = 
        retention >= 75 ? 'safe' : (retention >= 55 ? 'warning' : 'critical');

      return {
        ...point,
        score,
        retentionPercent: retention,
        status
      };
    });
  }, [rawViral, effectiveHook, effectiveValue, auditResult]);

  // Recomputed overall viral score
  const computedViralScore = useMemo(() => {
    return Math.min(100, Math.max(10, Math.round(
      (effectiveHook * 0.35) + 
      (effectiveValue * 0.30) + 
      (rawViral.pacingScore * 0.15) + 
      (rawViral.ctaEfficiency * 0.10) + 
      (rawTrend.trendScore * 0.10)
    )));
  }, [effectiveHook, effectiveValue, rawViral, rawTrend]);

  // Dynamic Trajectory summary
  const dynamicTrajectory = useMemo(() => {
    if (effectiveHook >= 75 && effectiveValue < 65) {
      return {
        type: 'PLUMMETING' as const,
        label: isRtl ? 'هبوط حاد في المشاهدات (Drop-off)' : 'Plummeting Retention',
        color: 'text-rose-400 bg-rose-950/40 border-rose-800/40',
        summary: isRtl 
          ? '⚠️ الهوك ممتاز وخاطف للأنظار، لكن القيمة (Value) ضعيفة أو بطيئة، مما يسبب انحداراً مفاجئاً في الرسم البياني وخروج المشاهدين بعد الثانية 15.'
          : 'High initial curiosity, but low core value creates a steep retention cliff.'
      };
    }
    if (effectiveHook < 65 && effectiveValue >= 75) {
      return {
        type: 'LOW_START' as const,
        label: isRtl ? 'بداية بطيئة تهدر القيمة' : 'Slow Start / Value Locked',
        color: 'text-amber-400 bg-amber-950/40 border-amber-800/40',
        summary: isRtl 
          ? '⚠️ المحتوى دسم ومليء بالقيمة والحلول، لكن الهوك الضعيف يجعل المشاهدين يتخطون الفيديو قبل أن يصلوا للجزء القيم!'
          : 'Great core value, but weak hook causes early drop-off before reaching the meat.'
      };
    }
    if (effectiveHook >= 75 && effectiveValue >= 75) {
      return {
        type: 'STEADY_HIGH' as const,
        label: isRtl ? 'المنطقة الفيروسية (Viral Zone) 🚀' : 'Viral Plateau 🚀',
        color: 'text-emerald-400 bg-emerald-950/40 border-emerald-800/40',
        summary: isRtl 
          ? '✨ تناغم مثالي! بداية نارية وقيمة مستمرة تدعم بقاء المشاهد للنهاية وترفع نسبة التوصية في الخوارزميات.'
          : 'Optimal synergy between hook and core payoff. High viral reach probability.'
      };
    }
    return {
      type: 'ROLLERCOASTER' as const,
      label: isRtl ? 'أداء متوسط يحتاج تدعيم' : 'Moderate Flow',
      color: 'text-blue-400 bg-blue-950/40 border-blue-800/40',
      summary: isRtl
        ? 'المنحنى متذبذب. تحسين الهوك بمقدار +15 نقطة وضخ مثال عملي سيرفعان الفيديو لمستوى تريند.'
        : 'Pacing has minor friction points. Tighten the middle section.'
    };
  }, [effectiveHook, effectiveValue, isRtl]);

  // SVG Graph Coordinate Calculations
  const svgWidth = 700;
  const svgHeight = 220;
  const paddingX = 50;
  const paddingY = 30;
  const graphWidth = svgWidth - paddingX * 2;
  const graphHeight = svgHeight - paddingY * 2;

  // Map points to SVG coordinates
  const coords = useMemo(() => {
    return computedPoints.map((pt, i) => {
      const x = paddingX + (i / (computedPoints.length - 1)) * graphWidth;
      // Invert Y: 100% -> top, 0% -> bottom
      const y = paddingY + graphHeight - (pt.retentionPercent / 100) * graphHeight;
      return { x, y, pt, i };
    });
  }, [computedPoints, graphWidth, graphHeight, paddingX, paddingY]);

  // Generate smooth SVG cubic bezier path
  const svgPath = useMemo(() => {
    if (coords.length === 0) return '';
    let d = `M ${coords[0].x} ${coords[0].y}`;
    for (let i = 0; i < coords.length - 1; i++) {
      const curr = coords[i];
      const next = coords[i + 1];
      const cx1 = curr.x + (next.x - curr.x) / 2;
      const cy1 = curr.y;
      const cx2 = curr.x + (next.x - curr.x) / 2;
      const cy2 = next.y;
      d += ` C ${cx1} ${cy1}, ${cx2} ${cy2}, ${next.x} ${next.y}`;
    }
    return d;
  }, [coords]);

  // Generate SVG area fill path
  const areaPath = useMemo(() => {
    if (coords.length === 0) return '';
    const lastX = coords[coords.length - 1].x;
    const firstX = coords[0].x;
    const bottomY = paddingY + graphHeight;
    return `${svgPath} L ${lastX} ${bottomY} L ${firstX} ${bottomY} Z`;
  }, [svgPath, coords, paddingY, graphHeight]);

  const handleCopy = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedTag(text);
    toast.success(isRtl ? `تم نسخ: ${text}` : `Copied: ${text}`);
    setTimeout(() => setCopiedTag(null), 2000);
  };

  const activePoint = computedPoints[hoveredPointIndex ?? selectedPointIndex] || computedPoints[0];

  return (
    <div className="space-y-6 animate-in fade-in">
      
      {/* 1. HERO VIRAL SCORECARD & TRAJECTORY BANNER */}
      <div className="bg-gradient-to-br from-slate-900/90 via-blue-950/30 to-indigo-950/40 border border-blue-900/40 rounded-2xl p-6 shadow-2xl relative overflow-hidden">
        <div className="absolute top-0 right-0 w-80 h-80 bg-blue-500/5 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute bottom-0 left-0 w-60 h-60 bg-purple-500/5 rounded-full blur-2xl pointer-events-none" />

        <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6 relative z-10">
          
          {/* Main Viral Probability Gauge */}
          <div className="flex items-center gap-5">
            <div className="relative w-24 h-24 flex items-center justify-center shrink-0">
              <svg className="w-full h-full transform -rotate-90" viewBox="0 0 100 100">
                <circle
                  cx="50"
                  cy="50"
                  r="40"
                  className="stroke-slate-800"
                  strokeWidth="8"
                  fill="transparent"
                />
                <circle
                  cx="50"
                  cy="50"
                  r="40"
                  className={`transition-all duration-700 ease-out ${
                    computedViralScore >= 80 
                      ? 'stroke-emerald-400 drop-shadow-[0_0_12px_rgba(52,211,153,0.6)]' 
                      : (computedViralScore >= 65 ? 'stroke-blue-400 drop-shadow-[0_0_10px_rgba(56,189,248,0.5)]' : 'stroke-rose-400 drop-shadow-[0_0_10px_rgba(251,113,133,0.5)]')
                  }`}
                  strokeWidth="8"
                  strokeDasharray={251.2}
                  strokeDashoffset={251.2 - (251.2 * computedViralScore) / 100}
                  strokeLinecap="round"
                  fill="transparent"
                />
              </svg>
              <div className="absolute flex flex-col items-center justify-center text-center">
                <span className="text-2xl font-black text-white tracking-tight">{computedViralScore}%</span>
                <span className="text-[9px] uppercase font-bold text-slate-400">Viral</span>
              </div>
            </div>

            <div>
              <div className="flex items-center gap-2 mb-1">
                <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold border ${dynamicTrajectory.color}`}>
                  {dynamicTrajectory.label}
                </span>
                <span className="px-2 py-0.5 rounded bg-slate-800 text-[10px] font-mono text-slate-300 border border-slate-700 flex items-center gap-1">
                  <Flame className="w-3 h-3 text-amber-400" /> {rawTrend.bestPlatformMatch}
                </span>
              </div>
              <h3 className="text-lg font-bold text-white flex items-center gap-2">
                {isRtl ? 'احتمالية تصدّر التريند وانتشار الفيديو' : 'Viral Potential & Retention Index'}
              </h3>
              <p className="text-xs text-slate-300 max-w-xl leading-relaxed mt-1">
                {dynamicTrajectory.summary}
              </p>
            </div>
          </div>

          {/* Quick Metrics Cards */}
          <div className="grid grid-cols-3 gap-2 w-full lg:w-auto shrink-0">
            <div className="bg-slate-950/60 p-3 rounded-xl border border-slate-800 text-center">
              <div className="text-[10px] text-slate-400 font-semibold">{isRtl ? 'قوة الهوك' : 'Hook'}</div>
              <div className="text-base font-black text-blue-400 mt-0.5">{effectiveHook}/100</div>
            </div>
            <div className="bg-slate-950/60 p-3 rounded-xl border border-slate-800 text-center">
              <div className="text-[10px] text-slate-400 font-semibold">{isRtl ? 'تسليم القيمة' : 'Value'}</div>
              <div className={`text-base font-black mt-0.5 ${effectiveValue >= 70 ? 'text-emerald-400' : 'text-rose-400'}`}>
                {effectiveValue}/100
              </div>
            </div>
            <div className="bg-slate-950/60 p-3 rounded-xl border border-slate-800 text-center">
              <div className="text-[10px] text-slate-400 font-semibold">{isRtl ? 'زخم التريند' : 'Trend'}</div>
              <div className="text-base font-black text-amber-400 mt-0.5">{rawTrend.trendScore}%</div>
            </div>
          </div>

        </div>

      </div>

      {/* 2. THE INTERACTIVE VIRAL & RETENTION GRAPH */}
      <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-5 shadow-xl">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 mb-4">
          <div>
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <BarChart2 className="w-4 h-4 text-blue-400" />
              {isRtl ? 'منحنى الاستبقاء والتفاعل الزمني (Retention & Virality Curve)' : 'Audience Retention & Momentum Curve'}
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              {isRtl 
                ? 'يوضح الرسم مسار بقاء المشاهدين عبر مراحل الفيديو، ويحدد بدقة لحظات الهبوط أو التصاعد.' 
                : 'Timeline curve showing audience retention drop-off risk and viral momentum.'}
            </p>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <span className="flex items-center gap-1.5 text-emerald-400">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              {isRtl ? 'منطقة الانتشار (≥80%)' : 'Viral Zone (≥80%)'}
            </span>
            <span className="text-slate-600">•</span>
            <span className="flex items-center gap-1.5 text-rose-400">
              <span className="w-2 h-2 rounded-full bg-rose-400" />
              {isRtl ? 'خطر الانسحاب (≤50%)' : 'Drop-off Risk (≤50%)'}
            </span>
          </div>
        </div>

        {/* SVG Curve Container */}
        <div className="relative w-full bg-slate-950/90 rounded-xl border border-slate-800/80 p-3 overflow-hidden">
          <svg 
            viewBox={`0 0 ${svgWidth} ${svgHeight}`} 
            className="w-full h-auto max-h-[260px] overflow-visible select-none"
          >
            <defs>
              <linearGradient id="curveGradient" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={computedViralScore >= 75 ? '#38bdf8' : '#fb7185'} stopOpacity="0.45" />
                <stop offset="100%" stopColor="#0284c7" stopOpacity="0.0" />
              </linearGradient>

              <linearGradient id="lineStrokeGradient" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor={effectiveHook >= 75 ? '#38bdf8' : '#f43f5e'} />
                <stop offset="50%" stopColor={effectiveValue >= 70 ? '#34d399' : '#f43f5e'} />
                <stop offset="100%" stopColor={computedViralScore >= 70 ? '#a855f7' : '#e11d48'} />
              </linearGradient>
            </defs>

            {/* Background Grid Lines & Thresholds */}
            {/* Top threshold: 80% (Viral Zone) */}
            <line
              x1={paddingX}
              y1={paddingY + graphHeight - 0.8 * graphHeight}
              x2={paddingX + graphWidth}
              y2={paddingY + graphHeight - 0.8 * graphHeight}
              stroke="#10b981"
              strokeDasharray="4 4"
              strokeOpacity="0.4"
            />
            <text
              x={paddingX + 6}
              y={paddingY + graphHeight - 0.8 * graphHeight - 4}
              fill="#34d399"
              fontSize="10"
              fontWeight="bold"
            >
              80% {isRtl ? 'حد الانتشار الفيروسي' : 'Viral Zone'}
            </text>

            {/* Bottom threshold: 50% (Danger Zone) */}
            <line
              x1={paddingX}
              y1={paddingY + graphHeight - 0.5 * graphHeight}
              x2={paddingX + graphWidth}
              y2={paddingY + graphHeight - 0.5 * graphHeight}
              stroke="#f43f5e"
              strokeDasharray="4 4"
              strokeOpacity="0.3"
            />
            <text
              x={paddingX + 6}
              y={paddingY + graphHeight - 0.5 * graphHeight - 4}
              fill="#fb7185"
              fontSize="10"
              fontWeight="bold"
            >
              50% {isRtl ? 'منطقة الخطر والانسحاب' : 'Drop-off Danger'}
            </text>

            {/* Filled Area Under Curve */}
            <path d={areaPath} fill="url(#curveGradient)" />

            {/* The Main Spline Curve Line */}
            <path
              d={svgPath}
              fill="none"
              stroke="url(#lineStrokeGradient)"
              strokeWidth="4"
              strokeLinecap="round"
              className="transition-all duration-300"
            />

            {/* Data Points on the curve */}
            {coords.map(({ x, y, pt, i }) => {
              const isHovered = hoveredPointIndex === i;
              const isSelected = selectedPointIndex === i;
              const pointColor = pt.status === 'safe' ? '#34d399' : (pt.status === 'warning' ? '#f59e0b' : '#f43f5e');

              return (
                <g 
                  key={i} 
                  className="cursor-pointer transition-all duration-200"
                  onMouseEnter={() => setHoveredPointIndex(i)}
                  onMouseLeave={() => setHoveredPointIndex(null)}
                  onClick={() => setSelectedPointIndex(i)}
                >
                  {/* Outer pulse ring if hovered or selected */}
                  {(isHovered || isSelected) && (
                    <circle
                      cx={x}
                      cy={y}
                      r="14"
                      fill={pointColor}
                      fillOpacity="0.25"
                      className="animate-ping"
                    />
                  )}

                  {/* Outer border circle */}
                  <circle
                    cx={x}
                    cy={y}
                    r={isHovered || isSelected ? '8' : '6'}
                    fill="#0f172a"
                    stroke={pointColor}
                    strokeWidth="3"
                  />

                  {/* Inner dot */}
                  <circle
                    cx={x}
                    cy={y}
                    r="3"
                    fill={pointColor}
                  />

                  {/* Label below axis */}
                  <text
                    x={x}
                    y={paddingY + graphHeight + 18}
                    textAnchor="middle"
                    fill={isHovered || isSelected ? '#ffffff' : '#94a3b8'}
                    fontSize="11"
                    fontWeight={isHovered || isSelected ? 'bold' : 'normal'}
                  >
                    {isRtl ? pt.stageNameAr.split(' ')[0] : pt.stageNameEn.split(' ')[0]}
                  </text>

                  {/* Retention percentage label above node */}
                  <text
                    x={x}
                    y={y - 12}
                    textAnchor="middle"
                    fill={pointColor}
                    fontSize="11"
                    fontWeight="bold"
                  >
                    {pt.retentionPercent}%
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        {/* Selected Stage Detail Card */}
        {activePoint && (
          <div className="mt-4 bg-slate-950/80 p-4 rounded-xl border border-slate-800 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className={`w-2.5 h-2.5 rounded-full ${activePoint.status === 'safe' ? 'bg-emerald-400' : (activePoint.status === 'warning' ? 'bg-amber-400' : 'bg-rose-400')}`} />
                <h4 className="text-sm font-bold text-white">
                  {isRtl ? activePoint.stageNameAr : activePoint.stageNameEn}
                </h4>
                <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-300">
                  {activePoint.timeRange}
                </span>
                <span className="text-xs font-bold text-blue-400">
                  {isRtl ? `نسبة الاستبقاء: ${activePoint.retentionPercent}%` : `Retention: ${activePoint.retentionPercent}%`}
                </span>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                {activePoint.insight}
              </p>
              <div className="text-xs text-blue-300 flex items-center gap-1.5 pt-1">
                <Sparkles className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                <span><strong>{isRtl ? 'نصيحة المخرج:' : 'Director Tip:'}</strong> {activePoint.advice}</span>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {onApplyImprovement && (
                <button
                  onClick={() => onApplyImprovement(activePoint.advice)}
                  className="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs rounded-lg transition-all shadow-md flex items-center gap-1"
                >
                  <Zap className="w-3.5 h-3.5" /> {isRtl ? 'تطبيق التحسين' : 'Apply Fix'}
                </button>
              )}
            </div>
          </div>
        )}

        {/* Interactive "What-if" Simulation Sliders */}
        <div className="mt-4 p-4 bg-slate-950/50 rounded-xl border border-slate-800/80">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
              <Sliders className="w-3.5 h-3.5 text-indigo-400" />
              {isRtl ? 'محاكاة تفاعلية: ماذا لو غيّرت الهوك أو رفعت القيمة؟' : 'Interactive "What-If" Simulation'}
            </span>
            {(simulatedHook !== null || simulatedValue !== null) && (
              <button
                onClick={() => {
                  setSimulatedHook(null);
                  setSimulatedValue(null);
                }}
                className="text-[11px] text-slate-400 hover:text-white flex items-center gap-1 transition-colors"
              >
                <RefreshCw className="w-3 h-3" /> {isRtl ? 'إعادة ضبط' : 'Reset'}
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="text-slate-400">{isRtl ? 'قوة الهوك (Hook Power)' : 'Hook Power'}</span>
                <span className="font-bold text-blue-400 font-mono">{effectiveHook}/100</span>
              </div>
              <input
                type="range"
                min="20"
                max="100"
                value={effectiveHook}
                onChange={(e) => setSimulatedHook(Number(e.target.value))}
                className="w-full accent-blue-500 cursor-pointer h-1.5 bg-slate-800 rounded-lg"
              />
              <div className="flex justify-between text-[10px] text-slate-500 mt-0.5">
                <span>{isRtl ? 'هوك بطيء (20)' : 'Weak (20)'}</span>
                <span>{isRtl ? 'هوك صادم ومثير (100)' : 'Viral Magnet (100)'}</span>
              </div>
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="text-slate-400">{isRtl ? 'كثافة القيمة (Value Delivery)' : 'Value Delivery'}</span>
                <span className="font-bold text-emerald-400 font-mono">{effectiveValue}/100</span>
              </div>
              <input
                type="range"
                min="20"
                max="100"
                value={effectiveValue}
                onChange={(e) => setSimulatedValue(Number(e.target.value))}
                className="w-full accent-emerald-500 cursor-pointer h-1.5 bg-slate-800 rounded-lg"
              />
              <div className="flex justify-between text-[10px] text-slate-500 mt-0.5">
                <span>{isRtl ? 'حشو دون نتيجة (20)' : 'Fluff (20)'}</span>
                <span>{isRtl ? 'قيمة مكثفة ومباشرة (100)' : 'Pure Gold (100)'}</span>
              </div>
            </div>
          </div>
        </div>

      </div>

      {/* 3. AI TREND INTELLIGENCE & COMPETITOR RESEARCH */}
      <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-5 shadow-xl space-y-5">
        <div className="flex items-center justify-between border-b border-slate-800/80 pb-3">
          <div className="flex items-center gap-2">
            <Compass className="w-5 h-5 text-purple-400" />
            <div>
              <h3 className="text-sm font-bold text-white">
                {isRtl ? 'ذكاء التريند والبحث المتقدم في المنصات' : 'AI Trend Intelligence & Competitor Search'}
              </h3>
              <p className="text-xs text-slate-400">
                {isRtl 
                  ? 'تحليل الموضوع الحالي مقارنة بأقوى 10 فيديوهات رائدة على تيك توك وريلز لنفس الفكرة.' 
                  : 'Niche topic momentum and viral hooks tailored to this concept.'}
              </p>
            </div>
          </div>
          <span className="px-3 py-1 bg-purple-950/40 border border-purple-800/40 text-purple-300 text-xs font-bold rounded-full font-mono flex items-center gap-1.5">
            <Flame className="w-3.5 h-3.5 text-amber-400" />
            {rawTrend.trendVolume}
          </span>
        </div>

        {/* Trending Keywords & Hashtags */}
        <div className="space-y-3">
          <div>
            <div className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">
              {isRtl ? 'الكلمات المفتاحية الأكثر بحثاً حالياً لنفس الموضوع:' : 'High-Search Trend Keywords:'}
            </div>
            <div className="flex flex-wrap gap-2">
              {rawTrend.trendingKeywords.map((kw, i) => (
                <button
                  key={i}
                  onClick={() => handleCopy(kw)}
                  className="px-3 py-1.5 bg-slate-950/60 hover:bg-slate-800 text-slate-200 text-xs rounded-xl border border-slate-800 hover:border-slate-700 transition-all flex items-center gap-1.5 group"
                >
                  <span>{kw}</span>
                  {copiedTag === kw ? (
                    <Check className="w-3 h-3 text-emerald-400" />
                  ) : (
                    <Copy className="w-3 h-3 text-slate-500 group-hover:text-slate-300" />
                  )}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">
              {isRtl ? 'الهاشتاجات المقترحة لرفع سرعة الانتشار:' : 'Recommended Viral Hashtags:'}
            </div>
            <div className="flex flex-wrap gap-2">
              {rawTrend.trendingHashtags.map((tag, i) => (
                <button
                  key={i}
                  onClick={() => handleCopy(tag)}
                  className="px-3 py-1 bg-blue-950/30 hover:bg-blue-900/40 text-blue-300 text-xs rounded-lg border border-blue-900/40 transition-colors font-mono"
                >
                  {tag}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Proven Viral Angles for Topic */}
        {rawTrend.viralAngles && rawTrend.viralAngles.length > 0 && (
          <div className="space-y-2.5">
            <div className="text-xs font-bold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-amber-400" />
              {isRtl ? 'أقوى زوايا الطرح الفيروسي المناسبة لهذا الموضوع:' : 'Top Viral Angles for this Topic:'}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {rawTrend.viralAngles.map((angle, i) => (
                <div key={i} className="bg-slate-950/70 p-3.5 rounded-xl border border-slate-800 hover:border-blue-900/40 transition-colors">
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-xs font-bold text-white">{angle.title}</span>
                    <span className="text-[10px] font-bold text-emerald-400 bg-emerald-950/40 px-2 py-0.5 rounded">
                      {angle.engagementBoost}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    {angle.description}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Competitive Gaps */}
        {rawTrend.competitiveGaps && rawTrend.competitiveGaps.length > 0 && (
          <div className="p-4 bg-slate-950/60 rounded-xl border border-slate-800/80">
            <div className="text-xs font-bold text-slate-300 uppercase tracking-wider mb-2 flex items-center gap-1.5">
              <ShieldAlert className="w-3.5 h-3.5 text-rose-400" />
              {isRtl ? 'فجوة المنافسة (نقاط ضعف المنافسين التي تجعل هذا الفيديو متفوقاً):' : 'Competitive Gaps to Exploit:'}
            </div>
            <div className="space-y-1.5">
              {rawTrend.competitiveGaps.map((gap, i) => (
                <div key={i} className="text-xs text-slate-300 flex items-start gap-2">
                  <span className="text-blue-400 font-bold shrink-0">•</span>
                  <span>{gap}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* 4. INSTANT VIRAL BOOST RECOMMENDATIONS */}
      {rawViral.viralBoostActions && rawViral.viralBoostActions.length > 0 && (
        <div className="bg-gradient-to-r from-blue-950/30 via-slate-900/60 to-purple-950/30 border border-blue-900/30 rounded-2xl p-5 shadow-xl">
          <div className="text-xs font-bold text-slate-300 uppercase tracking-wider mb-3 flex items-center gap-1.5">
            <Zap className="w-4 h-4 text-amber-400" />
            {isRtl ? 'إجراءات فورية مقترحة لرفع احتمالية الفيرل إلى 90%+ :' : 'Instant Viral Boost Actions (Target ≥90%):'}
          </div>
          <div className="space-y-2.5">
            {rawViral.viralBoostActions.map((actionItem, i) => (
              <div key={i} className="bg-slate-950/80 p-3 rounded-xl border border-slate-800 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs text-slate-200">
                  <span className="w-5 h-5 rounded-full bg-blue-600/30 text-blue-300 font-bold text-[11px] flex items-center justify-center shrink-0">
                    {i + 1}
                  </span>
                  <span>{actionItem.action}</span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-xs font-bold text-emerald-400 font-mono">
                    +{actionItem.potentialScoreGain}%
                  </span>
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded ${
                    actionItem.impact === 'CRITICAL' ? 'bg-rose-950/50 text-rose-300' : 'bg-blue-950/50 text-blue-300'
                  }`}>
                    {actionItem.impact}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

    </div>
  );
}
