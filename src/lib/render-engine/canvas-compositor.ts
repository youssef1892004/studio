import { DeterministicTimeline, MuejamLayer } from './timeline-state';

/**
 * -------------------------------------------------------------
 * V3 Canvas Compositor (The Drawing Engine)
 * -------------------------------------------------------------
 * This engine takes a `DeterministicTimeline` and draws it onto 
 * an OffscreenCanvas frame-by-frame.
 * 
 * Rules:
 * 1. ZERO UI Logic: Everything is absolute coordinates.
 * 2. Hardware Accelerated: Uses OffscreenCanvas where available.
 * 3. Stateless: Render(frameX) must always produce exactly the same result.
 */
export class CanvasCompositor {
    public readonly canvas: HTMLCanvasElement | OffscreenCanvas;
    private ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

    constructor(private timeline: DeterministicTimeline) {
        // Use OffscreenCanvas for max GPU performance if supported outside DOM, fallback to standard
        if (typeof OffscreenCanvas !== 'undefined') {
            this.canvas = new OffscreenCanvas(timeline.resolution.width, timeline.resolution.height);
        } else {
            this.canvas = document.createElement('canvas');
            this.canvas.width = timeline.resolution.width;
            this.canvas.height = timeline.resolution.height;
        }

        // willReadFrequently is intentionally FALSE here because we are writing to it and 
        // instantly sending it to VideoEncoder via GPU-GPU transfer. Reading back to CPU is rare.
        const context = this.canvas.getContext('2d', { alpha: false });
        if (!context) throw new Error("Could not initialize 2D Graphics Context");
        
        this.ctx = context as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
        this.ctx.imageSmoothingEnabled = true;
        this.ctx.imageSmoothingQuality = timeline.exportQuality === 'high' ? 'high' : 'low';
    }

    /**
     * The master draw function. Given a specific frame index, it clears the canvas
     * and strictly draws all visible elements at that precise millisecond.
     * 
     * @param frameIndex The absolute timeline frame (e.g. 0 to 3600)
     * @param mediaAssets A map of pre-decoded assets (VideoFrame, ImageBitmap) for this exact frame.
     */
    public renderFrame(frameIndex: number, mediaAssets: Map<string, VideoFrame | ImageBitmap | HTMLImageElement>): void {
        // 1. Flush/Clear the canvas with a stark black background (Video Standard)
        this.ctx.fillStyle = '#000000';
        this.ctx.fillRect(0, 0, this.timeline.resolution.width, this.timeline.resolution.height);

        // 2. Filter layers visible at this exact frame
        const visibleLayers = this.timeline.layers.filter(
            layer => frameIndex >= layer.startFrame && frameIndex <= layer.endFrame
        );

        // 3. Mathematical Z-Index sorting
        visibleLayers.sort((a, b) => a.zIndex - b.zIndex);

        // 4. Paint Loop
        for (const layer of visibleLayers) {
            this.ctx.save();

            // Apply Global Opacity
            if (layer.opacity < 1.0) {
                this.ctx.globalAlpha = layer.opacity;
            }

            // Apply Hardware Shaders (CSS Filters mapped mathematically)
            if (layer.effects && layer.effects.length > 0) {
                this.ctx.filter = this.buildHardwareFilterString(layer);
            }

            // Route to specific renderer
            switch (layer.type) {
                case 'video':
                case 'image':
                    this.drawMediaLayer(layer, mediaAssets);
                    break;
                case 'text':
                    this.drawTextLayer(layer);
                    break;
            }

            this.ctx.restore(); // Drop context mutations before next layer
        }
    }

    private drawMediaLayer(layer: MuejamLayer, mediaAssets: Map<string, VideoFrame | ImageBitmap | HTMLImageElement>) {
        const visualSource = mediaAssets.get(layer.id);
        if (!visualSource) {
            // Buffer Miss! Strict behavior: draw a placeholder or skip. 
            // In a streaming pipeline, the coordinator MUST ensure it's ready.
            return;
        }

        this.ctx.drawImage(
            visualSource, 
            layer.position.x, 
            layer.position.y, 
            layer.size.width, 
            layer.size.height
        );
    }

    private drawTextLayer(layer: MuejamLayer) {
        if (!layer.textPayload) return;

        this.ctx.font = `${layer.fontSize || 40}px ${layer.fontFamily || 'Arial'}`;
        this.ctx.fillStyle = layer.hexColor || '#FFFFFF';
        this.ctx.textBaseline = 'top';

        // NOTE: Text limits, wrapping, and exact SVG tracing logic would expand here.
        this.ctx.fillText(layer.textPayload, layer.position.x, layer.position.y);
    }

    private buildHardwareFilterString(layer: MuejamLayer): string {
        let filterStr = '';
        for (const effect of layer.effects) {
            switch (effect.type) {
                case 'blur':
                    // value is mathematically defined as pixels
                    filterStr += `blur(${effect.value}px) `;
                    break;
                case 'brightness':
                    // value is percentage or ratio (e.g. 150 = 150%)
                    filterStr += `brightness(${effect.value}%) `;
                    break;
                case 'contrast':
                    filterStr += `contrast(${effect.value}%) `;
                    break;
                case 'grayscale':
                    filterStr += `grayscale(${effect.value}%) `;
                    break;
            }
        }
        return filterStr.trim();
    }
}
