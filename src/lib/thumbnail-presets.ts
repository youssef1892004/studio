import {
  ThumbnailTypographyPreset,
  ThumbnailLayer,
  ThumbnailScene,
  ThumbnailTextLayer,
  ThumbnailGraphicLayer,
  ThumbnailLightingLayer,
  CompositionLayout,
  ThumbnailCreativeBrief,
  ThumbnailStyleCategory,
  ThumbnailCreativeConcept,
} from '@/types/thumbnail-studio';
import {
  THUMBNAIL_FONTS,
  AVAILABLE_FONTS as AUTHENTIC_AVAILABLE_FONTS,
  ensureFontLoaded,
  preloadPrimaryFonts,
  getEffectiveFontStack,
  containsArabicText,
} from '@/lib/thumbnail-fonts';

export const CREATOR_TYPOGRAPHY_PRESETS: ThumbnailTypographyPreset[] = [
  {
    id: 'bold_white_black_outline',
    name: 'أبيض عريض مع تحديد أسود',
    description: 'أعلى وضوح وقراءة على أي خلفية مع تباين فائق وحدود متوازنة',
    style: {
      fillColor: '#FFFFFF',
      fontFamily: 'Cairo',
      fontWeight: 800,
      strokeColor: '#000000',
      strokeWidth: 4,
      shadowColor: 'rgba(0, 0, 0, 0.95)',
      shadowBlur: 16,
      shadowOffsetX: 0,
      shadowOffsetY: 6,
      gradientFill: undefined,
      glowRadius: 0,
    },
  },
  {
    id: 'yellow_dark_shadow',
    name: 'أصفر ساطع مع ظل عميق',
    description: 'كلاسيكي لليوتيوب يرفع معدل النقر مع تباين قوي وخلفية مقروءة',
    style: {
      fillColor: '#FFDE00',
      fontFamily: 'Cairo',
      fontWeight: 800,
      strokeColor: '#000000',
      strokeWidth: 4,
      shadowColor: 'rgba(0, 0, 0, 0.95)',
      shadowBlur: 18,
      shadowOffsetX: 1,
      shadowOffsetY: 6,
      gradientFill: undefined,
      glowRadius: 0,
    },
  },
  {
    id: 'white_yellow_mixed',
    name: 'أبيض وأصفر متدرج',
    description: 'تدرج ثنائي فاخر للتركيز على الكلمة المفتاحية بدون تشويه',
    style: {
      fillColor: '#FFFFFF',
      gradientFill: {
        start: '#FFFFFF',
        end: '#FFD600',
        angle: 90,
      },
      fontFamily: 'Cairo',
      fontWeight: 800,
      strokeColor: '#000000',
      strokeWidth: 4,
      shadowColor: 'rgba(0, 0, 0, 0.95)',
      shadowBlur: 16,
      shadowOffsetX: 0,
      shadowOffsetY: 6,
      glowRadius: 0,
    },
  },
  {
    id: 'cinematic_gradient',
    name: 'تدرج ناري سينمائي',
    description: 'ألوان برتقالية وذهبية درامية مع ظلال سينمائية نظيفة',
    style: {
      fillColor: '#FFAA00',
      gradientFill: {
        start: '#FF4400',
        end: '#FFC800',
        angle: 90,
      },
      fontFamily: 'Cairo',
      fontWeight: 800,
      strokeColor: '#0B0200',
      strokeWidth: 4,
      shadowColor: 'rgba(0, 0, 0, 0.95)',
      shadowBlur: 18,
      shadowOffsetX: 0,
      shadowOffsetY: 6,
      glowRadius: 0,
    },
  },
  {
    id: 'neon_glow',
    name: 'توهج نيون مستقبلي',
    description: 'إضاءة سماوية متزنة مع توهج نيون للفيديوهات التقنية',
    style: {
      fillColor: '#00F0FF',
      fontFamily: 'Tajawal',
      fontWeight: 800,
      strokeColor: '#000000',
      strokeWidth: 3,
      glowColor: '#00F0FF',
      glowRadius: 18,
      shadowColor: '#002266',
      shadowBlur: 20,
      shadowOffsetX: 0,
      shadowOffsetY: 0,
      gradientFill: undefined,
    },
  },
  {
    id: 'heavy_gaming_title',
    name: 'عنوان ألعاب قوي',
    description: 'خط قرمزي حاد مع تحديد صخري للأكشن والألعاب',
    style: {
      fillColor: '#FF1155',
      fontFamily: 'Cairo',
      fontWeight: 900,
      rotation: -1,
      strokeColor: '#000000',
      strokeWidth: 5,
      shadowColor: 'rgba(255, 0, 68, 0.6)',
      shadowBlur: 18,
      shadowOffsetX: 0,
      shadowOffsetY: 4,
      gradientFill: undefined,
      glowRadius: 12,
      glowColor: '#FF0055',
    },
  },
  {
    id: 'clean_technology_title',
    name: 'تقنية عصرية وأنيقة',
    description: 'تصميم نظيف وعصري ومريح للعين مع ظلال ناعمة',
    style: {
      fillColor: '#F8FAFC',
      fontFamily: 'Tajawal',
      fontWeight: 800,
      strokeColor: '#0284C7',
      strokeWidth: 3,
      shadowColor: 'rgba(0, 0, 0, 0.90)',
      shadowBlur: 14,
      shadowOffsetX: 0,
      shadowOffsetY: 5,
      gradientFill: undefined,
      glowRadius: 0,
    },
  },
];

export const TYPOGRAPHY_PRESETS = CREATOR_TYPOGRAPHY_PRESETS;
export const AVAILABLE_FONTS = AUTHENTIC_AVAILABLE_FONTS;

/**
 * Intelligently balances and formats an Arabic headline into punchy multiline display.
 * Avoids awkward word wraps and chooses appropriate font size to fill the reserved text area.
 */
export function formatArabicHeadline(
  rawText: string,
  maxWidth: number = 490
): { text: string; fontSize: number; lineHeight: number } {
  const clean = (rawText || '').replace(/\s+/g, ' ').trim();
  if (!clean) {
    return { text: 'سر النجاح\nالأكبر!', fontSize: 88, lineHeight: 1.15 };
  }

  // If text already has explicit newlines, respect them while balancing font size
  if (clean.includes('\n')) {
    const lines = clean.split('\n');
    const maxLineLen = Math.max(...lines.map((l) => l.trim().length));
    let fontSize = 88;
    if (maxLineLen > 18) fontSize = 68;
    else if (maxLineLen > 13) fontSize = 76;
    else if (maxLineLen > 9) fontSize = 84;
    else fontSize = 94;

    return { text: clean, fontSize, lineHeight: 1.15 };
  }

  const words = clean.split(' ').filter(Boolean);

  // 1 or 2 words: single bold punchy line
  if (words.length <= 2) {
    const fontSize = clean.length > 12 ? 86 : 98;
    return { text: clean, fontSize, lineHeight: 1.15 };
  }

  // 3 words: line 1 has 2 words, line 2 has 1 word (or based on length)
  if (words.length === 3) {
    const text = `${words[0]} ${words[1]}\n${words[2]}`;
    return { text, fontSize: 86, lineHeight: 1.15 };
  }

  // 4 words: 2 words per line
  if (words.length === 4) {
    const text = `${words[0]} ${words[1]}\n${words[2]} ${words[3]}`;
    return { text, fontSize: 82, lineHeight: 1.15 };
  }

  // 5 or 6 words: split into 2 balanced lines
  if (words.length <= 6) {
    const mid = Math.ceil(words.length / 2);
    const line1 = words.slice(0, mid).join(' ');
    const line2 = words.slice(mid).join(' ');
    const text = `${line1}\n${line2}`;
    const maxLen = Math.max(line1.length, line2.length);
    const fontSize = maxLen > 18 ? 68 : 74;
    return { text, fontSize, lineHeight: 1.15 };
  }

  // 7+ words: compact 2 or 3 lines
  const mid = Math.ceil(words.length / 2);
  const line1 = words.slice(0, mid).join(' ');
  const line2 = words.slice(mid).join(' ');
  return { text: `${line1}\n${line2}`, fontSize: 66, lineHeight: 1.15 };
}

/**
 * Creates the initial default thumbnail scene with clean, intentional art direction.
 * Adheres to standard YouTube Arabic composition (subject_right_text_left):
 * - Clean reserved negative space on the LEFT 45% (center x: 310).
 * - Dominant, high-contrast headline (Cairo 900, yellow #FFDE00, 10px black outline, deep shadow).
 * - Volumetric glow accent behind typography for separation.
 * - Absolutely NO generic invented badges or arbitrary placeholder texts.
 */
export function createDefaultScene(
  projectId: string,
  projectTitle?: string,
  archetype: CompositionLayout = 'subject_right_text_left'
): ThumbnailScene {
  const headlineInput = projectTitle && projectTitle !== 'مشروع بدون عنوان'
    ? projectTitle.slice(0, 36)
    : 'سر النجاح الأكبر!';

  const { text: formattedHeadline, fontSize: headlineFontSize } = formatArabicHeadline(headlineInput);

  const isRightSubject = archetype === 'subject_right_text_left';
  const textCenterX = isRightSubject ? 310 : 970;
  const glowCenterX = isRightSubject ? 270 : 1000;

  return {
    id: `scene_${Date.now()}`,
    projectId,
    width: 1280,
    height: 720,
    background: {
      imageUrl: '',
      brightness: 105,
      contrast: 110,
      saturation: 115,
      blur: 0,
      vignette: 0.35,
      colorOverlay: 'transparent',
      darkenBehindText: true,
      zoom: 1,
      posX: 0,
      posY: 0,
    },
    layers: [
      // 1. Volumetric Glow Accent behind the text region (restrained, non-distracting)
      {
        id: 'layer_glow_accent',
        type: 'lighting',
        name: 'إضاءة نيون خلفية',
        effectType: 'radial_glow',
        x: glowCenterX,
        y: 330,
        width: 480,
        height: 480,
        color: 'rgba(0, 166, 251, 0.30)',
        intensity: 0.5,
        blendMode: 'screen',
        rotation: 0,
        opacity: 0.5,
        visible: true,
        locked: false,
        zIndex: 1,
      },
      // 2. Main Punchy Headline (High Contrast Yellow/White, Left 45% Region)
      {
        id: 'layer_headline',
        type: 'text',
        name: 'العنوان الرئيسي',
        text: formattedHeadline,
        fontSize: headlineFontSize,
        fontFamily: 'Cairo',
        fontWeight: 800,
        fillColor: '#FFDE00',
        strokeColor: '#000000',
        strokeWidth: 4,
        shadowColor: 'rgba(0, 0, 0, 0.95)',
        shadowBlur: 16,
        shadowOffsetX: 1,
        shadowOffsetY: 6,
        x: textCenterX,
        y: 330,
        width: 490,
        height: 220,
        rotation: -1,
        textAlign: 'right',
        direction: 'rtl',
        lineHeight: 1.15,
        opacity: 1,
        visible: true,
        locked: false,
        zIndex: 10,
      },
    ],
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Intelligently applies an AI Art-Direction design plan to an existing scene.
 * Converts the creative brief into real, editable layer properties:
 * - Selects the creator typography preset matching the video genre (Gaming, Tech, Business, Reaction, Cinematic, etc.).
 * - Sets high-contrast colors, strong outlines, and deep shadows.
 * - Formats the headline cleanly into readable lines within the negative space.
 * - Positions lighting layers to reinforce the visual hierarchy.
 * - Safely adds/updates secondary text or badges ONLY if grounded in the brief.
 * - Preserves existing background artwork image if present.
 */
export function applyArtDirectionToScene(
  currentScene: ThumbnailScene,
  brief: ThumbnailCreativeBrief
): ThumbnailScene {
  const next = cloneThumbnailScene(currentScene);
  const archetype = brief.composition || 'subject_right_text_left';
  const isRightSubject = archetype === 'subject_right_text_left';
  const textCenterX = isRightSubject ? 310 : 970;
  const glowCenterX = isRightSubject ? 270 : 1000;

  const headlineText = brief.suggestedHeadline || brief.videoTopic || brief.topic || 'سر النجاح الأكبر!';
  const { text: formattedHeadline, fontSize } = formatArabicHeadline(headlineText);

  // Find appropriate preset based on styleCategory or artDirection
  const styleCat = brief.styleCategory || 'cinematic';
  let presetId = brief.artDirection?.typographyPresetId;
  if (!presetId) {
    if (styleCat === 'gaming') presetId = 'heavy_gaming_title';
    else if (styleCat === 'technology') presetId = 'neon_glow';
    else if (styleCat === 'business') presetId = 'white_yellow_mixed';
    else if (styleCat === 'reaction') presetId = 'bold_white_black_outline';
    else if (styleCat === 'educational') presetId = 'yellow_dark_shadow';
    else presetId = 'cinematic_gradient';
  }

  const preset = CREATOR_TYPOGRAPHY_PRESETS.find((p) => p.id === presetId) || CREATOR_TYPOGRAPHY_PRESETS[0];

  // 1. Update or create primary headline layer
  let headlineLayer = next.layers.find(
    (l: ThumbnailLayer) => l.type === 'text' && (l.id.includes('headline') || l.zIndex >= 10)
  ) as ThumbnailTextLayer | undefined;

  if (headlineLayer) {
    headlineLayer = applyTypographyPresetToLayer(headlineLayer, preset);
    headlineLayer.text = formattedHeadline;
    headlineLayer.fontSize = fontSize;
    headlineLayer.width = 490;
    headlineLayer.x = textCenterX;
    headlineLayer.y = 320;
    headlineLayer.textAlign = 'right';
    headlineLayer.direction = 'rtl';
    // Ensure high contrast - never allow black fill
    if (
      !headlineLayer.fillColor ||
      headlineLayer.fillColor === '#000000' ||
      headlineLayer.fillColor === '#000' ||
      headlineLayer.fillColor === 'black'
    ) {
      headlineLayer.fillColor = brief.artDirection?.primaryColor || '#FFDE00';
    }
    // Ensure crisp black outline for separation without choking Arabic glyphs
    headlineLayer.strokeColor = '#000000';
    headlineLayer.strokeWidth = Math.min(5, Math.max(2, headlineLayer.strokeWidth || 4));
    headlineLayer.shadowColor = 'rgba(0, 0, 0, 0.95)';
    headlineLayer.shadowBlur = 18;

    next.layers = next.layers.map((l: ThumbnailLayer) => (l.id === headlineLayer!.id ? headlineLayer! : l));
  } else {
    headlineLayer = {
      ...createDefaultTextLayer(formattedHeadline, textCenterX, 320, fontSize),
      ...preset.style,
      id: 'layer_headline',
      name: 'العنوان الرئيسي',
      text: formattedHeadline,
      fontSize,
      width: 490,
      x: textCenterX,
      y: 320,
    };
    next.layers.push(headlineLayer);
  }

  // Calculate vertical space occupied by headline for secondary text placement
  const lineCount = formattedHeadline.split('\n').length;
  const headlineBottom = headlineLayer.y + (lineCount * (fontSize * 1.15)) / 2;

  // 2. Handle Secondary Text: only if genuinely provided, non-empty, and not a generic invented phrase
  const secondaryText = (brief.suggestedSecondaryText || brief.artDirection?.secondaryText || '').trim();
  const isGenericSecondary =
    secondaryText === 'حصري 2026' ||
    secondaryText === 'دليل شامل لا يفوتك' ||
    secondaryText === 'حصري' ||
    secondaryText === 'جديد';
  const hasValidSecondary = secondaryText.length > 0 && !isGenericSecondary;

  let subtitleLayer = next.layers.find(
    (l: ThumbnailLayer) =>
      l.type === 'text' &&
      l.id !== headlineLayer?.id &&
      (l.id.includes('subtitle') || l.id.includes('secondary'))
  ) as ThumbnailTextLayer | undefined;

  if (hasValidSecondary) {
    const subtitleY = Math.min(640, headlineBottom + 45);
    if (subtitleLayer) {
      subtitleLayer.text = secondaryText;
      subtitleLayer.fontSize = Math.max(34, Math.min(46, Math.round(fontSize * 0.48)));
      subtitleLayer.fillColor = '#FFFFFF';
      subtitleLayer.strokeColor = '#000000';
      subtitleLayer.strokeWidth = 6;
      subtitleLayer.shadowColor = 'rgba(0, 0, 0, 0.95)';
      subtitleLayer.shadowBlur = 16;
      subtitleLayer.x = textCenterX;
      subtitleLayer.y = subtitleY;
      subtitleLayer.width = 490;
      subtitleLayer.visible = true;
    } else {
      next.layers.push({
        id: 'layer_subtitle',
        type: 'text',
        name: 'العنوان الفرعي',
        text: secondaryText,
        fontSize: Math.max(34, Math.min(46, Math.round(fontSize * 0.48))),
        fontFamily: 'Cairo',
        fontWeight: 800,
        fillColor: '#FFFFFF',
        strokeColor: '#000000',
        strokeWidth: 6,
        shadowColor: 'rgba(0, 0, 0, 0.95)',
        shadowBlur: 16,
        shadowOffsetX: 0,
        shadowOffsetY: 5,
        x: textCenterX,
        y: subtitleY,
        width: 490,
        height: 60,
        rotation: 0,
        textAlign: 'right',
        direction: 'rtl',
        lineHeight: 1.2,
        opacity: 1,
        visible: true,
        zIndex: 11,
      });
    }
  } else if (subtitleLayer) {
    // Remove meaningless placeholder subtitle layer if not grounded in brief
    next.layers = next.layers.filter((l: ThumbnailLayer) => l.id !== subtitleLayer!.id);
  }

  // 3. Handle Badges: only keep if real badge text is specified
  const badgeText = (brief.artDirection?.badgeText || '').trim();
  const badgeLayer = next.layers.find(
    (l: ThumbnailLayer) => l.type === 'graphic' && (l as ThumbnailGraphicLayer).shape === 'badge'
  ) as ThumbnailGraphicLayer | undefined;

  if (badgeText && badgeText !== 'حصري 2026') {
    if (badgeLayer) {
      badgeLayer.label = badgeText;
      badgeLayer.visible = true;
    }
  } else if (badgeLayer && (!badgeText || badgeLayer.label === 'حصري 2026')) {
    // Remove generic template badge
    next.layers = next.layers.filter((l: ThumbnailLayer) => l.id !== badgeLayer.id);
  }

  // 4. Update Volumetric Glow Accent behind the text
  const glowLayer = next.layers.find((l: ThumbnailLayer) => l.type === 'lighting');
  const glowColor =
    brief.artDirection?.glowColor ||
    (styleCat === 'technology'
      ? 'rgba(0, 240, 255, 0.65)'
      : styleCat === 'gaming'
      ? 'rgba(255, 0, 85, 0.65)'
      : styleCat === 'business'
      ? 'rgba(255, 215, 0, 0.55)'
      : 'rgba(0, 166, 251, 0.55)');

  if (glowLayer) {
    (glowLayer as ThumbnailLightingLayer).color = glowColor;
    glowLayer.x = glowCenterX;
    glowLayer.y = 330;
  }

  // 5. Enhance background settings (preserve existing background image if loaded)
  next.background = {
    ...next.background,
    darkenBehindText: true,
    vignette: 0.35,
    brightness: next.background.brightness || 105,
    contrast: next.background.contrast || 110,
    saturation: next.background.saturation || 115,
  };

  next.updatedAt = new Date().toISOString();
  return next;
}

/**
 * Deep-clones a ThumbnailScene cleanly for Undo/Redo history.
 */
export function cloneThumbnailScene(scene: ThumbnailScene): ThumbnailScene {
  return JSON.parse(JSON.stringify(scene));
}

/**
 * Applies a typography preset's style properties to an existing text layer.
 * By default preserves the user's chosen font family so styling presets do not
 * silently wipe out the user's deliberate Arabic font selection.
 */
export function applyTypographyPresetToLayer(
  layer: ThumbnailTextLayer,
  preset: ThumbnailTypographyPreset,
  preserveCustomFont: boolean = true
): ThumbnailTextLayer {
  const chosenFont = preserveCustomFont && layer.fontFamily
    ? layer.fontFamily
    : (preset.style.fontFamily || layer.fontFamily || 'Cairo');

  return {
    ...layer,
    ...preset.style,
    fontFamily: chosenFont,
    // Preserve core positioning, width, and content
    id: layer.id,
    type: 'text',
    name: layer.name,
    text: layer.text,
    x: layer.x,
    y: layer.y,
    width: layer.width,
    zIndex: layer.zIndex,
    visible: layer.visible,
    locked: layer.locked,
  };
}

/**
 * Creates a default text layer with guaranteed high-contrast defaults.
 */
export function createDefaultTextLayer(
  text: string = 'نص جديد',
  x: number = 310,
  y: number = 320,
  fontSize: number = 76
): ThumbnailTextLayer {
  const { text: formatted, fontSize: optimalFont } = formatArabicHeadline(text);

  return {
    id: `layer_text_${Date.now()}`,
    type: 'text',
    name: text.slice(0, 15) || 'نص',
    text: formatted,
    fontSize: fontSize || optimalFont,
    fontFamily: 'Cairo',
    fontWeight: 800,
    fillColor: '#FFFFFF',
    strokeColor: '#000000',
    strokeWidth: 4,
    shadowColor: 'rgba(0, 0, 0, 0.95)',
    shadowBlur: 16,
    shadowOffsetY: 5,
    x,
    y,
    width: 490,
    height: 140,
    rotation: 0,
    textAlign: 'right',
    direction: 'rtl',
    lineHeight: 1.15,
    opacity: 1,
    visible: true,
    locked: false,
    zIndex: 10,
  };
}

/**
 * Creates a default graphic shape layer.
 */
export function createDefaultGraphicLayer(
  shape: 'rectangle' | 'badge' | 'circle' | 'accent_line' = 'badge',
  x: number = 190,
  y: number = 170,
  label?: string
): ThumbnailGraphicLayer {
  return {
    id: `layer_graphic_${Date.now()}`,
    type: 'graphic',
    name: label ? `شارة: ${label}` : `شكل ${shape}`,
    shape,
    label,
    labelColor: '#FFFFFF',
    labelSize: 18,
    x,
    y,
    width: shape === 'accent_line' ? 240 : shape === 'circle' ? 56 : 155,
    height: shape === 'accent_line' ? 6 : shape === 'circle' ? 56 : 42,
    fillColor: shape === 'badge' ? '#DC2626' : '#00A6FB',
    cornerRadius: shape === 'accent_line' ? 3 : 10,
    shadowColor: 'rgba(0, 0, 0, 0.65)',
    shadowBlur: 16,
    rotation: -1,
    opacity: 1,
    visible: true,
    locked: false,
    zIndex: 8,
  };
}

/**
 * Creates a default lighting effect layer.
 */
export function createDefaultLightingLayer(
  effectType: 'radial_glow' | 'light_beam' | 'bloom' = 'radial_glow',
  x: number = 270,
  y: number = 330,
  color: string = 'rgba(0, 166, 251, 0.6)'
): ThumbnailLightingLayer {
  return {
    id: `layer_light_${Date.now()}`,
    type: 'lighting',
    name: effectType === 'radial_glow' ? 'توهج نيون' : effectType === 'light_beam' ? 'شعاع ضوء' : 'وميض',
    effectType,
    color,
    intensity: 0.65,
    blendMode: 'screen',
    x,
    y,
    width: effectType === 'light_beam' ? 1280 : 480,
    height: effectType === 'light_beam' ? 120 : 480,
    rotation: 0,
    opacity: 0.7,
    visible: true,
    locked: false,
    zIndex: 2,
  };
}

/**
 * Creates a fully art-directed, editable ThumbnailScene from a candidate creative concept.
 * Preserves existing background artwork image if already generated.
 */
export function createSceneFromConcept(
  concept: ThumbnailCreativeConcept,
  projectId: string,
  existingImageUrl?: string
): ThumbnailScene {
  const mockBrief: ThumbnailCreativeBrief = {
    suggestedHeadline: concept.headline,
    suggestedSecondaryText: concept.secondaryText,
    styleCategory: concept.styleCategory,
    composition: concept.composition,
    colorPalette: concept.colorPalette,
    imagePrompt: concept.imagePrompt,
    artDirection: {
      styleCategory: concept.styleCategory,
      headline: concept.headline,
      secondaryText: concept.secondaryText,
      typographyPresetId: concept.typographyPresetId,
      primaryColor: concept.colorPalette[0] || '#FFDE00',
      accentColor: concept.colorPalette[1] || '#FFFFFF',
      strokeColor: '#000000',
      strokeWidth: 4,
      glowColor: concept.colorPalette[0] ? `${concept.colorPalette[0]}99` : 'rgba(0, 166, 251, 0.45)',
      composition: concept.composition,
      rationale: concept.rationale,
    },
  };

  const base = createDefaultScene(projectId, concept.headline, concept.composition);
  if (existingImageUrl || concept.imageUrl) {
    base.background.imageUrl = existingImageUrl || concept.imageUrl;
  }
  return applyArtDirectionToScene(base, mockBrief);
}

/**
 * Snapping & Alignment Guide utilities (inspired by Tela & ThumbForge interaction patterns)
 */
export interface SnapGuideLine {
  type: 'vertical' | 'horizontal';
  pos: number;
  label?: string;
}

export const CANVAS_WIDTH = 1280;
export const CANVAS_HEIGHT = 720;
export const SAFE_MARGIN_X = 64;
export const SAFE_MARGIN_Y = 48;
export const NEGATIVE_SPACE_LEFT_X = 310;
export const SUBJECT_RIGHT_X = 970;

export function getLayerSnapping(
  x: number,
  y: number,
  threshold: number = 10
): { snappedX: number; snappedY: number; activeGuides: SnapGuideLine[] } {
  let snappedX = x;
  let snappedY = y;
  const activeGuides: SnapGuideLine[] = [];

  // Vertical guides (X axis)
  const xTargets: { pos: number; label: string }[] = [
    { pos: 640, label: 'المنتصف' },
    { pos: NEGATIVE_SPACE_LEFT_X, label: 'منطقة النصوص' },
    { pos: SUBJECT_RIGHT_X, label: 'منطقة الموضوع' },
    { pos: SAFE_MARGIN_X, label: 'الهامش الأيسر' },
    { pos: CANVAS_WIDTH - SAFE_MARGIN_X, label: 'الهامش الأيمن' },
  ];

  for (const target of xTargets) {
    if (Math.abs(x - target.pos) <= threshold) {
      snappedX = target.pos;
      activeGuides.push({ type: 'vertical', pos: target.pos, label: target.label });
      break;
    }
  }

  // Horizontal guides (Y axis)
  const yTargets: { pos: number; label: string }[] = [
    { pos: 360, label: 'المنتصف الأفقي' },
    { pos: 320, label: 'منطقة العنوان' },
    { pos: SAFE_MARGIN_Y, label: 'الهامش العلوي' },
    { pos: CANVAS_HEIGHT - SAFE_MARGIN_Y, label: 'الهامش السفلي' },
  ];

  for (const target of yTargets) {
    if (Math.abs(y - target.pos) <= threshold) {
      snappedY = target.pos;
      activeGuides.push({ type: 'horizontal', pos: target.pos, label: target.label });
      break;
    }
  }

  return { snappedX, snappedY, activeGuides };
}
