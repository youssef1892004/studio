import { MotionCompatibilityWarning, MotionGraphicsDocument } from './types';
import { formatCssFontFamilyList } from './font-preflight';
import {
  inspectMotionDocumentCompatibility,
  resolveElementCoordinateSpace,
  normalizeRectToComposition,
} from './evaluator';

/**
 * Compiles a MotionGraphicsDocument into safe, deterministic HTML, CSS, and JavaScript.
 *
 * Single Source of Truth Guarantees (Phase 7D.1 / 7D.4 / 7E):
 * - Generates HTML/CSS/JS directly from the canonical MotionGraphicsDocument.
 * - Uses the exact same coordinate-space normalization and animation-timing rules as
 *   `evaluateMotionSceneAtTime` in `evaluator.ts` and `DeterministicMotionGraphicsCanvasRenderer`.
 * - Maintains internal 1920x1080 (doc.width x doc.height) design proportions while scaling
 *   responsively to any preview container without clipping or RTL overflow.
 * - Supports full keyframe interpolation and interactive element properties parity.
 * - Inherits visual art direction tokens without hardcoded generic blue defaults.
 * - Implements the full CodeAuthoredRuntimeInterface:
 *   - window.DURATION
 *   - window.__ready = true
 *   - window.__SEEK_FRAME(timeSeconds)
 *   - window.renderFrame(timeSeconds)
 *   - window.parent.postMessage({ type: 'MG_READY', ... }, '*') readiness handshake
 */
export function compileMotionGraphicsDocument(doc: MotionGraphicsDocument): {
  html: string;
  css: string;
  js: string;
  fullDocument: string;
  fullHtml: string;
  warnings: MotionCompatibilityWarning[];
} {
  const warnings = inspectMotionDocumentCompatibility(doc);
  const {
    width,
    height,
    duration,
    styleTokens,
    backgroundColor = doc.artDirection?.palette.background || '#0B0F17',
    backgroundGradient = doc.artDirection?.palette.backgroundGradient,
  } = doc;

  const docW = width || 1920;
  const docH = height || 1080;
  const docDuration = duration || 5.0;

  const elementsList = doc.elements || [];
  const docUsesPixels = elementsList.some(
    (e: any) => (e.x ?? 0) > 100 || (e.y ?? 0) > 100 || (e.width ?? 0) > 100 || (e.height ?? 0) > 100
  );

  // 1. Generate Semantic HTML Elements on the 1920x1080 Stage
  const elementsHtml = elementsList
    .map((rawEl: any) => {
      const el = rawEl;
      const elId = `el_${el.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
      const elStart = typeof el.startTime === 'number'
        ? el.startTime
        : (typeof el.animation?.entrance?.startTime === 'number' ? el.animation.entrance.startTime : 0);
      const elDur = typeof el.duration === 'number'
        ? el.duration
        : Math.max(0.1, docDuration - elStart);

      const rawText = String(el.content ?? el.text ?? '');
      const isArabicText = /[\u0600-\u06FF]/.test(rawText);
      const textDir = isArabicText ? 'rtl' : 'ltr';
      const hlColor = el.highlightColor || doc.artDirection?.palette.highlight || 'rgba(251, 191, 36, 0.35)';
      const align = el.textAlign || 'center';
      const hlAnchorStyle = isArabicText && align === 'right' ? 'right: 0;' : (align === 'center' ? 'left: 50%; transform: translateX(-50%);' : 'left: 0;');

      let innerContent = '';

      switch (el.type) {
        case 'text':
        case 'badge': {
          innerContent = `<div class="mg-text-block" dir="${textDir}" style="text-align: ${align};"><div class="mg-highlight-bar" id="${elId}_hl" style="${hlAnchorStyle} background: ${hlColor};"></div><span class="mg-text-content" id="${elId}_txt">${escapeHtml(rawText)}</span></div>`;
          break;
        }

        case 'counter': {
          const prefix = el.prefix ?? el.counterPrefix ?? '';
          const suffix = el.suffix ?? el.counterSuffix ?? '';
          const initialVal = el.startValue ?? el.counterStart ?? 0;
          innerContent = `<div class="mg-text-block" dir="${textDir}" style="text-align: ${align};"><span class="mg-counter-prefix">${escapeHtml(prefix)}</span><span class="mg-counter-value" id="${elId}_val">${initialVal}</span><span class="mg-counter-suffix">${escapeHtml(suffix)}</span></div>`;
          break;
        }

        case 'progress_bar':
        case 'progressBar': {
          innerContent = `<div class="mg-progress-track"><div class="mg-progress-fill" id="${elId}_fill" style="width: 0%"></div></div>`;
          break;
        }

        case 'image':
        case 'video': {
          const imgSource = resolveCanonicalMediaUrl(el);
          const fit = el.mediaFit || el.objectFit || 'contain';
          const wireframeMarkup = buildWireframeFallbackHtml(elId);
          if (imgSource) {
            innerContent = `<img id="${elId}_img" src="${escapeHtml(imgSource)}" data-canonical-src="${escapeHtml(imgSource)}" alt="${escapeHtml(el.name || el.id)}" class="mg-img" style="object-fit: ${fit}; object-position: center center;" /><div id="${elId}_wf" class="mg-wireframe-root" style="display: none;">${wireframeMarkup}</div>`;
          } else {
            innerContent = `<div id="${elId}_wf" class="mg-wireframe-root" style="display: flex;">${wireframeMarkup}</div>`;
          }
          break;
        }

        case 'card':
        case 'container':
        case 'region': {
          const innerText = el.content || el.text;
          if (innerText) {
            innerContent = `<div class="mg-card-inner"><div class="mg-text-block" dir="${textDir}" style="text-align: ${align};"><div class="mg-highlight-bar" id="${elId}_hl" style="${hlAnchorStyle} background: ${hlColor};"></div><span class="mg-text-content" id="${elId}_txt">${escapeHtml(innerText)}</span></div></div>`;
          } else {
            innerContent = '';
          }
          break;
        }

        case 'waveform': {
          const barCount = 20;
          const bars = Array.from({ length: barCount }, (_, i) => `<div class="mg-wave-bar" id="${elId}_wb_${i}" style="background: var(--mg-primary); opacity: ${0.4 + (i % 5) * 0.15};"></div>`).join('');
          innerContent = `<div class="mg-waveform-row">${bars}</div>`;
          break;
        }

        case 'procedural_fx': {
          const fxKind = String(el.fxKind || el.proceduralKind || '');
          innerContent = `<canvas id="${elId}_fx" class="mg-procedural-fx" width="${Math.max(64, Math.round(el.width || docW))}" height="${Math.max(64, Math.round(el.height || docH))}" data-fx-kind="${escapeHtml(fxKind)}"></canvas>`;
          break;
        }

        case 'shape':
        case 'divider':
        default:
          innerContent = '';
          break;
      }

      const shapeClass = (el.shapeKind === 'circle' || el.shapeType === 'circle')
        ? 'mg-shape-circle'
        : (el.shapeKind === 'pill' || el.shapeType === 'pill')
        ? 'mg-shape-pill'
        : '';

      return `      <div id="${elId}" class="mg-element mg-type-${el.type} ${shapeClass}" data-id="${escapeHtml(el.id)}" data-start="${elStart}" data-duration="${elDur}">${innerContent}</div>`;
    })
    .join('\n');

  // 2. Generate Scoped CSS in 1920x1080 Design Coordinates
  const elementsCss = elementsList
    .map((rawEl: any) => {
      const el = rawEl;
      const elId = `el_${el.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
      const styles: string[] = [];

      const elSpace = resolveElementCoordinateSpace(el, docUsesPixels);
      const baseGeom = normalizeRectToComposition(
        el,
        elSpace,
        docW,
        docH,
        docW,
        docH,
        { x: 0, y: 0, width: 0, height: 0 }
      );

      styles.push(`left: ${baseGeom.x.toFixed(2)}px;`);
      styles.push(`top: ${baseGeom.y.toFixed(2)}px;`);
      styles.push(`width: ${baseGeom.width.toFixed(2)}px;`);
      styles.push(`height: ${baseGeom.height.toFixed(2)}px;`);
      styles.push(`z-index: ${el.zIndex ?? 1};`);
      styles.push(`opacity: 0;`);

      const textColor = el.textColor || el.color;
      const bgColor = el.backgroundColor || el.fillColor;
      const borderColor = el.borderColor || el.strokeColor;
      const borderWidth = el.borderWidth ?? el.strokeWidth;
      const isCircle = el.shapeKind === 'circle' || el.shapeType === 'circle';
      const isBlurredOrb = isCircle && bgColor && typeof el.filter === 'string' && el.filter.includes('blur');

      if (el.fontFamily) styles.push(`font-family: ${formatCssFontFamilyList(el.fontFamily, ['Cairo', 'Inter', 'sans-serif'])};`);
      if (el.fontSize) styles.push(`font-size: ${el.fontSize}px;`);
      if (el.fontWeight) styles.push(`font-weight: ${el.fontWeight};`);
      if (textColor) styles.push(`color: ${textColor};`);
      if (el.letterSpacing) styles.push(`letter-spacing: ${el.letterSpacing}px;`);
      styles.push(`line-height: ${el.lineHeight || 1.25};`);

      if (isBlurredOrb) {
        styles.push(`background: radial-gradient(circle, ${bgColor} 0%, rgba(0,0,0,0) 70%);`);
      } else if (typeof el.background === 'string' && el.background.trim()) {
        if (bgColor) styles.push(`background-color: ${bgColor};`);
        styles.push(`background: ${el.background.trim()};`);
      } else if (bgColor) {
        styles.push(`background-color: ${bgColor};`);
      }

      if (borderColor && borderWidth) {
        styles.push(`border: ${borderWidth}px solid ${borderColor};`);
      }
      if (typeof el.borderRadius === 'number') {
        styles.push(`border-radius: ${el.borderRadius}px;`);
      }
      if (el.boxShadow) {
        styles.push(`box-shadow: ${el.boxShadow};`);
      }
      if (el.backdropBlur) {
        styles.push(`backdrop-filter: blur(${el.backdropBlur}px); -webkit-backdrop-filter: blur(${el.backdropBlur}px);`);
      }

      return `#${elId} { ${styles.join(' ')} }`;
    })
    .join('\n');

  // Derive root tokens dynamically from artDirection or styleTokens
  const fallbackBg = doc.artDirection?.palette.background || doc.backgroundColor || '#0B0F17';
  const fallbackPrimary = doc.artDirection?.palette.primary || styleTokens?.primaryColor || '#FFFFFF';
  const fallbackAccent = doc.artDirection?.palette.accent || styleTokens?.accentColor || 'rgba(255, 255, 255, 0.75)';
  const fallbackText = doc.artDirection?.palette.text || '#FFFFFF';

  const tokens = {
    primaryColor: styleTokens?.primaryColor || fallbackPrimary,
    accentColor: styleTokens?.accentColor || fallbackAccent,
    backgroundColor: styleTokens?.backgroundColor || backgroundColor || fallbackBg,
    textColor: styleTokens?.textColor || fallbackText,
    fontFamily: styleTokens?.fontFamily || (doc.artDirection?.typographyDirection === 'editorial' ? 'Cairo, serif' : 'Cairo, sans-serif'),
    borderRadius: styleTokens?.borderRadius ?? 16,
  };

  const isTransparentBg = doc.backgroundType === 'transparent' || doc.backgroundColor === 'transparent';
  const resolvedCssBg = isTransparentBg ? 'transparent' : backgroundColor;

  const css = `
    :root {
      --mg-primary: ${tokens.primaryColor};
      --mg-accent: ${tokens.accentColor};
      --mg-bg: ${tokens.backgroundColor};
      --mg-text: ${tokens.textColor};
      --mg-font: ${formatCssFontFamilyList(tokens.fontFamily, ['Cairo', 'Inter', 'sans-serif'])};
    }

    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }

    html, body {
      width: 100%;
      height: 100%;
      overflow: hidden;
      background: ${resolvedCssBg};
      font-family: var(--mg-font);
      color: var(--mg-text);
      user-select: none;
      direction: ltr;
    }

    #mg-viewport {
      position: relative;
      width: 100%;
      height: 100%;
      overflow: hidden;
      background: ${resolvedCssBg};
      direction: ltr;
    }

    #mg-stage {
      position: absolute;
      left: 0;
      top: 0;
      width: ${docW}px;
      height: ${docH}px;
      overflow: hidden;
      transform-origin: 0 0;
      transform: translate(0px, 0px) scale(1);
      direction: ltr;
    }

    #mg-bg-layer {
      position: absolute;
      left: 0;
      top: 0;
      width: 100%;
      height: 100%;
      background: ${backgroundGradient || backgroundColor};
      transform-origin: center center;
      z-index: 0;
      pointer-events: none;
      will-change: transform;
    }

    .mg-element {
      position: absolute;
      display: flex;
      align-items: center;
      justify-content: center;
      pointer-events: none;
      transform-origin: center center;
      will-change: transform, opacity, left, top, width, height;
    }

    .mg-text-block {
      position: relative;
      width: 100%;
      max-width: 100%;
      display: block;
      white-space: normal;
      padding: 0 8px;
    }

    .mg-text-content {
      position: relative;
      z-index: 2;
      display: block;
      width: 100%;
      white-space: pre-wrap;
      word-break: break-word;
      overflow-wrap: break-word;
    }

    .mg-highlight-bar {
      position: absolute;
      top: 6%;
      height: 88%;
      width: 0%;
      border-radius: 6px;
      z-index: 1;
      pointer-events: none;
    }

    .mg-type-card,
    .mg-type-image,
    .mg-type-video {
      overflow: hidden;
    }

    .mg-card-inner {
      width: 100%;
      height: 100%;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 12px;
    }

    .mg-type-badge {
      padding: 0 12px;
      overflow: hidden;
    }

    .mg-procedural-fx {
      width: 100%;
      height: 100%;
      display: block;
      pointer-events: none;
    }

    .mg-type-progress_bar .mg-progress-track,
    .mg-type-progressBar .mg-progress-track {
      width: 100%;
      height: 100%;
      background: rgba(255, 255, 255, 0.15);
      border-radius: 9999px;
      overflow: hidden;
    }

    .mg-type-progress_bar .mg-progress-fill,
    .mg-type-progressBar .mg-progress-fill {
      height: 100%;
      background: var(--mg-primary);
      border-radius: 9999px;
    }

    .mg-img {
      width: 100%;
      height: 100%;
      display: block;
      object-position: center center;
      transform-origin: center center;
    }

    .mg-wireframe-root {
      width: 100%;
      height: 100%;
      background: rgba(15, 23, 42, 0.88);
      border: 1.5px solid var(--mg-primary);
      border-radius: inherit;
      overflow: hidden;
      flex-direction: column;
    }

    .mg-wf-header {
      height: 8%;
      max-height: 42px;
      background: rgba(30, 41, 59, 0.95);
      display: flex;
      align-items: center;
      padding: 0 16px;
      gap: 8px;
      position: relative;
    }

    .mg-wf-dot {
      width: 9px;
      height: 9px;
      border-radius: 50%;
    }

    .mg-wf-url {
      position: absolute;
      left: 50%;
      top: 50%;
      transform: translate(-50%, -50%);
      width: 34%;
      max-width: 280px;
      height: 58%;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.06);
    }

    .mg-wf-body {
      flex: 1;
      display: flex;
      min-height: 0;
    }

    .mg-wf-sidebar {
      width: 18%;
      max-width: 180px;
      background: rgba(30, 41, 59, 0.45);
      padding: 20px 16px;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }

    .mg-wf-nav-item {
      height: 12px;
      border-radius: 6px;
      background: rgba(255, 255, 255, 0.08);
    }

    .mg-wf-nav-item.active {
      background: var(--mg-primary);
    }

    .mg-wf-main {
      flex: 1;
      display: flex;
      flex-direction: column;
      min-width: 0;
    }

    .mg-wf-canvas {
      flex: 1;
      margin: 16px;
      border-radius: 12px;
      background: rgba(2, 6, 23, 0.75);
      border: 1px solid rgba(255, 255, 255, 0.08);
      display: flex;
      align-items: center;
      justify-content: center;
    }

    .mg-wf-play {
      width: 52px;
      height: 52px;
      border-radius: 50%;
      background: rgba(255, 255, 255, 0.1);
      border: 1.5px solid var(--mg-primary);
      display: flex;
      align-items: center;
      justify-content: center;
      color: var(--mg-primary);
      font-size: 18px;
    }

    .mg-wf-timeline {
      height: 26%;
      max-height: 110px;
      background: rgba(15, 23, 42, 0.95);
      border-top: 1px solid rgba(255, 255, 255, 0.08);
      padding: 12px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .mg-wf-track {
      height: 16px;
      background: rgba(255, 255, 255, 0.04);
      border-radius: 4px;
      position: relative;
      overflow: hidden;
    }

    .mg-wf-clip {
      position: absolute;
      top: 0;
      bottom: 0;
      width: 42%;
      border-radius: 4px;
    }

    .mg-waveform-row {
      width: 100%;
      height: 100%;
      display: flex;
      align-items: center;
      justify-content: space-between;
    }

    .mg-wave-bar {
      width: 2.3%;
      height: 50%;
      border-radius: 999px;
    }

    .mg-shape-circle {
      border-radius: 50% !important;
    }

    .mg-shape-pill {
      border-radius: 9999px !important;
    }

    ${elementsCss}
  `;

  // 3. Generate Deterministic JavaScript Engine Synchronized with evaluator.ts
  const {
    compiledHtml: _ch,
    compiledCss: _cc,
    compiledJs: _cj,
    ...cleanDoc
  } = doc as any;
  const serializedDoc = JSON.stringify(cleanDoc);

  const js = `
    (function() {
      const doc = ${serializedDoc};
      const stage = document.getElementById('mg-stage');
      const docW = doc.width || 1920;
      const docH = doc.height || 1080;
      const docDuration = doc.duration || 5.0;

      // 1. Public Code-Authored Runtime Contract
      window.DURATION = ${docDuration.toFixed(1)};
      window.__ready = true;

      // Responsive 1920x1080 stage scaling to fit any preview iframe without clipping
      const viewport = document.getElementById('mg-viewport');
      let lastViewportW = 0;
      let lastViewportH = 0;

      function updateStageScale(explicitW, explicitH) {
        if (!stage) return;
        let vw = (typeof explicitW === 'number' && explicitW > 0) ? explicitW : 0;
        let vh = (typeof explicitH === 'number' && explicitH > 0) ? explicitH : 0;

        if (vw <= 0 || vh <= 0) {
          const rect = viewport ? viewport.getBoundingClientRect() : null;
          vw = (rect && rect.width > 0) ? rect.width : (document.documentElement.clientWidth || window.innerWidth || 0);
          vh = (rect && rect.height > 0) ? rect.height : (document.documentElement.clientHeight || window.innerHeight || 0);
        }

        if (vw <= 0 || vh <= 0) {
          requestAnimationFrame(function() { updateStageScale(); });
          return;
        }

        if (Math.abs(vw - lastViewportW) < 0.5 && Math.abs(vh - lastViewportH) < 0.5) {
          return;
        }
        lastViewportW = vw;
        lastViewportH = vh;

        const s = Math.min(vw / docW, vh / docH);
        const offsetX = (vw - docW * s) / 2;
        const offsetY = (vh - docH * s) / 2;
        stage.style.transform = 'translate(' + offsetX.toFixed(2) + 'px, ' + offsetY.toFixed(2) + 'px) scale(' + s.toFixed(5) + ')';
      }

      window.addEventListener('resize', function() { updateStageScale(); });
      window.addEventListener('DOMContentLoaded', function() { updateStageScale(); });
      window.addEventListener('load', function() { updateStageScale(); });
      if (typeof ResizeObserver !== 'undefined') {
        const ro = new ResizeObserver(function() { updateStageScale(); });
        ro.observe(viewport || document.documentElement);
      }
      updateStageScale();
      requestAnimationFrame(function() { updateStageScale(); });

      // Pure Easing Functions matching evaluator.ts
      const EASING = {
        linear: function(t) { return t; },
        easeInOut: function(t) { return t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t; },
        easeInQuad: function(t) { return t * t; },
        easeOutQuad: function(t) { return t * (2 - t); },
        easeInOutQuad: function(t) { return t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t; },
        easeInCubic: function(t) { return t * t * t; },
        easeOutCubic: function(t) { return (--t) * t * t + 1; },
        easeOutBack: function(t) {
          const c1 = 1.70158;
          const c3 = c1 + 1;
          return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
        },
        easeOutElastic: function(t) {
          if (t === 0) return 0;
          if (t === 1) return 1;
          const c4 = (2 * Math.PI) / 3;
          return Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * c4) + 1;
        }
      };

      function evaluateEasing(name, p) {
        const clamped = Math.max(0, Math.min(1, p));
        const fn = EASING[name] || EASING.easeOutQuad;
        return fn(clamped);
      }

      const elements = doc.elements || [];
      const regions = doc.regions || [];
      const docUsesPixels = elements.some(function(e) {
        return (e.x || 0) > 100 || (e.y || 0) > 100 || (e.width || 0) > 100 || (e.height || 0) > 100;
      });

      function resolveElSpace(el) {
        if (el.coordinateSpace === 'px' || el.coordinateSpace === 'percent') return el.coordinateSpace;
        if ((el.x || 0) > 100 || (el.y || 0) > 100 || (el.width || 0) > 100 || (el.height || 0) > 100) return 'px';
        return docUsesPixels ? 'px' : 'percent';
      }

      function resolveTfSpace(rect, parentSpace, elSpace) {
        if (rect && (rect.coordinateSpace === 'px' || rect.coordinateSpace === 'percent')) return rect.coordinateSpace;
        if (parentSpace === 'px' || parentSpace === 'percent') return parentSpace;
        const hasPx = rect && ((rect.x || 0) > 100 || (rect.y || 0) > 100 || (rect.width || 0) > 100 || (rect.height || 0) > 100);
        if (hasPx) return 'px';
        const hasExplicitPctSize = rect && typeof rect.width === 'number' && typeof rect.height === 'number' && rect.width <= 100 && rect.height <= 100;
        if (hasExplicitPctSize) return 'percent';
        return (elSpace === 'px' || elSpace === 'percent') ? elSpace : (docUsesPixels ? 'px' : 'percent');
      }

      function normRect(rect, space, fb) {
        const rx = (rect && typeof rect.x === 'number') ? (space === 'px' ? rect.x : (rect.x / 100) * docW) : fb.x;
        const ry = (rect && typeof rect.y === 'number') ? (space === 'px' ? rect.y : (rect.y / 100) * docH) : fb.y;
        const rw = (rect && typeof rect.width === 'number') ? (space === 'px' ? rect.width : (rect.width / 100) * docW) : fb.width;
        const rh = (rect && typeof rect.height === 'number') ? (space === 'px' ? rect.height : (rect.height / 100) * docH) : fb.height;
        return { x: rx, y: ry, width: rw, height: rh };
      }

      function normalizeAnimStart(rawStart, animDur, cat, timeSpace, elStart, elDur, hasExplicitStart) {
        const safeDur = Math.max(0.01, Math.min(animDur, elDur));
        const maxLocalStart = Math.max(0, elDur - safeDur);
        if (cat === 'continuous') return 0;
        if (cat === 'exit') {
          if (typeof rawStart !== 'number') return maxLocalStart;
          let relExit = rawStart;
          if (timeSpace === 'scene') {
            relExit = rawStart - elStart;
          } else if (timeSpace !== 'local') {
            if (elStart > 0 && rawStart >= elStart) relExit = rawStart - elStart;
            else if (rawStart >= elDur && docDuration > elDur) relExit = maxLocalStart;
          }
          return Math.max(0, Math.min(relExit, maxLocalStart));
        }
        if (typeof rawStart !== 'number') return 0;
        if (cat === 'entrance' && !hasExplicitStart && Math.abs(rawStart - elStart) < 1e-6) return 0;
        let relStart = rawStart;
        if (timeSpace === 'scene') {
          relStart = rawStart - elStart;
        } else if (timeSpace !== 'local') {
          if (elStart > 0 && rawStart >= elStart) relStart = rawStart - elStart;
        }
        return Math.max(0, Math.min(relStart, maxLocalStart));
      }

      // 2. Deterministic Frame Seek Function (100% parity with evaluateMotionSceneAtTime)
      window.__SEEK_FRAME = function(timeSeconds) {
        const t = Math.max(0, Math.min(docDuration, Number(timeSeconds) || 0));

        // Background Dynamic Camera Push (Parity with Deterministic Canvas Renderer)
        const bgLayer = document.getElementById('mg-bg-layer');
        if (bgLayer) {
          const bgProgress = Math.max(0, Math.min(1, t / Math.max(0.1, docDuration)));
          const bgAnim = '${doc.backgroundAnimation || "subtle-zoom"}';
          if (bgAnim === 'subtle-zoom') {
            const s = (1.0 + 0.05 * bgProgress).toFixed(4);
            bgLayer.style.transform = 'scale(' + s + ')';
          } else if (bgAnim === 'pan-left') {
            const px = (${docW} * 0.03 * (bgProgress - 0.5)).toFixed(2);
            bgLayer.style.transform = 'translateX(' + px + 'px)';
          } else if (bgAnim === 'pan-right') {
            const px = (-${docW} * 0.03 * (bgProgress - 0.5)).toFixed(2);
            bgLayer.style.transform = 'translateX(' + px + 'px)';
          }
        }

        for (let i = 0; i < elements.length; i++) {
          const el = elements[i];
          const elId = 'el_' + el.id.replace(/[^a-zA-Z0-9_-]/g, '_');
          const domEl = document.getElementById(elId);
          if (!domEl) continue;

          const hasExplicitStart = typeof el.startTime === 'number';
          const elStart = hasExplicitStart
            ? el.startTime
            : (typeof el.animation?.entrance?.startTime === 'number' ? el.animation.entrance.startTime : 0);
          const elDur = typeof el.duration === 'number'
            ? el.duration
            : Math.max(0.1, docDuration - elStart);
          const elEnd = elStart + elDur;
          const isSpanningToDocEnd = elEnd >= docDuration - 0.05;
          const isAtOrPastDocEnd = t >= docDuration - 1e-4;

          if (el.hidden || t < elStart || (t >= elEnd && !(isAtOrPastDocEnd && isSpanningToDocEnd))) {
            domEl.style.opacity = '0';
            domEl.style.display = 'none';
            continue;
          }

          const elSpace = resolveElSpace(el);
          const baseGeom = normRect(el, elSpace, { x: 0, y: 0, width: 0, height: 0 });
          let x = baseGeom.x;
          let y = baseGeom.y;
          let width = baseGeom.width;
          let height = baseGeom.height;
          let borderRadius = typeof el.borderRadius === 'number' ? el.borderRadius : undefined;

          const localTime = Math.max(0, Math.min(elDur, t - elStart));
          let scale = (typeof el.scale === 'number') ? el.scale : 1.0;
          let rotation = (typeof el.rotation === 'number') ? el.rotation : 0;
          let opacity = (typeof el.opacity === 'number') ? el.opacity : 1.0;
          let progress = (typeof el.progressValue === 'number') ? el.progressValue : (el.progressPercent || 0);
          let highlightProgress = 0;
          let panZoomScale = 1.0;
          let panZoomOffsetX = 0;
          let panZoomOffsetY = 0;
          let wipeDirection = null;
          let wipeProgress = 1.0;

          // A. Transform Animation
          let activeTf = el.transformAnimation;
          if (!activeTf && el.regionId && regions.length > 0) {
            for (let rIdx = 0; rIdx < regions.length; rIdx++) {
              if (regions[rIdx].id === el.regionId && regions[rIdx].transformAnimation) {
                activeTf = regions[rIdx].transformAnimation;
                break;
              }
            }
          }

          if (activeTf) {
            const tf = activeTf;
            const tfDur = Math.max(0.01, tf.duration || 0.8);
            const tfStart = normalizeAnimStart(
              tf.startTime,
              tfDur,
              'transform',
              tf.timeSpace,
              elStart,
              elDur,
              hasExplicitStart
            );
            const tfEnd = tfStart + tfDur;
            const tfEasing = tf.easing || 'easeInOutQuad';

            const fromGeom = normRect(tf.from || {}, resolveTfSpace(tf.from || {}, tf.coordinateSpace, elSpace), { x: x, y: y, width: width, height: height });
            const toGeom = normRect(tf.to || {}, resolveTfSpace(tf.to || {}, tf.coordinateSpace, elSpace), fromGeom);
            const fromR = (tf.from && typeof tf.from.borderRadius === 'number') ? tf.from.borderRadius : (borderRadius || 0);
            const toR = (tf.to && typeof tf.to.borderRadius === 'number') ? tf.to.borderRadius : (borderRadius !== undefined ? borderRadius : fromR);

            if (localTime <= tfStart) {
              x = fromGeom.x; y = fromGeom.y; width = fromGeom.width; height = fromGeom.height; borderRadius = fromR;
              if (tf.from && typeof tf.from.scale === 'number') scale = tf.from.scale;
              if (tf.from && typeof tf.from.opacity === 'number') opacity = tf.from.opacity;
            } else if (localTime < tfEnd) {
              const p = evaluateEasing(tfEasing, (localTime - tfStart) / tfDur);
              x = fromGeom.x + (toGeom.x - fromGeom.x) * p;
              y = fromGeom.y + (toGeom.y - fromGeom.y) * p;
              width = fromGeom.width + (toGeom.width - fromGeom.width) * p;
              height = fromGeom.height + (toGeom.height - fromGeom.height) * p;
              borderRadius = fromR + (toR - fromR) * p;
              if (tf.from && typeof tf.from.scale === 'number' && tf.to && typeof tf.to.scale === 'number') {
                scale = tf.from.scale + (tf.to.scale - tf.from.scale) * p;
              }
              if (tf.from && typeof tf.from.opacity === 'number' && tf.to && typeof tf.to.opacity === 'number') {
                opacity = tf.from.opacity + (tf.to.opacity - tf.from.opacity) * p;
              }
            } else {
              x = toGeom.x; y = toGeom.y; width = toGeom.width; height = toGeom.height; borderRadius = toR;
              if (tf.to && typeof tf.to.scale === 'number') scale = tf.to.scale;
              if (tf.to && typeof tf.to.opacity === 'number') opacity = tf.to.opacity;
            }
          }

          // B. Ken Burns Pan & Zoom
          if (el.panZoom) {
            const pz = el.panZoom;
            const normP = Math.max(0, Math.min(1, localTime / Math.max(0.1, elDur)));
            panZoomScale = pz.startScale + (pz.endScale - pz.startScale) * normP;
            if (typeof pz.startX === 'number' && typeof pz.endX === 'number') {
              panZoomOffsetX = (pz.startX + (pz.endX - pz.startX) * normP) * (docW / 100);
            }
            if (typeof pz.startY === 'number' && typeof pz.endY === 'number') {
              panZoomOffsetY = (pz.startY + (pz.endY - pz.startY) * normP) * (docH / 100);
            }
          }

          // C. Build Normalized Animation List
          const animList = [];
          if (Array.isArray(el.animations)) {
            for (let k = 0; k < el.animations.length; k++) {
              const rawA = el.animations[k];
              const aDur = Math.max(0.01, rawA.duration || 0.5);
              const aCat = (rawA.type === 'exit' || rawA.type === 'continuous' || rawA.type === 'transform') ? rawA.type : 'entrance';
              animList.push({
                preset: rawA.preset || rawA.type,
                startTime: normalizeAnimStart(rawA.startTime, aDur, aCat, rawA.timeSpace, elStart, elDur, hasExplicitStart),
                duration: aDur,
                easing: rawA.easing || 'easeOutQuad',
                intensity: rawA.intensity,
                params: rawA.params || rawA
              });
            }
          }
          if (el.animation) {
            if (el.animation.entrance) {
              const entDur = Math.max(0.01, el.animation.entrance.duration || 0.5);
              animList.push({
                preset: el.animation.entrance.type,
                startTime: normalizeAnimStart(el.animation.entrance.startTime, entDur, 'entrance', el.animation.entrance.timeSpace, elStart, elDur, hasExplicitStart),
                duration: entDur,
                easing: el.animation.entrance.easing || 'easeOutQuad',
                params: el.animation.entrance
              });
            }
            if (el.animation.continuous) {
              animList.push({
                preset: el.animation.continuous.type,
                startTime: 0,
                duration: el.animation.continuous.duration || 2.0,
                intensity: el.animation.continuous.intensity || 1.0,
                params: el.animation.continuous
              });
            }
            if (el.animation.exit) {
              const exDur = Math.max(0.01, el.animation.exit.duration || 0.4);
              animList.push({
                preset: el.animation.exit.type || 'fade_out',
                startTime: normalizeAnimStart(el.animation.exit.startTime, exDur, 'exit', el.animation.exit.timeSpace, elStart, elDur, hasExplicitStart),
                duration: exDur,
                easing: el.animation.exit.easing || 'easeInQuad',
                params: el.animation.exit
              });
            }
          }

          const isCounter = el.type === 'counter';
          const cStart = el.startValue !== undefined ? el.startValue : (el.counterStart || 0);
          const cEnd = el.endValue !== undefined ? el.endValue : (el.counterEnd || 100);
          const decimals = el.decimals !== undefined ? el.decimals : (el.counterDecimals || 0);
          const baseOpacity = (typeof el.opacity === 'number') ? el.opacity : 1.0;

          // D. Evaluate Animations Deterministically
          for (let a = 0; a < animList.length; a++) {
            const anim = animList[a];
            const preset = (anim.preset || '').toString().toLowerCase();
            const aStart = anim.startTime || 0;
            const aDuration = Math.max(0.01, anim.duration || 0.5);
            const aEnd = aStart + aDuration;
            const rawP = Math.max(0, Math.min(1, (localTime - aStart) / aDuration));
            const p = evaluateEasing(anim.easing || 'easeOutQuad', rawP);

            switch (preset) {
              case 'fade':
              case 'fade_in':
                if (localTime >= aStart) opacity = Math.max(0.2, p) * baseOpacity;
                else opacity = 0;
                break;
              case 'fade_out':
                if (localTime >= aStart) opacity = (1 - p) * baseOpacity;
                break;
              case 'pop':
              case 'pop_in':
              case 'scale_up': {
                const sStart = (anim.params && typeof anim.params.scaleStart === 'number') ? anim.params.scaleStart : 0.8;
                if (localTime < aStart) { scale = sStart; opacity = 0; }
                else if (localTime <= aEnd) { scale = sStart + (1 - sStart) * p; opacity = Math.min(1, Math.max(0.35, p * 1.5)) * baseOpacity; }
                break;
              }
              case 'scale_down': {
                const sEnd = (anim.params && typeof anim.params.scaleEnd === 'number') ? anim.params.scaleEnd : 0.8;
                if (localTime >= aStart) scale = 1 - (1 - sEnd) * p;
                break;
              }
              case 'bounce_in':
                if (localTime < aStart) { scale = 0; opacity = 0; }
                else { scale = evaluateEasing('easeOutElastic', rawP); opacity = Math.min(1, rawP * 2) * baseOpacity; }
                break;
              case 'overshoot_in':
                if (localTime < aStart) { scale = 0.6; opacity = 0; }
                else { scale = 0.6 + 0.4 * evaluateEasing('easeOutBack', rawP); opacity = Math.min(1, rawP * 1.5) * baseOpacity; }
                break;
              case 'badge_drop': {
                const dropDist = docH * 0.12;
                if (localTime < aStart) { y -= dropDist; opacity = 0; }
                else { y -= (1 - evaluateEasing('easeOutBack', rawP)) * dropDist; opacity = Math.min(1, rawP * 2) * baseOpacity; }
                break;
              }
              case 'slideup':
              case 'slide_in_up': {
                const dist = (anim.params && anim.params.distance) || (docH * 0.15);
                if (localTime < aStart) { y += dist; opacity = 0; }
                else if (localTime <= aEnd) { y += (1 - p) * dist; opacity = Math.min(1, Math.max(0.35, p * 1.25)) * baseOpacity; }
                break;
              }
              case 'slidedown':
              case 'slide_in_down': {
                const dist = (anim.params && anim.params.distance) || (docH * 0.15);
                if (localTime < aStart) { y -= dist; opacity = 0; }
                else if (localTime <= aEnd) { y -= (1 - p) * dist; opacity = Math.min(1, Math.max(0.35, p * 1.25)) * baseOpacity; }
                break;
              }
              case 'slideleft':
              case 'slide_in_left': {
                const dist = (anim.params && anim.params.distance) || (docW * 0.2);
                if (localTime < aStart) { x -= dist; opacity = 0; }
                else if (localTime <= aEnd) { x -= (1 - p) * dist; opacity = Math.min(1, Math.max(0.35, p * 1.25)) * baseOpacity; }
                break;
              }
              case 'slideright':
              case 'slide_in_right': {
                const dist = (anim.params && anim.params.distance) || (docW * 0.2);
                if (localTime < aStart) { x -= dist; opacity = 0; }
                else if (localTime <= aEnd) { x -= (1 - p) * dist; opacity = Math.min(1, Math.max(0.35, p * 1.25)) * baseOpacity; }
                break;
              }
              case 'slide_out_up':
                if (localTime >= aStart) { y -= p * (docH * 0.2); opacity = (1 - p) * baseOpacity; }
                break;
              case 'slide_out_down':
                if (localTime >= aStart) { y += p * (docH * 0.2); opacity = (1 - p) * baseOpacity; }
                break;
              case 'slide_out_left':
                if (localTime >= aStart) { x -= p * (docW * 0.25); opacity = (1 - p) * baseOpacity; }
                break;
              case 'slide_out_right':
                if (localTime >= aStart) { x -= p * (docW * 0.25); opacity = (1 - p) * baseOpacity; }
                break;
              case 'scalex':
              case 'divider_draw':
                if (localTime < aStart) {
                  opacity = 0;
                  progress = 0;
                  if (el.type !== 'progress_bar' && el.type !== 'progressBar') width = 0;
                } else if (localTime <= aEnd) {
                  opacity = baseOpacity;
                  progress = (el.progressValue || 100) * p;
                  if (el.type !== 'progress_bar' && el.type !== 'progressBar') {
                    const fullW = width;
                    width = Math.max(0, fullW * p);
                    if (anim.params && anim.params.direction === 'right') x += (fullW - width);
                    else if (anim.params && anim.params.direction === 'center') x += (fullW - width) / 2;
                  }
                } else {
                  progress = el.progressValue || 100;
                }
                break;
              case 'scaley':
                if (localTime < aStart) opacity = 0;
                else if (localTime <= aEnd) { scale = p; opacity = baseOpacity; }
                break;
              case 'count_up':
                if (isCounter) {
                  const valEl = document.getElementById(elId + '_val');
                  if (valEl) valEl.textContent = (cStart + (cEnd - cStart) * p).toFixed(decimals);
                }
                break;
              case 'progress_fill':
                progress = (el.progressValue || el.progressPercent || 100) * p;
                break;
              case 'float': {
                const fFreq = 1.0 / Math.max(0.1, anim.duration || 4.0);
                const fAmp = anim.intensity || (anim.params && anim.params.intensity) || 8;
                y += Math.sin(localTime * fFreq * 2 * Math.PI) * fAmp;
                break;
              }
              case 'float_tilt': {
                const ftFreq = 1.0 / Math.max(0.1, anim.duration || 4.5);
                const ftAmp = anim.intensity || (anim.params && anim.params.intensity) || 10;
                y += Math.sin(localTime * ftFreq * 2 * Math.PI) * ftAmp;
                rotation += Math.cos(localTime * ftFreq * 2 * Math.PI) * 2.0;
                break;
              }
              case 'pulse': {
                const pFreq = 1.0 / Math.max(0.1, anim.duration || 2.5);
                const pInt = anim.intensity || (anim.params && anim.params.intensity) || 1.05;
                const pDelta = pInt - 1.0;
                scale += Math.sin(localTime * pFreq * 2 * Math.PI) * pDelta;
                break;
              }
              case 'glow_pulse': {
                const gpFreq = 1.0 / Math.max(0.1, anim.duration || 2.0);
                opacity = Math.max(0.6, baseOpacity + Math.sin(localTime * gpFreq * 2 * Math.PI) * 0.2);
                break;
              }
              case 'shimmer_sweep': {
                const shDur = Math.max(0.5, anim.duration || 3.0);
                highlightProgress = (localTime % shDur) / shDur;
                break;
              }
              case 'text_highlight_sweep':
                if (localTime < aStart) { opacity = 0; highlightProgress = 0; }
                else {
                  opacity = Math.min(1, Math.max(0.35, p * 1.5)) * baseOpacity;
                  highlightProgress = p;
                }
                break;
              case 'pip_enter':
                if (localTime < aStart) { scale = 0; opacity = 0; }
                else { scale = p; opacity = Math.min(1, rawP * 1.5) * baseOpacity; }
                break;
              case 'wipe_reveal_left':
                wipeDirection = 'left'; wipeProgress = p;
                break;
              case 'curtain_reveal':
                wipeDirection = 'center_x'; wipeProgress = p;
                break;
              case 'wipe_reveal_right':
                wipeDirection = 'right'; wipeProgress = p;
                break;
              case 'wipe_reveal_down':
                wipeDirection = 'down'; wipeProgress = p;
                break;
              case 'wipe_reveal_up':
                wipeDirection = 'up'; wipeProgress = p;
                break;
              case 'typewriter_reveal': {
                const rawTxt = String(el.content !== undefined ? el.content : (el.text || ''));
                const txtEl = document.getElementById(elId + '_txt');
                if (txtEl && rawTxt.length > 0 && rawTxt.length <= 96) {
                  const twP = evaluateEasing(anim.easing || 'linear', rawP);
                  if (localTime < aStart) {
                    txtEl.textContent = '';
                  } else if (rawP < 1) {
                    if (/[\u0600-\u06FF]/.test(rawTxt)) {
                      const toks = rawTxt.match(/\S+\s*/g) || [rawTxt];
                      txtEl.textContent = toks.slice(0, Math.max(0, Math.round(twP * toks.length))).join('');
                    } else {
                      txtEl.textContent = rawTxt.slice(0, Math.max(0, Math.round(twP * rawTxt.length)));
                    }
                  } else {
                    txtEl.textContent = rawTxt;
                  }
                } else {
                  wipeDirection = /[\u0600-\u06FF]/.test(rawTxt) ? 'right' : 'left';
                  wipeProgress = localTime < aStart ? 0 : p;
                }
                break;
              }
              case 'glitch_out': {
                if (localTime >= aStart) {
                  const fIdx = Math.round(t * 30);
                  const n1 = ((Math.sin(fIdx * 12.9898 + 19 * 78.233) * 43758.5453) % 1 + 1) % 1 * 2 - 1;
                  const n2 = ((Math.sin(fIdx * 12.9898 + 37 * 78.233) * 43758.5453) % 1 + 1) % 1 * 2 - 1;
                  const n3 = ((Math.sin(fIdx * 12.9898 + 53 * 78.233) * 43758.5453) % 1 + 1) % 1 * 2 - 1;
                  x += n1 * 28 * p;
                  y += n2 * 6 * p;
                  opacity *= Math.max(0, (1 - Math.pow(p, 1.8)) * (n3 > 0.35 ? 0.45 : 1));
                }
                break;
              }
              case 'glitch_jitter': {
                const gDur = Math.max(0.05, anim.duration || 1.0);
                const cyc = (localTime % gDur) / gDur;
                const beats = anim.params && anim.params.beatTimesSec;
                const active = Array.isArray(beats)
                  ? beats.some(function(b) { return t >= b - 0.04 && t <= b + 0.28; })
                  : cyc < 0.16;
                if (active) {
                  const fIdx = Math.round(t * 30);
                  const amp = anim.intensity || (anim.params && anim.params.intensity) || 10;
                  const n1 = ((Math.sin(fIdx * 12.9898 + 7 * 78.233) * 43758.5453) % 1 + 1) % 1 * 2 - 1;
                  const n2 = ((Math.sin(fIdx * 12.9898 + 11 * 78.233) * 43758.5453) % 1 + 1) % 1 * 2 - 1;
                  x += n1 * amp;
                  y += n2 * Math.max(2, amp * 0.25);
                }
                break;
              }
              case 'strobe_flash': {
                const wS = (anim.params && anim.params.windowStartSec) || 0;
                const wE = (anim.params && typeof anim.params.windowEndSec === 'number') ? anim.params.windowEndSec : 1e9;
                if (t >= wS && t <= wE) {
                  const freq = (anim.params && anim.params.frequencyHz) || 7.5;
                  const step = Math.floor(t * freq * 2);
                  const minO = (anim.params && typeof anim.params.minOpacity === 'number') ? anim.params.minOpacity : 0.08;
                  const maxO = (anim.params && typeof anim.params.maxOpacity === 'number') ? anim.params.maxOpacity : 0.9;
                  opacity *= (step % 2 === 0 ? maxO : minO);
                } else {
                  opacity *= (anim.params && typeof anim.params.idleOpacity === 'number') ? anim.params.idleOpacity : 0;
                }
                break;
              }
              case 'scanline_sweep': {
                const scDur = Math.max(0.1, anim.duration || 3.0);
                const scRange = (anim.params && anim.params.sweepRangePx) || 980;
                y += Math.round(((localTime % scDur) / scDur) * scRange);
                break;
              }
              case 'breathing_glow': {
                const bgDur = Math.max(0.1, anim.duration || 3.0);
                const cyc = (localTime % bgDur) / bgDur;
                const bInt = anim.intensity || (anim.params && anim.params.intensity) || 1.0;
                scale *= 1 + Math.sin(cyc * Math.PI * 2) * 0.028 * bInt;
                const minO = (anim.params && typeof anim.params.minOpacity === 'number') ? anim.params.minOpacity : 0.72;
                const maxO = (anim.params && typeof anim.params.maxOpacity === 'number') ? anim.params.maxOpacity : 1.0;
                opacity *= minO + (0.5 + 0.5 * Math.sin(cyc * Math.PI * 2)) * (maxO - minO);
                break;
              }
            }

            if (isCounter && (preset === 'pop' || preset === 'pop_in' || preset === 'fade' || preset === 'fade_in' || preset === 'scale_up')) {
              const valEl = document.getElementById(elId + '_val');
              if (valEl) valEl.textContent = (cStart + (cEnd - cStart) * p).toFixed(decimals);
            }
          }

          // E. Keyframe Interpolation (Deterministic parity with evaluator.ts)
          if (Array.isArray(el.keyframes) && el.keyframes.length > 0) {
            const sortedKfs = el.keyframes.slice().sort(function(a, b) { return a.time - b.time; });
            const scaleFactorX = elSpace === 'percent' ? docW / 100 : 1;
            const scaleFactorY = elSpace === 'percent' ? docH / 100 : 1;

            if (t <= sortedKfs[0].time) {
              const kf = sortedKfs[0];
              if (typeof kf.x === 'number') x = kf.x * scaleFactorX;
              if (typeof kf.y === 'number') y = kf.y * scaleFactorY;
              if (typeof kf.width === 'number') width = kf.width * scaleFactorX;
              if (typeof kf.height === 'number') height = kf.height * scaleFactorY;
              if (typeof kf.scale === 'number') scale = kf.scale;
              if (typeof kf.rotation === 'number') rotation = kf.rotation;
              if (typeof kf.opacity === 'number') opacity = kf.opacity;
            } else if (t >= sortedKfs[sortedKfs.length - 1].time) {
              const kf = sortedKfs[sortedKfs.length - 1];
              if (typeof kf.x === 'number') x = kf.x * scaleFactorX;
              if (typeof kf.y === 'number') y = kf.y * scaleFactorY;
              if (typeof kf.width === 'number') width = kf.width * scaleFactorX;
              if (typeof kf.height === 'number') height = kf.height * scaleFactorY;
              if (typeof kf.scale === 'number') scale = kf.scale;
              if (typeof kf.rotation === 'number') rotation = kf.rotation;
              if (typeof kf.opacity === 'number') opacity = kf.opacity;
            } else {
              for (let ki = 0; ki < sortedKfs.length - 1; ki++) {
                const kfA = sortedKfs[ki];
                const kfB = sortedKfs[ki + 1];
                if (t >= kfA.time && t <= kfB.time) {
                  const segDur = Math.max(0.0001, kfB.time - kfA.time);
                  const rawP = (t - kfA.time) / segDur;
                  const easedP = evaluateEasing(kfB.easing || kfA.easing || 'easeInOutQuad', rawP);

                  if (typeof kfA.x === 'number' && typeof kfB.x === 'number') {
                    const ax = kfA.x * scaleFactorX;
                    const bx = kfB.x * scaleFactorX;
                    x = ax + (bx - ax) * easedP;
                  }
                  if (typeof kfA.y === 'number' && typeof kfB.y === 'number') {
                    const ay = kfA.y * scaleFactorY;
                    const by = kfB.y * scaleFactorY;
                    y = ay + (by - ay) * easedP;
                  }
                  if (typeof kfA.width === 'number' && typeof kfB.width === 'number') {
                    const aw = kfA.width * scaleFactorX;
                    const bw = kfB.width * scaleFactorX;
                    width = aw + (bw - aw) * easedP;
                  }
                  if (typeof kfA.height === 'number' && typeof kfB.height === 'number') {
                    const ah = kfA.height * scaleFactorY;
                    const bh = kfB.height * scaleFactorY;
                    height = ah + (bh - ah) * easedP;
                  }
                  if (typeof kfA.scale === 'number' && typeof kfB.scale === 'number') {
                    scale = kfA.scale + (kfB.scale - kfA.scale) * easedP;
                  }
                  if (typeof kfA.rotation === 'number' && typeof kfB.rotation === 'number') {
                    rotation = kfA.rotation + (kfB.rotation - kfA.rotation) * easedP;
                  }
                  if (typeof kfA.opacity === 'number' && typeof kfB.opacity === 'number') {
                    opacity = kfA.opacity + (kfB.opacity - kfA.opacity) * easedP;
                  }
                  break;
                }
              }
            }
          }

          if (opacity <= 0.001) {
            domEl.style.opacity = '0';
            domEl.style.display = 'none';
            continue;
          }

          domEl.style.display = 'flex';
          domEl.style.left = x.toFixed(2) + 'px';
          domEl.style.top = y.toFixed(2) + 'px';
          domEl.style.width = width.toFixed(2) + 'px';
          domEl.style.height = height.toFixed(2) + 'px';
          if (borderRadius !== undefined) {
            domEl.style.borderRadius = borderRadius.toFixed(2) + 'px';
          }
          domEl.style.opacity = Math.max(0, Math.min(1, opacity)).toFixed(4);
          domEl.style.transform = 'scale(' + scale.toFixed(4) + ') rotate(' + rotation.toFixed(2) + 'deg)';

          if (wipeDirection && wipeProgress < 0.999) {
            const wpPct = (1 - Math.max(0, Math.min(1, wipeProgress))) * 100;
            if (wipeDirection === 'left') domEl.style.clipPath = 'inset(0 ' + wpPct.toFixed(1) + '% 0 0)';
            else if (wipeDirection === 'right') domEl.style.clipPath = 'inset(0 0 0 ' + wpPct.toFixed(1) + '%)';
            else if (wipeDirection === 'down') domEl.style.clipPath = 'inset(0 0 ' + wpPct.toFixed(1) + '% 0)';
            else if (wipeDirection === 'up') domEl.style.clipPath = 'inset(' + wpPct.toFixed(1) + '% 0 0 0)';
            else if (wipeDirection === 'center_x') domEl.style.clipPath = 'inset(0 ' + (wpPct * 0.5).toFixed(1) + '% 0 ' + (wpPct * 0.5).toFixed(1) + '%)';
          } else {
            domEl.style.clipPath = 'none';
          }

          // Progress bar fill update
          if (el.type === 'progress_bar' || el.type === 'progressBar') {
            const fillEl = document.getElementById(elId + '_fill');
            if (fillEl) {
              fillEl.style.width = Math.max(0, Math.min(100, progress)).toFixed(1) + '%';
            }
          }

          // Keyword highlight sweep update
          const hlEl = document.getElementById(elId + '_hl');
          if (hlEl) {
            hlEl.style.width = (Math.max(0, Math.min(1, highlightProgress)) * 100).toFixed(1) + '%';
          }

          // Media Pan & Zoom update
          if (el.type === 'image' || el.type === 'video') {
            const imgEl = document.getElementById(elId + '_img');
            if (imgEl) {
              if (panZoomScale !== 1.0 || panZoomOffsetX !== 0 || panZoomOffsetY !== 0) {
                imgEl.style.transform = 'scale(' + panZoomScale.toFixed(4) + ') translate(' + panZoomOffsetX.toFixed(2) + 'px, ' + panZoomOffsetY.toFixed(2) + 'px)';
              } else {
                imgEl.style.transform = 'none';
              }
            }
          }
        }
      };

      // 3. Official Public Contract Alias
      window.renderFrame = function(timeSeconds) {
        window.__SEEK_FRAME(timeSeconds);
      };

      // 4. Deterministic Media Lifecycle & COEP Sandbox Parity
      const mediaState = {};
      const explicitlyFailedUrls = {};
      const initialTime = (typeof window.__INITIAL_TIME === 'number' && !isNaN(window.__INITIAL_TIME)) ? window.__INITIAL_TIME : 0;
      let isPlaying = false;
      let playStartTime = 0;
      let playbackRate = 1.0;
      let currentPlayTime = initialTime;
      let animFrameId = null;

      function setMediaElementDisplay(elId, state) {
        const imgEl = document.getElementById(elId + '_img');
        const wfEl = document.getElementById(elId + '_wf');
        if (state === 'ready') {
          if (imgEl) {
            imgEl.style.display = 'block';
            imgEl.style.visibility = 'visible';
          }
          if (wfEl) wfEl.style.display = 'none';
        } else if (state === 'loading') {
          if (imgEl) {
            imgEl.style.display = 'block';
            imgEl.style.visibility = 'hidden';
          }
          if (wfEl) wfEl.style.display = 'none';
        } else {
          if (imgEl) {
            imgEl.style.display = 'none';
            imgEl.style.visibility = 'hidden';
          }
          if (wfEl) wfEl.style.display = 'flex';
        }
      }

      function areAllMediaSettled() {
        for (let i = 0; i < elements.length; i++) {
          const el = elements[i];
          if (el.type !== 'image' && el.type !== 'video') continue;
          const elId = 'el_' + el.id.replace(/[^a-zA-Z0-9_-]/g, '_');
          const imgEl = document.getElementById(elId + '_img');
          if (!imgEl) continue;
          const canonicalSrc = imgEl.getAttribute('data-canonical-src') || '';
          if (canonicalSrc && mediaState[elId] !== 'ready' && mediaState[elId] !== 'error') {
            return false;
          }
        }
        return true;
      }

      function notifyHostReady() {
        try {
          window.parent.postMessage(
            {
              type: 'MG_READY',
              sceneId: doc.id,
              duration: window.DURATION,
              mediaReady: areAllMediaSettled()
            },
            '*'
          );
        } catch (err) {}
      }

      function markMediaDecodedAndReady(elId, imgEl) {
        const finalize = function() {
          mediaState[elId] = 'ready';
          setMediaElementDisplay(elId, 'ready');
          window.renderFrame(currentPlayTime);
          notifyHostReady();
        };
        if (imgEl && typeof imgEl.decode === 'function') {
          imgEl.decode().then(finalize, finalize);
        } else {
          finalize();
        }
      }

      function bindMediaListeners(elId, imgEl) {
        if (!imgEl || imgEl.getAttribute('data-bound') === '1') return;
        imgEl.setAttribute('data-bound', '1');

        imgEl.addEventListener('load', function() {
          if (imgEl.naturalWidth > 0 || imgEl.width > 0) {
            markMediaDecodedAndReady(elId, imgEl);
          }
        });

        imgEl.addEventListener('error', function() {
          const canonicalSrc = imgEl.getAttribute('data-canonical-src') || '';
          const currentSrc = imgEl.getAttribute('src') || '';
          if (
            window.__AWAIT_HOST_MEDIA &&
            canonicalSrc.indexOf('/') === 0 &&
            !explicitlyFailedUrls[canonicalSrc] &&
            (!currentSrc || currentSrc === canonicalSrc)
          ) {
            mediaState[elId] = 'loading';
            setMediaElementDisplay(elId, 'loading');
            return;
          }
          mediaState[elId] = 'error';
          setMediaElementDisplay(elId, 'error');
          notifyHostReady();
        });
      }

      function applyResolvedMediaMap(mediaMap, failedUrls) {
        if (Array.isArray(failedUrls)) {
          for (let f = 0; f < failedUrls.length; f++) {
            if (typeof failedUrls[f] === 'string') {
              explicitlyFailedUrls[failedUrls[f]] = true;
            }
          }
        }

        for (let i = 0; i < elements.length; i++) {
          const el = elements[i];
          if (el.type !== 'image' && el.type !== 'video' && !el.mediaUrl) continue;
          const elId = 'el_' + el.id.replace(/[^a-zA-Z0-9_-]/g, '_');
          const imgEl = document.getElementById(elId + '_img');
          if (!imgEl) continue;

          bindMediaListeners(elId, imgEl);
          const canonicalSrc = imgEl.getAttribute('data-canonical-src') || '';
          const resolvedSrc = (mediaMap && typeof mediaMap === 'object')
            ? (mediaMap[canonicalSrc] || mediaMap[el.id] || null)
            : null;

          if (resolvedSrc) {
            delete explicitlyFailedUrls[canonicalSrc];
            if (imgEl.getAttribute('src') !== resolvedSrc) {
              mediaState[elId] = 'loading';
              setMediaElementDisplay(elId, 'loading');
              imgEl.setAttribute('src', resolvedSrc);
            }
            if (imgEl.complete && (imgEl.naturalWidth > 0 || imgEl.width > 0)) {
              markMediaDecodedAndReady(elId, imgEl);
            }
          } else if (canonicalSrc && explicitlyFailedUrls[canonicalSrc] && mediaState[elId] !== 'ready') {
            mediaState[elId] = 'error';
            setMediaElementDisplay(elId, 'error');
          }
        }
      }

      // Initialize media elements before first frame
      for (let i = 0; i < elements.length; i++) {
        const el = elements[i];
        if (el.type !== 'image' && el.type !== 'video' && !el.mediaUrl) continue;
        const elId = 'el_' + el.id.replace(/[^a-zA-Z0-9_-]/g, '_');
        const imgEl = document.getElementById(elId + '_img');
        if (!imgEl) continue;
        bindMediaListeners(elId, imgEl);
        const currentSrc = imgEl.getAttribute('src') || '';
        if (currentSrc && imgEl.complete && (imgEl.naturalWidth > 0 || imgEl.width > 0)) {
          mediaState[elId] = 'ready';
          setMediaElementDisplay(elId, 'ready');
        } else {
          mediaState[elId] = 'loading';
          setMediaElementDisplay(elId, 'loading');
        }
      }

      if (window.__INITIAL_MEDIA_MAP || window.__INITIAL_FAILED_URLS) {
        applyResolvedMediaMap(window.__INITIAL_MEDIA_MAP, window.__INITIAL_FAILED_URLS);
      }

      // 5. Playback & Studio PostMessage Interface
      function notifyTimeUpdate() {
        try {
          window.parent.postMessage(
            {
              type: 'MG_TIME_UPDATE',
              sceneId: doc.id,
              time: currentPlayTime,
              duration: docDuration,
              isPlaying: isPlaying
            },
            '*'
          );
        } catch (err) {}
      }

      function tick(now) {
        if (!isPlaying) return;
        if (!playStartTime) playStartTime = now;
        const delta = ((now - playStartTime) / 1000) * playbackRate;
        playStartTime = now;
        currentPlayTime += delta;
        if (currentPlayTime >= docDuration) {
          currentPlayTime = docDuration;
          isPlaying = false;
          window.renderFrame(docDuration);
          notifyTimeUpdate();
          return;
        }
        window.renderFrame(currentPlayTime);
        notifyTimeUpdate();
        animFrameId = requestAnimationFrame(tick);
      }

      window.addEventListener('message', function(event) {
        if (!event.data || typeof event.data !== 'object') return;
        if (event.data.mediaMap || event.data.failedUrls) {
          applyResolvedMediaMap(event.data.mediaMap, event.data.failedUrls);
        }
        if (event.data.type === 'UPDATE_MEDIA') {
          if (typeof event.data.time === 'number') {
            currentPlayTime = event.data.time;
          }
          window.renderFrame(currentPlayTime);
        } else if (event.data.type === 'RESIZE') {
          updateStageScale(event.data.viewportWidth, event.data.viewportHeight);
        } else if (event.data.type === 'SEEK' && typeof event.data.time === 'number') {
          currentPlayTime = event.data.time;
          if (event.data.viewportWidth > 0 && event.data.viewportHeight > 0) {
            updateStageScale(event.data.viewportWidth, event.data.viewportHeight);
          } else if (lastViewportW <= 0 || lastViewportH <= 0) {
            updateStageScale();
          }
          window.renderFrame(event.data.time);
        } else if (event.data.type === 'PLAY') {
          playbackRate = event.data.playbackRate || 1.0;
          if (currentPlayTime >= docDuration - 0.01) {
            currentPlayTime = 0;
          }
          if (!isPlaying) {
            isPlaying = true;
            playStartTime = performance.now();
            if (animFrameId) cancelAnimationFrame(animFrameId);
            animFrameId = requestAnimationFrame(tick);
          }
        } else if (event.data.type === 'PAUSE') {
          isPlaying = false;
          if (animFrameId) {
            cancelAnimationFrame(animFrameId);
            animFrameId = null;
          }
        }
      });

      // Initial render at initialTime and notify parent host of readiness
      window.renderFrame(currentPlayTime);
      notifyHostReady();
    })();
  `;

  const fullDocument = `<!DOCTYPE html>
<html lang="ar" dir="ltr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(doc.name)}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;800;900&family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&family=Inter:wght@400;600;700;800&family=JetBrains+Mono:wght@500;700;800&family=Outfit:wght@400;600;700;800&family=Space+Grotesk:wght@500;700&display=swap" rel="stylesheet">
  <style>
${css}
  </style>
</head>
<body>
  <div id="mg-viewport">
    <div id="mg-stage">
      <div id="mg-bg-layer"></div>
${elementsHtml}
    </div>
  </div>
  <script>
${js}
  </script>
</body>
</html>`;

  return {
    html: `<div id="mg-viewport">\n  <div id="mg-stage">\n    <div id="mg-bg-layer"></div>\n${elementsHtml}\n  </div>\n</div>`,
    css: css.trim(),
    js: js.trim(),
    fullDocument,
    fullHtml: fullDocument,
    warnings,
  };
}

function normalizeMotionMediaUrl(val: unknown): string | undefined {
  if (typeof val !== 'string' || val.trim().length === 0) return undefined;
  const s = val.trim();
  if (s.startsWith('blob:') || s.startsWith('data:') || s.startsWith('/api/')) {
    return s;
  }
  if (s.startsWith('/') && !s.startsWith('//')) {
    return s;
  }
  if (s.startsWith('http://') || s.startsWith('https://')) {
    return `/api/asset-proxy?url=${encodeURIComponent(s)}`;
  }
  if (
    s.startsWith('voicestudio/') ||
    s.startsWith('studio-uploads/') ||
    s.startsWith('uploads/') ||
    s.startsWith('projects/') ||
    /^[a-f0-9-]{36}(\.[a-zA-Z0-9]+)?$/i.test(s) ||
    /\.(jpg|jpeg|png|webp|gif|mp4|webm|mov)(\?.*)?$/i.test(s)
  ) {
    const fullWasabi = `https://s3.eu-south-1.wasabisys.com/voicestudio/${s.replace(/^\/+/, '')}`;
    return `/api/asset-proxy?url=${encodeURIComponent(fullWasabi)}`;
  }
  return undefined;
}

function resolveCanonicalMediaUrl(el: any): string | undefined {
  if (!el || typeof el !== 'object') return undefined;
  const candidates = [el.src, el.mediaUrl, el.url, el.content];
  for (const candidate of candidates) {
    const normalized = normalizeMotionMediaUrl(candidate);
    if (normalized) {
      return normalized;
    }
  }
  return undefined;
}

function buildWireframeFallbackHtml(_elId: string): string {
  return `
    <div class="mg-wf-header">
      <span class="mg-wf-dot" style="background: #EF4444;"></span>
      <span class="mg-wf-dot" style="background: #F59E0B;"></span>
      <span class="mg-wf-dot" style="background: #10B981;"></span>
      <div class="mg-wf-url"></div>
    </div>
    <div class="mg-wf-body">
      <div class="mg-wf-sidebar">
        <div class="mg-wf-nav-item"></div>
        <div class="mg-wf-nav-item active"></div>
        <div class="mg-wf-nav-item"></div>
        <div class="mg-wf-nav-item"></div>
      </div>
      <div class="mg-wf-main">
        <div class="mg-wf-canvas">
          <div class="mg-wf-play">▶</div>
        </div>
        <div class="mg-wf-timeline">
          <div class="mg-wf-track"><div class="mg-wf-clip" style="left: 4%; background: rgba(255,255,255,0.15); border: 1px solid var(--mg-primary);"></div></div>
          <div class="mg-wf-track"><div class="mg-wf-clip" style="left: 14%; background: rgba(255,255,255,0.15); border: 1px solid var(--mg-accent);"></div></div>
          <div class="mg-wf-track"><div class="mg-wf-clip" style="left: 24%; background: rgba(255,255,255,0.15); border: 1px solid var(--mg-primary);"></div></div>
        </div>
      </div>
    </div>
  `;
}

function escapeHtml(str: string): string {
  if (typeof str !== 'string') return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}
