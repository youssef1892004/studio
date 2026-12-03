/**
 * Muejam Studio — Server-Side Brand Logo Alpha Matte & Dark-Surface Adapter
 *
 * Converts opaque white-matte brand logos (e.g. JPEG/PNG logos exported on #FFFFFF)
 * into crisp, anti-aliased transparent-background PNGs without distorting geometry
 * or altering brand colors. When targeting dark commercial scenes, neutral/achromatic
 * dark ink lettering is cleanly lifted to luminous off-white so it stays legible
 * without boxing the mark inside a white rectangle.
 */

import crypto from 'node:crypto';
import sharp from 'sharp';
import {
  downloadFromS3,
  headS3Object,
  parseS3Reference,
  uploadDeterministicToS3,
} from '@/lib/s3-server';

function clampByte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}

/**
 * Checks corner patches to detect an opaque near-white studio matte that needs cleanup.
 */
function hasOpaqueWhiteMatteCorners(
  data: Buffer,
  width: number,
  height: number,
  channels: number
): boolean {
  if (width < 12 || height < 12 || channels < 4) return false;
  const patch = Math.min(6, Math.floor(Math.min(width, height) / 8));
  const corners = [
    { x0: 0, y0: 0 },
    { x0: width - patch, y0: 0 },
    { x0: 0, y0: height - patch },
    { x0: width - patch, y0: height - patch },
  ];

  let whiteCorners = 0;
  for (const c of corners) {
    let sumMin = 0;
    let sumChroma = 0;
    let sumAlpha = 0;
    let count = 0;
    for (let dy = 0; dy < patch; dy++) {
      for (let dx = 0; dx < patch; dx++) {
        const idx = ((c.y0 + dy) * width + (c.x0 + dx)) * channels;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        const a = data[idx + 3];
        const minC = Math.min(r, g, b);
        const maxC = Math.max(r, g, b);
        sumMin += minC;
        sumChroma += maxC - minC;
        sumAlpha += a;
        count++;
      }
    }
    const avgAlpha = sumAlpha / Math.max(1, count);
    if (avgAlpha < 210) {
      // Already has transparent corners
      return false;
    }
    const avgMin = sumMin / Math.max(1, count);
    const avgChroma = sumChroma / Math.max(1, count);
    if (avgMin >= 228 && avgChroma <= 18) {
      whiteCorners++;
    }
  }

  return whiteCorners >= 3;
}

/**
 * Pure pixel-level white-matte removal and dark-surface contrast adaptation.
 * Keeps saturated brand mark colors verbatim while recovering anti-aliased edge alpha.
 */
export async function processLogoBufferToTransparentPng(
  inputBuffer: Buffer,
  contrastMode: 'dark' | 'light' | 'mixed_dynamic' = 'dark'
): Promise<{ buffer: Buffer; modified: boolean }> {
  const raw = await sharp(inputBuffer)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const { data, info } = raw as {
    data: Buffer;
    info: { width: number; height: number; channels: number };
  };

  if (!hasOpaqueWhiteMatteCorners(data, info.width, info.height, info.channels)) {
    return { buffer: inputBuffer, modified: false };
  }

  const out = Buffer.from(data);
  const adaptDarkInk = contrastMode !== 'light';

  for (let i = 0; i < out.length; i += 4) {
    const r = out[i];
    const g = out[i + 1];
    const b = out[i + 2];
    const origA = out[i + 3];

    if (origA === 0) continue;

    const maxC = Math.max(r, g, b);
    const minC = Math.min(r, g, b);
    const chroma = maxC - minC;
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;

    // Pure / JPEG-ringing near-white background -> transparent
    if (minC >= 240 && chroma <= 18) {
      out[i] = 255;
      out[i + 1] = 255;
      out[i + 2] = 255;
      out[i + 3] = 0;
      continue;
    }

    if (chroma <= 24) {
      // Achromatic / neutral charcoal or dark typography blended onto white
      const whiteCutoff = 244;
      const darkSolidThreshold = 128;
      const cov = Math.max(
        0,
        Math.min(1, (whiteCutoff - lum) / (whiteCutoff - darkSolidThreshold))
      );
      const nextA = Math.round((cov * origA));
      if (nextA <= 2) {
        out[i + 3] = 0;
      } else if (adaptDarkInk) {
        // Lift neutral dark lettering (e.g. charcoal Arabic/Latin wordmark) to crisp white
        out[i] = 246;
        out[i + 1] = 250;
        out[i + 2] = 255;
        out[i + 3] = clampByte(nextA);
      } else {
        out[i + 3] = clampByte(nextA);
      }
      continue;
    }

    // Chromatic brand mark pixels (e.g. cyan/blue icon, emerald dots): un-premultiply white edge fringe
    if (minC >= 150) {
      const aFrac = Math.max(0.02, Math.min(1, (246 - minC) / 96));
      out[i] = clampByte((r - (1 - aFrac) * 255) / aFrac);
      out[i + 1] = clampByte((g - (1 - aFrac) * 255) / aFrac);
      out[i + 2] = clampByte((b - (1 - aFrac) * 255) / aFrac);
      out[i + 3] = clampByte(aFrac * origA);
    }
  }

  let pipeline = sharp(out, {
    raw: { width: info.width, height: info.height, channels: 4 },
  })
    .trim({ threshold: 8 })
    .extend({
      top: 18,
      bottom: 18,
      left: 18,
      right: 18,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    });

  // Cleanly upscale small JPEG marks so 1080p hero logo reveals stay razor sharp
  const trimmedMeta = await sharp(await pipeline.clone().png().toBuffer()).metadata();
  const tw = trimmedMeta.width || info.width;
  const th = trimmedMeta.height || info.height;
  if (tw > 0 && tw < 840) {
    const scaleFactor = Math.min(3.5, 840 / tw);
    pipeline = pipeline.resize({
      width: Math.round(tw * scaleFactor),
      height: Math.round(th * scaleFactor),
      kernel: 'lanczos3',
    });
  }

  const finalPng = await pipeline.png({ compressionLevel: 9 }).toBuffer();
  return { buffer: finalPng, modified: true };
}

/**
 * Ensures any brand logo asset with a solid white matte becomes a clean transparent PNG
 * cached deterministically in Wasabi S3. Never throws — falls back to original URL on error.
 */
export async function ensureTransparentBrandLogo(params: {
  logoUrl: string;
  contrastMode?: 'dark' | 'light' | 'mixed_dynamic';
  hasWasabi: boolean;
}): Promise<{ url: string; processed: boolean; reused: boolean }> {
  const { logoUrl, contrastMode = 'dark', hasWasabi } = params;
  const trimmed = (logoUrl || '').trim();
  if (!trimmed || trimmed.startsWith('data:image/svg')) {
    return { url: trimmed, processed: false, reused: false };
  }

  const bucket = process.env.AWS_S3_BUCKET_NAME || process.env.S3_BUCKET_NAME || '';
  const modeKey = contrastMode === 'light' ? 'light' : 'dark';
  const hash = crypto
    .createHash('sha1')
    .update(`logo_clean_v1|${modeKey}|${trimmed}`)
    .digest('hex')
    .slice(0, 16);
  const cacheKey = `studio-cache/logos/clean-${modeKey}-${hash}.png`;

  if (hasWasabi && bucket) {
    try {
      const head = await headS3Object(cacheKey, bucket);
      if (head.exists && (head.contentLength ?? 0) > 512) {
        return {
          url: `https://s3.eu-south-1.wasabisys.com/${bucket}/${cacheKey}`,
          processed: head.metadata?.['logo-matte-removed'] !== 'false',
          reused: true,
        };
      }
    } catch {}
  }

  try {
    let sourceBuf: Buffer | null = null;
    const s3Ref = parseS3Reference(trimmed);
    if (s3Ref && hasWasabi) {
      const obj = await downloadFromS3(s3Ref.key, s3Ref.bucket);
      sourceBuf = obj.buffer;
    } else if (/^https?:\/\//i.test(trimmed)) {
      const resp = await fetch(trimmed);
      if (resp.ok) {
        sourceBuf = Buffer.from(await resp.arrayBuffer());
      }
    } else if (trimmed.startsWith('data:image/')) {
      const commaIdx = trimmed.indexOf(',');
      if (commaIdx > 0) {
        sourceBuf = Buffer.from(trimmed.slice(commaIdx + 1), 'base64');
      }
    }

    if (!sourceBuf || sourceBuf.length < 64) {
      return { url: trimmed, processed: false, reused: false };
    }

    const { buffer, modified } = await processLogoBufferToTransparentPng(sourceBuf, contrastMode);
    if (!modified) {
      return { url: trimmed, processed: false, reused: false };
    }

    if (hasWasabi && bucket) {
      const uploaded = await uploadDeterministicToS3({
        key: cacheKey,
        buffer,
        contentType: 'image/png',
        metadata: {
          role: 'brand_logo',
          'logo-matte-removed': 'true',
          'contrast-mode': modeKey,
        },
      });
      return { url: uploaded.url, processed: true, reused: uploaded.reused };
    }

    return {
      url: `data:image/png;base64,${buffer.toString('base64')}`,
      processed: true,
      reused: false,
    };
  } catch (err: any) {
    console.warn('[LogoMatteProcessor] Fallback to original logo URL:', err?.message || err);
    return { url: trimmed, processed: false, reused: false };
  }
}
