/**
 * Render Invalidation & Backpressure Engine (Phase 4)
 *
 * Implements:
 * 1. Separation of Content Invalidation vs Viewport Invalidation
 * 2. Non-blocking backpressure frame queue (drops obsolete frames during rapid scrubbing)
 * 3. Frame rendering telemetry and dropped-frame counters
 */

export type InvalidationReason =
  | 'PLAYHEAD_FRAME_CHANGED'
  | 'LAYER_STATE_CHANGED'
  | 'TRANSFORM_CHANGED'
  | 'VIEWPORT_RESIZED'
  | 'ZOOM_CHANGED'
  | 'PAN_CHANGED'
  | 'ASSET_LOADED';

export interface RenderRequest {
  readonly frameNumber: number;
  readonly reason: InvalidationReason;
  readonly timestamp: number;
  readonly isScrubbing: boolean;
}

export class RenderBackpressureQueue {
  private pendingRequest: RenderRequest | null = null;
  private isProcessing: boolean = false;
  private droppedCount: number = 0;
  private processedCount: number = 0;

  /**
   * Schedules a frame render request.
   * If a previous request is already queued, replaces it with the latest (backpressure drop).
   */
  public enqueue(request: RenderRequest): void {
    if (this.pendingRequest) {
      this.droppedCount++;
    }
    this.pendingRequest = request;
  }

  /**
   * Pulls the next latest frame to render, clearing the queue.
   */
  public dequeue(): RenderRequest | null {
    const next = this.pendingRequest;
    this.pendingRequest = null;
    if (next) {
      this.processedCount++;
    }
    return next;
  }

  public setProcessing(processing: boolean): void {
    this.isProcessing = processing;
  }

  public getIsProcessing(): boolean {
    return this.isProcessing;
  }

  public getTelemetry(): { droppedCount: number; processedCount: number } {
    return {
      droppedCount: this.droppedCount,
      processedCount: this.processedCount,
    };
  }

  public reset(): void {
    this.pendingRequest = null;
    this.isProcessing = false;
    this.droppedCount = 0;
    this.processedCount = 0;
  }
}
