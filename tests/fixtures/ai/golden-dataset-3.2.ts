/**
 * Muejam AI Content Director 3.2 — Golden Dataset & Control Fixtures
 */

export interface GoldenDatasetFixture32 {
  id: string;
  name: string;
  genre: 'educational' | 'saas_marketing' | 'storytelling' | 'tutorial' | 'technical' | 'news' | 'personal_brand' | 'ecommerce' | 'business';
  language: 'ar' | 'en' | 'mixed';
  dialect: 'egyptian' | 'saudi' | 'gulf' | 'levantine' | 'maghrebi' | 'msa' | 'english' | 'mixed';
  durationSeconds: number;
  transcript: string;
  expectedProperties: {
    minDialectConfidence: number;
    expectedEvidencePhrases: string[];
    expectedHookType: 'curiosity' | 'pain_point' | 'bold_claim';
    hasNumericChartOpportunity: boolean;
    hasNoEditControlMoments: boolean;
    expectedCTAType: string;
  };
}

export const GOLDEN_DATASET_32: GoldenDatasetFixture32[] = [
  {
    id: 'fix_eg_devops',
    name: '1. Egyptian DevOps Educational Video',
    genre: 'educational',
    language: 'ar',
    dialect: 'egyptian',
    durationSeconds: 65,
    transcript: '00:00 بص يا جماعة، لو انت شغال DevOps ولسه بتعمل الـ Deploy يدوي، هقولك على طريقة هتوفر عليك وقت كبير. 00:14 في 3 أسباب رئيسية للمشكلة. 00:25 عدد المستخدمين عندنا زاد من 10 آلاف لـ 50 ألف. 00:34 وده معناه إن الطريقة القديمة مش هتنفع. 00:45 الحل إننا نستخدم Kubernetes. 00:58 لو عايز الجزء التاني اكتبلي في الكومنتات.',
    expectedProperties: {
      minDialectConfidence: 0.90,
      expectedEvidencePhrases: ['بص يا جماعة', 'هقولك', 'علشان', 'مش هتنفع'],
      expectedHookType: 'pain_point',
      hasNumericChartOpportunity: true,
      hasNoEditControlMoments: true,
      expectedCTAType: 'comment'
    }
  },
  {
    id: 'fix_sa_business',
    name: '2. Saudi Business & E-commerce Growth',
    genre: 'business',
    language: 'ar',
    dialect: 'saudi',
    durationSeconds: 50,
    transcript: '00:00 شوف يا طويل العمر، إذا ودك ترفع مبيعات متجرك الإلكتروني في تيك توك، ركز معاي. 00:15 أهم خطأ تسويه إنك ما تستخدم إعلانات الفيديو التفاعلية. 00:28 نسبة التحويل ارتفعت عندنا من 2% إلى 8%. 00:42 اشترك بالقناة لمعرفة باقي الاستراتيجية.',
    expectedProperties: {
      minDialectConfidence: 0.90,
      expectedEvidencePhrases: ['شوف يا طويل العمر', 'إذا ودك', 'تسويه'],
      expectedHookType: 'bold_claim',
      hasNumericChartOpportunity: true,
      hasNoEditControlMoments: true,
      expectedCTAType: 'subscribe'
    }
  },
  {
    id: 'fix_en_saas',
    name: '3. English SaaS Product Promo',
    genre: 'saas_marketing',
    language: 'en',
    dialect: 'english',
    durationSeconds: 45,
    transcript: '00:00 Stop wasting 10 hours every week manually aligning subtitle waveforms. 00:12 Muejam Studio automates voice synthesis and transcription in one unified editor. 00:26 Our users report a 500% speed increase. 00:38 Start your free trial today at studio.muejam.com.',
    expectedProperties: {
      minDialectConfidence: 0.95,
      expectedEvidencePhrases: ['Stop wasting', 'automates', 'free trial'],
      expectedHookType: 'pain_point',
      hasNumericChartOpportunity: true,
      hasNoEditControlMoments: true,
      expectedCTAType: 'conversion'
    }
  },
  {
    id: 'fix_mixed_code',
    name: '4. Mixed Arabic/English Cloud Architecture Tutorial',
    genre: 'technical',
    language: 'mixed',
    dialect: 'mixed',
    durationSeconds: 70,
    transcript: '00:00 هتعمل Deploy للـ backend على الـ Cloud باستخدام Docker و Kubernetes بدون أي Downtime. 00:18 بنربط الـ Sentry علشان نراقب الـ Realtime Errors فوراً. 00:35 التكلفة نزلت بنسبة 40%. 00:55 تابع الخطوات كاملة في الفيديو القادم.',
    expectedProperties: {
      minDialectConfidence: 0.88,
      expectedEvidencePhrases: ['هتعمل Deploy', 'علشان نراقب', 'الـ backend'],
      expectedHookType: 'bold_claim',
      hasNumericChartOpportunity: true,
      hasNoEditControlMoments: true,
      expectedCTAType: 'follow'
    }
  },
  {
    id: 'fix_lev_story',
    name: '5. Levantine Storytelling & Personal Brand',
    genre: 'storytelling',
    language: 'ar',
    dialect: 'levantine',
    durationSeconds: 40,
    transcript: '00:00 شو رأيك لو خبرتك إنه أصعب قرار أخدته بحياتي كان ترك الوظيفة التقليدية؟ 00:12 كل العالم كانت عم تحكي إنه مجازفة، بس النتائج كانت غير متوقعة. 00:30 شاركني رأيك بالتعليقات إذا مريت بتجربة مشابهة.',
    expectedProperties: {
      minDialectConfidence: 0.88,
      expectedEvidencePhrases: ['شو رأيك', 'عم تحكي', 'بس النتائج'],
      expectedHookType: 'curiosity',
      hasNumericChartOpportunity: false,
      hasNoEditControlMoments: true,
      expectedCTAType: 'comment'
    }
  },
  {
    id: 'fix_no_edit_clean',
    name: '6. Clean Talking Head (Control: NO_EDIT_REQUIRED)',
    genre: 'personal_brand',
    language: 'en',
    dialect: 'english',
    durationSeconds: 30,
    transcript: '00:00 Today I want to thank all 10,000 subscribers who joined our community this month. 00:10 Your feedback and comments have inspired every single feature we built. 00:20 We look forward to creating even more together.',
    expectedProperties: {
      minDialectConfidence: 0.95,
      expectedEvidencePhrases: ['Today I want to thank', 'community'],
      expectedHookType: 'curiosity',
      hasNumericChartOpportunity: false,
      hasNoEditControlMoments: true,
      expectedCTAType: 'community'
    }
  }
];
