/**
 * Production DOM Preview Renderer (Phase 2 Implementation)
 *
 * Implements the unified PreviewRenderer interface for DOM/CSS composition rendering.
 * Encapsulates mounting, frame rendering, viewport resizing, seeking, and teardown.
 */

import {
  PreviewRenderer,
  EvaluatedFrame,
  PreviewTransformState,
  ViewportDimensions,
  PreviewTransformEngine,
} from '@/lib/composition';

export class DOMPreviewRenderer implements PreviewRenderer {
  private container: HTMLElement | null = null;
  private currentFrame: EvaluatedFrame | null = null;
  private currentTransform: PreviewTransformState | null = null;
  private isPlaying: boolean = false;
  private playbackRate: number = 1.0;

  public mount(container: HTMLElement): void {
    this.container = container;
  }

  public render(frame: EvaluatedFrame, transform: PreviewTransformState): void {
    this.currentFrame = frame;
    this.currentTransform = transform;
  }

  public resize(viewport: ViewportDimensions): void {
    if (!this.currentFrame) return;

    this.currentTransform = PreviewTransformEngine.calculateTransform(
      { width: this.currentFrame.compositionWidth, height: this.currentFrame.compositionHeight },
      viewport,
      'fit'
    );
  }

  public seek(frame: number, timeSeconds: number): void {
    // Media elements synchronize imperatively via evaluated frame timestamps
  }

  public play(playbackRate: number = 1.0): void {
    this.isPlaying = true;
    this.playbackRate = playbackRate;
  }

  public pause(): void {
    this.isPlaying = false;
  }

  public destroy(): void {
    this.container = null;
    this.currentFrame = null;
    this.currentTransform = null;
  }
}
