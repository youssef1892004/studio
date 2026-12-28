/**
 * Export Frame & Stream Plan Builder (Phase 6)
 *
 * Constructs deterministic execution plans for:
 * 1. Video layer trims, media offsets, playback rates, and transforms
 * 2. Audio streams, gain curves, fades, and start delays
 * 3. Text & subtitle overlays with Arabic RTL detection and Cairo typography
 * 4. Per-frame evaluations using the canonical FrameEvaluator
 */

import { CanonicalComposition, CanonicalLayer } from './types';
import { FrameEvaluator, EvaluatedFrame } from './evaluator';
import {
  ExportRenderPlan,
  VideoLayerPlan,
  AudioStreamPlan,
  TextOverlayPlan,
  CanonicalExportSettings,
} from './export-types';
import { detectTextDirection } from '../subtitleSegmentation';

export class ExportFramePlanBuilder {
  /**
   * Generates a complete, deterministic ExportRenderPlan from CanonicalComposition.
   */
  public static buildPlan(
    composition: CanonicalComposition,
    settings?: CanonicalExportSettings
  ): ExportRenderPlan {
    const targetFps = settings?.fps ?? composition.fps;
    const targetWidth = settings?.width ?? composition.width;
    const targetHeight = settings?.height ?? composition.height;

    const videoLayers: VideoLayerPlan[] = [];
    const audioStreams: AudioStreamPlan[] = [];
    const textOverlays: TextOverlayPlan[] = [];

    for (const layer of composition.layers) {
      if (layer.hidden || !layer.visible) continue;

      if (layer.type === 'video' || layer.type === 'image' || layer.type === 'scene') {
        const mediaSourceUrl = layer.source?.url || '';
        videoLayers.push({
          layerId: layer.id,
          sourceUrl: mediaSourceUrl,
          startFrame: layer.startFrame,
          endFrame: layer.endFrame,
          sourceStartFrame: layer.sourceStartFrame,
          playbackRate: layer.audioData?.playbackRate ?? 1.0,
          zIndex: layer.zIndex,
          transform: { ...layer.transform },
          opacity: layer.transform.opacity,
          fit: layer.transform.fit,
          volume: layer.audioData?.volume ?? 1.0,
        });
      }

      if (layer.type === 'text' || layer.type === 'subtitle') {
        if (layer.textData) {
          const isRTL = detectTextDirection(layer.textData.content) === 'rtl';
          textOverlays.push({
            layerId: layer.id,
            content: layer.textData.content,
            startFrame: layer.startFrame,
            endFrame: layer.endFrame,
            zIndex: layer.zIndex,
            transform: { ...layer.transform },
            opacity: layer.transform.opacity,
            isRTL,
            fontSize: layer.textData.fontSize,
            fontFamily: layer.textData.fontFamily,
            color: layer.textData.color,
            backgroundColor: layer.textData.backgroundColor,
            textAlign: layer.textData.textAlign as any,
            lineHeight: layer.textData.lineHeight,
          });
        }
      }
    }

    // Audio tracks from media-backed visual layers with audio + canonicalAudioLayers.
    // Programmatic Motion Graphics / Remotion scenes and layers without a valid media URL must never be treated as audio sources.
    const allAudioSources = [
      ...composition.layers.filter(
        (l) =>
          (l.type === 'video' || l.type === 'scene') &&
          !l.motionGraphics &&
          !(l as any).remotionScene &&
          !l.hidden &&
          l.visible !== false &&
          Boolean(l.source?.url && l.source.url.trim().length > 0) &&
          Boolean(l.audioData && !l.audioData.isMuted && l.audioData.volume > 0)
      ),
      ...composition.audioLayers.filter(
        (l) =>
          !l.hidden &&
          l.visible !== false &&
          Boolean(l.source?.url && l.source.url.trim().length > 0) &&
          (l.audioData ? !l.audioData.isMuted && l.audioData.volume > 0 : true)
      ),
    ];

    for (const layer of allAudioSources) {
      const sourceUrl = (layer.source?.url || '').trim();
      if (!sourceUrl) continue;

      const volume = layer.audioData?.isMuted ? 0 : (layer.audioData?.volume ?? 1.0);
      if (volume <= 0) continue;

      const delayMs = Math.round((layer.startFrame / composition.fps) * 1000);
      const durationSeconds = (layer.endFrame - layer.startFrame) / composition.fps;
      if (durationSeconds <= 0) continue;

      const rawType = String((layer as any).type || 'audio').toLowerCase();
      const streamRole: AudioStreamPlan['streamRole'] =
        rawType === 'voice'
          ? 'voice'
          : rawType === 'music'
            ? 'music'
            : rawType === 'sfx'
              ? 'sfx'
              : rawType === 'video'
                ? 'video'
                : /\bsfx\b|sound_effect/i.test(`${layer.id} ${layer.name || ''}`)
                  ? 'sfx'
                  : /\bmusic\b|bgm|music_bed/i.test(`${layer.id} ${layer.name || ''}`)
                    ? 'music'
                    : /\bvoice\b|\bvo_/i.test(`${layer.id} ${layer.name || ''}`)
                      ? 'voice'
                      : 'audio';
      const loop = Boolean((layer.audioData as any)?.loop || (layer as any).loop || streamRole === 'music');

      audioStreams.push({
        layerId: layer.id,
        sourceUrl,
        startFrame: layer.startFrame,
        endFrame: layer.endFrame,
        sourceStartFrame: layer.sourceStartFrame,
        playbackRate: layer.audioData?.playbackRate ?? 1.0,
        volume,
        fadeInFrames: layer.audioData?.fadeInFrames ?? 0,
        fadeOutFrames: layer.audioData?.fadeOutFrames ?? 0,
        delayMs,
        durationSeconds,
        streamRole,
        loop,
      });
    }

    // Sort layers deterministically by z-index
    videoLayers.sort((a, b) => a.zIndex - b.zIndex);
    textOverlays.sort((a, b) => a.zIndex - b.zIndex);

    // Compute per-frame evaluations
    const perFrameEvaluations: EvaluatedFrame[] = [];
    for (let f = 0; f < composition.durationFrames; f++) {
      perFrameEvaluations.push(FrameEvaluator.evaluate(composition, f));
    }

    return {
      compositionId: composition.id,
      width: targetWidth,
      height: targetHeight,
      fps: targetFps,
      totalFrames: composition.durationFrames,
      durationSeconds: composition.durationSeconds,
      videoLayers,
      audioStreams,
      textOverlays,
      perFrameEvaluations,
    };
  }
}
