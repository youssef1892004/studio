/**
 * MUEJAM STUDIO — Video Layer Stream Manager
 *
 * Manages sequential, frame-accurate decoding streams for video layers using Mediabunny.
 * 
 * Performance & Architecture:
 * 1. Persistent VideoDecoder: Reuses a single VideoDecoder per contiguous active clip segment
 *    instead of destroying and recreating decoders on every frame via getSample().
 * 2. 1-Frame Lookahead Overlap: Initiates iterator.next() for frame f+1 BEFORE composing frame f,
 *    overlapping GPU video decoding with Canvas 2D composition and VideoEncoder submission.
 * 3. Strict Lifetime & Memory Management: Immediately closes each yielded VideoSample after draw,
 *    and terminates iterators via iterator.return() upon segment completion, error, or cancellation.
 * 4. Multi-Layer Support: Manages independent concurrent streams for overlapping video clips (e.g. PiP).
 */

import { VideoSample, VideoSampleSink } from 'mediabunny';
import { CanonicalComposition, CanonicalLayer } from './types';
import { FrameTime } from './frame-time';
import { VideoSinkEntry } from './webgpu-compositor';

export interface ActiveVideoStream {
  layerId: string;
  assetKey: string;
  entry: VideoSinkEntry;
  segmentStartFrame: number;
  segmentEndFrame: number;
  iterator: AsyncGenerator<VideoSample | null, void, unknown>;
  nextSamplePromise: Promise<IteratorResult<VideoSample | null, void>> | null;
  lastValidSample: VideoSample | null;
  isClosed: boolean;
}

export class VideoLayerStreamManager {
  private activeStreams = new Map<string, ActiveVideoStream>();

  /**
   * Ensures an active sequential stream exists for the given video layer at output frameNumber.
   * If no stream exists, or if the layer has transitioned to a new contiguous segment,
   * a new stream is instantiated with precalculated monotonic source timestamps.
   */
  public async prepareStream(
    layer: CanonicalLayer,
    entry: VideoSinkEntry,
    composition: CanonicalComposition,
    frameNumber: number
  ): Promise<ActiveVideoStream> {
    const layerId = layer.id;
    let stream = this.activeStreams.get(layerId);

    // If stream exists and frameNumber is within its valid segment, reuse it
    if (stream && !stream.isClosed && frameNumber >= stream.segmentStartFrame && frameNumber < stream.segmentEndFrame) {
      return stream;
    }

    // If an existing stream ended or frame is out of bounds, close it
    if (stream) {
      await this.closeStream(layerId);
    }

    // Determine contiguous active segment boundary
    const segmentStartFrame = frameNumber;
    const segmentEndFrame = layer.endFrame;

    // Generate monotonically increasing source timestamps for this contiguous segment
    const playbackRate = layer.audioData?.playbackRate || 1.0;
    const timestamps: number[] = [];

    for (let f = segmentStartFrame; f < segmentEndFrame; f++) {
      const localFrame = f - layer.startFrame;
      const sourceFrame = layer.sourceStartFrame + Math.floor(localFrame * playbackRate);
      const sourceTimeSeconds = FrameTime.frameToSeconds(sourceFrame, composition.fps);
      const targetSec = Math.max(0, sourceTimeSeconds);
      const safeSec = Math.max(entry.firstTimestamp, targetSec);
      timestamps.push(safeSec);
    }

    // Instantiate sequential iterator via Mediabunny samplesAtTimestamps
    const iterator = entry.sink.samplesAtTimestamps(timestamps);

    stream = {
      layerId,
      assetKey: layer.id || layer.source?.assetId || layer.source?.url || '',
      entry,
      segmentStartFrame,
      segmentEndFrame,
      iterator,
      nextSamplePromise: iterator.next(), // Prime 1-frame lookahead
      lastValidSample: null,
      isClosed: false,
    };

    this.activeStreams.set(layerId, stream);
    return stream;
  }

  /**
   * Retrieves the VideoSample for the given layer at frameNumber.
   * Immediately primes lookahead for frameNumber + 1 to overlap next decode with current compose.
   */
  public async getSample(
    layer: CanonicalLayer,
    entry: VideoSinkEntry,
    composition: CanonicalComposition,
    frameNumber: number
  ): Promise<VideoSample | null> {
    const stream = await this.prepareStream(layer, entry, composition, frameNumber);

    if (!stream.nextSamplePromise) {
      return null;
    }

    // Await the primed sample (which was decoding in background during previous frame's compose/encode)
    // Guard against decoder stalls (e.g., screen sleep / background tab GPU suspension) with a 15s timeout.
    const pendingPromise = stream.nextSamplePromise;
    let sampleResult: IteratorResult<VideoSample | null, void>;
    let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
    try {
      sampleResult = await Promise.race([
        pendingPromise,
        new Promise<IteratorResult<VideoSample | null, void>>((_, reject) => {
          timeoutHandle = setTimeout(() => {
            reject(new Error(`Video decode timeout (15s) at frame ${frameNumber} for layer '${layer.id}'`));
          }, 15_000);
        }),
      ]);
    } catch (err) {
      console.error(`[VideoStreamManager] Iterator failure at frame ${frameNumber} for layer '${layer.id}':`, err);
      // Close any late sample that resolves after timeout to prevent VideoSample GC leak.
      pendingPromise
        .then((res) => {
          if (res && !res.done && res.value) {
            try {
              res.value.close();
            } catch {}
          }
        })
        .catch(() => {});
      await this.closeStream(layer.id);
      throw err;
    } finally {
      if (timeoutHandle !== null) {
        clearTimeout(timeoutHandle);
      }
    }

    // Prime lookahead for next frame IMMEDIATELY before caller starts compositing
    if (frameNumber + 1 < stream.segmentEndFrame) {
      stream.nextSamplePromise = stream.iterator.next();
    } else {
      stream.nextSamplePromise = null;
    }

    const sample = (sampleResult && !sampleResult.done) ? sampleResult.value : null;

    if (sample) {
      return sample;
    }

    // Fallback: if sample is null at end or start, attempt to retrieve track first sample
    if (stream.lastValidSample) {
      try {
        return (stream.lastValidSample as any).clone?.() || null;
      } catch {
        return null;
      }
    }

    return null;
  }

  /**
   * Closes a specific layer stream and disposes its decoder.
   */
  public async closeStream(layerId: string): Promise<void> {
    const stream = this.activeStreams.get(layerId);
    if (!stream || stream.isClosed) return;

    stream.isClosed = true;
    const pending = stream.nextSamplePromise;
    stream.nextSamplePromise = null;

    // Close any unconsumed lookahead VideoSample so it is never left to GC.
    if (pending) {
      pending
        .then((res) => {
          if (res && !res.done && res.value) {
            try {
              res.value.close();
            } catch {}
          }
        })
        .catch(() => {});
    }

    try {
      if (stream.iterator && typeof stream.iterator.return === 'function') {
        await stream.iterator.return();
      }
    } catch (err) {
      console.warn(`[VideoStreamManager] Error closing iterator for layer '${layerId}':`, err);
    }

    if (stream.lastValidSample) {
      try {
        stream.lastValidSample.close();
      } catch {}
      stream.lastValidSample = null;
    }

    this.activeStreams.delete(layerId);
  }

  /**
   * Drains and disposes all active streams (called on export completion, cancellation, or error).
   */
  public async disposeAll(): Promise<void> {
    const layerIds = Array.from(this.activeStreams.keys());
    for (const id of layerIds) {
      await this.closeStream(id);
    }
    this.activeStreams.clear();
  }
}
