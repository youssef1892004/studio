/**
 * Muejam Studio — Project to Remotion Adapter
 *
 * Normalizes Native Timeline clips, media references, and MotionGraphicsDocuments
 * into an authoritative, frame-accurate RemotionProjectCompositionProps snapshot.
 *
 * Preserves:
 * - Native Timeline layer ordering and z-index stacking
 * - Video & audio trimming (mediaStartOffset -> startFromFrame)
 * - ElevenLabs voiceovers, uploaded music, and SFX
 * - Audio fades (fadeIn, fadeOut) and volume curves
 * - Text styling, RTL Arabic text isolation, transforms, opacity
 * - Embedded MotionGraphicsDocuments
 */

import { TimelineItem } from '../../lib/types';
import { MotionGraphicsDocument } from '../../lib/motion-graphics/types';
import {
  RemotionProjectCompositionProps,
  RemotionVisualItem,
  RemotionAudioItem,
} from '../types/project-render.types';

export interface ProjectAdaptParams {
  projectId?: string;
  title?: string;
  timelineItems: TimelineItem[];
  motionDoc?: MotionGraphicsDocument;
  settings: {
    width: number;
    height: number;
    fps?: number;
    duration?: number;
    background?: string;
  };
}

export class ProjectToRemotionAdapter {
  /**
   * Normalizes media URLs for browser WebCodecs rendering:
   * - Relative assets (e.g. /feature.png, /logos/...) stay as-is.
   * - Already proxied URLs (/api/asset-proxy?...) stay as-is.
   * - Direct S3/Wasabi or external URLs are routed through /api/asset-proxy
   *   to guarantee valid CORS headers, Range request streaming, and zero credential leakage.
   */
  public static resolveBrowserAccessibleUrl(rawUrl: string): string {
    if (!rawUrl || typeof rawUrl !== 'string') return '';
    const trimmed = rawUrl.trim();
    if (trimmed.startsWith('/') || trimmed.startsWith('data:') || trimmed.startsWith('blob:')) {
      return trimmed;
    }
    if (trimmed.includes('/api/asset-proxy')) {
      return trimmed;
    }
    // Route remote S3 / Wasabi / external URLs through the secure asset-proxy
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      return `/api/asset-proxy?url=${encodeURIComponent(trimmed)}`;
    }
    return trimmed;
  }

  /**
   * Adapts the complete project state deterministically into Remotion project props
   */
  public static adapt(params: ProjectAdaptParams): RemotionProjectCompositionProps {
    const { projectId = 'muejam-project', title = 'Muejam Project Render', timelineItems, motionDoc, settings } = params;

    const fps = settings.fps || 30;
    const width = settings.width || 1920;
    const height = settings.height || 1080;
    const background = settings.background || '#070D18';

    // Calculate effective project duration in frames
    let maxEndSec = settings.duration || 0;
    for (const item of timelineItems) {
      if (item.visible === false) continue;
      const itemEnd = (item.start || 0) + (item.duration || 0);
      if (itemEnd > maxEndSec) maxEndSec = itemEnd;
    }
    if (motionDoc && motionDoc.duration && motionDoc.duration > maxEndSec) {
      maxEndSec = motionDoc.duration;
    }
    if (maxEndSec <= 0) maxEndSec = 10; // Safe fallback

    const durationInFrames = Math.max(1, Math.round(maxEndSec * fps));

    const visualItems: RemotionVisualItem[] = [];
    const audioItems: RemotionAudioItem[] = [];

    // 1. Process Timeline Items
    const visibleClips = timelineItems.filter((i) => i.visible !== false);

    visibleClips.forEach((item, index) => {
      const isVisualMedia = item.type === 'video' || item.type === 'image' || item.type === 'scene';
      const isAudioMedia =
        item.type === 'audio' || item.type === 'voice' || item.type === 'effect' || item.type === 'music' || item.type === 'sfx';
      const isText = item.type === 'text' || item.type === 'subtitle';

      const startSec = Math.max(0, item.start || 0);
      const durSec = Math.max(0.01, item.duration || 0.1);
      const startFrame = Math.round(startSec * fps);
      const durationInFrames = Math.max(1, Math.round(durSec * fps));

      const mediaOffsetSec = item.mediaStartOffset ?? item.trimStart ?? 0;
      const startFromFrame = Math.round(mediaOffsetSec * fps);

      const layerIdx = item.layerIndex ?? 0;
      const zIndex = layerIdx * 100 + index;

      // --- VISUAL TRACKS ---
      if (isVisualMedia) {
        const rawSource = item.url || item.content || '';
        const sourceUrl = this.resolveBrowserAccessibleUrl(rawSource);
        if (sourceUrl) {
          const fitVal: 'cover' | 'contain' | 'fill' | 'native' =
            item.fit || (item.transform?.fit as any) || (layerIdx === 0 ? 'cover' : 'contain');

          visualItems.push({
            id: item.id,
            type: item.type === 'video' ? 'video' : 'image',
            startFrame,
            durationInFrames,
            zIndex,
            layerIndex: layerIdx,
            opacity: item.opacity !== undefined ? item.opacity : 1.0,
            transform: {
              xPercent: item.transform?.x ?? 50,
              yPercent: item.transform?.y ?? 50,
              scale: item.transform?.scale ?? 1.0,
              rotation: item.transform?.rotation ?? 0,
              fit: fitVal,
            },
            src: sourceUrl,
            startFromFrame,
            startFromSec: mediaOffsetSec,
            playbackRate: item.playbackRate ?? 1.0,
          });

          // If the video clip has audio and is not muted, also register audio track
          if (item.type === 'video' && !item.isMuted) {
            audioItems.push({
              id: `${item.id}-audio`,
              type: 'audio',
              src: sourceUrl,
              startFrame,
              durationInFrames,
              startFromFrame,
              startFromSec: mediaOffsetSec,
              baseVolume: item.volume !== undefined ? item.volume : 1.0,
              fadeInFrames: Math.round((item.fadeIn || 0) * fps),
              fadeOutFrames: Math.round((item.fadeOut || 0) * fps),
              isMuted: Boolean(item.isMuted),
              playbackRate: item.playbackRate ?? 1.0,
            });
          }
        }
      }

      // --- TEXT TRACKS ---
      if (isText) {
        visualItems.push({
          id: item.id,
          type: 'text',
          startFrame,
          durationInFrames,
          zIndex,
          layerIndex: layerIdx,
          opacity: item.opacity !== undefined ? item.opacity : 1.0,
          transform: {
            xPercent: item.transform?.x ?? 50,
            yPercent: item.transform?.y ?? 50,
            scale: item.transform?.scale ?? 1.0,
            rotation: item.transform?.rotation ?? 0,
            fit: 'contain',
          },
          textContent: item.content || '',
          textStyle: {
            fontSize: item.textStyle?.fontSize ?? 36,
            color: item.textStyle?.color ?? '#ffffff',
            backgroundColor: item.textStyle?.backgroundColor ?? 'transparent',
            fontFamily: item.textStyle?.fontFamily || 'Cairo, sans-serif',
            fontWeight: String(item.textStyle?.fontWeight ?? '700'),
            textAlign: item.textStyle?.textAlign || 'center',
            lineHeight: item.textStyle?.lineHeight ?? 1.3,
            letterSpacing: item.textStyle?.letterSpacing ?? 0,
            textShadow: item.textStyle?.textShadow
              ? {
                  color: item.textStyle.textShadow.color,
                  blur: item.textStyle.textShadow.blur,
                  x: item.textStyle.textShadow.x,
                  y: item.textStyle.textShadow.y,
                }
              : undefined,
            textStroke: item.textStyle?.textStroke
              ? {
                  width: item.textStyle.textStroke.width,
                  color: item.textStyle.textStroke.color,
                }
              : undefined,
          },
        });
      }

      // --- AUDIO TRACKS ---
      if (isAudioMedia) {
        const rawAudioSrc = item.audioUrl || item.url || item.content || '';
        const audioSrc = this.resolveBrowserAccessibleUrl(rawAudioSrc);
        if (audioSrc) {
          const audioType: 'voice' | 'music' | 'sfx' | 'audio' =
            item.type === 'voice' || item.sourceType === 'ai_voice'
              ? 'voice'
              : item.type === 'music'
              ? 'music'
              : item.type === 'sfx'
              ? 'sfx'
              : 'audio';

          audioItems.push({
            id: item.id,
            type: audioType,
            src: audioSrc,
            startFrame,
            durationInFrames,
            startFromFrame,
            startFromSec: mediaOffsetSec,
            baseVolume: item.volume !== undefined ? item.volume : 1.0,
            fadeInFrames: Math.round((item.fadeIn || 0) * fps),
            fadeOutFrames: Math.round((item.fadeOut || 0) * fps),
            isMuted: Boolean(item.isMuted),
            playbackRate: item.playbackRate ?? 1.0,
          });
        }
      }

      // --- EMBEDDED MOTION GRAPHICS DOCUMENT ---
      if (item.motionGraphics) {
        visualItems.push({
          id: `${item.id}-motion`,
          type: 'motion',
          startFrame,
          durationInFrames,
          zIndex: zIndex + 10,
          layerIndex: layerIdx,
          opacity: item.opacity !== undefined ? item.opacity : 1.0,
          transform: {
            xPercent: 50,
            yPercent: 50,
            scale: 1.0,
            rotation: 0,
            fit: 'contain',
          },
          motionDoc: item.motionGraphics,
        });
      }
    });

    // 2. If a root MotionGraphicsDocument is provided and no visual items existed, add it directly
    if (motionDoc && visualItems.length === 0) {
      visualItems.push({
        id: motionDoc.id || 'root-motion-doc',
        type: 'motion',
        startFrame: 0,
        durationInFrames,
        zIndex: 100,
        layerIndex: 1,
        opacity: 1.0,
        transform: {
          xPercent: 50,
          yPercent: 50,
          scale: 1.0,
          rotation: 0,
          fit: 'contain',
        },
        motionDoc,
      });
    }

    // Sort visual items ascending by zIndex so higher z-index layers render above lower ones
    visualItems.sort((a, b) => a.zIndex - b.zIndex);

    return {
      projectId,
      title,
      width,
      height,
      fps,
      durationInFrames,
      background,
      visualItems,
      audioItems,
      audioDuckingEnabled: true,
    };
  }
}

