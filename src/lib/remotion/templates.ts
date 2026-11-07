import { v4 as uuidv4 } from 'uuid';
import { RemotionSceneDocument, RemotionCompositionProps } from './types';

export const DEFAULT_SAAS_PROMOTION_PROPS: RemotionCompositionProps = {
  badgeText: 'منصة معجم ستوديو • الجيل الجديد',
  headline: 'أنشئ فيديوهات استثنائية بالذكاء الاصطناعي',
  subheadline: 'منصة سحابية متكاملة لتحويل السيناريوهات إلى مشاهد موشن جرافيك وفيديو احترافي بدقة فائقة.',
  cards: [
    {
      id: 'c1',
      icon: 'sparkles',
      title: 'موشن جرافيك برمجي',
      description: 'حركات فيزيائية سلسة وخطوط عربية كينيتك مبنية على معادلات رياضية دقيقة.',
      tag: 'تلقائي',
    },
    {
      id: 'c2',
      icon: 'zap',
      title: 'رندرة فائقة السرعة',
      description: 'تصدير المشاهد بزمن قياسي وتكامل مباشر مع التايم لاين والمحرر.',
      tag: 'سحابي',
    },
    {
      id: 'c3',
      icon: 'shield',
      title: 'أمان وموثوقية عالية',
      description: 'عقود بيانات مغلقة دون إمكانية حقن أكواد برمجية عشوائية غير مصرح بها.',
      tag: 'آمن 100%',
    },
  ],
  counter: {
    id: 'cnt1',
    label: 'نسبة رضا المستخدمين',
    startValue: 0,
    endValue: 99.8,
    suffix: '%',
    decimals: 1,
  },
  progress: {
    id: 'prg1',
    label: 'اكتمال معالجة المشهد',
    startPercent: 0,
    endPercent: 100,
  },
  callout: {
    id: 'outro1',
    badgeText: 'جاهز للإطلاق',
    headline: 'ارتقِ بصناعة المحتوى الرقمي اليوم',
    subheadline: 'انضم لآلاف المبدعين والشركات وصنّاع الفيديو عبر معجم ستوديو.',
    ctaButtonText: 'ابدأ تجربتك الآن مجاناً',
  },
  styleTokens: {
    primaryColor: '#00B4D8',
    secondaryColor: '#0077B6',
    accentColor: '#00F5D4',
    backgroundColor: '#070F1E',
    cardBackgroundColor: 'rgba(255, 255, 255, 0.04)',
    textColor: '#FFFFFF',
    subtextColor: '#94A3B8',
    fontFamily: 'Cairo, sans-serif',
    borderRadius: 16,
  },
  assetSlots: {
    logoUrl: '',
    productImageUrl: '',
    backgroundMediaUrl: '',
  },
  animationParams: {
    springStiffness: 120,
    springDamping: 14,
    cardStaggerFrames: 15,
  },
};

/**
 * Creates a valid, versioned RemotionSceneDocument ready for the Timeline or Inspector.
 */
export function createDefaultRemotionScene(
  overrides?: Partial<RemotionSceneDocument>
): RemotionSceneDocument {
  const id = uuidv4();
  return {
    schemaVersion: '1.0.0',
    id,
    title: 'مشهد ترويجي - معجم ستوديو (Remotion PoC)',
    compositionId: 'saas_promotion',
    width: 1920,
    height: 1080,
    fps: 30,
    durationInFrames: 240, // 8.0 seconds at 30 FPS
    props: {
      ...DEFAULT_SAAS_PROMOTION_PROPS,
      ...(overrides?.props || {}),
    },
    renderStatus: 'idle',
    ...overrides,
  };
}

/**
 * Bounded schema validator to enforce parameters and bounds.
 */
export function validateRemotionSceneDocument(doc: any): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];

  if (!doc || typeof doc !== 'object') {
    return { valid: false, errors: ['Document must be an object'] };
  }

  if (doc.schemaVersion !== '1.0.0') {
    errors.push(`Unsupported schemaVersion: ${doc.schemaVersion}`);
  }

  if (!doc.id || typeof doc.id !== 'string') {
    errors.push('Missing or invalid id');
  }

  if (typeof doc.durationInFrames !== 'number' || doc.durationInFrames <= 0) {
    errors.push('durationInFrames must be a positive number');
  } else if (doc.durationInFrames > 900) {
    // 30 seconds at 30fps maximum safety bound for PoC
    errors.push('durationInFrames exceeds maximum limit of 900 frames (30s)');
  }

  if (typeof doc.fps !== 'number' || doc.fps <= 0 || doc.fps > 60) {
    errors.push('fps must be between 1 and 60');
  }

  if (!doc.props || typeof doc.props !== 'object') {
    errors.push('Missing props object');
  } else {
    if (!doc.props.headline || typeof doc.props.headline !== 'string') {
      errors.push('props.headline is required');
    }
    if (!Array.isArray(doc.props.cards)) {
      errors.push('props.cards must be an array');
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}
