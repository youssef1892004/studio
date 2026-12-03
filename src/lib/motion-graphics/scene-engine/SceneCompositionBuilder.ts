/**
 * Muejam Studio — Procedural Scene Composition Builder
 *
 * Dynamically constructs structurally distinct MotionGraphicsDocument compositions
 * across 6 architectural strategies using LayoutEngine, MotionPresetEngine, and VariationPlan.
 * All geometry and spacing scale proportionally to any resolution (e.g. 1280x720, 1920x1080)
 * using explicit vertical/horizontal partitions so elements never collide or overflow.
 */

import { MotionElement, MotionGraphicsDocument } from '../types';
import { hexToRgba } from '../composition-builders';
import { LayoutEngine, LayoutRect } from './LayoutEngine';
import { MotionPresetEngine } from './MotionPresetEngine';
import { VariationPlan } from './types';

export interface BuildParams {
  width: number;
  height: number;
  fps: number;
  duration: number;
  plan: VariationPlan;
}

export class SceneCompositionBuilder {
  public static buildDocument(params: BuildParams): MotionGraphicsDocument {
    const { width, height, fps, duration, plan } = params;
    const { strategyMeta, palette, structuredContent, seedHash, variantName } = plan;

    const elements: MotionElement[] = [];

    switch (strategyMeta.id) {
      case 'cinematic_hero':
        this.buildCinematicHero(elements, params);
        break;
      case 'animated_typography':
        this.buildAnimatedTypography(elements, params);
        break;
      case 'split_screen':
        this.buildSplitScreen(elements, params);
        break;
      case 'floating_cards':
        this.buildFloatingCards(elements, params);
        break;
      case 'infographic_data':
        this.buildInfographicData(elements, params);
        break;
      case 'timeline_process':
        this.buildTimelineProcess(elements, params);
        break;
    }

    const docId = `mg_proc_${strategyMeta.id}_${seedHash.toString(36)}`;

    return {
      version: '1.0',
      id: docId,
      name: `${strategyMeta.labelEn}: ${structuredContent.title.slice(0, 48)}`,
      description: `${strategyMeta.descriptionEn} [Variant: ${variantName}]`,
      aspectRatio: this.formatAspectRatio(width, height),
      width,
      height,
      duration,
      fps,
      backgroundColor: palette.backgroundColor,
      backgroundGradient: palette.backdropGradient,
      backgroundType: 'gradient',
      layoutId: strategyMeta.layoutId,
      styleTokens: {
        primaryColor: palette.primaryColor,
        accentColor: palette.accentColor,
        backgroundColor: palette.backgroundColor,
        textColor: palette.textColor,
        fontFamily: palette.fontFamily,
        borderRadius: palette.borderRadius,
      },
      artDirection: {
        themeName: `${strategyMeta.labelEn} (${variantName})`,
        palette: {
          primary: palette.primaryColor,
          secondary: palette.secondaryColor,
          accent: palette.accentColor,
          background: palette.backgroundColor,
          backgroundGradient: palette.backdropGradient,
          surface: palette.surfaceBg,
          surfaceBorder: palette.surfaceBorder,
          text: palette.textColor,
          textMuted: palette.mutedTextColor,
          highlight: palette.highlightBg,
        },
        backgroundTreatment: { type: 'gradient', description: palette.backdropGradient },
        typographyDirection: strategyMeta.id === 'animated_typography' ? 'bold' : 'editorial',
        compositionLanguage: strategyMeta.id === 'split_screen' ? 'split-screen' : 'modular',
        shapeLanguage: 'geometric',
        lightingAtmosphere: 'subtle-glow',
      },
      elements,
      metadata: {
        engineVersion: 'scene-engine-v1',
        strategy: strategyMeta.id,
        strategyLabelEn: strategyMeta.labelEn,
        strategyLabelAr: strategyMeta.labelAr,
        variantName,
        seed: plan.seed,
        seedHash: plan.seedHash,
        motionStyle: plan.motionStyle,
        language: structuredContent.isArabic ? 'ar' : 'en',
        direction: structuredContent.direction,
      },
    };
  }

  private static scaleHelpers(width: number, height: number) {
    const sx = width / 1920;
    const sy = height / 1080;
    const s = Math.min(sx, sy);
    return {
      sx,
      sy,
      s,
      rx: (v: number) => Math.max(2, Math.round(v * sx)),
      ry: (v: number) => Math.max(2, Math.round(v * sy)),
      rs: (v: number) => Math.max(10, Math.round(v * s)),
    };
  }

  private static formatAspectRatio(w: number, h: number): string {
    const ratio = w / Math.max(1, h);
    if (Math.abs(ratio - 16 / 9) < 0.05) return '16:9';
    if (Math.abs(ratio - 9 / 16) < 0.05) return '9:16';
    if (Math.abs(ratio - 1) < 0.05) return '1:1';
    return `${w}:${h}`;
  }

  private static addAmbientBackdrop(
    elements: MotionElement[],
    width: number,
    height: number,
    duration: number,
    plan: VariationPlan,
    styleMode: 'centered' | 'diagonal' | 'subtle' = 'diagonal'
  ): void {
    const { palette, flippedPolarity } = plan;
    const orbSize = Math.round(Math.min(width, height) * 0.78);

    const orb1X =
      styleMode === 'centered'
        ? Math.round((width - orbSize) / 2)
        : flippedPolarity
        ? Math.round(width * 0.58)
        : Math.round(-orbSize * 0.12);
    const orb1Y = styleMode === 'centered' ? Math.round(-orbSize * 0.25) : Math.round(-orbSize * 0.2);

    elements.push({
      id: 'bg-ambient-orb-primary',
      name: 'وهج الإضاءة الرئيسي',
      groupId: 'background',
      type: 'shape',
      shapeKind: 'circle',
      coordinateSpace: 'px',
      x: orb1X,
      y: orb1Y,
      width: orbSize,
      height: orbSize,
      borderRadius: orbSize / 2,
      backgroundColor: hexToRgba(palette.primaryColor, styleMode === 'subtle' ? 0.16 : 0.26),
      filter: 'blur(90px)',
      zIndex: 0,
      startTime: 0,
      duration,
      animation: MotionPresetEngine.getAmbientOrbMotion(4.5),
    });

    if (styleMode !== 'subtle') {
      const orb2Size = Math.round(orbSize * 0.65);
      elements.push({
        id: 'bg-ambient-orb-secondary',
        name: 'وهج الإضاءة الثانوي',
        groupId: 'background',
        type: 'shape',
        shapeKind: 'circle',
        coordinateSpace: 'px',
        x: flippedPolarity ? Math.round(width * 0.04) : Math.round(width * 0.62),
        y: Math.round(height * 0.54),
        width: orb2Size,
        height: orb2Size,
        borderRadius: orb2Size / 2,
        backgroundColor: hexToRgba(palette.secondaryColor, 0.14),
        filter: 'blur(100px)',
        zIndex: 0,
        startTime: 0,
        duration,
        animation: MotionPresetEngine.getAmbientOrbMotion(5.5),
      });
    }

    const pad = Math.round(width * 0.022);
    elements.push({
      id: 'bg-editorial-border',
      name: 'إطار التكوين الخارجي',
      groupId: 'background',
      type: 'shape',
      shapeKind: 'rectangle',
      coordinateSpace: 'px',
      x: pad,
      y: pad,
      width: width - pad * 2,
      height: height - pad * 2,
      borderRadius: Math.round(24 * (width / 1920)),
      borderColor: hexToRgba(palette.primaryColor, 0.18),
      borderWidth: 1,
      zIndex: 1,
      startTime: 0,
      duration,
    });
  }

  private static createBadge(
    id: string,
    rect: LayoutRect,
    text: string,
    startTime: number,
    duration: number,
    plan: VariationPlan,
    zIndex = 6
  ): MotionElement {
    const { palette, structuredContent, motionStyle } = plan;
    return {
      id,
      name: 'شارة التصنيف',
      groupId: 'typography',
      type: 'badge',
      coordinateSpace: 'px',
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height,
      borderRadius: Math.round(rect.height / 2),
      backgroundColor: palette.surfaceBg,
      borderColor: palette.surfaceBorder,
      borderWidth: 1.5,
      content: text,
      fontSize: Math.max(11, Math.round(rect.height * 0.42)),
      fontWeight: '700',
      fontFamily: structuredContent.fontFamily,
      textColor: palette.accentColor,
      textAlign: 'center',
      direction: structuredContent.direction,
      zIndex,
      startTime,
      duration: MotionPresetEngine.remainingDuration(startTime, duration),
      animation: MotionPresetEngine.getBadgeChoreography(motionStyle),
    };
  }

  // ===========================================================================
  // STRATEGY 1: CINEMATIC HERO
  // ===========================================================================
  private static buildCinematicHero(elements: MotionElement[], params: BuildParams): void {
    const { width, height, duration, plan } = params;
    const { palette, structuredContent, motionStyle, variantName, mediaUrl } = plan;
    const { rx, ry, rs } = this.scaleHelpers(width, height);
    const safe = LayoutEngine.getSafeBounds(width, height, 0.055, 0.06);
    const alignRight = structuredContent.isArabic;

    this.addAmbientBackdrop(
      elements,
      width,
      height,
      duration,
      plan,
      variantName === 'centered_spotlight_reveal' ? 'centered' : 'diagonal'
    );

    if (variantName === 'centered_spotlight_reveal') {
      const mediaInset = LayoutEngine.insetRect(safe, rx(16), ry(16));
      elements.push({
        id: 'hero-spotlight-backdrop',
        name: 'خلفية المشهد السينمائية',
        groupId: 'media',
        type: 'image',
        src: mediaUrl,
        mediaFit: 'cover',
        coordinateSpace: 'px',
        x: mediaInset.x,
        y: mediaInset.y,
        width: mediaInset.width,
        height: mediaInset.height,
        borderRadius: rs(28),
        borderColor: hexToRgba(palette.primaryColor, 0.35),
        borderWidth: 1.5,
        opacity: 0.34,
        zIndex: 2,
        startTime: 0,
        duration,
        panZoom: { startScale: 1.0, endScale: 1.1 },
        animation: MotionPresetEngine.createEntranceExit('fade_in', 'fade_out', motionStyle),
      });

      const badgeW = Math.min(rx(440), Math.round(safe.width * 0.44));
      const badgeH = ry(44);
      const badgeY = Math.round(safe.y + safe.height * 0.14);
      elements.push(
        this.createBadge(
          'hero-badge',
          { x: Math.round((width - badgeW) / 2), y: badgeY, width: badgeW, height: badgeH },
          structuredContent.badge,
          MotionPresetEngine.scaleTime(0.3, duration),
          duration,
          plan,
          6
        )
      );

      const titleW = Math.round(safe.width * 0.86);
      const titleY = badgeY + badgeH + ry(28);
      const titleH = Math.round(safe.height * 0.30);
      const titleFontSize = LayoutEngine.computeAdaptiveFontSize(structuredContent.title, 70, 40, titleW, width);
      const titleStart = MotionPresetEngine.scaleTime(0.65, duration);
      elements.push({
        id: 'hero-headline',
        name: 'العنوان السينمائي المركزي',
        groupId: 'typography',
        type: 'text',
        coordinateSpace: 'px',
        x: Math.round((width - titleW) / 2),
        y: titleY,
        width: titleW,
        height: titleH,
        content: structuredContent.title,
        fontSize: titleFontSize,
        fontWeight: '900',
        fontFamily: structuredContent.fontFamily,
        textColor: palette.textColor,
        textAlign: 'center',
        direction: structuredContent.direction,
        lineHeight: 1.24,
        highlightWords: structuredContent.keywords,
        highlightColor: palette.highlightBg,
        textShadow: `0 12px 36px rgba(0,0,0,0.6)`,
        zIndex: 6,
        startTime: titleStart,
        duration: MotionPresetEngine.remainingDuration(titleStart, duration),
        animation: MotionPresetEngine.createEntranceExit('slide_in_up', 'fade_out', motionStyle),
      });

      const barW = Math.round(safe.width * 0.36);
      const barY = titleY + titleH + ry(22);
      const barStart = MotionPresetEngine.scaleTime(1.1, duration);
      elements.push({
        id: 'hero-glow-divider',
        name: 'شريط التوهج الفاصل',
        groupId: 'typography',
        type: 'divider',
        coordinateSpace: 'px',
        x: Math.round((width - barW) / 2),
        y: barY,
        width: barW,
        height: Math.max(3, ry(5)),
        borderRadius: 3,
        backgroundColor: palette.primaryColor,
        boxShadow: `0 0 22px ${palette.primaryColor}`,
        zIndex: 6,
        startTime: barStart,
        duration: MotionPresetEngine.remainingDuration(barStart, duration),
        animation: MotionPresetEngine.getDividerDraw(structuredContent.isArabic),
      });

      const subW = Math.round(safe.width * 0.72);
      const subY = barY + ry(26);
      const subStart = MotionPresetEngine.scaleTime(1.4, duration);
      elements.push({
        id: 'hero-subtitle',
        name: 'الوصف التقديمي',
        groupId: 'typography',
        type: 'text',
        coordinateSpace: 'px',
        x: Math.round((width - subW) / 2),
        y: subY,
        width: subW,
        height: Math.max(ry(70), safe.y + safe.height - subY - ry(20)),
        content: structuredContent.subtitle,
        fontSize: rs(28),
        fontWeight: '500',
        fontFamily: structuredContent.fontFamily,
        textColor: palette.mutedTextColor,
        textAlign: 'center',
        direction: structuredContent.direction,
        lineHeight: 1.4,
        zIndex: 6,
        startTime: subStart,
        duration: MotionPresetEngine.remainingDuration(subStart, duration),
        animation: MotionPresetEngine.createEntranceExit('fade_in', 'fade_out', motionStyle),
      });
    } else if (variantName === 'diagonal_editorial_hero') {
      const zones = LayoutEngine.splitAsymmetric(safe, 0.42, 'vertical', ry(24));
      const headerZone = zones.primary;
      const badgeW = Math.min(rx(380), safe.width);
      const badgeH = ry(42);
      const badgeX = alignRight ? safe.x + safe.width - badgeW : safe.x;
      elements.push(
        this.createBadge(
          'hero-diag-badge',
          { x: badgeX, y: headerZone.y, width: badgeW, height: badgeH },
          structuredContent.badge,
          MotionPresetEngine.scaleTime(0.2, duration),
          duration,
          plan
        )
      );

      const headlineW = Math.round(safe.width * 0.80);
      const titleFontSize = LayoutEngine.computeAdaptiveFontSize(structuredContent.title, 62, 34, headlineW, width);
      const titleY = headerZone.y + badgeH + ry(18);
      const titleH = Math.round((headerZone.height - badgeH - ry(34)) * 0.62);
      const tStart = MotionPresetEngine.scaleTime(0.55, duration);
      elements.push({
        id: 'hero-diag-headline',
        name: 'العنوان التحريري',
        groupId: 'typography',
        type: 'text',
        coordinateSpace: 'px',
        x: alignRight ? safe.x + safe.width - headlineW : safe.x,
        y: titleY,
        width: headlineW,
        height: titleH,
        content: structuredContent.title,
        fontSize: titleFontSize,
        fontWeight: '900',
        fontFamily: structuredContent.fontFamily,
        textColor: palette.textColor,
        textAlign: structuredContent.textAlign,
        direction: structuredContent.direction,
        lineHeight: 1.22,
        highlightWords: structuredContent.keywords,
        highlightColor: palette.highlightBg,
        zIndex: 5,
        startTime: tStart,
        duration: MotionPresetEngine.remainingDuration(tStart, duration),
        animation: MotionPresetEngine.getDirectionalSlide(structuredContent.isArabic, motionStyle),
      });

      const subY = titleY + titleH + ry(14);
      const subW = Math.round(safe.width * 0.68);
      const subStart = MotionPresetEngine.scaleTime(0.95, duration);
      elements.push({
        id: 'hero-diag-subtitle',
        name: 'النص الثانوي',
        groupId: 'typography',
        type: 'text',
        coordinateSpace: 'px',
        x: alignRight ? safe.x + safe.width - subW : safe.x,
        y: subY,
        width: subW,
        height: Math.max(ry(45), headerZone.y + headerZone.height - subY),
        content: structuredContent.subtitle,
        fontSize: rs(24),
        fontWeight: '500',
        fontFamily: structuredContent.fontFamily,
        textColor: palette.mutedTextColor,
        textAlign: structuredContent.textAlign,
        direction: structuredContent.direction,
        zIndex: 5,
        startTime: subStart,
        duration: MotionPresetEngine.remainingDuration(subStart, duration),
        animation: MotionPresetEngine.createEntranceExit('fade_in', 'fade_out', motionStyle),
      });

      const bottomSplit = LayoutEngine.splitAsymmetric(zones.secondary, 0.68, 'horizontal', rx(28), alignRight);
      const mediaStart = MotionPresetEngine.scaleTime(0.25, duration);
      elements.push({
        id: 'hero-diag-media',
        name: 'العرض البصري',
        groupId: 'media',
        type: 'image',
        src: mediaUrl,
        mediaFit: 'cover',
        coordinateSpace: 'px',
        x: bottomSplit.primary.x,
        y: bottomSplit.primary.y,
        width: bottomSplit.primary.width,
        height: bottomSplit.primary.height,
        borderRadius: rs(24),
        borderColor: palette.primaryColor,
        borderWidth: 2,
        boxShadow: `0 24px 60px ${palette.glowColor}`,
        zIndex: 3,
        startTime: mediaStart,
        duration: MotionPresetEngine.remainingDuration(mediaStart, duration),
        panZoom: { startScale: 1.0, endScale: 1.06 },
        animation: MotionPresetEngine.createEntranceExit('scale_up', 'fade_out', motionStyle),
      });

      const infoCardStart = MotionPresetEngine.scaleTime(1.25, duration);
      elements.push({
        id: 'hero-diag-info-card',
        name: 'بطاقة المحور الجانبي',
        groupId: 'diagram',
        type: 'card',
        coordinateSpace: 'px',
        x: bottomSplit.secondary.x,
        y: bottomSplit.secondary.y,
        width: bottomSplit.secondary.width,
        height: bottomSplit.secondary.height,
        borderRadius: rs(24),
        backgroundColor: palette.surfaceElevatedBg,
        borderColor: palette.surfaceBorder,
        borderWidth: 1.5,
        boxShadow: `0 16px 40px rgba(0,0,0,0.45)`,
        zIndex: 3,
        startTime: infoCardStart,
        duration: MotionPresetEngine.remainingDuration(infoCardStart, duration),
        animation: MotionPresetEngine.getCardChoreography(0, motionStyle, false),
      });

      const innerInfo = LayoutEngine.insetRect(bottomSplit.secondary, rx(28), ry(28));
      const point = structuredContent.bulletPoints[0];
      const cardLabelH = Math.round(innerInfo.height * 0.25);
      elements.push({
        id: 'hero-diag-info-label',
        name: 'عنوان البطاقة الجانبية',
        groupId: 'typography',
        type: 'text',
        coordinateSpace: 'px',
        x: innerInfo.x,
        y: innerInfo.y,
        width: innerInfo.width,
        height: cardLabelH,
        content: point.label,
        fontSize: rs(28),
        fontWeight: '800',
        fontFamily: structuredContent.fontFamily,
        textColor: palette.accentColor,
        textAlign: structuredContent.textAlign,
        direction: structuredContent.direction,
        zIndex: 5,
        startTime: infoCardStart + 0.15,
        duration: MotionPresetEngine.remainingDuration(infoCardStart + 0.15, duration),
        animation: MotionPresetEngine.createEntranceExit('fade_in', 'fade_out', motionStyle),
      });

      elements.push({
        id: 'hero-diag-info-detail',
        name: 'تفاصيل البطاقة',
        groupId: 'typography',
        type: 'text',
        coordinateSpace: 'px',
        x: innerInfo.x,
        y: innerInfo.y + cardLabelH + ry(12),
        width: innerInfo.width,
        height: Math.max(ry(60), innerInfo.height - cardLabelH - ry(16)),
        content: point.detail,
        fontSize: rs(22),
        fontWeight: '500',
        fontFamily: structuredContent.fontFamily,
        textColor: palette.textColor,
        textAlign: structuredContent.textAlign,
        direction: structuredContent.direction,
        lineHeight: 1.45,
        zIndex: 5,
        startTime: infoCardStart + 0.25,
        duration: MotionPresetEngine.remainingDuration(infoCardStart + 0.25, duration),
        animation: MotionPresetEngine.createEntranceExit('fade_in', 'fade_out', motionStyle),
      });
    } else {
      // Variant: top_hero_framed_media
      const splitVert = LayoutEngine.splitAsymmetric(safe, 0.34, 'vertical', ry(24));
      const headerBox = splitVert.primary;
      const mediaBox = splitVert.secondary;

      elements.push({
        id: 'hero-top-media-transform',
        name: 'الصورة السينمائية المتحركة',
        groupId: 'media',
        type: 'image',
        src: mediaUrl,
        mediaFit: 'cover',
        coordinateSpace: 'px',
        x: mediaBox.x,
        y: mediaBox.y,
        width: mediaBox.width,
        height: mediaBox.height,
        borderRadius: rs(24),
        borderColor: palette.surfaceBorder,
        borderWidth: 2,
        boxShadow: `0 25px 60px rgba(0,0,0,0.6)`,
        zIndex: 2,
        startTime: 0,
        duration,
        panZoom: { startScale: 1.04, endScale: 1.0 },
        transformAnimation: {
          startTime: MotionPresetEngine.scaleTime(0.6, duration),
          duration: 0.8,
          from: { x: 0, y: 0, width, height, borderRadius: 0 },
          to: { x: mediaBox.x, y: mediaBox.y, width: mediaBox.width, height: mediaBox.height, borderRadius: rs(24) },
        },
      });

      const headerStart = MotionPresetEngine.scaleTime(1.15, duration);
      const badgeW = Math.min(rx(360), headerBox.width);
      const badgeH = ry(40);
      elements.push(
        this.createBadge(
          'hero-top-badge',
          { x: alignRight ? headerBox.x + headerBox.width - badgeW : headerBox.x, y: headerBox.y, width: badgeW, height: badgeH },
          structuredContent.badge,
          headerStart,
          duration,
          plan
        )
      );

      const titleW = Math.round(headerBox.width * 0.88);
      const titleY = headerBox.y + badgeH + ry(16);
      const titleFontSize = LayoutEngine.computeAdaptiveFontSize(structuredContent.title, 54, 32, titleW, width);
      elements.push({
        id: 'hero-top-headline',
        name: 'العنوان الرئيسي العلوي',
        groupId: 'typography',
        type: 'text',
        coordinateSpace: 'px',
        x: alignRight ? headerBox.x + headerBox.width - titleW : headerBox.x,
        y: titleY,
        width: titleW,
        height: Math.max(ry(80), headerBox.height - badgeH - ry(20)),
        content: structuredContent.title,
        fontSize: titleFontSize,
        fontWeight: '900',
        fontFamily: structuredContent.fontFamily,
        textColor: palette.textColor,
        textAlign: structuredContent.textAlign,
        direction: structuredContent.direction,
        lineHeight: 1.24,
        highlightWords: structuredContent.keywords,
        highlightColor: palette.highlightBg,
        zIndex: 5,
        startTime: headerStart + 0.15,
        duration: MotionPresetEngine.remainingDuration(headerStart + 0.15, duration),
        animation: MotionPresetEngine.createEntranceExit('slide_in_up', 'fade_out', motionStyle),
      });

      elements.push({
        id: 'hero-top-divider',
        name: 'خط التمييز الحركي',
        groupId: 'transitions',
        type: 'divider',
        coordinateSpace: 'px',
        x: safe.x,
        y: mediaBox.y - Math.max(8, ry(14)),
        width: safe.width,
        height: Math.max(3, ry(4)),
        borderRadius: 2,
        backgroundColor: palette.primaryColor,
        boxShadow: `0 0 16px ${palette.primaryColor}`,
        zIndex: 6,
        startTime: headerStart + 0.25,
        duration: MotionPresetEngine.remainingDuration(headerStart + 0.25, duration),
        animation: MotionPresetEngine.getDividerDraw(structuredContent.isArabic),
      });
    }
  }

  // ===========================================================================
  // STRATEGY 2: ANIMATED TYPOGRAPHY
  // ===========================================================================
  private static buildAnimatedTypography(elements: MotionElement[], params: BuildParams): void {
    const { width, height, duration, plan } = params;
    const { palette, structuredContent, motionStyle, variantName, flippedPolarity } = plan;
    const { rx, ry, rs } = this.scaleHelpers(width, height);
    const safe = LayoutEngine.getSafeBounds(width, height, 0.065, 0.08);

    this.addAmbientBackdrop(elements, width, height, duration, plan, 'centered');

    if (variantName === 'asymmetric_kinetic_split') {
      const barWidth = Math.max(8, rx(14));
      const spineGap = rx(42);
      const barX = structuredContent.isArabic ? safe.x + safe.width - barWidth : safe.x;
      elements.push({
        id: 'typo-edge-spine',
        name: 'عمود التركيز اللوني',
        groupId: 'background',
        type: 'shape',
        shapeKind: 'rectangle',
        coordinateSpace: 'px',
        x: barX,
        y: safe.y,
        width: barWidth,
        height: safe.height,
        borderRadius: Math.round(barWidth / 2),
        backgroundColor: palette.primaryColor,
        boxShadow: `0 0 28px ${palette.glowColor}`,
        zIndex: 3,
        startTime: MotionPresetEngine.scaleTime(0.15, duration),
        duration: MotionPresetEngine.remainingDuration(MotionPresetEngine.scaleTime(0.15, duration), duration),
        animation: MotionPresetEngine.createEntranceExit('wipe_reveal_down', 'fade_out', motionStyle),
      });

      const contentRect: LayoutRect = {
        x: structuredContent.isArabic ? safe.x : safe.x + barWidth + spineGap,
        y: safe.y,
        width: safe.width - barWidth - spineGap,
        height: safe.height,
      };

      const badgeW = Math.min(rx(390), contentRect.width);
      const badgeH = ry(46);
      const badgeX = structuredContent.isArabic ? contentRect.x + contentRect.width - badgeW : contentRect.x;
      elements.push(
        this.createBadge(
          'typo-asym-badge',
          { x: badgeX, y: contentRect.y + ry(14), width: badgeW, height: badgeH },
          structuredContent.badge,
          MotionPresetEngine.scaleTime(0.35, duration),
          duration,
          plan
        )
      );

      const titleY = contentRect.y + ry(14) + badgeH + ry(34);
      const titleH = Math.round(contentRect.height * 0.42);
      const titleW = Math.round(contentRect.width * 0.94);
      const fontSize = LayoutEngine.computeAdaptiveFontSize(structuredContent.title, 82, 42, titleW, width);
      const tStart = MotionPresetEngine.scaleTime(0.6, duration);
      elements.push({
        id: 'typo-asym-headline',
        name: 'العنوان الحركي الكبير',
        groupId: 'typography',
        type: 'text',
        coordinateSpace: 'px',
        x: structuredContent.isArabic ? contentRect.x + contentRect.width - titleW : contentRect.x,
        y: titleY,
        width: titleW,
        height: titleH,
        content: structuredContent.title,
        fontSize,
        fontWeight: '900',
        fontFamily: structuredContent.fontFamily,
        textColor: palette.textColor,
        textAlign: structuredContent.textAlign,
        direction: structuredContent.direction,
        lineHeight: 1.22,
        highlightWords: structuredContent.keywords,
        highlightColor: palette.highlightBg,
        zIndex: 5,
        startTime: tStart,
        duration: MotionPresetEngine.remainingDuration(tStart, duration),
        animation: MotionPresetEngine.getDirectionalSlide(structuredContent.isArabic, motionStyle),
      });

      const pillH = ry(62);
      const pillZone: LayoutRect = {
        x: contentRect.x,
        y: contentRect.y + contentRect.height - pillH,
        width: contentRect.width,
        height: pillH,
      };

      const subY = titleY + titleH + ry(22);
      const subH = Math.max(ry(60), pillZone.y - subY - ry(24));
      const subStart = MotionPresetEngine.scaleTime(1.15, duration);
      const subW = Math.round(contentRect.width * 0.82);
      elements.push({
        id: 'typo-asym-subtitle',
        name: 'السطر التفصيلي',
        groupId: 'typography',
        type: 'text',
        coordinateSpace: 'px',
        x: structuredContent.isArabic ? contentRect.x + contentRect.width - subW : contentRect.x,
        y: subY,
        width: subW,
        height: subH,
        content: structuredContent.subtitle,
        fontSize: rs(28),
        fontWeight: '500',
        fontFamily: structuredContent.fontFamily,
        textColor: palette.mutedTextColor,
        textAlign: structuredContent.textAlign,
        direction: structuredContent.direction,
        lineHeight: 1.38,
        zIndex: 5,
        startTime: subStart,
        duration: MotionPresetEngine.remainingDuration(subStart, duration),
        animation: MotionPresetEngine.createEntranceExit('slide_in_up', 'fade_out', motionStyle),
      });

      const pillCols = LayoutEngine.splitColumns(pillZone, 3, rx(24), structuredContent.isArabic);
      structuredContent.bulletPoints.slice(0, 3).forEach((pt, idx) => {
        const pStart = MotionPresetEngine.scaleTime(1.5 + idx * 0.25, duration);
        elements.push({
          id: `typo-chip-${idx}`,
          name: `وسم حركي ${idx + 1}`,
          groupId: 'typography',
          type: 'badge',
          coordinateSpace: 'px',
          x: pillCols[idx].x,
          y: pillCols[idx].y,
          width: pillCols[idx].width,
          height: pillCols[idx].height,
          borderRadius: rs(14),
          backgroundColor: idx === 0 ? palette.primaryColor : palette.surfaceElevatedBg,
          borderColor: palette.surfaceBorder,
          borderWidth: 1.5,
          content: pt.label,
          fontSize: rs(22),
          fontWeight: '700',
          fontFamily: structuredContent.fontFamily,
          textColor: '#FFFFFF',
          textAlign: 'center',
          direction: structuredContent.direction,
          zIndex: 5,
          startTime: pStart,
          duration: MotionPresetEngine.remainingDuration(pStart, duration),
          animation: MotionPresetEngine.createEntranceExit('pop_in', 'fade_out', motionStyle),
        });
      });
    } else if (variantName === 'geometric_poster_grid') {
      const gridSplit = LayoutEngine.splitAsymmetric(safe, 0.64, 'vertical', ry(28), flippedPolarity);
      const topBox = gridSplit.primary;
      const bottomCols = LayoutEngine.splitColumns(gridSplit.secondary, 2, rx(24), structuredContent.isArabic);

      elements.push({
        id: 'typo-grid-frame',
        name: 'خلفية الشبكة الرئيسية',
        groupId: 'diagram',
        type: 'card',
        coordinateSpace: 'px',
        x: topBox.x,
        y: topBox.y,
        width: topBox.width,
        height: topBox.height,
        borderRadius: rs(28),
        backgroundColor: palette.surfaceBg,
        borderColor: palette.primaryColor,
        borderWidth: 2,
        zIndex: 2,
        startTime: MotionPresetEngine.scaleTime(0.15, duration),
        duration: MotionPresetEngine.remainingDuration(MotionPresetEngine.scaleTime(0.15, duration), duration),
        animation: MotionPresetEngine.createEntranceExit('fade_in', 'fade_out', motionStyle),
      });

      const innerTop = LayoutEngine.insetRect(topBox, rx(56), ry(42));
      const fontSize = LayoutEngine.computeAdaptiveFontSize(structuredContent.title, 74, 40, innerTop.width, width);
      const tStart = MotionPresetEngine.scaleTime(0.45, duration);
      elements.push({
        id: 'typo-grid-headline',
        name: 'عنوان الشبكة الرئيسية',
        groupId: 'typography',
        type: 'text',
        coordinateSpace: 'px',
        x: innerTop.x,
        y: innerTop.y,
        width: innerTop.width,
        height: innerTop.height,
        content: structuredContent.title,
        fontSize,
        fontWeight: '900',
        fontFamily: structuredContent.fontFamily,
        textColor: palette.textColor,
        textAlign: 'center',
        direction: structuredContent.direction,
        lineHeight: 1.25,
        highlightWords: structuredContent.keywords,
        highlightColor: hexToRgba(palette.primaryColor, 0.5),
        zIndex: 5,
        startTime: tStart,
        duration: MotionPresetEngine.remainingDuration(tStart, duration),
        animation: MotionPresetEngine.createEntranceExit('pop_in', 'fade_out', motionStyle),
      });

      const c1Start = MotionPresetEngine.scaleTime(0.95, duration);
      elements.push({
        id: 'typo-grid-cell-sub',
        name: 'مربع الوصف التحريري',
        groupId: 'diagram',
        type: 'card',
        coordinateSpace: 'px',
        x: bottomCols[0].x,
        y: bottomCols[0].y,
        width: bottomCols[0].width,
        height: bottomCols[0].height,
        borderRadius: rs(22),
        backgroundColor: palette.surfaceElevatedBg,
        borderColor: palette.surfaceBorder,
        borderWidth: 1.5,
        zIndex: 2,
        startTime: c1Start,
        duration: MotionPresetEngine.remainingDuration(c1Start, duration),
        animation: MotionPresetEngine.createEntranceExit('slide_in_up', 'fade_out', motionStyle),
      });

      const subInner = LayoutEngine.insetRect(bottomCols[0], rx(32), ry(24));
      elements.push({
        id: 'typo-grid-sub-text',
        name: 'نص المربع الفرعي',
        groupId: 'typography',
        type: 'text',
        coordinateSpace: 'px',
        x: subInner.x,
        y: subInner.y,
        width: subInner.width,
        height: subInner.height,
        content: structuredContent.subtitle,
        fontSize: rs(24),
        fontWeight: '600',
        fontFamily: structuredContent.fontFamily,
        textColor: palette.mutedTextColor,
        textAlign: structuredContent.textAlign,
        direction: structuredContent.direction,
        lineHeight: 1.4,
        zIndex: 5,
        startTime: c1Start + 0.15,
        duration: MotionPresetEngine.remainingDuration(c1Start + 0.15, duration),
        animation: MotionPresetEngine.createEntranceExit('fade_in', 'fade_out', motionStyle),
      });

      const c2Start = MotionPresetEngine.scaleTime(1.2, duration);
      elements.push({
        id: 'typo-grid-cell-badge',
        name: 'بطاقة العلامة المميزة',
        groupId: 'diagram',
        type: 'card',
        coordinateSpace: 'px',
        x: bottomCols[1].x,
        y: bottomCols[1].y,
        width: bottomCols[1].width,
        height: bottomCols[1].height,
        borderRadius: rs(22),
        backgroundColor: palette.primaryColor,
        boxShadow: `0 18px 40px ${palette.glowColor}`,
        zIndex: 2,
        startTime: c2Start,
        duration: MotionPresetEngine.remainingDuration(c2Start, duration),
        animation: MotionPresetEngine.createEntranceExit('slide_in_up', 'fade_out', motionStyle),
      });

      const badgeInner = LayoutEngine.insetRect(bottomCols[1], rx(32), ry(24));
      elements.push({
        id: 'typo-grid-tag-text',
        name: 'النص المميز',
        groupId: 'typography',
        type: 'text',
        coordinateSpace: 'px',
        x: badgeInner.x,
        y: badgeInner.y,
        width: badgeInner.width,
        height: badgeInner.height,
        content: structuredContent.badge,
        fontSize: rs(28),
        fontWeight: '800',
        fontFamily: structuredContent.fontFamily,
        textColor: '#FFFFFF',
        textAlign: 'center',
        direction: structuredContent.direction,
        zIndex: 5,
        startTime: c2Start + 0.15,
        duration: MotionPresetEngine.remainingDuration(c2Start + 0.15, duration),
        animation: MotionPresetEngine.createEntranceExit('pop_in', 'fade_out', motionStyle),
      });
    } else {
      // kinetic_centered_stack
      const badgeW = Math.min(rx(460), Math.round(safe.width * 0.48));
      const badgeH = ry(48);
      const badgeY = safe.y + ry(36);
      elements.push(
        this.createBadge(
          'typo-center-badge',
          { x: Math.round((width - badgeW) / 2), y: badgeY, width: badgeW, height: badgeH },
          structuredContent.badge,
          MotionPresetEngine.scaleTime(0.25, duration),
          duration,
          plan
        )
      );

      const titleY = badgeY + badgeH + ry(52);
      const titleH = Math.round(safe.height * 0.36);
      const titleW = Math.round(safe.width * 0.88);
      const fontSize = LayoutEngine.computeAdaptiveFontSize(structuredContent.title, 84, 42, titleW, width);
      const tStart = MotionPresetEngine.scaleTime(0.55, duration);
      elements.push({
        id: 'typo-center-headline',
        name: 'العنوان الحركي العملاق',
        groupId: 'typography',
        type: 'text',
        coordinateSpace: 'px',
        x: Math.round((width - titleW) / 2),
        y: titleY,
        width: titleW,
        height: titleH,
        content: structuredContent.title,
        fontSize,
        fontWeight: '900',
        fontFamily: structuredContent.fontFamily,
        textColor: palette.textColor,
        textAlign: 'center',
        direction: structuredContent.direction,
        lineHeight: 1.24,
        highlightWords: structuredContent.keywords,
        highlightColor: palette.highlightBg,
        textShadow: `0 14px 40px ${palette.glowColor}`,
        zIndex: 5,
        startTime: tStart,
        duration: MotionPresetEngine.remainingDuration(tStart, duration),
        animation: MotionPresetEngine.createEntranceExit('pop_in', 'scale_down', motionStyle),
      });

      const barW = Math.round(safe.width * 0.48);
      const barY = titleY + titleH + ry(28);
      const bStart = MotionPresetEngine.scaleTime(1.05, duration);
      elements.push({
        id: 'typo-center-divider',
        name: 'الفاصل المركزي المضيء',
        groupId: 'transitions',
        type: 'divider',
        coordinateSpace: 'px',
        x: Math.round((width - barW) / 2),
        y: barY,
        width: barW,
        height: Math.max(4, ry(6)),
        borderRadius: 3,
        backgroundColor: palette.primaryColor,
        boxShadow: `0 0 24px ${palette.primaryColor}`,
        zIndex: 6,
        startTime: bStart,
        duration: MotionPresetEngine.remainingDuration(bStart, duration),
        animation: MotionPresetEngine.getDividerDraw(structuredContent.isArabic),
      });

      const subW = Math.round(safe.width * 0.74);
      const subY = barY + ry(34);
      const sStart = MotionPresetEngine.scaleTime(1.3, duration);
      elements.push({
        id: 'typo-center-subtitle',
        name: 'البيان التوضيحي',
        groupId: 'typography',
        type: 'text',
        coordinateSpace: 'px',
        x: Math.round((width - subW) / 2),
        y: subY,
        width: subW,
        height: Math.max(ry(60), safe.y + safe.height - subY - ry(20)),
        content: structuredContent.subtitle,
        fontSize: rs(30),
        fontWeight: '500',
        fontFamily: structuredContent.fontFamily,
        textColor: palette.mutedTextColor,
        textAlign: 'center',
        direction: structuredContent.direction,
        lineHeight: 1.45,
        zIndex: 5,
        startTime: sStart,
        duration: MotionPresetEngine.remainingDuration(sStart, duration),
        animation: MotionPresetEngine.createEntranceExit('slide_in_up', 'fade_out', motionStyle),
      });
    }
  }

  // ===========================================================================
  // STRATEGY 3: SPLIT SCREEN
  // ===========================================================================
  private static buildSplitScreen(elements: MotionElement[], params: BuildParams): void {
    const { width, height, duration, plan } = params;
    const { palette, structuredContent, motionStyle, variantName, flippedPolarity, mediaUrl } = plan;
    const { rx, ry, rs } = this.scaleHelpers(width, height);
    const safe = LayoutEngine.getSafeBounds(width, height, 0.045, 0.055);
    const isHorizontal = variantName === 'horizontal_top_bottom_split';
    const ratio = variantName === 'vertical_asymmetric_media_focus' ? 0.38 : 0.49;

    this.addAmbientBackdrop(elements, width, height, duration, plan, 'subtle');

    if (isHorizontal) {
      const split = LayoutEngine.splitAsymmetric(safe, 0.46, 'vertical', ry(26), flippedPolarity);
      const textPanel = split.primary;
      const mediaPanel = split.secondary;

      elements.push({
        id: 'split-horiz-text-bg',
        name: 'لوحة النصوص',
        groupId: 'background',
        type: 'card',
        coordinateSpace: 'px',
        x: textPanel.x,
        y: textPanel.y,
        width: textPanel.width,
        height: textPanel.height,
        borderRadius: rs(24),
        backgroundColor: palette.surfaceBg,
        borderColor: palette.surfaceBorder,
        borderWidth: 1.5,
        zIndex: 2,
        startTime: 0,
        duration,
        animation: MotionPresetEngine.createEntranceExit('fade_in', 'fade_out', motionStyle),
      });

      const innerText = LayoutEngine.insetRect(textPanel, rx(44), ry(28));
      const badgeW = Math.min(rx(360), innerText.width);
      const badgeH = ry(38);
      elements.push(
        this.createBadge(
          'split-horiz-badge',
          { x: structuredContent.isArabic ? innerText.x + innerText.width - badgeW : innerText.x, y: innerText.y, width: badgeW, height: badgeH },
          structuredContent.badge,
          MotionPresetEngine.scaleTime(0.25, duration),
          duration,
          plan
        )
      );

      const titleY = innerText.y + badgeH + ry(14);
      const titleH = Math.round((innerText.height - badgeH - ry(28)) * 0.56);
      const fontSize = LayoutEngine.computeAdaptiveFontSize(structuredContent.title, 54, 32, innerText.width, width);
      const tStart = MotionPresetEngine.scaleTime(0.55, duration);
      elements.push({
        id: 'split-horiz-title',
        name: 'العنوان المقسّم',
        groupId: 'typography',
        type: 'text',
        coordinateSpace: 'px',
        x: innerText.x,
        y: titleY,
        width: innerText.width,
        height: titleH,
        content: structuredContent.title,
        fontSize,
        fontWeight: '900',
        fontFamily: structuredContent.fontFamily,
        textColor: palette.textColor,
        textAlign: structuredContent.textAlign,
        direction: structuredContent.direction,
        lineHeight: 1.24,
        highlightWords: structuredContent.keywords,
        highlightColor: palette.highlightBg,
        zIndex: 5,
        startTime: tStart,
        duration: MotionPresetEngine.remainingDuration(tStart, duration),
        animation: MotionPresetEngine.getDirectionalSlide(structuredContent.isArabic, motionStyle),
      });

      const subY = titleY + titleH + ry(12);
      elements.push({
        id: 'split-horiz-sub',
        name: 'الوصف التفصيلي',
        groupId: 'typography',
        type: 'text',
        coordinateSpace: 'px',
        x: innerText.x,
        y: subY,
        width: innerText.width,
        height: Math.max(ry(44), innerText.y + innerText.height - subY),
        content: structuredContent.subtitle,
        fontSize: rs(22),
        fontWeight: '500',
        fontFamily: structuredContent.fontFamily,
        textColor: palette.mutedTextColor,
        textAlign: structuredContent.textAlign,
        direction: structuredContent.direction,
        zIndex: 5,
        startTime: tStart + 0.25,
        duration: MotionPresetEngine.remainingDuration(tStart + 0.25, duration),
        animation: MotionPresetEngine.createEntranceExit('fade_in', 'fade_out', motionStyle),
      });

      const divY = Math.min(textPanel.y + textPanel.height, mediaPanel.y + mediaPanel.height) + Math.round(ry(11));
      elements.push({
        id: 'split-horiz-divider',
        name: 'خط التقسيم الأفقي',
        groupId: 'transitions',
        type: 'divider',
        coordinateSpace: 'px',
        x: safe.x,
        y: divY,
        width: safe.width,
        height: Math.max(3, ry(4)),
        borderRadius: 2,
        backgroundColor: palette.primaryColor,
        boxShadow: `0 0 18px ${palette.primaryColor}`,
        zIndex: 6,
        startTime: MotionPresetEngine.scaleTime(0.35, duration),
        duration: MotionPresetEngine.remainingDuration(MotionPresetEngine.scaleTime(0.35, duration), duration),
        animation: MotionPresetEngine.getDividerDraw(structuredContent.isArabic),
      });

      elements.push({
        id: 'split-horiz-media',
        name: 'لوحة العرض البصري',
        groupId: 'media',
        type: 'image',
        src: mediaUrl,
        mediaFit: 'cover',
        coordinateSpace: 'px',
        x: mediaPanel.x,
        y: mediaPanel.y,
        width: mediaPanel.width,
        height: mediaPanel.height,
        borderRadius: rs(24),
        borderColor: palette.primaryColor,
        borderWidth: 2,
        zIndex: 3,
        startTime: MotionPresetEngine.scaleTime(0.4, duration),
        duration: MotionPresetEngine.remainingDuration(MotionPresetEngine.scaleTime(0.4, duration), duration),
        panZoom: { startScale: 1.0, endScale: 1.07 },
        animation: MotionPresetEngine.createEntranceExit('scale_up', 'fade_out', motionStyle),
      });
    } else {
      const reverseSide = structuredContent.isArabic ? !flippedPolarity : flippedPolarity;
      const split = LayoutEngine.splitAsymmetric(safe, ratio, 'horizontal', rx(36), reverseSide);
      const copyZone = split.primary;
      const mediaZone = split.secondary;

      const beamX = copyZone.x < mediaZone.x ? copyZone.x + copyZone.width + rx(15) : mediaZone.x + mediaZone.width + rx(15);
      elements.push({
        id: 'split-vert-beam',
        name: 'الفاصل العمودي المضيء',
        groupId: 'transitions',
        type: 'divider',
        coordinateSpace: 'px',
        x: beamX,
        y: safe.y,
        width: Math.max(3, rx(5)),
        height: safe.height,
        borderRadius: 3,
        backgroundColor: palette.primaryColor,
        boxShadow: `0 0 22px ${palette.primaryColor}`,
        zIndex: 6,
        startTime: MotionPresetEngine.scaleTime(0.25, duration),
        duration: MotionPresetEngine.remainingDuration(MotionPresetEngine.scaleTime(0.25, duration), duration),
        animation: MotionPresetEngine.createEntranceExit('wipe_reveal_down', 'fade_out', motionStyle),
      });

      elements.push({
        id: 'split-copy-surface',
        name: 'خلفية لوحة المحتوى',
        groupId: 'background',
        type: 'card',
        coordinateSpace: 'px',
        x: copyZone.x,
        y: copyZone.y,
        width: copyZone.width,
        height: copyZone.height,
        borderRadius: rs(26),
        backgroundColor: palette.surfaceElevatedBg,
        borderColor: palette.surfaceBorder,
        borderWidth: 1.5,
        zIndex: 2,
        startTime: 0,
        duration,
        animation: MotionPresetEngine.createEntranceExit('fade_in', 'fade_out', motionStyle),
      });

      const innerCopy = LayoutEngine.insetRect(copyZone, rx(40), ry(38));
      const badgeW = Math.min(rx(340), innerCopy.width);
      const badgeH = ry(42);
      elements.push(
        this.createBadge(
          'split-vert-badge',
          { x: structuredContent.isArabic ? innerCopy.x + innerCopy.width - badgeW : innerCopy.x, y: innerCopy.y, width: badgeW, height: badgeH },
          structuredContent.badge,
          MotionPresetEngine.scaleTime(0.3, duration),
          duration,
          plan
        )
      );

      const titleY = innerCopy.y + badgeH + ry(20);
      const titleH = Math.round(innerCopy.height * 0.25);
      const fontSize = LayoutEngine.computeAdaptiveFontSize(structuredContent.title, 52, 30, innerCopy.width, width);
      const tStart = MotionPresetEngine.scaleTime(0.6, duration);
      elements.push({
        id: 'split-vert-headline',
        name: 'عنوان التقسيم الرئيسي',
        groupId: 'typography',
        type: 'text',
        coordinateSpace: 'px',
        x: innerCopy.x,
        y: titleY,
        width: innerCopy.width,
        height: titleH,
        content: structuredContent.title,
        fontSize,
        fontWeight: '900',
        fontFamily: structuredContent.fontFamily,
        textColor: palette.textColor,
        textAlign: structuredContent.textAlign,
        direction: structuredContent.direction,
        lineHeight: 1.24,
        highlightWords: structuredContent.keywords,
        highlightColor: palette.highlightBg,
        zIndex: 5,
        startTime: tStart,
        duration: MotionPresetEngine.remainingDuration(tStart, duration),
        animation: MotionPresetEngine.getDirectionalSlide(structuredContent.isArabic, motionStyle),
      });

      const subY = titleY + titleH + ry(14);
      const subH = Math.round(innerCopy.height * 0.14);
      elements.push({
        id: 'split-vert-subtitle',
        name: 'النص الوصفي',
        groupId: 'typography',
        type: 'text',
        coordinateSpace: 'px',
        x: innerCopy.x,
        y: subY,
        width: innerCopy.width,
        height: subH,
        content: structuredContent.subtitle,
        fontSize: rs(22),
        fontWeight: '500',
        fontFamily: structuredContent.fontFamily,
        textColor: palette.mutedTextColor,
        textAlign: structuredContent.textAlign,
        direction: structuredContent.direction,
        lineHeight: 1.38,
        zIndex: 5,
        startTime: tStart + 0.25,
        duration: MotionPresetEngine.remainingDuration(tStart + 0.25, duration),
        animation: MotionPresetEngine.createEntranceExit('fade_in', 'fade_out', motionStyle),
      });

      const listY = subY + subH + ry(20);
      const listRect: LayoutRect = {
        x: innerCopy.x,
        y: listY,
        width: innerCopy.width,
        height: Math.max(ry(140), innerCopy.y + innerCopy.height - listY),
      };
      const rows = LayoutEngine.splitRows(listRect, 3, ry(14));
      structuredContent.bulletPoints.slice(0, 3).forEach((bp, idx) => {
        const rStart = MotionPresetEngine.scaleTime(1.1 + idx * 0.25, duration);
        elements.push({
          id: `split-bullet-bg-${idx}`,
          name: `شريط نقطة ${idx + 1}`,
          groupId: 'diagram',
          type: 'card',
          coordinateSpace: 'px',
          x: rows[idx].x,
          y: rows[idx].y,
          width: rows[idx].width,
          height: rows[idx].height,
          borderRadius: rs(14),
          backgroundColor: palette.surfaceBg,
          borderColor: hexToRgba(palette.primaryColor, 0.35),
          borderWidth: 1,
          zIndex: 4,
          startTime: rStart,
          duration: MotionPresetEngine.remainingDuration(rStart, duration),
          animation: MotionPresetEngine.createEntranceExit('slide_in_up', 'fade_out', motionStyle),
        });

        const innerRow = LayoutEngine.insetRect(rows[idx], rx(18), ry(8));
        elements.push({
          id: `split-bullet-text-${idx}`,
          name: `نص نقطة ${idx + 1}`,
          groupId: 'typography',
          type: 'text',
          coordinateSpace: 'px',
          x: innerRow.x,
          y: innerRow.y,
          width: innerRow.width,
          height: innerRow.height,
          content: `${bp.label} — ${bp.detail}`,
          fontSize: rs(19),
          fontWeight: '600',
          fontFamily: structuredContent.fontFamily,
          textColor: palette.textColor,
          textAlign: structuredContent.textAlign,
          direction: structuredContent.direction,
          verticalAlign: 'center',
          zIndex: 5,
          startTime: rStart + 0.08,
          duration: MotionPresetEngine.remainingDuration(rStart + 0.08, duration),
          animation: MotionPresetEngine.createEntranceExit('fade_in', 'fade_out', motionStyle),
        } as any);
      });

      const mediaStart = MotionPresetEngine.scaleTime(0.35, duration);
      elements.push({
        id: 'split-vert-media',
        name: 'العرض المرئي المقابل',
        groupId: 'media',
        type: 'image',
        src: mediaUrl,
        mediaFit: 'cover',
        coordinateSpace: 'px',
        x: mediaZone.x,
        y: mediaZone.y,
        width: mediaZone.width,
        height: mediaZone.height,
        borderRadius: rs(26),
        borderColor: palette.primaryColor,
        borderWidth: 2,
        boxShadow: `0 24px 64px rgba(0,0,0,0.55)`,
        zIndex: 3,
        startTime: mediaStart,
        duration: MotionPresetEngine.remainingDuration(mediaStart, duration),
        panZoom: { startScale: 1.0, endScale: 1.07 },
        animation: MotionPresetEngine.createEntranceExit('scale_up', 'fade_out', motionStyle),
      });
    }
  }

  // ===========================================================================
  // STRATEGY 4: FLOATING INFORMATION CARDS
  // ===========================================================================
  private static buildFloatingCards(elements: MotionElement[], params: BuildParams): void {
    const { width, height, duration, plan } = params;
    const { palette, structuredContent, motionStyle, variantName } = plan;
    const { rx, ry, rs } = this.scaleHelpers(width, height);
    const safe = LayoutEngine.getSafeBounds(width, height, 0.055, 0.06);

    this.addAmbientBackdrop(elements, width, height, duration, plan, 'diagonal');

    const headerZones = LayoutEngine.splitAsymmetric(safe, 0.28, 'vertical', ry(22));
    const headerBox = headerZones.primary;
    const gridBounds = headerZones.secondary;

    const badgeW = Math.min(rx(360), headerBox.width);
    const badgeH = ry(40);
    elements.push(
      this.createBadge(
        'cards-header-badge',
        { x: structuredContent.isArabic ? headerBox.x + headerBox.width - badgeW : headerBox.x, y: headerBox.y, width: badgeW, height: badgeH },
        structuredContent.badge,
        MotionPresetEngine.scaleTime(0.2, duration),
        duration,
        plan
      )
    );

    const titleY = headerBox.y + badgeH + ry(12);
    const titleH = Math.round((headerBox.height - badgeH - ry(24)) * 0.65);
    const fontSize = LayoutEngine.computeAdaptiveFontSize(structuredContent.title, 54, 32, headerBox.width, width);
    const tStart = MotionPresetEngine.scaleTime(0.45, duration);
    elements.push({
      id: 'cards-header-title',
      name: 'عنوان شبكة البطاقات',
      groupId: 'typography',
      type: 'text',
      coordinateSpace: 'px',
      x: headerBox.x,
      y: titleY,
      width: headerBox.width,
      height: titleH,
      content: structuredContent.title,
      fontSize,
      fontWeight: '900',
      fontFamily: structuredContent.fontFamily,
      textColor: palette.textColor,
      textAlign: structuredContent.textAlign,
      direction: structuredContent.direction,
      lineHeight: 1.24,
      highlightWords: structuredContent.keywords,
      highlightColor: palette.highlightBg,
      zIndex: 5,
      startTime: tStart,
      duration: MotionPresetEngine.remainingDuration(tStart, duration),
      animation: MotionPresetEngine.getDirectionalSlide(structuredContent.isArabic, motionStyle),
    });

    const subY = titleY + titleH + ry(8);
    elements.push({
      id: 'cards-header-sub',
      name: 'الوصف العام للبطاقات',
      groupId: 'typography',
      type: 'text',
      coordinateSpace: 'px',
      x: headerBox.x,
      y: subY,
      width: headerBox.width,
      height: Math.max(ry(36), headerBox.y + headerBox.height - subY),
      content: structuredContent.subtitle,
      fontSize: rs(22),
      fontWeight: '500',
      fontFamily: structuredContent.fontFamily,
      textColor: palette.mutedTextColor,
      textAlign: structuredContent.textAlign,
      direction: structuredContent.direction,
      zIndex: 5,
      startTime: tStart + 0.15,
      duration: MotionPresetEngine.remainingDuration(tStart + 0.15, duration),
      animation: MotionPresetEngine.createEntranceExit('fade_in', 'fade_out', motionStyle),
    });

    const isBento2x2 = variantName === 'two_by_two_bento_grid';
    const isStaggeredDiagonal = variantName === 'staggered_diagonal_deck';

    const cardRects = isBento2x2
      ? LayoutEngine.splitGrid(gridBounds, 2, 2, rx(28), ry(24), structuredContent.isArabic)
      : LayoutEngine.splitColumns(gridBounds, 3, rx(28), structuredContent.isArabic);

    const cardItems = structuredContent.bulletPoints.slice(0, cardRects.length);

    cardItems.forEach((item, idx) => {
      const baseRect = cardRects[idx];
      const verticalOffset = isStaggeredDiagonal ? idx * ry(34) : 0;
      const cardRect: LayoutRect = {
        x: baseRect.x,
        y: baseRect.y + verticalOffset,
        width: baseRect.width,
        height: isStaggeredDiagonal ? Math.max(ry(220), baseRect.height - ry(84)) : baseRect.height,
      };

      const cStart = MotionPresetEngine.scaleTime(0.85 + idx * 0.25, duration);
      const isHighlightedCard = idx === 0 && !isBento2x2;

      elements.push({
        id: `floating-card-bg-${idx}`,
        name: `بطاقة عائمة ${idx + 1}`,
        groupId: 'diagram',
        type: 'card',
        coordinateSpace: 'px',
        x: cardRect.x,
        y: cardRect.y,
        width: cardRect.width,
        height: cardRect.height,
        borderRadius: rs(24),
        backgroundColor: isHighlightedCard ? hexToRgba(palette.primaryColor, 0.20) : palette.surfaceElevatedBg,
        borderColor: isHighlightedCard ? palette.primaryColor : palette.surfaceBorder,
        borderWidth: isHighlightedCard ? 2 : 1.5,
        boxShadow: `0 22px 48px rgba(0,0,0,0.45)`,
        zIndex: 2,
        startTime: cStart,
        duration: MotionPresetEngine.remainingDuration(cStart, duration),
        animation: MotionPresetEngine.getCardChoreography(idx, motionStyle, true),
      });

      const innerCard = LayoutEngine.insetRect(cardRect, rx(28), ry(22));
      elements.push({
        id: `floating-card-stripe-${idx}`,
        name: `شريط البطاقة ${idx + 1}`,
        groupId: 'diagram',
        type: 'shape',
        coordinateSpace: 'px',
        x: innerCard.x,
        y: innerCard.y + ry(4),
        width: Math.min(rx(120), innerCard.width),
        height: Math.max(4, ry(6)),
        borderRadius: 3,
        backgroundColor: idx % 2 === 0 ? palette.primaryColor : palette.accentColor,
        zIndex: 4,
        startTime: cStart + 0.1,
        duration: MotionPresetEngine.remainingDuration(cStart + 0.1, duration),
        animation: MotionPresetEngine.getDividerDraw(structuredContent.isArabic),
      });

      const numW = rx(54);
      const numH = ry(36);
      elements.push({
        id: `floating-card-num-${idx}`,
        name: `رقم البطاقة ${idx + 1}`,
        groupId: 'typography',
        type: 'badge',
        coordinateSpace: 'px',
        x: structuredContent.isArabic ? innerCard.x : innerCard.x + innerCard.width - numW,
        y: innerCard.y,
        width: numW,
        height: numH,
        borderRadius: rs(10),
        backgroundColor: palette.surfaceBg,
        borderColor: palette.surfaceBorder,
        borderWidth: 1,
        content: `0${idx + 1}`,
        fontSize: rs(18),
        fontWeight: '800',
        fontFamily: 'monospace',
        textColor: palette.accentColor,
        textAlign: 'center',
        direction: 'ltr',
        zIndex: 5,
        startTime: cStart + 0.12,
        duration: MotionPresetEngine.remainingDuration(cStart + 0.12, duration),
        animation: MotionPresetEngine.getBadgeChoreography(motionStyle),
      });

      const cardTitleY = innerCard.y + numH + ry(16);
      const cardTitleH = Math.round((innerCard.height - numH - ry(24)) * 0.34);
      elements.push({
        id: `floating-card-title-${idx}`,
        name: `عنوان البطاقة ${idx + 1}`,
        groupId: 'typography',
        type: 'text',
        coordinateSpace: 'px',
        x: innerCard.x,
        y: cardTitleY,
        width: innerCard.width,
        height: cardTitleH,
        content: item.label,
        fontSize: isBento2x2 ? rs(26) : rs(30),
        fontWeight: '800',
        fontFamily: structuredContent.fontFamily,
        textColor: palette.textColor,
        textAlign: structuredContent.textAlign,
        direction: structuredContent.direction,
        zIndex: 5,
        startTime: cStart + 0.18,
        duration: MotionPresetEngine.remainingDuration(cStart + 0.18, duration),
        animation: MotionPresetEngine.createEntranceExit('fade_in', 'fade_out', motionStyle),
      });

      const bodyY = cardTitleY + cardTitleH + ry(10);
      elements.push({
        id: `floating-card-body-${idx}`,
        name: `تفاصيل البطاقة ${idx + 1}`,
        groupId: 'typography',
        type: 'text',
        coordinateSpace: 'px',
        x: innerCard.x,
        y: bodyY,
        width: innerCard.width,
        height: Math.max(ry(50), innerCard.y + innerCard.height - bodyY),
        content: item.detail,
        fontSize: isBento2x2 ? rs(20) : rs(22),
        fontWeight: '500',
        fontFamily: structuredContent.fontFamily,
        textColor: palette.mutedTextColor,
        textAlign: structuredContent.textAlign,
        direction: structuredContent.direction,
        lineHeight: 1.45,
        zIndex: 5,
        startTime: cStart + 0.25,
        duration: MotionPresetEngine.remainingDuration(cStart + 0.25, duration),
        animation: MotionPresetEngine.createEntranceExit('fade_in', 'fade_out', motionStyle),
      });
    });
  }

  // ===========================================================================
  // STRATEGY 5: INFOGRAPHIC / DATA VISUALIZATION
  // ===========================================================================
  private static buildInfographicData(elements: MotionElement[], params: BuildParams): void {
    const { width, height, duration, plan } = params;
    const { palette, structuredContent, motionStyle, variantName, flippedPolarity } = plan;
    const { rx, ry, rs } = this.scaleHelpers(width, height);
    const safe = LayoutEngine.getSafeBounds(width, height, 0.055, 0.06);

    this.addAmbientBackdrop(elements, width, height, duration, plan, 'subtle');

    const headerZones = LayoutEngine.splitAsymmetric(safe, 0.21, 'vertical', ry(22));
    const headerBox = headerZones.primary;
    const dataZone = headerZones.secondary;

    const badgeW = Math.min(rx(360), headerBox.width);
    const badgeH = ry(40);
    elements.push(
      this.createBadge(
        'info-badge',
        { x: structuredContent.isArabic ? headerBox.x + headerBox.width - badgeW : headerBox.x, y: headerBox.y, width: badgeW, height: badgeH },
        structuredContent.badge,
        MotionPresetEngine.scaleTime(0.2, duration),
        duration,
        plan
      )
    );

    const fontSize = LayoutEngine.computeAdaptiveFontSize(structuredContent.title, 52, 32, headerBox.width, width);
    const tStart = MotionPresetEngine.scaleTime(0.4, duration);
    const titleY = headerBox.y + badgeH + ry(12);
    elements.push({
      id: 'info-title',
      name: 'عنوان الإنفوجرافيك',
      groupId: 'typography',
      type: 'text',
      coordinateSpace: 'px',
      x: headerBox.x,
      y: titleY,
      width: headerBox.width,
      height: Math.max(ry(60), headerBox.y + headerBox.height - titleY),
      content: structuredContent.title,
      fontSize,
      fontWeight: '900',
      fontFamily: structuredContent.fontFamily,
      textColor: palette.textColor,
      textAlign: structuredContent.textAlign,
      direction: structuredContent.direction,
      lineHeight: 1.24,
      highlightWords: structuredContent.keywords,
      highlightColor: palette.highlightBg,
      zIndex: 5,
      startTime: tStart,
      duration: MotionPresetEngine.remainingDuration(tStart, duration),
      animation: MotionPresetEngine.getDirectionalSlide(structuredContent.isArabic, motionStyle),
    });

    if (variantName === 'split_metrics_and_bars') {
      const split = LayoutEngine.splitAsymmetric(dataZone, 0.45, 'horizontal', rx(32), flippedPolarity);
      const kpiRows = LayoutEngine.splitRows(split.primary, 3, ry(20));
      const barRows = LayoutEngine.splitRows(split.secondary, 3, ry(20));

      structuredContent.metrics.forEach((m, idx) => {
        const mStart = MotionPresetEngine.scaleTime(0.75 + idx * 0.25, duration);
        const kRow = kpiRows[idx];
        const bRow = barRows[idx];

        elements.push({
          id: `info-kpi-card-${idx}`,
          name: `بطاقة مؤشر ${idx + 1}`,
          groupId: 'diagram',
          type: 'card',
          coordinateSpace: 'px',
          x: kRow.x,
          y: kRow.y,
          width: kRow.width,
          height: kRow.height,
          borderRadius: rs(20),
          backgroundColor: palette.surfaceElevatedBg,
          borderColor: palette.surfaceBorder,
          borderWidth: 1.5,
          zIndex: 2,
          startTime: mStart,
          duration: MotionPresetEngine.remainingDuration(mStart, duration),
          animation: MotionPresetEngine.createEntranceExit('pop_in', 'fade_out', motionStyle),
        });

        const kInner = LayoutEngine.insetRect(kRow, rx(26), ry(16));
        const numH = Math.round(kInner.height * 0.56);
        elements.push({
          id: `info-kpi-num-${idx}`,
          name: `عداد رقمي ${idx + 1}`,
          groupId: 'diagram',
          type: 'counter',
          coordinateSpace: 'px',
          x: kInner.x,
          y: kInner.y,
          width: kInner.width,
          height: numH,
          startValue: m.start,
          endValue: m.end,
          prefix: m.prefix,
          suffix: m.suffix,
          fontSize: rs(48),
          fontWeight: '900',
          fontFamily: structuredContent.fontFamily,
          textColor: palette.accentColor,
          textAlign: structuredContent.textAlign,
          direction: 'ltr',
          zIndex: 5,
          startTime: mStart + 0.1,
          duration: MotionPresetEngine.remainingDuration(mStart + 0.1, duration),
          animation: MotionPresetEngine.createEntranceExit('fade_in', 'fade_out', motionStyle),
        });

        elements.push({
          id: `info-kpi-label-${idx}`,
          name: `تسمية المؤشر ${idx + 1}`,
          groupId: 'typography',
          type: 'text',
          coordinateSpace: 'px',
          x: kInner.x,
          y: kInner.y + numH + ry(6),
          width: kInner.width,
          height: Math.max(ry(32), kInner.height - numH - ry(6)),
          content: m.label,
          fontSize: rs(22),
          fontWeight: '600',
          fontFamily: structuredContent.fontFamily,
          textColor: palette.textColor,
          textAlign: structuredContent.textAlign,
          direction: structuredContent.direction,
          zIndex: 5,
          startTime: mStart + 0.15,
          duration: MotionPresetEngine.remainingDuration(mStart + 0.15, duration),
          animation: MotionPresetEngine.createEntranceExit('fade_in', 'fade_out', motionStyle),
        });

        elements.push({
          id: `info-bar-card-${idx}`,
          name: `حاوية شريط القياس ${idx + 1}`,
          groupId: 'diagram',
          type: 'card',
          coordinateSpace: 'px',
          x: bRow.x,
          y: bRow.y,
          width: bRow.width,
          height: bRow.height,
          borderRadius: rs(20),
          backgroundColor: palette.surfaceBg,
          borderColor: palette.surfaceBorder,
          borderWidth: 1,
          zIndex: 2,
          startTime: mStart + 0.1,
          duration: MotionPresetEngine.remainingDuration(mStart + 0.1, duration),
          animation: MotionPresetEngine.createEntranceExit('slide_in_up', 'fade_out', motionStyle),
        });

        const bInner = LayoutEngine.insetRect(bRow, rx(28), ry(18));
        const bTitleH = Math.round(bInner.height * 0.48);
        elements.push({
          id: `info-bar-title-${idx}`,
          name: `عنوان مقياس التقدم ${idx + 1}`,
          groupId: 'typography',
          type: 'text',
          coordinateSpace: 'px',
          x: bInner.x,
          y: bInner.y,
          width: bInner.width,
          height: bTitleH,
          content: `${m.label} (${m.progressPercent}%)`,
          fontSize: rs(22),
          fontWeight: '700',
          fontFamily: structuredContent.fontFamily,
          textColor: palette.textColor,
          textAlign: structuredContent.textAlign,
          direction: structuredContent.direction,
          zIndex: 5,
          startTime: mStart + 0.2,
          duration: MotionPresetEngine.remainingDuration(mStart + 0.2, duration),
          animation: MotionPresetEngine.createEntranceExit('fade_in', 'fade_out', motionStyle),
        });

        elements.push({
          id: `info-bar-fill-${idx}`,
          name: `مؤشر التقدم ${idx + 1}`,
          groupId: 'diagram',
          type: 'progress_bar',
          coordinateSpace: 'px',
          x: bInner.x,
          y: bInner.y + bTitleH + ry(12),
          width: bInner.width,
          height: Math.max(12, ry(22)),
          borderRadius: 11,
          backgroundColor: palette.trackBg,
          fillColor: idx === 0 ? palette.primaryColor : palette.accentColor,
          progressValue: m.progressPercent,
          zIndex: 5,
          startTime: mStart + 0.25,
          duration: MotionPresetEngine.remainingDuration(mStart + 0.25, duration),
        });
      });
    } else if (variantName === 'executive_stat_pillars') {
      const colRects = LayoutEngine.splitColumns(dataZone, 3, rx(28), structuredContent.isArabic);
      structuredContent.metrics.forEach((m, idx) => {
        const col = colRects[idx];
        const pStart = MotionPresetEngine.scaleTime(0.7 + idx * 0.25, duration);

        elements.push({
          id: `info-pillar-bg-${idx}`,
          name: `عمود إحصائي ${idx + 1}`,
          groupId: 'diagram',
          type: 'card',
          coordinateSpace: 'px',
          x: col.x,
          y: col.y,
          width: col.width,
          height: col.height,
          borderRadius: rs(24),
          backgroundColor: palette.surfaceElevatedBg,
          borderColor: idx === 0 ? palette.primaryColor : palette.surfaceBorder,
          borderWidth: idx === 0 ? 2 : 1.5,
          boxShadow: `0 20px 50px rgba(0,0,0,0.4)`,
          zIndex: 2,
          startTime: pStart,
          duration: MotionPresetEngine.remainingDuration(pStart, duration),
          animation: MotionPresetEngine.createEntranceExit('slide_in_up', 'fade_out', motionStyle),
        });

        const inner = LayoutEngine.insetRect(col, rx(30), ry(28));
        const counterH = Math.round(inner.height * 0.30);
        elements.push({
          id: `info-pillar-counter-${idx}`,
          name: `الرقم الكبير ${idx + 1}`,
          groupId: 'diagram',
          type: 'counter',
          coordinateSpace: 'px',
          x: inner.x,
          y: inner.y + ry(10),
          width: inner.width,
          height: counterH,
          startValue: m.start,
          endValue: m.end,
          prefix: m.prefix,
          suffix: m.suffix,
          fontSize: rs(68),
          fontWeight: '900',
          fontFamily: structuredContent.fontFamily,
          textColor: palette.accentColor,
          textAlign: 'center',
          direction: 'ltr',
          zIndex: 5,
          startTime: pStart + 0.15,
          duration: MotionPresetEngine.remainingDuration(pStart + 0.15, duration),
          animation: MotionPresetEngine.createEntranceExit('pop_in', 'fade_out', motionStyle),
        });

        const barY = inner.y + ry(24) + counterH;
        const barH = Math.max(10, ry(18));
        elements.push({
          id: `info-pillar-bar-${idx}`,
          name: `شريط نسبة ${idx + 1}`,
          groupId: 'diagram',
          type: 'progress_bar',
          coordinateSpace: 'px',
          x: inner.x,
          y: barY,
          width: inner.width,
          height: barH,
          borderRadius: 9,
          backgroundColor: palette.trackBg,
          fillColor: palette.primaryColor,
          progressValue: m.progressPercent,
          zIndex: 5,
          startTime: pStart + 0.25,
          duration: MotionPresetEngine.remainingDuration(pStart + 0.25, duration),
        });

        const labelY = barY + barH + ry(26);
        elements.push({
          id: `info-pillar-label-${idx}`,
          name: `عنوان العمود الإحصائي ${idx + 1}`,
          groupId: 'typography',
          type: 'text',
          coordinateSpace: 'px',
          x: inner.x,
          y: labelY,
          width: inner.width,
          height: Math.max(ry(60), inner.y + inner.height - labelY),
          content: m.label,
          fontSize: rs(26),
          fontWeight: '700',
          fontFamily: structuredContent.fontFamily,
          textColor: palette.textColor,
          textAlign: 'center',
          direction: structuredContent.direction,
          lineHeight: 1.35,
          zIndex: 5,
          startTime: pStart + 0.25,
          duration: MotionPresetEngine.remainingDuration(pStart + 0.25, duration),
          animation: MotionPresetEngine.createEntranceExit('fade_in', 'fade_out', motionStyle),
        });
      });
    } else {
      // Variant: kpi_cards_with_progress_bars
      const splitVert = LayoutEngine.splitAsymmetric(dataZone, 0.42, 'vertical', ry(24));
      const topCols = LayoutEngine.splitColumns(splitVert.primary, 3, rx(24), structuredContent.isArabic);
      const bottomPanel = splitVert.secondary;

      structuredContent.metrics.forEach((m, idx) => {
        const kStart = MotionPresetEngine.scaleTime(0.65 + idx * 0.2, duration);
        const col = topCols[idx];
        elements.push({
          id: `info-row-card-${idx}`,
          name: `بطاقة قياس ${idx + 1}`,
          groupId: 'diagram',
          type: 'card',
          coordinateSpace: 'px',
          x: col.x,
          y: col.y,
          width: col.width,
          height: col.height,
          borderRadius: rs(22),
          backgroundColor: palette.surfaceElevatedBg,
          borderColor: palette.surfaceBorder,
          borderWidth: 1.5,
          zIndex: 2,
          startTime: kStart,
          duration: MotionPresetEngine.remainingDuration(kStart, duration),
          animation: MotionPresetEngine.getCardChoreography(idx, motionStyle, false),
        });

        const kInner = LayoutEngine.insetRect(col, rx(24), ry(18));
        const counterH = Math.round(kInner.height * 0.54);
        elements.push({
          id: `info-row-counter-${idx}`,
          name: `قيمة القياس ${idx + 1}`,
          groupId: 'diagram',
          type: 'counter',
          coordinateSpace: 'px',
          x: kInner.x,
          y: kInner.y,
          width: kInner.width,
          height: counterH,
          startValue: m.start,
          endValue: m.end,
          prefix: m.prefix,
          suffix: m.suffix,
          fontSize: rs(58),
          fontWeight: '900',
          fontFamily: structuredContent.fontFamily,
          textColor: idx === 0 ? palette.primaryColor : palette.accentColor,
          textAlign: 'center',
          direction: 'ltr',
          zIndex: 5,
          startTime: kStart + 0.12,
          duration: MotionPresetEngine.remainingDuration(kStart + 0.12, duration),
          animation: MotionPresetEngine.createEntranceExit('pop_in', 'fade_out', motionStyle),
        });

        elements.push({
          id: `info-row-label-${idx}`,
          name: `وصف القياس ${idx + 1}`,
          groupId: 'typography',
          type: 'text',
          coordinateSpace: 'px',
          x: kInner.x,
          y: kInner.y + counterH + ry(10),
          width: kInner.width,
          height: Math.max(ry(34), kInner.height - counterH - ry(10)),
          content: m.label,
          fontSize: rs(22),
          fontWeight: '600',
          fontFamily: structuredContent.fontFamily,
          textColor: palette.mutedTextColor,
          textAlign: 'center',
          direction: structuredContent.direction,
          zIndex: 5,
          startTime: kStart + 0.18,
          duration: MotionPresetEngine.remainingDuration(kStart + 0.18, duration),
          animation: MotionPresetEngine.createEntranceExit('fade_in', 'fade_out', motionStyle),
        });
      });

      const bStart = MotionPresetEngine.scaleTime(1.3, duration);
      elements.push({
        id: 'info-bars-panel',
        name: 'لوحة مؤشرات الأداء',
        groupId: 'diagram',
        type: 'card',
        coordinateSpace: 'px',
        x: bottomPanel.x,
        y: bottomPanel.y,
        width: bottomPanel.width,
        height: bottomPanel.height,
        borderRadius: rs(24),
        backgroundColor: palette.surfaceBg,
        borderColor: palette.surfaceBorder,
        borderWidth: 1.5,
        zIndex: 2,
        startTime: bStart,
        duration: MotionPresetEngine.remainingDuration(bStart, duration),
        animation: MotionPresetEngine.createEntranceExit('slide_in_up', 'fade_out', motionStyle),
      });

      const innerBottom = LayoutEngine.insetRect(bottomPanel, rx(38), ry(22));
      const gaugeRows = LayoutEngine.splitRows(innerBottom, 3, ry(14));
      structuredContent.metrics.forEach((m, idx) => {
        const gStart = bStart + 0.15 + idx * 0.15;
        const row = gaugeRows[idx];
        const labelH = Math.round(row.height * 0.45);
        elements.push({
          id: `info-gauge-label-${idx}`,
          name: `تسمية الشريط ${idx + 1}`,
          groupId: 'typography',
          type: 'text',
          coordinateSpace: 'px',
          x: row.x,
          y: row.y,
          width: row.width,
          height: labelH,
          content: `${m.label} — ${m.progressPercent}%`,
          fontSize: rs(20),
          fontWeight: '700',
          fontFamily: structuredContent.fontFamily,
          textColor: palette.textColor,
          textAlign: structuredContent.textAlign,
          direction: structuredContent.direction,
          zIndex: 5,
          startTime: gStart,
          duration: MotionPresetEngine.remainingDuration(gStart, duration),
          animation: MotionPresetEngine.createEntranceExit('fade_in', 'fade_out', motionStyle),
        });

        elements.push({
          id: `info-gauge-bar-${idx}`,
          name: `شريط تقدم ${idx + 1}`,
          groupId: 'diagram',
          type: 'progress_bar',
          coordinateSpace: 'px',
          x: row.x,
          y: row.y + labelH + ry(10),
          width: row.width,
          height: Math.max(10, ry(18)),
          borderRadius: 9,
          backgroundColor: palette.trackBg,
          fillColor: idx % 2 === 0 ? palette.primaryColor : palette.accentColor,
          progressValue: m.progressPercent,
          zIndex: 5,
          startTime: gStart + 0.1,
          duration: MotionPresetEngine.remainingDuration(gStart + 0.1, duration),
        });
      });
    }
  }

  // ===========================================================================
  // STRATEGY 6: TIMELINE / PROCESS VISUALIZATION
  // ===========================================================================
  private static buildTimelineProcess(elements: MotionElement[], params: BuildParams): void {
    const { width, height, duration, plan } = params;
    const { palette, structuredContent, motionStyle, variantName } = plan;
    const { rx, ry, rs } = this.scaleHelpers(width, height);
    const safe = LayoutEngine.getSafeBounds(width, height, 0.055, 0.06);

    this.addAmbientBackdrop(elements, width, height, duration, plan, 'diagonal');

    const headerZones = LayoutEngine.splitAsymmetric(safe, 0.22, 'vertical', ry(22));
    const headerBox = headerZones.primary;
    const pipelineArea = headerZones.secondary;

    const badgeW = Math.min(rx(360), headerBox.width);
    const badgeH = ry(40);
    elements.push(
      this.createBadge(
        'process-badge',
        { x: structuredContent.isArabic ? headerBox.x + headerBox.width - badgeW : headerBox.x, y: headerBox.y, width: badgeW, height: badgeH },
        structuredContent.badge,
        MotionPresetEngine.scaleTime(0.2, duration),
        duration,
        plan
      )
    );

    const fontSize = LayoutEngine.computeAdaptiveFontSize(structuredContent.title, 54, 32, headerBox.width, width);
    const tStart = MotionPresetEngine.scaleTime(0.45, duration);
    const titleY = headerBox.y + badgeH + ry(12);
    elements.push({
      id: 'process-title',
      name: 'عنوان الخط الزمني',
      groupId: 'typography',
      type: 'text',
      coordinateSpace: 'px',
      x: headerBox.x,
      y: titleY,
      width: headerBox.width,
      height: Math.max(ry(60), headerBox.y + headerBox.height - titleY),
      content: structuredContent.title,
      fontSize,
      fontWeight: '900',
      fontFamily: structuredContent.fontFamily,
      textColor: palette.textColor,
      textAlign: structuredContent.textAlign,
      direction: structuredContent.direction,
      lineHeight: 1.24,
      highlightWords: structuredContent.keywords,
      highlightColor: palette.highlightBg,
      zIndex: 5,
      startTime: tStart,
      duration: MotionPresetEngine.remainingDuration(tStart, duration),
      animation: MotionPresetEngine.getDirectionalSlide(structuredContent.isArabic, motionStyle),
    });

    const isVerticalStaircase = variantName === 'vertical_staircase_pipeline';
    const stepCount = variantName === 'horizontal_rail_4_step' ? 4 : 3;
    const steps = structuredContent.steps.slice(0, stepCount);

    if (isVerticalStaircase) {
      const nodeSize = rs(66);
      const spineW = Math.max(4, rx(6));
      const spineX = structuredContent.isArabic
        ? pipelineArea.x + pipelineArea.width - Math.round(nodeSize / 2) - Math.round(spineW / 2)
        : pipelineArea.x + Math.round(nodeSize / 2) - Math.round(spineW / 2);

      elements.push({
        id: 'process-vert-spine',
        name: 'المحور الزمني الرأسي',
        groupId: 'diagram',
        type: 'divider',
        coordinateSpace: 'px',
        x: spineX,
        y: pipelineArea.y + ry(26),
        width: spineW,
        height: pipelineArea.height - ry(52),
        borderRadius: 3,
        backgroundColor: palette.primaryColor,
        boxShadow: `0 0 18px ${palette.primaryColor}`,
        zIndex: 3,
        startTime: MotionPresetEngine.scaleTime(0.6, duration),
        duration: MotionPresetEngine.remainingDuration(MotionPresetEngine.scaleTime(0.6, duration), duration),
        animation: MotionPresetEngine.createEntranceExit('wipe_reveal_down', 'fade_out', motionStyle),
      });

      const stepRows = LayoutEngine.splitRows(pipelineArea, steps.length, ry(20));
      steps.forEach((st, idx) => {
        const sStart = MotionPresetEngine.scaleTime(0.85 + idx * 0.45, duration);
        const row = stepRows[idx];
        const nodeX = structuredContent.isArabic ? row.x + row.width - nodeSize : row.x;
        const nodeY = row.y + Math.round((row.height - nodeSize) / 2);

        elements.push({
          id: `process-v-node-${idx}`,
          name: `نقطة مرحلة ${idx + 1}`,
          groupId: 'diagram',
          type: 'badge',
          coordinateSpace: 'px',
          x: nodeX,
          y: nodeY,
          width: nodeSize,
          height: nodeSize,
          borderRadius: Math.round(nodeSize / 2),
          backgroundColor: palette.primaryColor,
          borderColor: '#FFFFFF',
          borderWidth: 2,
          boxShadow: `0 0 24px ${palette.glowColor}`,
          content: st.stepNumber,
          fontSize: rs(24),
          fontWeight: '900',
          fontFamily: 'monospace',
          textColor: '#FFFFFF',
          textAlign: 'center',
          direction: 'ltr',
          zIndex: 6,
          startTime: sStart,
          duration: MotionPresetEngine.remainingDuration(sStart, duration),
          animation: MotionPresetEngine.createEntranceExit('pop_in', 'fade_out', motionStyle),
        });

        const gapX = rx(34);
        const cardW = row.width - nodeSize - gapX;
        const cardX = structuredContent.isArabic ? row.x : row.x + nodeSize + gapX;
        elements.push({
          id: `process-v-card-${idx}`,
          name: `بطاقة مرحلة ${idx + 1}`,
          groupId: 'diagram',
          type: 'card',
          coordinateSpace: 'px',
          x: cardX,
          y: row.y,
          width: cardW,
          height: row.height,
          borderRadius: rs(20),
          backgroundColor: palette.surfaceElevatedBg,
          borderColor: palette.surfaceBorder,
          borderWidth: 1.5,
          zIndex: 3,
          startTime: sStart + 0.1,
          duration: MotionPresetEngine.remainingDuration(sStart + 0.1, duration),
          animation: MotionPresetEngine.getDirectionalSlide(structuredContent.isArabic, motionStyle),
        });

        const cInner = LayoutEngine.insetRect({ x: cardX, y: row.y, width: cardW, height: row.height }, rx(26), ry(14));
        const stTitleH = Math.round(cInner.height * 0.38);
        elements.push({
          id: `process-v-title-${idx}`,
          name: `عنوان مرحلة ${idx + 1}`,
          groupId: 'typography',
          type: 'text',
          coordinateSpace: 'px',
          x: cInner.x,
          y: cInner.y,
          width: cInner.width,
          height: stTitleH,
          content: st.title,
          fontSize: rs(26),
          fontWeight: '800',
          fontFamily: structuredContent.fontFamily,
          textColor: palette.accentColor,
          textAlign: structuredContent.textAlign,
          direction: structuredContent.direction,
          zIndex: 5,
          startTime: sStart + 0.18,
          duration: MotionPresetEngine.remainingDuration(sStart + 0.18, duration),
          animation: MotionPresetEngine.createEntranceExit('fade_in', 'fade_out', motionStyle),
        });

        elements.push({
          id: `process-v-desc-${idx}`,
          name: `تفاصيل مرحلة ${idx + 1}`,
          groupId: 'typography',
          type: 'text',
          coordinateSpace: 'px',
          x: cInner.x,
          y: cInner.y + stTitleH + ry(6),
          width: cInner.width,
          height: Math.max(ry(34), cInner.height - stTitleH - ry(6)),
          content: st.description,
          fontSize: rs(20),
          fontWeight: '500',
          fontFamily: structuredContent.fontFamily,
          textColor: palette.textColor,
          textAlign: structuredContent.textAlign,
          direction: structuredContent.direction,
          lineHeight: 1.38,
          zIndex: 5,
          startTime: sStart + 0.25,
          duration: MotionPresetEngine.remainingDuration(sStart + 0.25, duration),
          animation: MotionPresetEngine.createEntranceExit('fade_in', 'fade_out', motionStyle),
        });
      });
    } else {
      const nodeSize = rs(74);
      const railY = pipelineArea.y + Math.round(nodeSize / 2) + ry(16);
      const railStart = MotionPresetEngine.scaleTime(0.65, duration);

      elements.push({
        id: 'process-horiz-rail',
        name: 'مسار الخط الزمني الأفقي',
        groupId: 'diagram',
        type: 'divider',
        coordinateSpace: 'px',
        x: pipelineArea.x + rx(60),
        y: railY,
        width: pipelineArea.width - rx(120),
        height: Math.max(4, ry(6)),
        borderRadius: 3,
        backgroundColor: palette.primaryColor,
        boxShadow: `0 0 20px ${palette.primaryColor}`,
        zIndex: 3,
        startTime: railStart,
        duration: MotionPresetEngine.remainingDuration(railStart, duration),
        animation: MotionPresetEngine.getDividerDraw(structuredContent.isArabic),
      });

      const cardsTop = railY + Math.round(nodeSize / 2) + ry(34);
      const cols = LayoutEngine.splitColumns(
        {
          x: pipelineArea.x,
          y: cardsTop,
          width: pipelineArea.width,
          height: Math.max(ry(160), pipelineArea.y + pipelineArea.height - cardsTop),
        },
        steps.length,
        rx(24),
        structuredContent.isArabic
      );

      steps.forEach((st, idx) => {
        const col = cols[idx];
        const sStart = MotionPresetEngine.scaleTime(0.9 + idx * 0.55, duration);
        const nodeX = col.x + Math.round((col.width - nodeSize) / 2);
        const nodeY = railY - Math.round(nodeSize / 2) + 3;

        elements.push({
          id: `process-h-node-${idx}`,
          name: `عقدة المرحلة ${idx + 1}`,
          groupId: 'diagram',
          type: 'badge',
          coordinateSpace: 'px',
          x: nodeX,
          y: nodeY,
          width: nodeSize,
          height: nodeSize,
          borderRadius: Math.round(nodeSize / 2),
          backgroundColor: idx === 0 ? palette.primaryColor : palette.surfaceElevatedBg,
          borderColor: palette.primaryColor,
          borderWidth: 3,
          boxShadow: `0 0 26px ${palette.glowColor}`,
          content: st.stepNumber,
          fontSize: rs(24),
          fontWeight: '900',
          fontFamily: 'monospace',
          textColor: '#FFFFFF',
          textAlign: 'center',
          direction: 'ltr',
          zIndex: 6,
          startTime: sStart,
          duration: MotionPresetEngine.remainingDuration(sStart, duration),
          animation: MotionPresetEngine.createEntranceExit('pop_in', 'fade_out', motionStyle),
        });

        elements.push({
          id: `process-h-tick-${idx}`,
          name: `رابط المرحلة ${idx + 1}`,
          groupId: 'diagram',
          type: 'shape',
          coordinateSpace: 'px',
          x: nodeX + Math.round(nodeSize / 2) - 2,
          y: nodeY + nodeSize,
          width: 4,
          height: Math.max(8, col.y - (nodeY + nodeSize)),
          backgroundColor: hexToRgba(palette.primaryColor, 0.55),
          zIndex: 3,
          startTime: sStart + 0.1,
          duration: MotionPresetEngine.remainingDuration(sStart + 0.1, duration),
          animation: MotionPresetEngine.createEntranceExit('wipe_reveal_down', 'fade_out', motionStyle),
        });

        elements.push({
          id: `process-h-card-${idx}`,
          name: `بطاقة المرحلة ${idx + 1}`,
          groupId: 'diagram',
          type: 'card',
          coordinateSpace: 'px',
          x: col.x,
          y: col.y,
          width: col.width,
          height: col.height,
          borderRadius: rs(22),
          backgroundColor: palette.surfaceElevatedBg,
          borderColor: palette.surfaceBorder,
          borderWidth: 1.5,
          boxShadow: `0 20px 45px rgba(0,0,0,0.4)`,
          zIndex: 2,
          startTime: sStart + 0.15,
          duration: MotionPresetEngine.remainingDuration(sStart + 0.15, duration),
          animation: MotionPresetEngine.createEntranceExit('slide_in_up', 'fade_out', motionStyle),
        });

        const inner = LayoutEngine.insetRect(col, rx(24), ry(28));
        const hTitleH = Math.round(inner.height * 0.22);
        elements.push({
          id: `process-h-title-${idx}`,
          name: `عنوان المرحلة ${idx + 1}`,
          groupId: 'typography',
          type: 'text',
          coordinateSpace: 'px',
          x: inner.x,
          y: inner.y,
          width: inner.width,
          height: hTitleH,
          content: st.title,
          fontSize: steps.length === 4 ? rs(24) : rs(28),
          fontWeight: '800',
          fontFamily: structuredContent.fontFamily,
          textColor: palette.accentColor,
          textAlign: 'center',
          direction: structuredContent.direction,
          verticalAlign: 'center',
          zIndex: 5,
          startTime: sStart + 0.25,
          duration: MotionPresetEngine.remainingDuration(sStart + 0.25, duration),
          animation: MotionPresetEngine.createEntranceExit('fade_in', 'fade_out', motionStyle),
        } as any);

        const hDescY = inner.y + hTitleH + ry(12);
        elements.push({
          id: `process-h-desc-${idx}`,
          name: `وصف المرحلة ${idx + 1}`,
          groupId: 'typography',
          type: 'text',
          coordinateSpace: 'px',
          x: inner.x,
          y: hDescY,
          width: inner.width,
          height: Math.max(ry(50), inner.y + inner.height - hDescY),
          content: st.description,
          fontSize: steps.length === 4 ? rs(19) : rs(22),
          fontWeight: '500',
          fontFamily: structuredContent.fontFamily,
          textColor: palette.mutedTextColor,
          textAlign: 'center',
          direction: structuredContent.direction,
          lineHeight: 1.42,
          zIndex: 5,
          startTime: sStart + 0.32,
          duration: MotionPresetEngine.remainingDuration(sStart + 0.32, duration),
          animation: MotionPresetEngine.createEntranceExit('fade_in', 'fade_out', motionStyle),
        });
      });
    }
  }
}
