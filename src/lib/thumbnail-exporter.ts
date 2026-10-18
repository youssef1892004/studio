import {
  ThumbnailScene,
  ThumbnailTextLayer,
  ThumbnailGraphicLayer,
  ThumbnailLightingLayer,
  ThumbnailImageLayer,
} from '@/types/thumbnail-studio';
import { resolvePlayableMediaUrl } from '@/components/studio/preview/VideoLayerRenderer';
import {
  ensureFontLoaded,
  getEffectiveFontStack,
  preloadPrimaryFonts,
} from '@/lib/thumbnail-fonts';

// In-memory image cache to avoid re-fetching repeated assets during render
const imageElementCache = new Map<string, HTMLImageElement>();

/**
 * Loads an image safely with CORS and cache support.
 */
export async function loadThumbnailImage(rawUrl: string): Promise<HTMLImageElement> {
  const resolvedUrl = resolvePlayableMediaUrl(rawUrl);

  if (imageElementCache.has(resolvedUrl)) {
    const cached = imageElementCache.get(resolvedUrl)!;
    if (cached.complete && cached.naturalWidth > 0) {
      return cached;
    }
  }

  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';

    img.onload = () => {
      imageElementCache.set(resolvedUrl, img);
      resolve(img);
    };

    img.onerror = () => {
      // Fallback: retry with direct unproxied URL if proxy fails or vice versa
      if (resolvedUrl !== rawUrl) {
        const retryImg = new Image();
        retryImg.crossOrigin = 'anonymous';
        retryImg.onload = () => {
          imageElementCache.set(rawUrl, retryImg);
          resolve(retryImg);
        };
        retryImg.onerror = (e) => reject(new Error(`Failed to load image: ${rawUrl}`));
        retryImg.src = rawUrl;
      } else {
        reject(new Error(`Failed to load image: ${rawUrl}`));
      }
    };

    img.src = resolvedUrl;
  });
}

/**
 * Ensures all requested web fonts are verified and ready in document.fonts
 * before calculating typography metrics and rasterizing to Canvas 2D.
 */
async function ensureFontsLoaded(scene: ThumbnailScene): Promise<void> {
  if (typeof document === 'undefined') return;

  // 1. Preload common creator fonts
  await preloadPrimaryFonts();

  // 2. Actively load each text layer's specific font family and weight
  const fontLoadPromises: Promise<boolean>[] = [];
  scene.layers.forEach((layer) => {
    if (layer.type === 'text') {
      const textLayer = layer as ThumbnailTextLayer;
      const family = textLayer.fontFamily || 'Cairo';
      const weight = Number(textLayer.fontWeight) || 800;
      fontLoadPromises.push(ensureFontLoaded(family, weight));
    }
  });

  await Promise.allSettled(fontLoadPromises);

  if (document.fonts) {
    await document.fonts.ready;
  }
}

/**
 * Renders the entire ThumbnailScene to an off-screen HTML5 Canvas at full 1280x720 (or target size).
 */
export async function renderThumbnailToCanvas(
  scene: ThumbnailScene,
  targetWidth: number = scene.width || 1280,
  targetHeight: number = scene.height || 720
): Promise<HTMLCanvasElement> {
  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d', { alpha: false });

  if (!ctx) {
    throw new Error('Canvas 2D context not available');
  }

  // Pre-load web fonts so Arabic typography renders with accurate glyph shaping and metrics
  await ensureFontsLoaded(scene);

  // Clean background baseline
  ctx.fillStyle = '#060B14';
  ctx.fillRect(0, 0, targetWidth, targetHeight);

  // ─────────────────────────────────────────────────────────────
  // PASS 1: BACKGROUND ARTWORK & FILTERS
  // ─────────────────────────────────────────────────────────────
  const bg = scene.background;
  if (bg && bg.imageUrl) {
    try {
      const bgImg = await loadThumbnailImage(bg.imageUrl);

      ctx.save();

      // Background adjustments
      const brightness = bg.brightness ?? 100;
      const contrast = bg.contrast ?? 100;
      const saturation = bg.saturation ?? 100;
      const blur = bg.blur ?? 0;

      ctx.filter = `brightness(${brightness}%) contrast(${contrast}%) saturate(${saturation}%) blur(${blur}px)`;

      // Background positioning & zoom
      const zoom = bg.zoom ?? 1;
      const posX = bg.posX ?? 0;
      const posY = bg.posY ?? 0;

      // Cover scaling math
      const imgAspect = bgImg.naturalWidth / bgImg.naturalHeight;
      const canvasAspect = targetWidth / targetHeight;

      let renderW = targetWidth * zoom;
      let renderH = targetHeight * zoom;

      if (imgAspect > canvasAspect) {
        renderW = renderH * imgAspect;
      } else {
        renderH = renderW / imgAspect;
      }

      const drawX = (targetWidth - renderW) / 2 + (posX * targetWidth) / 100;
      const drawY = (targetHeight - renderH) / 2 + (posY * targetHeight) / 100;

      ctx.drawImage(bgImg, drawX, drawY, renderW, renderH);
      ctx.restore();
    } catch (err) {
      console.warn('Failed to render background image in thumbnail canvas:', err);
      // Fallback gradient backdrop
      const grad = ctx.createLinearGradient(0, 0, targetWidth, targetHeight);
      grad.addColorStop(0, '#0F172A');
      grad.addColorStop(1, '#020617');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, targetWidth, targetHeight);
    }
  } else {
    // Default cinematic deep dark gradient
    const grad = ctx.createLinearGradient(0, 0, targetWidth, targetHeight);
    grad.addColorStop(0, '#0a192f');
    grad.addColorStop(0.5, '#020c1b');
    grad.addColorStop(1, '#000000');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, targetWidth, targetHeight);
  }

  // ─────────────────────────────────────────────────────────────
  // PASS 1B: BACKGROUND OVERLAYS (Vignette, Color, Text Darkening)
  // ─────────────────────────────────────────────────────────────
  // 1. Color overlay
  if (bg.colorOverlay && bg.colorOverlay !== 'transparent') {
    ctx.save();
    ctx.fillStyle = bg.colorOverlay;
    ctx.fillRect(0, 0, targetWidth, targetHeight);
    ctx.restore();
  }

  // 2. Gradient overlay (e.g. side fade)
  if (bg.gradientOverlay && bg.gradientOverlay.enabled) {
    ctx.save();
    const grad = ctx.createLinearGradient(
      bg.gradientOverlay.direction === 'to-right' ? 0 : targetWidth,
      0,
      bg.gradientOverlay.direction === 'to-right' ? targetWidth : 0,
      0
    );
    grad.addColorStop(0, bg.gradientOverlay.startColor || 'rgba(0,0,0,0.85)');
    grad.addColorStop(1, bg.gradientOverlay.endColor || 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, targetWidth, targetHeight);
    ctx.restore();
  }

  // 3. Vignette
  if (bg.vignette && bg.vignette > 0) {
    ctx.save();
    const radius = Math.max(targetWidth, targetHeight) * 0.75;
    const radial = ctx.createRadialGradient(
      targetWidth / 2,
      targetHeight / 2,
      radius * 0.35,
      targetWidth / 2,
      targetHeight / 2,
      radius
    );
    radial.addColorStop(0, 'rgba(0, 0, 0, 0)');
    radial.addColorStop(1, `rgba(0, 0, 0, ${Math.min(1, bg.vignette * 0.95)})`);
    ctx.fillStyle = radial;
    ctx.fillRect(0, 0, targetWidth, targetHeight);
    ctx.restore();
  }

  // 4. Darkening behind headline area (covers left 50% reserved for Arabic typography)
  if (bg.darkenBehindText) {
    ctx.save();
    const textBackdrop = ctx.createLinearGradient(0, 0, targetWidth * 0.58, 0);
    textBackdrop.addColorStop(0, 'rgba(2, 6, 23, 0.90)');
    textBackdrop.addColorStop(0.5, 'rgba(2, 6, 23, 0.60)');
    textBackdrop.addColorStop(0.85, 'rgba(2, 6, 23, 0.15)');
    textBackdrop.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = textBackdrop;
    ctx.fillRect(0, 0, targetWidth * 0.6, targetHeight);
    ctx.restore();
  }

  // ─────────────────────────────────────────────────────────────
  // PASS 2: SORT ALL LAYERS BY Z-INDEX
  // ─────────────────────────────────────────────────────────────
  const sortedLayers = [...scene.layers].sort((a, b) => a.zIndex - b.zIndex);

  for (const layer of sortedLayers) {
    if (!layer.visible) continue;

    switch (layer.type) {
      case 'lighting':
        renderLightingLayer(ctx, layer, targetWidth, targetHeight);
        break;
      case 'graphic':
        renderGraphicLayer(ctx, layer, targetWidth, targetHeight);
        break;
      case 'image':
        await renderImageLayer(ctx, layer, targetWidth, targetHeight);
        break;
      case 'text':
        renderTextLayer(ctx, layer, targetWidth, targetHeight);
        break;
    }
  }

  return canvas;
}

/**
 * Renders a lighting / visual effects layer (radial glow, directional beam, bloom).
 */
function renderLightingLayer(
  ctx: CanvasRenderingContext2D,
  layer: ThumbnailLightingLayer,
  canvasW: number,
  canvasH: number
): void {
  ctx.save();

  ctx.globalAlpha = Math.min(1, Math.max(0, layer.opacity ?? 1));
  ctx.globalCompositeOperation = (layer.blendMode as GlobalCompositeOperation) || 'screen';

  const x = layer.x;
  const y = layer.y;
  const w = layer.width;
  const h = layer.height;

  if (layer.effectType === 'radial_glow' || layer.effectType === 'bloom') {
    const radius = Math.max(w, h) / 2;
    const radial = ctx.createRadialGradient(x, y, 0, x, y, radius);
    radial.addColorStop(0, layer.color || 'rgba(0, 166, 251, 0.9)');
    radial.addColorStop(0.45, layer.color ? layer.color.replace(/[\d.]+\)$/, '0.35)') : 'rgba(0, 166, 251, 0.35)');
    radial.addColorStop(1, 'rgba(0, 0, 0, 0)');

    ctx.fillStyle = radial;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  } else if (layer.effectType === 'light_beam') {
    ctx.translate(x, y);
    if (layer.rotation) {
      ctx.rotate((layer.rotation * Math.PI) / 180);
    }

    const beamGrad = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
    beamGrad.addColorStop(0, 'rgba(255, 255, 255, 0)');
    beamGrad.addColorStop(0.5, layer.color || 'rgba(255, 215, 0, 0.6)');
    beamGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');

    ctx.fillStyle = beamGrad;
    ctx.fillRect(-w / 2, -h / 2, w, h);
  } else if (layer.effectType === 'color_wash') {
    ctx.fillStyle = layer.color || 'rgba(139, 92, 246, 0.25)';
    ctx.fillRect(0, 0, canvasW, canvasH);
  }

  ctx.restore();
}

/**
 * Renders graphic shapes, badges, highlight ribbons, and accent lines.
 */
function renderGraphicLayer(
  ctx: CanvasRenderingContext2D,
  layer: ThumbnailGraphicLayer,
  canvasW: number,
  canvasH: number
): void {
  ctx.save();
  ctx.globalAlpha = Math.min(1, Math.max(0, layer.opacity ?? 1));

  ctx.translate(layer.x, layer.y);
  if (layer.rotation) {
    ctx.rotate((layer.rotation * Math.PI) / 180);
  }

  const w = layer.width;
  const h = layer.height;
  const r = layer.cornerRadius ?? 8;

  // Drop shadow
  if (layer.shadowColor && (layer.shadowBlur ?? 0) > 0) {
    ctx.shadowColor = layer.shadowColor;
    ctx.shadowBlur = layer.shadowBlur ?? 15;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 4;
  }

  // Draw shape
  if (layer.shape === 'circle' || layer.shape === 'glow_dot') {
    ctx.beginPath();
    const radius = Math.min(w, h) / 2;
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.fillStyle = layer.fillColor || '#EF4444';
    ctx.fill();

    if (layer.strokeWidth && layer.strokeColor) {
      ctx.lineWidth = layer.strokeWidth;
      ctx.strokeStyle = layer.strokeColor;
      ctx.stroke();
    }
  } else if (layer.shape === 'accent_line') {
    // Sharp glowing accent bar
    ctx.beginPath();
    const grad = ctx.createLinearGradient(-w / 2, 0, w / 2, 0);
    grad.addColorStop(0, layer.fillColor || '#00A6FB');
    grad.addColorStop(0.5, '#FFFFFF');
    grad.addColorStop(1, layer.fillColor || '#00A6FB');
    ctx.fillStyle = grad;
    drawRoundedRect(ctx, -w / 2, -h / 2, w, h, r);
    ctx.fill();
  } else {
    // Rectangle or Badge
    ctx.beginPath();
    drawRoundedRect(ctx, -w / 2, -h / 2, w, h, r);

    if (layer.gradient) {
      const grad = ctx.createLinearGradient(-w / 2, 0, w / 2, 0);
      grad.addColorStop(0, layer.gradient.start);
      grad.addColorStop(1, layer.gradient.end);
      ctx.fillStyle = grad;
    } else {
      ctx.fillStyle = layer.fillColor || '#DC2626';
    }
    ctx.fill();

    if (layer.strokeWidth && layer.strokeColor) {
      ctx.lineWidth = layer.strokeWidth;
      ctx.strokeStyle = layer.strokeColor;
      ctx.stroke();
    }

    // Badge label
    if (layer.label) {
      ctx.shadowColor = 'transparent';
      ctx.fillStyle = layer.labelColor || '#FFFFFF';
      ctx.font = `800 ${layer.labelSize || 18}px "Cairo", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.direction = 'rtl';
      ctx.fillText(layer.label, 0, 1);
    }
  }

  ctx.restore();
}

/**
 * Renders imported image / subject cutout layer with optional rim light and shadow.
 */
async function renderImageLayer(
  ctx: CanvasRenderingContext2D,
  layer: ThumbnailImageLayer,
  canvasW: number,
  canvasH: number
): Promise<void> {
  if (!layer.imageUrl) return;

  try {
    const img = await loadThumbnailImage(layer.imageUrl);

    ctx.save();
    ctx.globalAlpha = Math.min(1, Math.max(0, layer.opacity ?? 1));

    ctx.translate(layer.x, layer.y);
    if (layer.rotation) {
      ctx.rotate((layer.rotation * Math.PI) / 180);
    }

    const scale = layer.scale ?? 1;
    const w = (layer.width || img.naturalWidth) * scale;
    const h = (layer.height || img.naturalHeight) * scale;

    // Rim light / Glow effect behind subject
    if (layer.rimLightColor) {
      ctx.save();
      ctx.shadowColor = layer.rimLightColor;
      ctx.shadowBlur = layer.rimLightBlur || 35;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 0;
      ctx.drawImage(img, -w / 2, -h / 2, w, h);
      ctx.restore();
    }

    // Drop shadow
    if (layer.shadowColor && (layer.shadowBlur ?? 0) > 0) {
      ctx.shadowColor = layer.shadowColor;
      ctx.shadowBlur = layer.shadowBlur ?? 0;
      ctx.shadowOffsetX = layer.shadowOffsetX ?? 0;
      ctx.shadowOffsetY = layer.shadowOffsetY ?? 8;
    }

    ctx.drawImage(img, -w / 2, -h / 2, w, h);
    ctx.restore();
  } catch (err) {
    console.warn('Failed to render thumbnail image layer:', layer.id, err);
  }
}

/**
 * Renders high-impact typography with proper Arabic BiDi shaping,
 * gradients, crisp outlines, layered shadows, and neon glow.
 */
function renderTextLayer(
  ctx: CanvasRenderingContext2D,
  layer: ThumbnailTextLayer,
  canvasW: number,
  canvasH: number
): void {
  if (!layer.text || !layer.text.trim()) return;

  ctx.save();
  ctx.globalAlpha = Math.min(1, Math.max(0, layer.opacity ?? 1));

  ctx.translate(layer.x, layer.y);
  if (layer.rotation) {
    ctx.rotate((layer.rotation * Math.PI) / 180);
  }

  const fontFamily = layer.fontFamily || 'Cairo';
  const fontWeight = layer.fontWeight || 800;
  const fontSize = layer.fontSize || 72;
  const lineHeight = layer.lineHeight ? layer.lineHeight * fontSize : fontSize * 1.15;
  const direction = layer.direction || 'rtl';
  const textAlign = layer.textAlign || 'right';

  const effectiveFontStack = getEffectiveFontStack(fontFamily, layer.text);
  ctx.font = `${fontWeight} ${fontSize}px ${effectiveFontStack}`;
  ctx.textAlign = textAlign;
  ctx.textBaseline = 'top';
  ctx.direction = direction;

  // Intelligent word wrapping within maxAllowedWidth
  const maxAllowedWidth = layer.width || 490;
  const rawLines = layer.text.split('\n');
  const lines: string[] = [];

  rawLines.forEach((rawLine) => {
    const words = rawLine.trim().split(' ').filter(Boolean);
    if (words.length <= 1) {
      lines.push(rawLine);
      return;
    }

    let currentLine = '';
    words.forEach((word) => {
      const testLine = currentLine ? `${currentLine} ${word}` : word;
      const testWidth = ctx.measureText(testLine).width;
      if (testWidth > maxAllowedWidth && currentLine) {
        lines.push(currentLine);
        currentLine = word;
      } else {
        currentLine = testLine;
      }
    });
    if (currentLine) {
      lines.push(currentLine);
    }
  });

  const lineCount = lines.length;
  const totalTextHeight = lineCount * lineHeight;

  // Measure widest line
  let maxLineWidth = 0;
  lines.forEach((line) => {
    const metrics = ctx.measureText(line);
    if (metrics.width > maxLineWidth) {
      maxLineWidth = metrics.width;
    }
  });

  const anchorX = textAlign === 'center' ? 0 : textAlign === 'right' ? maxLineWidth / 2 : -maxLineWidth / 2;
  const startY = -totalTextHeight / 2;

  // ─────────────────────────────────────────────────────────────
  // 1. Text Background Box / Ribbon (if enabled)
  // ─────────────────────────────────────────────────────────────
  if (layer.backgroundColor && layer.backgroundColor !== 'transparent') {
    ctx.save();
    const padX = layer.backgroundPaddingX ?? 24;
    const padY = layer.backgroundPaddingY ?? 14;
    const rad = layer.backgroundRadius ?? 12;

    const boxX = -maxLineWidth / 2 - padX;
    const boxY = startY - padY;
    const boxW = maxLineWidth + padX * 2;
    const boxH = totalTextHeight + padY * 2;

    ctx.fillStyle = layer.backgroundColor;
    if (layer.shadowColor && (layer.shadowBlur ?? 0) > 0) {
      ctx.shadowColor = layer.shadowColor;
      ctx.shadowBlur = Math.min(20, layer.shadowBlur ?? 0);
      ctx.shadowOffsetY = 6;
    }

    ctx.beginPath();
    drawRoundedRect(ctx, boxX, boxY, boxW, boxH, rad);
    ctx.fill();
    ctx.restore();
  }

  // ─────────────────────────────────────────────────────────────
  // 2. Neon Glow Pass (rendered behind text)
  // ─────────────────────────────────────────────────────────────
  if (layer.glowColor && (layer.glowRadius ?? 0) > 0) {
    ctx.save();
    const controlledGlow = Math.min(20, layer.glowRadius!);
    ctx.shadowColor = layer.glowColor;
    ctx.shadowBlur = controlledGlow;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
    ctx.fillStyle = layer.glowColor;

    lines.forEach((line, index) => {
      const lineY = startY + index * lineHeight;
      ctx.fillText(line, anchorX, lineY);
    });
    ctx.restore();
  }

  // ─────────────────────────────────────────────────────────────
  // 3. Drop Shadow & Dark Outline Pass
  // ─────────────────────────────────────────────────────────────
  const rawColor = (layer.fillColor || layer.color || '').trim();
  const isDarkColor = !rawColor || rawColor === '#000000' || rawColor === '#000' || rawColor === 'black';
  const effectiveStrokeWidth = Math.min(5, Math.max(0, layer.strokeWidth !== undefined ? layer.strokeWidth : 4));
  const hasStroke = effectiveStrokeWidth > 0;
  const strokeColor = layer.strokeColor || '#000000';

  const hasShadow = !!(layer.shadowColor || true);

  if (hasShadow) {
    ctx.shadowColor = layer.shadowColor || 'rgba(0, 0, 0, 0.95)';
    ctx.shadowBlur = Math.min(22, layer.shadowBlur ?? 16);
    ctx.shadowOffsetX = layer.shadowOffsetX ?? 0;
    ctx.shadowOffsetY = layer.shadowOffsetY ?? 6;
  }

  if (hasStroke) {
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = effectiveStrokeWidth * 2;
    ctx.lineJoin = 'round';
    ctx.miterLimit = 3;

    lines.forEach((line, index) => {
      const lineY = startY + index * lineHeight;
      ctx.strokeText(line, anchorX, lineY);
    });
  }

  // Reset shadow before drawing the crisp inner fill
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;

  // ─────────────────────────────────────────────────────────────
  // 4. Fill Pass (Solid or Gradient) - Guaranteed High Contrast
  // ─────────────────────────────────────────────────────────────
  if (layer.gradientFill) {
    const grad = ctx.createLinearGradient(
      -maxLineWidth / 2,
      startY,
      maxLineWidth / 2,
      startY + totalTextHeight
    );
    grad.addColorStop(0, layer.gradientFill.start || layer.gradientFill.from || '#FFFFFF');
    grad.addColorStop(1, layer.gradientFill.end || layer.gradientFill.to || '#FFD600');
    ctx.fillStyle = grad;
  } else {
    ctx.fillStyle = isDarkColor ? '#FFDE00' : (rawColor || '#FFFFFF');
  }

  lines.forEach((line, index) => {
    const lineY = startY + index * lineHeight;
    ctx.fillText(line, anchorX, lineY);
  });

  ctx.restore();
}

/**
 * Helper to draw a rounded rectangle on a 2D canvas context.
 */
function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number
): void {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.arcTo(x + width, y, x + width, y + r, r);
  ctx.lineTo(x + width, y + height - r);
  ctx.arcTo(x + width, y + height, x + width - r, y + height, r);
  ctx.lineTo(x + r, y + height);
  ctx.arcTo(x, y + height, x, y + height - r, r);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}

/**
 * Exports the thumbnail scene as a Blob (PNG or JPEG).
 */
export async function exportThumbnailToBlob(
  scene: ThumbnailScene,
  format: 'png' | 'jpeg' = 'png',
  quality: number = 0.95
): Promise<Blob> {
  const canvas = await renderThumbnailToCanvas(scene, scene.width || 1280, scene.height || 720);

  return new Promise<Blob>((resolve, reject) => {
    const mimeType = format === 'jpeg' ? 'image/jpeg' : 'image/png';
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error('Failed to create thumbnail image blob'));
        }
      },
      mimeType,
      quality
    );
  });
}

/**
 * Triggers a browser download of the rendered full-resolution thumbnail.
 */
export async function downloadThumbnail(
  scene: ThumbnailScene,
  fileName: string = 'youtube-thumbnail',
  format: 'png' | 'jpeg' = 'png'
): Promise<void> {
  const blob = await exportThumbnailToBlob(scene, format);
  const extension = format === 'jpeg' ? 'jpg' : 'png';
  const cleanName = fileName.replace(/[^a-zA-Z0-9\u0600-\u06FF_-]/g, '_').slice(0, 50);
  const fullFileName = `${cleanName || 'thumbnail'}.${extension}`;

  const blobUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = fullFileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
}

/**
 * Saves the exported thumbnail directly as a project asset in Muejam Studio.
 */
export async function saveThumbnailAsProjectAsset(
  scene: ThumbnailScene,
  projectId: string,
  fileName: string = 'thumbnail'
): Promise<{ success: boolean; assetUrl?: string; assetId?: string; error?: string }> {
  try {
    const blob = await exportThumbnailToBlob(scene, 'png');
    const file = new File([blob], `${fileName}.png`, { type: 'image/png' });

    const formData = new FormData();
    formData.append('file', file);
    formData.append('project_id', projectId);

    const res = await fetch('/api/upload', {
      method: 'POST',
      body: formData,
    });

    if (!res.ok) {
      throw new Error(`Upload failed with status ${res.status}`);
    }

    const data = await res.json();
    return {
      success: true,
      assetUrl: data.url,
      assetId: data.assetId || data.id,
    };
  } catch (err: any) {
    console.error('Failed to save thumbnail as project asset:', err);
    return {
      success: false,
      error: err.message || 'Failed to upload thumbnail asset',
    };
  }
}
