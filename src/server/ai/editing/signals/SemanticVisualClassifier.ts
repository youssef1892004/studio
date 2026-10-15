import { 
  VisualAssetSource, 
  VisualTreatmentType,
  SuggestionEvidence,
  ProjectSignals,
  SemanticScene
} from '../editing-intelligence.types';

/**
 * Semantic Visual Classifier
 * Distinguishes concrete visual concepts from abstract ideas and generic conversational filler.
 * Plans visual treatments with diversity awareness and prepares English search descriptors.
 */

export interface VisualConceptAnalysis {
  isConcreteVisual: boolean;
  isAbstractConcept: boolean;
  isConversationalFiller: boolean;
  visualizabilityScore: number; // 0.0 to 1.0
  conceptId?: string;
  primaryConcept?: string;
  treatmentType?: VisualTreatmentType;
  availableTreatments?: VisualTreatmentType[];
  assetSource?: VisualAssetSource;
  searchQueries: string[];
  matchedTriggers?: string[];
  reason: string;
}

interface DomainVisualRule {
  id: string;
  priority: number; // Specificity priority: higher priority rules match first
  triggersAr: string[];
  triggersEn: string[];
  conceptEn: string;
  treatmentType: VisualTreatmentType;
  availableTreatments: VisualTreatmentType[];
  assetSource: VisualAssetSource;
  searchQueries: string[];
  weight: number; // 0.0 - 1.0
}

export class SemanticVisualClassifier {
  // Generic conversational filler phrases that should NEVER trigger B-roll
  private static readonly FILLER_PHRASES_AR = [
    'خلينا نرجع خطوة للخلف',
    'نرجع خطوة للوراء',
    'ممكن تسأل نفسك',
    'اسأل نفسك',
    'وبس',
    'زي ما شفت',
    'زي ما شوفت',
    'في النهاية',
    'زي ما قلنا',
    'زي ما قولت',
    'ركز معايا',
    'تعال نشوف',
    'تعال نبص',
    'بكل بساطة',
    'خليني أقولك',
    'زي ما أنتم عارفين',
    'زي ما انت عارف',
    'على فكرة',
    'خلونا نشوف',
    'مش كده وبس'
  ];

  private static readonly FILLER_PHRASES_EN = [
    'let us take a step back',
    'take a step back',
    'you might ask yourself',
    'ask yourself',
    'that is it',
    'as you saw',
    'in the end',
    'as we said',
    'focus with me',
    'let us see',
    'simply put',
    'let me tell you',
    'as you know',
    'by the way'
  ];

  // Specificity-Ranked Domain Visual Rules
  private static readonly DOMAIN_RULES: DomainVisualRule[] = [
    // 1. Sponsor / Brand Mentions (Highest Priority - Custom Asset Gate)
    {
      id: 'sponsor_brand',
      priority: 100,
      triggersAr: ['شعار شركة', 'شعار', 'شركة هلالي', 'هلالي', 'راعي', 'برعاية', 'شريك رسمي'],
      triggersEn: ['sponsor', 'sponsored by', 'hilali', 'brand logo', 'official sponsor'],
      conceptEn: 'Sponsor / brand visual identity',
      treatmentType: 'brand_logo',
      availableTreatments: ['brand_logo'],
      assetSource: 'brand_asset',
      searchQueries: [], // Strict rule: Never search Pixabay for sponsor logos!
      weight: 0.95,
    },
    // 2. Monitoring & Error Tracking (e.g. Sentry)
    {
      id: 'monitoring',
      priority: 90,
      triggersAr: ['monitoring tools', 'monitoring', 'أدوات المراقبة', 'مراقبة النظام', 'sentry', 'error logging', 'سجلات الأخطاء', 'تتبع الأخطاء'],
      triggersEn: ['monitoring tools', 'monitoring', 'sentry', 'error logging', 'observability'],
      conceptEn: 'Application monitoring dashboard and error tracking UI',
      treatmentType: 'dashboard',
      availableTreatments: ['dashboard', 'ui'],
      assetSource: 'stock_visual',
      searchQueries: ['application monitoring dashboard UI', 'server performance graphs', 'error tracking system analytics'],
      weight: 0.95,
    },
    // 3. Servers & Datacenter Infrastructure
    {
      id: 'servers',
      priority: 85,
      triggersAr: ['سيرفرات', 'توفير السيرفرات', 'خوادم', 'سيرفر', 'داتا سنتر', 'مراكز البيانات', 'رف سيرفرات'],
      triggersEn: ['servers', 'server infrastructure', 'datacenter', 'cloud servers', 'server rack'],
      conceptEn: 'Cloud server infrastructure and datacenter operations',
      treatmentType: 'server',
      availableTreatments: ['server', 'infrastructure'],
      assetSource: 'stock_visual',
      searchQueries: ['server infrastructure', 'cloud datacenter server room', 'DevOps server rack'],
      weight: 0.96,
    },
    // 4. Hardware System Resources (CPU & Memory)
    {
      id: 'hardware_resources',
      priority: 85,
      triggersAr: ['cpu', 'معالج', 'ذاكرة', 'memory', 'ram', 'استخدام cpu'],
      triggersEn: ['cpu', 'memory', 'ram', 'processor', 'cpu usage'],
      conceptEn: 'Computer processor CPU and hardware system resources',
      treatmentType: 'infrastructure',
      availableTreatments: ['infrastructure', 'diagram'],
      assetSource: 'stock_visual',
      searchQueries: ['CPU computer processor chip', 'server hardware system resources', 'computing power hardware'],
      weight: 0.95,
    },
    // 5. Automated CI/CD Pipelines
    {
      id: 'ci_cd',
      priority: 80,
      triggersAr: ['ci/cd', 'ci cd', 'أدوات ci/cd', 'خط أنابيب', 'pipeline'],
      triggersEn: ['ci/cd', 'ci cd', 'continuous integration', 'deployment pipeline'],
      conceptEn: 'Automated CI/CD deployment pipeline and continuous delivery',
      treatmentType: 'diagram',
      availableTreatments: ['diagram', 'ui', 'code'],
      assetSource: 'stock_visual',
      searchQueries: ['CI CD pipeline automation', 'software deployment pipeline animation', 'DevOps workflow diagram'],
      weight: 0.95,
    },
    // 6. Feature Flags & Release Management
    {
      id: 'feature_flags',
      priority: 80,
      triggersAr: ['feature flags', 'أعلام الميزات', 'ميزات النظام'],
      triggersEn: ['feature flags', 'feature toggles', 'toggle release'],
      conceptEn: 'Software feature flag control toggles and release management',
      treatmentType: 'ui',
      availableTreatments: ['ui', 'dashboard'],
      assetSource: 'stock_visual',
      searchQueries: ['feature flags software dashboard', 'toggle switch interface control', 'software release deployment'],
      weight: 0.92,
    },
    // 7. Cryptocurrency & Digital Payment Systems
    {
      id: 'payments_crypto',
      priority: 80,
      triggersAr: ['cryptocurrency', 'عملات رقمية', 'عملة مشفرة', 'دفع إلكتروني', 'payment systems', 'بوابات الدفع'],
      triggersEn: ['cryptocurrency', 'crypto payment', 'blockchain', 'digital payment', 'payment systems'],
      conceptEn: 'Digital cryptocurrency payments and financial technology',
      treatmentType: 'ui',
      availableTreatments: ['ui', 'abstract_visual'],
      assetSource: 'stock_visual',
      searchQueries: ['cryptocurrency payment mobile app', 'blockchain digital wallet', 'fintech online payment gateway'],
      weight: 0.95,
    },
    // 8. Mobile App Store Platforms
    {
      id: 'app_store',
      priority: 75,
      triggersAr: ['app store', 'play store', 'متجر التطبيقات', 'تطبيقات الموبايل', 'تطبيق موبايل'],
      triggersEn: ['app store', 'play store', 'mobile app', 'downloading app'],
      conceptEn: 'Mobile application store interface and smartphone download',
      treatmentType: 'ui',
      availableTreatments: ['ui', 'person'],
      assetSource: 'stock_visual',
      searchQueries: ['smartphone app store download', 'mobile app UI mockup screen', 'finger tapping mobile application'],
      weight: 0.92,
    },
    // 9. Software Quality & Delivery Speed (Opening Hook Concept!)
    {
      id: 'software_quality',
      priority: 70,
      triggersAr: [
        'جودة البرمجيات', 'جودة البرامج', 'سرعة تسليم', 'سرعة الميزات', 'مواقع مشهورة', 
        'الحفاظ على السرعة', 'جودة وسرعة', 'تطوير البرمجيات', 'جودة وسرعة تسليم البرمجيات'
      ],
      triggersEn: [
        'software quality', 'speed of feature delivery', 'delivery speed', 'feature delivery', 
        'famous websites', 'quality and speed', 'software development', 'quality and speed of software delivery'
      ],
      conceptEn: 'Software delivery speed and platform quality',
      treatmentType: 'abstract_visual',
      availableTreatments: ['abstract_visual', 'ui', 'diagram', 'code'],
      assetSource: 'stock_visual',
      searchQueries: ['software development workflow', 'web application speed performance', 'modern digital platform UI'],
      weight: 0.92,
    },
    // 10. Software Developers & Coding
    {
      id: 'developers',
      priority: 65,
      triggersAr: ['فريق الـdevelopers', 'فريق developers', 'مطورين', 'مبرمجين', 'كود', 'برمجة', 'كتابة الكود'],
      triggersEn: ['developers', 'software developers', 'programmers', 'coding', 'code'],
      conceptEn: 'Software developers writing code and collaborating',
      treatmentType: 'code',
      availableTreatments: ['code', 'person'],
      assetSource: 'stock_visual',
      searchQueries: ['software developer coding', 'programming code screen', 'tech software engineering team'],
      weight: 0.92,
    },
    // 11. Operations Team & Systems Administration
    {
      id: 'operations',
      priority: 60,
      triggersAr: ['فريق الـoperations', 'فريق operations', 'فريق العمليات', 'أوبريشنز', 'إدارة الأنظمة'],
      triggersEn: ['operations team', 'operations engineer', 'sysadmin', 'operations'],
      conceptEn: 'Operations team managing cloud infrastructure',
      treatmentType: 'person',
      availableTreatments: ['person', 'infrastructure'],
      assetSource: 'stock_visual',
      searchQueries: ['IT operations team collaboration', 'DevOps engineer working', 'cloud infrastructure dashboard'],
      weight: 0.92,
    },
    // 12. Deployment & Production Release
    {
      id: 'deployment',
      priority: 55,
      triggersAr: ['deployment', 'deploy', 'نشر البرمجيات', 'إطلاق التحديث', 'تسليم البرمجيات'],
      triggersEn: ['deployment', 'deploy', 'software release', 'software delivery'],
      conceptEn: 'Software deployment release and production launch',
      treatmentType: 'dashboard',
      availableTreatments: ['dashboard', 'diagram'],
      assetSource: 'stock_visual',
      searchQueries: ['software deployment progress dashboard', 'production system launch button', 'DevOps delivery workflow'],
      weight: 0.88,
    },
    // 13. Enterprise Infrastructure
    {
      id: 'infrastructure',
      priority: 50,
      triggersAr: ['بنية تحتية', 'infrastructure', 'شبكات سحابية', 'cloud'],
      triggersEn: ['infrastructure', 'cloud infrastructure', 'cloud computing'],
      conceptEn: 'Enterprise cloud infrastructure and networking',
      treatmentType: 'infrastructure',
      availableTreatments: ['infrastructure', 'server'],
      assetSource: 'stock_visual',
      searchQueries: ['cloud infrastructure visualization', 'datacenter server room network', 'cloud computing architecture'],
      weight: 0.90,
    },
    // 14. Broad DevOps Workflow (Lower priority so specific sub-concepts win)
    {
      id: 'devops_workflow',
      priority: 40,
      triggersAr: ['ديف أوبس', 'devops'],
      triggersEn: ['devops', 'devops workflow'],
      conceptEn: 'DevOps workflow and engineering lifecycle',
      treatmentType: 'diagram',
      availableTreatments: ['diagram', 'infrastructure', 'person', 'code'],
      assetSource: 'stock_visual',
      searchQueries: ['DevOps lifecycle workflow diagram', 'continuous engineering delivery', 'cloud engineering collaboration'],
      weight: 0.86,
    }
  ];

  /**
   * Evaluates text for visualizability, categorizing concrete vs abstract vs filler,
   * assigning concept IDs and visual treatment types.
   */
  public static analyze(text: string, visualOpportunities: string[] = []): VisualConceptAnalysis {
    const cleanText = text.toLowerCase().trim();

    // 1. Check for Conversational Filler First
    const isFiller = this.isFillerText(cleanText);
    if (isFiller) {
      return {
        isConcreteVisual: false,
        isAbstractConcept: false,
        isConversationalFiller: true,
        visualizabilityScore: 0.05,
        searchQueries: [],
        reason: 'Conversational filler / meta transition without physical or technical visual anchors.'
      };
    }

    // 2. Check for Domain Visual Rules sorted by Specificity Priority
    // Sort rules to ensure highest priority rules match first
    const sortedRules = [...this.DOMAIN_RULES].sort((a, b) => b.priority - a.priority);

    for (const rule of sortedRules) {
      const matchTrigger = (t: string) => {
        const lower = t.toLowerCase();
        if (lower.length <= 4 && /^[a-z0-9/_-]+$/i.test(lower)) {
          const escaped = lower.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&');
          const regex = new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, 'i');
          return regex.test(cleanText);
        }
        return cleanText.includes(lower);
      };

      const matchAr = rule.triggersAr.some(matchTrigger);
      const matchEn = rule.triggersEn.some(matchTrigger);

      if (matchAr || matchEn) {
        return {
          isConcreteVisual: true,
          isAbstractConcept: false,
          isConversationalFiller: false,
          visualizabilityScore: rule.weight,
          conceptId: rule.id,
          primaryConcept: rule.conceptEn,
          treatmentType: rule.treatmentType,
          availableTreatments: rule.availableTreatments,
          assetSource: rule.assetSource,
          searchQueries: rule.searchQueries,
          matchedTriggers: [...rule.triggersAr, ...rule.triggersEn],
          reason: `Visual concept detected: "${rule.conceptEn}" [Treatment: ${rule.treatmentType}]. High visual anchor for explanatory B-roll.`
        };
      }
    }

    // 3. Check if Explicit Visual Opportunities were provided by Scene Analysis
    const validOpportunities = visualOpportunities.filter(o => o.trim().length > 1 && !this.isFillerText(o));
    if (validOpportunities.length > 0) {
      return {
        isConcreteVisual: true,
        isAbstractConcept: false,
        isConversationalFiller: false,
        visualizabilityScore: 0.88,
        conceptId: 'scene_opportunity',
        primaryConcept: validOpportunities[0],
        treatmentType: 'abstract_visual',
        availableTreatments: ['abstract_visual', 'diagram'],
        assetSource: 'stock_visual',
        searchQueries: validOpportunities.slice(0, 3),
        reason: `Identified visual opportunities: ${validOpportunities.slice(0, 3).join(', ')}.`
      };
    }

    // 4. Check for General Abstract Quality / Methodology Concepts
    const abstractKeywords = [
      'جودة', 'سرعة', 'كفاءة', 'طريقة', 'منهجية', 'تخطيط', 'أداء', 'فكرة', 'هدف',
      'quality', 'speed', 'efficiency', 'methodology', 'planning', 'performance', 'idea', 'goal'
    ];
    const isAbstract = abstractKeywords.some(k => cleanText.includes(k));
    if (isAbstract) {
      return {
        isConcreteVisual: false,
        isAbstractConcept: true,
        isConversationalFiller: false,
        visualizabilityScore: 0.65,
        conceptId: 'abstract_performance',
        primaryConcept: 'Software engineering delivery & performance',
        treatmentType: 'abstract_visual',
        availableTreatments: ['abstract_visual', 'ui', 'diagram'],
        assetSource: 'stock_visual',
        searchQueries: ['agile sprint board workflow', 'software development lifecycle progress', 'modern digital productivity dashboard'],
        reason: 'Abstract technical or workflow concept. Secondary candidate for metaphorical B-roll.'
      };
    }

    // 5. Default baseline text
    return {
      isConcreteVisual: false,
      isAbstractConcept: false,
      isConversationalFiller: false,
      visualizabilityScore: 0.35,
      searchQueries: [],
      reason: 'General explanatory text without strong visual anchors.'
    };
  }

  private static isFillerText(text: string): boolean {
    const arMatch = this.FILLER_PHRASES_AR.some(p => text.includes(p.toLowerCase()));
    if (arMatch) return true;
    const enMatch = this.FILLER_PHRASES_EN.some(p => text.includes(p.toLowerCase()));
    return enMatch;
  }

  /**
   * Identifies all grounded concept matches with exact word evidence within a scene.
   */
  public static findConceptMatchesInScene(
    signals: ProjectSignals,
    scene: SemanticScene
  ): ConceptEvidenceMatch[] {
    const results: ConceptEvidenceMatch[] = [];
    const sceneWords = (signals.words || []).filter(w => w.start >= scene.start - 0.2 && w.end <= scene.end + 0.2);
    const sceneText = sceneWords.map(w => w.word).join(' ').toLowerCase();

    // Sort rules by priority
    const sortedRules = [...this.DOMAIN_RULES].sort((a, b) => b.priority - a.priority);

    for (const rule of sortedRules) {
      // Check triggers against sceneText or visual opportunities
      const matchingTriggers = [...rule.triggersAr, ...rule.triggersEn].filter(trigger => {
        const clean = trigger.toLowerCase();
        return sceneText.includes(clean) || scene.visualOpportunities.some(vo => vo.toLowerCase().includes(clean));
      });

      if (matchingTriggers.length === 0) continue;

      // Extract exact evidence span
      let evidenceStart = scene.start;
      let evidenceEnd = Math.min(scene.end, scene.start + 4.0);
      let evidenceText = matchingTriggers[0];

      // Try locating exact words
      for (const trigger of matchingTriggers) {
        const triggerTokens = trigger.split(/\s+/).filter(Boolean);
        let foundWordMatch = false;

        for (let i = 0; i <= sceneWords.length - triggerTokens.length; i++) {
          let matches = true;
          for (let j = 0; j < triggerTokens.length; j++) {
            const wText = sceneWords[i + j].word.toLowerCase().replace(/[^\w\u0600-\u06FF]/g, '');
            const tToken = triggerTokens[j].replace(/[^\w\u0600-\u06FF]/g, '');
            if (!wText.includes(tToken) && !tToken.includes(wText)) {
              matches = false;
              break;
            }
          }

          if (matches) {
            const matchedSlice = sceneWords.slice(i, i + triggerTokens.length);
            evidenceStart = Number(matchedSlice[0].start.toFixed(2));
            evidenceEnd = Number(matchedSlice[matchedSlice.length - 1].end.toFixed(2));
            evidenceText = matchedSlice.map(w => w.word).join(' ');
            foundWordMatch = true;
            break;
          }
        }

        if (foundWordMatch) break;
      }

      results.push({
        ruleId: rule.id,
        conceptEn: rule.conceptEn,
        treatmentType: rule.treatmentType,
        availableTreatments: rule.availableTreatments,
        assetSource: rule.assetSource,
        searchQueries: rule.searchQueries,
        matchedTriggers: matchingTriggers,
        weight: rule.weight,
        evidence: {
          start: evidenceStart,
          end: Math.max(evidenceStart + 1.0, evidenceEnd),
          text: evidenceText,
          matchedConcept: rule.conceptEn,
        },
      });
    }

    return results;
  }

  public static getDomainRules(): DomainVisualRule[] {
    return this.DOMAIN_RULES;
  }
}

export interface ConceptEvidenceMatch {
  ruleId: string;
  conceptEn: string;
  treatmentType: VisualTreatmentType;
  availableTreatments: VisualTreatmentType[];
  assetSource: VisualAssetSource;
  searchQueries: string[];
  matchedTriggers: string[];
  weight: number;
  evidence: SuggestionEvidence;
}
