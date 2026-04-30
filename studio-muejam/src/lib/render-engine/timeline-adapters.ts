import { ProjectDataV2, TimelineItem, AspectRatioPreset } from '../types';
import { DeterministicTimeline, MuejamLayer, AudioLayer, RenderEffect } from './timeline-state';

/**
 * Converts dynamic UI Project State into absolute Mathematical Engine State.
 */
export function convertToDeterministicTimeline(
    projectData: ProjectDataV2, 
    preset: AspectRatioPreset, 
    fps: 30 | 60 = 30
): DeterministicTimeline {
    
    // Find absolute duration by looking at the furthest clip end
    let maxSeconds = 0;
    for (const layer of projectData.layers) {
        for (const clip of layer.clips) {
            if (clip.start + clip.duration > maxSeconds) {
                maxSeconds = clip.start + clip.duration;
            }
        }
    }

    const totalFrames = Math.ceil(maxSeconds * fps);

    const deterministicTimeline: DeterministicTimeline = {
        version: 'v3.0.0',
        resolution: {
            width: preset.width,
            height: preset.height
        },
        fps: fps,
        totalFrames: Math.max(totalFrames, fps), // Minimum 1 second
        layers: [],
        audioTracks: [],
        exportQuality: 'high'
    };

    // Flatten UI layers into absolute GPU-ordered arrays
    // Order matters mathematically: Bottom layer (index 0) is drawn first.
    projectData.layers.forEach((layer, layerIndex) => {
        if (!layer.isVisible) return;

        layer.clips.forEach(clip => {
            // Shared timing mapping
            const startFrame = Math.round(clip.start * fps);
            const endFrame = Math.round((clip.start + clip.duration) * fps);
            const sourceStartFrame = clip.mediaStartOffset ? Math.round(clip.mediaStartOffset * fps) : 0;

            if (clip.type === 'audio' || clip.type === 'voice' || clip.type === 'music') {
                deterministicTimeline.audioTracks.push({
                    id: clip.id,
                    sourceUrl: clip.audioUrl || clip.url || '',
                    startFrame,
                    endFrame,
                    sourceStartFrame,
                    volume: clip.volume !== undefined ? clip.volume : 1.0
                });
            } else if (clip.type === 'video' || clip.type === 'image' || clip.type === 'text') {
                
                // Base effects mapping
                const effects: RenderEffect[] = [];
                if (clip.adjustments) {
                    if (clip.adjustments.brightness !== undefined && clip.adjustments.brightness !== 1) {
                        effects.push({ type: 'brightness', value: clip.adjustments.brightness * 100 });
                    }
                    if (clip.adjustments.contrast !== undefined && clip.adjustments.contrast !== 1) {
                        effects.push({ type: 'contrast', value: clip.adjustments.contrast * 100 });
                    }
                }

                // Transform mapping
                // Fallback width/height to half screen if not provided, for scaling
                const baseWidth = clip.transform?.width || (preset.width / 2);
                const baseHeight = clip.transform?.height || (preset.height / 2);
                const scale = clip.transform?.scale || 1.0;

                const finalWidth = baseWidth * scale;
                const finalHeight = baseHeight * scale;
                
                const x = clip.transform?.x !== undefined ? clip.transform.x : (preset.width / 2) - (finalWidth / 2);
                const y = clip.transform?.y !== undefined ? clip.transform.y : (preset.height / 2) - (finalHeight / 2);

                const renderLayer: MuejamLayer = {
                    id: clip.id,
                    type: clip.type as 'video' | 'image' | 'text',
                    sourceUrl: clip.url,
                    startFrame,
                    endFrame,
                    sourceStartFrame,
                    
                    position: { x, y },
                    size: { width: finalWidth, height: finalHeight },
                    zIndex: layerIndex,
                    opacity: clip.opacity !== undefined ? clip.opacity : 1.0,
                    effects
                };

                // Inject Text Payloads
                if (clip.type === 'text') {
                    renderLayer.textPayload = clip.content;
                    renderLayer.fontSize = clip.textStyle?.fontSize;
                    renderLayer.fontFamily = clip.textStyle?.fontFamily;
                    renderLayer.hexColor = clip.textStyle?.color;
                }

                deterministicTimeline.layers.push(renderLayer);
            }
        });
    });

    return deterministicTimeline;
}
