/**
 * Muejam Studio — Phase 7D / 7D.1 / 7D.5: Representative 10-Second Arabic Explainer Scene
 *
 * Single Source of Truth Architecture:
 * - Defines the canonical structured `MotionGraphicsDocument` (`nativeDocument`) first.
 * - Compiles the deterministic HTML/CSS/JavaScript bundle directly from `nativeDocument`
 *   via `compileMotionGraphicsDocument(nativeDocument)`, guaranteeing 100% parity between
 *   HTML/CSS/JS iframe preview, Canvas 2D preview, Timeline inspector edits, and WebCodecs GPU export.
 * - Internal hierarchy organized into 5 logical groups: Background, Media, Typography, Diagram, Transitions.
 *
 * Choreography Schedule (10.0s @ 1920x1080):
 * 1. 0.0s – 1.0s: Full-screen media region (1920x1080, borderRadius: 0) using existing valid asset `/feature.png`.
 * 2. 1.0s – 1.8s: Smooth animated transition of media region into bottom-two-thirds (x: 80, y: 390, w: 1760, h: 630, r: 24).
 * 3. 1.4s – 2.2s: Upper region reveals moving divider (`divider_draw`), Arabic badge, headline (`text_highlight_sweep`), and subtitle.
 * 4. 3.0s – 7.5s: Proportionally sized 3-node workflow diagram in upper-left (x: 80..870, y: 55..325).
 * 5. 6.8s – 9.0s: Lower-third Arabic emphasis caption bar over the media region.
 * 6. 9.0s – 10.0s: Clean resolving outro transition.
 */

import { MotionElement, MotionGraphicsDocument } from '../../types';
import { compileMotionGraphicsDocument } from '../../compiler';
import { hexToRgba } from '../../composition-builders';
import { CodeAuthoredSceneContract } from '../types';
import { CodeAuthoredSceneValidator } from '../validator';

export function createArabicExplainer10sScene(params?: {
  sceneId?: string;
  headline?: string;
  mediaUrl?: string;
  primaryColor?: string;
  accentColor?: string;
  duration?: number;
}): CodeAuthoredSceneContract {
  const sceneId = params?.sceneId || `code_scene_ar_10s_${Date.now()}`;
  const duration = Math.min(30, Math.max(5, params?.duration || 10.0));
  const primaryColor = params?.primaryColor || '#00B4D8';
  const accentColor = params?.accentColor || '#38BDF8';
  const headline = params?.headline || 'تحكّم برمجي كامل في كل حركة وإطار';
  // Use existing valid studio UI asset `/feature.png` unless caller explicitly specifies mediaUrl
  const mediaUrl = params?.mediaUrl !== undefined ? params.mediaUrl : '/feature.png';

  const isArabicHeadline = /[\u0600-\u06FF]/.test(headline);
  const headlineWords = headline.split(/[\s—-]+/).filter((w) => w.length > 2);
  const dynamicHighlightWords = headlineWords.length >= 2
    ? [headlineWords[0], headlineWords[headlineWords.length - 1]]
    : (headlineWords.length === 1 ? headlineWords : ['تحكّم برمجي', 'حركة وإطار']);

  const primaryGlow = hexToRgba(primaryColor, 0.38);
  const primarySoftBg = hexToRgba(primaryColor, 0.14);
  const primaryBorder = hexToRgba(primaryColor, 0.45);

  const elements: MotionElement[] = [
    // =========================================================================
    // 0. AMBIENT BACKGROUND & DECORATIVE GRAPHICS (Z-Index 0-1)
    // =========================================================================
    {
      id: 'bg-radial-gradient-glow',
      name: 'وهج الخلفية المتدرج',
      groupId: 'background',
      groupName: 'الخلفية والتوهج',
      type: 'shape',
      shapeType: 'ellipse',
      shapeKind: 'circle',
      coordinateSpace: 'px',
      x: 560,
      y: 140,
      width: 800,
      height: 800,
      borderRadius: 400,
      backgroundColor: hexToRgba(primaryColor, 0.22),
      filter: 'blur(80px)',
      zIndex: 0,
      startTime: 0,
      duration: duration,
      animation: {
        continuous: { type: 'pulse', duration: 4.0, intensity: 1.08 },
      },
    },
    {
      id: 'bg-accent-corner-lines',
      name: 'إطار الزوايا التزييني',
      groupId: 'background',
      groupName: 'الخلفية والتوهج',
      type: 'shape',
      shapeType: 'rectangle',
      coordinateSpace: 'px',
      x: 60,
      y: 36,
      width: 1800,
      height: 1008,
      borderRadius: 28,
      borderColor: hexToRgba(primaryColor, 0.15),
      borderWidth: 1,
      zIndex: 0,
      startTime: 0,
      duration: duration,
    },

    // =========================================================================
    // 1. PRIMARY MEDIA REGION (FULL SCREEN 0.0-1.0s -> BOTTOM 2/3 1.0-1.8s)
    // =========================================================================
    {
      id: 'primary-media-region',
      name: 'منطقة الصورة / الفيديو الرئيسية',
      groupId: 'media',
      groupName: 'الوسائط الرئيسية',
      type: 'image',
      role: 'main_footage',
      regionId: 'region-primary-media',
      coordinateSpace: 'px',
      src: mediaUrl || undefined,
      mediaUrl: mediaUrl || undefined,
      content: mediaUrl || undefined,
      x: 0,
      y: 0,
      width: 1920,
      height: 1080,
      borderRadius: 0,
      borderColor: primaryBorder,
      borderWidth: 2,
      mediaFit: 'cover',
      zIndex: 2,
      startTime: 0,
      duration: duration,
      panZoom: {
        startScale: 1.0,
        endScale: 1.05,
      },
      transformAnimation: {
        startTime: 1.0,
        duration: 0.8,
        easing: 'easeInOutQuad',
        coordinateSpace: 'px',
        timeSpace: 'scene',
        from: { x: 0, y: 0, width: 1920, height: 1080, borderRadius: 0, coordinateSpace: 'px' },
        to: { x: 80, y: 390, width: 1760, height: 630, borderRadius: 24, coordinateSpace: 'px' },
      },
    },
    {
      id: 'media-telemetry-pill',
      name: 'شارة معلومات الوسائط',
      groupId: 'media',
      groupName: 'الوسائط الرئيسية',
      type: 'badge',
      coordinateSpace: 'px',
      content: '🖼️ منطقة الوسائط • تقسيم الشاشة الحركي (2/3)',
      x: 120,
      y: 414,
      width: 360,
      height: 38,
      borderRadius: 19,
      backgroundColor: 'rgba(7, 13, 24, 0.78)',
      borderColor: primaryBorder,
      borderWidth: 1,
      textColor: primaryColor,
      fontSize: 14,
      fontWeight: '700',
      fontFamily: 'Cairo',
      textAlign: 'center',
      zIndex: 4,
      startTime: 1.8,
      duration: Math.max(0.5, duration - 2.8),
      animation: {
        entrance: { type: 'fade_in', startTime: 0, duration: 0.4, easing: 'easeOutQuad', timeSpace: 'local' },
      },
    },

    // =========================================================================
    // 2. MOVING SEPARATOR / DIVIDER (1.4s - 2.0s)
    // =========================================================================
    {
      id: 'split-moving-divider',
      name: 'الفاصل الحركي المضيء',
      groupId: 'transitions',
      groupName: 'الفواصل والانتقالات',
      type: 'divider',
      shapeType: 'rectangle',
      coordinateSpace: 'px',
      x: 80,
      y: 370,
      width: 1760,
      height: 3,
      borderRadius: 1.5,
      backgroundColor: primaryColor,
      boxShadow: `0 0 14px ${primaryColor}, 0 0 30px ${primaryGlow}`,
      zIndex: 4,
      startTime: 1.4,
      duration: Math.max(0.5, duration - 1.4),
      animation: {
        entrance: { type: 'divider_draw', startTime: 0, duration: 0.6, easing: 'easeOutQuad', timeSpace: 'local' },
      },
    },

    // =========================================================================
    // 3. UPPER-RIGHT REGION: ARABIC KINETIC HEADLINE, BADGE & SUBTITLE (1.4s - 2.2s)
    // =========================================================================
    {
      id: 'upper-header-badge',
      name: 'شارة الرأس العلوية',
      groupId: 'typography',
      groupName: 'العناوين والنصوص',
      type: 'badge',
      coordinateSpace: 'px',
      content: '⚡ معجم ستوديو: محرك الموشن الذكي',
      x: 1460,
      y: 48,
      width: 380,
      height: 42,
      borderRadius: 21,
      backgroundColor: primarySoftBg,
      borderColor: primaryBorder,
      borderWidth: 1.5,
      textColor: primaryColor,
      fontSize: 16,
      fontWeight: '800',
      fontFamily: 'Cairo',
      textAlign: 'center',
      zIndex: 5,
      startTime: 1.4,
      duration: Math.max(0.5, duration - 1.4),
      animation: {
        entrance: { type: 'slide_in_down', startTime: 0, duration: 0.45, easing: 'easeOutBack', timeSpace: 'local' },
      },
    },
    {
      id: 'upper-headline-text',
      name: 'العنوان الرئيسي الحركي',
      groupId: 'typography',
      groupName: 'العناوين والنصوص',
      type: 'text',
      coordinateSpace: 'px',
      content: headline,
      x: 880,
      y: 100,
      width: 960,
      height: 136,
      fontSize: 40,
      fontWeight: '900',
      fontFamily: isArabicHeadline ? 'Cairo, sans-serif' : 'Inter, sans-serif',
      textColor: '#FFFFFF',
      textAlign: isArabicHeadline ? 'right' : 'left',
      lineHeight: 1.28,
      highlightWords: dynamicHighlightWords,
      highlightColor: hexToRgba(primaryColor, 0.45),
      zIndex: 5,
      startTime: 1.55,
      duration: Math.max(0.5, duration - 1.55),
      animation: {
        entrance: { type: 'text_highlight_sweep', startTime: 0, duration: 0.65, easing: 'easeOutQuad', timeSpace: 'local' },
      },
    },
    {
      id: 'upper-subtitle-lead',
      name: 'النص التوضيحي الثانوي',
      groupId: 'typography',
      groupName: 'العناوين والنصوص',
      type: 'text',
      coordinateSpace: 'px',
      content: 'توليد مشهد حركي تفاعلي متكامل عبر كود HTML/CSS/JS بدقة سينمائية',
      x: 880,
      y: 244,
      width: 960,
      height: 76,
      fontSize: 20,
      fontWeight: '600',
      fontFamily: 'Cairo',
      textColor: '#94A3B8',
      textAlign: 'right',
      lineHeight: 1.35,
      zIndex: 5,
      startTime: 1.75,
      duration: Math.max(0.5, duration - 1.75),
      animation: {
        entrance: { type: 'fade_in', startTime: 0, duration: 0.45, easing: 'easeOutQuad', timeSpace: 'local' },
      },
    },

    // =========================================================================
    // 4. UPPER-LEFT REGION: 3-NODE EXPLANATORY WORKFLOW DIAGRAM (3.0s - 7.5s+)
    // Proportionally sized (x: 80..845, y: 55..325) to fill the upper-left area
    // =========================================================================
    {
      id: 'diagram-node-1',
      name: 'عقدة المخطط 1 (الأمر النصي)',
      groupId: 'diagram',
      groupName: 'مخطط العمليات',
      type: 'card',
      coordinateSpace: 'px',
      content: '1️⃣ الأمر النصي\nPrompt Brief\nتحليل السياق',
      x: 80,
      y: 65,
      width: 220,
      height: 250,
      borderRadius: 20,
      backgroundColor: 'rgba(15, 23, 42, 0.88)',
      borderColor: 'rgba(255, 255, 255, 0.18)',
      borderWidth: 1.5,
      textColor: '#FFFFFF',
      fontSize: 20,
      fontWeight: '700',
      fontFamily: 'Cairo',
      textAlign: 'center',
      lineHeight: 1.45,
      zIndex: 5,
      startTime: 3.0,
      duration: Math.max(0.5, duration - 3.0),
      animation: {
        entrance: { type: 'pop_in', startTime: 0, duration: 0.45, easing: 'easeOutBack', timeSpace: 'local' },
      },
    },
    {
      id: 'diagram-arrow-1',
      name: 'سهم التدفق 1',
      groupId: 'diagram',
      groupName: 'مخطط العمليات',
      type: 'text',
      coordinateSpace: 'px',
      content: '➔',
      x: 304,
      y: 165,
      width: 34,
      height: 50,
      fontSize: 26,
      fontWeight: '900',
      textColor: primaryColor,
      textAlign: 'center',
      zIndex: 5,
      startTime: 3.2,
      duration: Math.max(0.5, duration - 3.2),
      animation: {
        entrance: { type: 'fade_in', startTime: 0, duration: 0.3, easing: 'easeOutQuad', timeSpace: 'local' },
      },
    },
    {
      id: 'diagram-node-2',
      name: 'عقدة المخطط 2 (كود الموشن)',
      groupId: 'diagram',
      groupName: 'مخطط العمليات',
      type: 'card',
      coordinateSpace: 'px',
      content: '2️⃣ كود الموشن\nHTML / CSS / JS\nتقييم حتمي',
      x: 342,
      y: 55,
      width: 240,
      height: 270,
      borderRadius: 22,
      backgroundColor: primarySoftBg,
      borderColor: primaryColor,
      borderWidth: 2,
      textColor: primaryColor,
      fontSize: 21,
      fontWeight: '800',
      fontFamily: 'Cairo',
      textAlign: 'center',
      lineHeight: 1.45,
      boxShadow: `0 10px 28px ${hexToRgba(primaryColor, 0.25)}`,
      zIndex: 6,
      startTime: 3.35,
      duration: Math.max(0.5, duration - 3.35),
      animation: {
        entrance: { type: 'pop_in', startTime: 0, duration: 0.45, easing: 'easeOutBack', timeSpace: 'local' },
        continuous: { type: 'pulse', duration: 2.5, intensity: 1.04 },
      },
    },
    {
      id: 'diagram-arrow-2',
      name: 'سهم التدفق 2',
      groupId: 'diagram',
      groupName: 'مخطط العمليات',
      type: 'text',
      coordinateSpace: 'px',
      content: '➔',
      x: 586,
      y: 165,
      width: 34,
      height: 50,
      fontSize: 26,
      fontWeight: '900',
      textColor: primaryColor,
      textAlign: 'center',
      zIndex: 5,
      startTime: 3.55,
      duration: Math.max(0.5, duration - 3.55),
      animation: {
        entrance: { type: 'fade_in', startTime: 0, duration: 0.3, easing: 'easeOutQuad', timeSpace: 'local' },
      },
    },
    {
      id: 'diagram-node-3',
      name: 'عقدة المخطط 3 (تصدير فوري)',
      groupId: 'diagram',
      groupName: 'مخطط العمليات',
      type: 'card',
      coordinateSpace: 'px',
      content: '3️⃣ تصدير فوري\nGPU Render\nتطابق 100%',
      x: 625,
      y: 65,
      width: 220,
      height: 250,
      borderRadius: 20,
      backgroundColor: 'rgba(15, 23, 42, 0.88)',
      borderColor: 'rgba(255, 255, 255, 0.18)',
      borderWidth: 1.5,
      textColor: '#FFFFFF',
      fontSize: 20,
      fontWeight: '700',
      fontFamily: 'Cairo',
      textAlign: 'center',
      lineHeight: 1.45,
      zIndex: 5,
      startTime: 3.7,
      duration: Math.max(0.5, duration - 3.7),
      animation: {
        entrance: { type: 'pop_in', startTime: 0, duration: 0.45, easing: 'easeOutBack', timeSpace: 'local' },
      },
    },

    // =========================================================================
    // 5. LOWER-THIRD EMPHASIS CAPTION (6.8s - 9.0s)
    // =========================================================================
    {
      id: 'emphasis-caption-bar',
      name: 'شريط الكابشن السفلي',
      groupId: 'typography',
      groupName: 'العناوين والنصوص',
      type: 'card',
      coordinateSpace: 'px',
      x: 260,
      y: 915,
      width: 1400,
      height: 74,
      borderRadius: 37,
      backgroundColor: 'rgba(7, 13, 24, 0.9)',
      borderColor: primaryBorder,
      borderWidth: 1.5,
      boxShadow: '0 12px 35px rgba(0, 0, 0, 0.65)',
      zIndex: 7,
      startTime: 6.8,
      duration: 2.2,
      animation: {
        entrance: { type: 'slide_in_up', startTime: 0, duration: 0.45, easing: 'easeOutBack', timeSpace: 'local' },
        exit: { type: 'fade_out', startTime: 1.85, duration: 0.35, easing: 'easeInQuad', timeSpace: 'local' },
      },
    },
    {
      id: 'emphasis-caption-text',
      name: 'نص الكابشن التوضيحي',
      groupId: 'typography',
      groupName: 'العناوين والنصوص',
      type: 'text',
      coordinateSpace: 'px',
      content: 'معجم ستوديو يجمع قوة الكود البرمجي وسهولة المونتاج في منصة واحدة',
      x: 280,
      y: 932,
      width: 1360,
      height: 40,
      fontSize: 23,
      fontWeight: '700',
      fontFamily: 'Cairo',
      textColor: '#FFFFFF',
      textAlign: 'center',
      zIndex: 8,
      startTime: 6.95,
      duration: 2.05,
      animation: {
        entrance: { type: 'fade_in', startTime: 0, duration: 0.35, easing: 'easeOutQuad', timeSpace: 'local' },
        exit: { type: 'fade_out', startTime: 1.7, duration: 0.35, easing: 'easeInQuad', timeSpace: 'local' },
      },
    },

    // =========================================================================
    // 6. CLEAN ENDING OUTRO TRANSITION (9.2s - 10.0s)
    // =========================================================================
    {
      id: 'outro-resolving-accent',
      name: 'طبقة التعتيم الختامية',
      groupId: 'transitions',
      groupName: 'الفواصل والانتقالات',
      type: 'shape',
      shapeType: 'rectangle',
      coordinateSpace: 'px',
      x: 0,
      y: 0,
      width: 1920,
      height: 1080,
      backgroundColor: 'rgba(7, 13, 24, 0.78)',
      zIndex: 8,
      startTime: 9.2,
      duration: Math.max(0.4, duration - 9.2),
      animation: {
        entrance: { type: 'fade_in', startTime: 0, duration: 0.35, easing: 'easeOutQuad', timeSpace: 'local' },
      },
    },
    {
      id: 'outro-resolving-card',
      name: 'بطاقة الشعار والختام',
      groupId: 'transitions',
      groupName: 'الفواصل والانتقالات',
      type: 'card',
      coordinateSpace: 'px',
      content: '⚡ معجم ستوديو • Muejam Studio\nتحكّم برمجي كامل وتصدير GPU فوري بدقة سينمائية',
      x: 420,
      y: 410,
      width: 1080,
      height: 260,
      borderRadius: 28,
      backgroundColor: 'rgba(15, 23, 42, 0.94)',
      borderColor: primaryColor,
      borderWidth: 2,
      boxShadow: `0 20px 50px ${hexToRgba(primaryColor, 0.3)}`,
      textColor: '#FFFFFF',
      fontSize: 30,
      fontWeight: '800',
      fontFamily: 'Cairo',
      textAlign: 'center',
      lineHeight: 1.5,
      zIndex: 9,
      startTime: 9.25,
      duration: Math.max(0.35, duration - 9.25),
      animation: {
        entrance: { type: 'pop_in', startTime: 0, duration: 0.4, easing: 'easeOutBack', timeSpace: 'local' },
      },
    },
  ];

  // Build canonical nativeDocument first (Single Source of Truth)
  const nativeDocument: MotionGraphicsDocument = {
    version: '1.0',
    id: `mg_${sceneId}`,
    name: 'مشهد توضيحي برمجي (10s Arabic Explainer)',
    description: 'مشهد موشن جرافيك مولّد برمجياً بكامل كود HTML/CSS/JS مع دعم التقسيم الحركي والتصدير',
    aspectRatio: '16:9',
    width: 1920,
    height: 1080,
    duration,
    fps: 30,
    layoutId: 'split_full_to_bottom_two_thirds',
    backgroundColor: '#070D18',
    backgroundGradient: `radial-gradient(ellipse at 50% 30%, ${hexToRgba(primaryColor, 0.28)} 0%, #070D18 80%)`,
    backgroundType: 'gradient',
    styleTokens: {
      primaryColor,
      accentColor,
      backgroundColor: '#070D18',
      textColor: '#FFFFFF',
      fontFamily: 'Cairo',
      borderRadius: 24,
    },
    regions: [
      {
        id: 'region-primary-media',
        name: 'Primary Media Split Region',
        role: 'media',
        x: 0,
        y: 0,
        width: 1920,
        height: 1080,
        borderRadius: 0,
        zIndex: 2,
        clip: true,
        transformAnimation: {
          startTime: 1.0,
          duration: 0.8,
          easing: 'easeInOutQuad',
          coordinateSpace: 'px',
          timeSpace: 'scene',
          from: { x: 0, y: 0, width: 1920, height: 1080, borderRadius: 0, coordinateSpace: 'px' },
          to: { x: 80, y: 390, width: 1760, height: 630, borderRadius: 24, coordinateSpace: 'px' },
        },
      },
    ],
    elements,
    metadata: {
      isCodeAuthored: true,
      schemaVersion: '1.0',
      language: 'ar',
      prototypeType: 'Phase7D_Explainer_10s',
    },
  };

  // Compile HTML/CSS/JS directly from the canonical MotionGraphicsDocument
  const compiled = compileMotionGraphicsDocument(nativeDocument);
  nativeDocument.compiledHtml = compiled.fullDocument;
  nativeDocument.compiledCss = compiled.css;
  nativeDocument.compiledJs = compiled.js;

  const sourceBundle = {
    html: compiled.html,
    css: compiled.css,
    js: compiled.js,
    fullDocument: compiled.fullDocument,
  };

  const validation = CodeAuthoredSceneValidator.validate(
    sourceBundle,
    duration,
    elements.length,
    { maxDuration: 30, maxElements: 60 }
  );

  return {
    schemaVersion: '1.0',
    sceneId,
    name: nativeDocument.name,
    prompt: 'أنشئ مشهد موشن جرافيك توضيحي مدته 10 ثوانٍ يوضح قوة معجم ستوديو في التحكم البرمجي بالموشن جرافيك مع انتقال من شاشة كاملة لتقسيم ثلثين ورسم تخطيطي',
    language: 'ar',
    width: 1920,
    height: 1080,
    fps: 30,
    duration,
    aspectRatio: '16:9',
    capabilities: [
      'transform-animation',
      'split-screen-region',
      'moving-divider',
      'svg-diagram-pipeline',
      'rtl-arabic-shaping',
      'keyword-highlighter',
      'ambient-layered-bg',
      'deterministic-seek',
      'ken-burns-pan-zoom',
    ],
    source: sourceBundle,
    elements,
    runtimeInterface: {
      durationProperty: 'window.DURATION',
      renderFrameMethod: 'window.renderFrame(timeSeconds)',
      readyProperty: 'window.__ready',
      seekFrameMethod: 'window.__SEEK_FRAME(timeSeconds)',
    },
    assetSlots: [
      {
        slotId: 'slot_primary_media',
        role: 'main_footage',
        defaultUrl: mediaUrl,
        fallbackType: 'wireframe',
        label: 'واجهة معجم ستوديو (Primary Media Asset)',
      },
    ],
    validation,
    nativeDocument,
  };
}
