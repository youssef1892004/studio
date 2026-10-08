/**
 * Semantic Visual Classifier
 * Distinguishes concrete visual concepts from abstract ideas and generic conversational filler.
 * Prepares professional English search descriptors for future stock video integration.
 */

export interface VisualConceptAnalysis {
  isConcreteVisual: boolean;
  isAbstractConcept: boolean;
  isConversationalFiller: boolean;
  visualizabilityScore: number; // 0.0 to 1.0
  primaryConcept?: string;
  searchQueries: string[];
  reason: string;
}

interface DomainVisualRule {
  triggersAr: string[];
  triggersEn: string[];
  conceptEn: string;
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

  // Domain visual rules for Tech, DevOps, Infrastructure, Cloud & Development
  private static readonly DOMAIN_RULES: DomainVisualRule[] = [
    {
      triggersAr: ['سيرفرات', 'توفير السيرفرات', 'خوادم', 'سيرفر', 'داتا سنتر', 'مراكز البيانات'],
      triggersEn: ['servers', 'server infrastructure', 'datacenter', 'cloud servers'],
      conceptEn: 'Cloud server infrastructure and datacenter operations',
      searchQueries: ['server infrastructure', 'cloud datacenter server room', 'DevOps server rack'],
      weight: 0.96,
    },
    {
      triggersAr: ['فريق الـoperations', 'فريق operations', 'فريق العمليات', 'أوبريشنز', 'ديف أوبس', 'devops'],
      triggersEn: ['operations team', 'devops team', 'devops engineer', 'operations'],
      conceptEn: 'DevOps team collaboration and cloud operations',
      searchQueries: ['DevOps engineer working', 'IT operations team collaboration', 'cloud infrastructure dashboard'],
      weight: 0.94,
    },
    {
      triggersAr: ['فريق الـdevelopers', 'فريق developers', 'مطورين', 'مبرمجين', 'كود', 'برمجة'],
      triggersEn: ['developers', 'software developers', 'programmers', 'coding', 'code'],
      conceptEn: 'Software developers writing code and collaborating',
      searchQueries: ['software developer coding', 'programming code screen', 'tech software engineering team'],
      weight: 0.92,
    },
    {
      triggersAr: ['cpu', 'معالج', 'ذاكرة', 'memory', 'ram', 'استخدام cpu'],
      triggersEn: ['cpu', 'memory', 'ram', 'processor', 'cpu usage'],
      conceptEn: 'Computer processor CPU and hardware system resources',
      searchQueries: ['CPU computer processor chip', 'server hardware system resources', 'computing power hardware'],
      weight: 0.95,
    },
    {
      triggersAr: ['monitoring tools', 'monitoring', 'أدوات المراقبة', 'مراقبة النظام', 'sentry', 'error logging', 'سجلات الأخطاء'],
      triggersEn: ['monitoring tools', 'monitoring', 'sentry', 'error logging', 'observability'],
      conceptEn: 'Application monitoring dashboard and error tracking UI',
      searchQueries: ['application monitoring dashboard UI', 'server performance graphs', 'error tracking system analytics'],
      weight: 0.95,
    },
    {
      triggersAr: ['ci/cd', 'ci cd', 'أدوات ci/cd', 'خط أنابيب', 'pipeline'],
      triggersEn: ['ci/cd', 'ci cd', 'continuous integration', 'deployment pipeline'],
      conceptEn: 'Automated CI/CD deployment pipeline and continuous delivery',
      searchQueries: ['CI CD pipeline automation', 'software deployment pipeline animation', 'DevOps workflow diagram'],
      weight: 0.95,
    },
    {
      triggersAr: ['feature flags', 'أعلام الميزات', 'ميزات النظام'],
      triggersEn: ['feature flags', 'feature toggles', 'toggle release'],
      conceptEn: 'Software feature flag control toggles and release management',
      searchQueries: ['feature flags software dashboard', 'toggle switch interface control', 'software release deployment'],
      weight: 0.92,
    },
    {
      triggersAr: ['cryptocurrency', 'عملات رقمية', 'عملة مشفرة', 'دفع إلكتروني', 'payment systems', 'بوابات الدفع'],
      triggersEn: ['cryptocurrency', 'crypto payment', 'blockchain', 'digital payment', 'payment systems'],
      conceptEn: 'Digital cryptocurrency payments and financial technology',
      searchQueries: ['cryptocurrency payment mobile app', 'blockchain digital wallet', 'fintech online payment gateway'],
      weight: 0.95,
    },
    {
      triggersAr: ['app store', 'play store', 'متجر التطبيقات', 'تطبيقات الموبايل', 'تطبيق موبايل'],
      triggersEn: ['app store', 'play store', 'mobile app', 'downloading app'],
      conceptEn: 'Mobile application store interface and smartphone download',
      searchQueries: ['smartphone app store download', 'mobile app UI mockup screen', 'finger tapping mobile application'],
      weight: 0.92,
    },
    {
      triggersAr: ['backend', 'باك إند', 'قاعدة بيانات', 'database', 'api', 'خوادم خلفية'],
      triggersEn: ['backend', 'database', 'api', 'backend architecture'],
      conceptEn: 'Backend server architecture and database systems',
      searchQueries: ['backend database network', 'cloud API architecture diagram', 'data flow network visualization'],
      weight: 0.90,
    },
    {
      triggersAr: ['deployment', 'deploy', 'نشر البرمجيات', 'إطلاق التحديث', 'تسليم البرمجيات'],
      triggersEn: ['deployment', 'deploy', 'software release', 'software delivery'],
      conceptEn: 'Software deployment release and production launch',
      searchQueries: ['software deployment progress dashboard', 'production system launch button', 'DevOps delivery workflow'],
      weight: 0.88,
    },
    {
      triggersAr: ['بنية تحتية', 'infrastructure', 'شبكات سحابية', 'cloud'],
      triggersEn: ['infrastructure', 'cloud infrastructure', 'cloud computing'],
      conceptEn: 'Enterprise cloud infrastructure and networking',
      searchQueries: ['cloud infrastructure visualization', 'datacenter server room network', 'cloud computing architecture'],
      weight: 0.90,
    }
  ];

  /**
   * Evaluates text for visualizability, categorizing concrete vs abstract vs filler.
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

    // 2. Check for Domain Visual Rules (Concrete Concepts)
    for (const rule of this.DOMAIN_RULES) {
      const matchAr = rule.triggersAr.some(t => cleanText.includes(t.toLowerCase()));
      const matchEn = rule.triggersEn.some(t => cleanText.includes(t.toLowerCase()));

      if (matchAr || matchEn) {
        return {
          isConcreteVisual: true,
          isAbstractConcept: false,
          isConversationalFiller: false,
          visualizabilityScore: rule.weight,
          primaryConcept: rule.conceptEn,
          searchQueries: rule.searchQueries,
          reason: `Concrete visual concept detected: "${rule.conceptEn}". High visual anchor for explanatory B-roll.`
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
        primaryConcept: validOpportunities[0],
        searchQueries: validOpportunities.slice(0, 3),
        reason: `Identified visual opportunities: ${validOpportunities.slice(0, 3).join(', ')}.`
      };
    }

    // 4. Check for Abstract Methodology / Quality Concepts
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
        primaryConcept: 'Software engineering delivery & performance',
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
}
