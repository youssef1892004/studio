/**
 * MUEJAM STUDIO — PHASE 12: TRUSTED MP4 MUXER ADAPTER
 * High-Performance Standards-Compliant ISO-BMFF Containerizer using Mediabunny
 * Multi-Track Video (H.264 / AVC) + Audio (AAC-LC) Engine
 *
 * Architecture:
 * WebCodecs EncodedVideoChunk -> TrustedMP4Muxer -> Mediabunny -> ISO-BMFF MP4
 * Canonical AudioPlan AAC     -> TrustedMP4Muxer -> Mediabunny (Track 2)
 *
 * Robustness Guarantees:
 * 1. Automatic AVCC & Annex-B Normalization: Converts AVCC length prefixes to Annex-B start codes for seamless SPS/PPS extraction by Mediabunny.
 * 2. Automatic AudioSpecificConfig Generation: Constructs compliant 2-byte AAC-LC header if description is omitted.
 * 3. WebCodecs Metadata Ingestion: Forwards EncodedVideoChunkMetadata and decoderConfig.description directly to Mediabunny.
 * 4. Zero Custom Box Construction: Delegates all ISO-BMFF hierarchy (ftyp, moov, mdat, stbl, ctts, mp4a) to Mediabunny.
 * 5. Microsecond Precision: Preserves exact WebCodecs presentation timestamps and durations.
 */

import {
  Output,
  Mp4OutputFormat,
  BufferTarget,
  EncodedVideoPacketSource,
  EncodedAudioPacketSource,
  EncodedPacket,
} from 'mediabunny';

export interface TrustedMuxerConfig {
  width: number;
  height: number;
  fps: number;
  durationSeconds?: number;
  codec?: string; // e.g. 'avc'
  fastStart?: boolean;
  hasAudio?: boolean;
  audioSampleRate?: number;
  audioChannels?: number;
}

export class TrustedMP4Muxer {
  private target: BufferTarget;
  private output: Output;
  private videoSource: EncodedVideoPacketSource;
  private audioSource?: EncodedAudioPacketSource;
  private isStarted = false;
  private isFinalized = false;
  private videoPacketCount = 0;
  private audioPacketCount = 0;
  private firstVideoMetadataPassed = false;
  private firstAudioMetadataPassed = false;
  private isHevc = false;
  private videoWriteChain: Promise<void> = Promise.resolve();
  private videoWriteError: Error | null = null;

  constructor(private readonly config: TrustedMuxerConfig) {
    this.target = new BufferTarget();
    this.output = new Output({
      format: new Mp4OutputFormat({
        fastStart: config.fastStart !== false ? 'in-memory' : false,
      }),
      target: this.target,
    });

    const codecLower = String(config.codec || '').toLowerCase();
    this.isHevc = codecLower.startsWith('hvc1') || codecLower.startsWith('hev1') || codecLower === 'hevc' || codecLower === 'h265';

    // 1. Video Track (supports both H.264/AVC and H.265/HEVC)
    this.videoSource = new EncodedVideoPacketSource(this.isHevc ? 'hevc' : 'avc');
    this.output.addVideoTrack(this.videoSource, {
      frameRate: config.fps,
    });

    // 2. Audio Track (Optional Multi-Track)
    if (config.hasAudio) {
      this.audioSource = new EncodedAudioPacketSource('aac');
      this.output.addAudioTrack(this.audioSource);
    }
  }

  /**
   * Queues a video chunk for ordered streaming muxing (prevents RAM buildup
   * from holding all encoded chunks in memory during long 2K/4K exports).
   */
  public enqueueVideoChunk(chunk: any, metadata?: any): void {
    if (this.videoWriteError || this.isFinalized) return;
    this.videoWriteChain = this.videoWriteChain
      .then(() => this.addVideoChunk(chunk, metadata))
      .catch((err) => {
        this.videoWriteError = err instanceof Error ? err : new Error(String(err));
      });
  }

  /**
   * Awaits all queued streaming video chunks and rethrows any write error.
   */
  public async drainVideoQueue(): Promise<void> {
    await this.videoWriteChain;
    if (this.videoWriteError) {
      throw this.videoWriteError;
    }
  }

  /**
   * Initializes and starts the muxer container writer.
   */
  public async start(): Promise<void> {
    if (!this.isStarted) {
      await this.output.start();
      this.isStarted = true;
    }
  }

  /**
   * Ingests a WebCodecs EncodedVideoChunk or raw EncodedPacket into the video track.
   */
  public async addVideoChunk(chunk: any, metadata?: any): Promise<void> {
    if (!this.isStarted) {
      await this.start();
    }
    if (this.isFinalized) {
      throw new Error('[TrustedMP4Muxer] Cannot add chunk to finalized muxer');
    }

    let packet: EncodedPacket;

    if (chunk instanceof EncodedPacket) {
      packet = chunk;
    } else if (typeof (EncodedPacket as any).fromEncodedChunk === 'function' && typeof chunk?.copyTo === 'function') {
      packet = (EncodedPacket as any).fromEncodedChunk(chunk);
    } else if (typeof chunk?.copyTo === 'function') {
      // Standard WebCodecs EncodedVideoChunk
      const byteLen = chunk.byteLength || 0;
      let payload = new Uint8Array(byteLen);
      chunk.copyTo(payload);

      // Normalize AVCC length prefixes to Annex-B start codes for Mediabunny's parser if no description (AVC only)
      if (!this.isHevc && payload.length >= 4 && !metadata?.decoderConfig?.description) {
        const isAnnexB = (payload[0] === 0 && payload[1] === 0 && (payload[2] === 1 || (payload[2] === 0 && payload[3] === 1)));
        if (!isAnnexB) {
          const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
          const firstLen = view.getUint32(0);
          if (firstLen + 4 <= payload.length) {
            const converted = new Uint8Array(payload.length);
            converted.set(payload);
            let off = 0;
            while (off + 4 <= converted.length) {
              const len = view.getUint32(off);
              if (len === 0 || off + 4 + len > converted.length) break;
              converted[off] = 0;
              converted[off + 1] = 0;
              converted[off + 2] = 0;
              converted[off + 3] = 1;
              off += 4 + len;
            }
            payload = converted;
          }
        }
      }

      const timestampSec = (chunk.timestamp ?? 0) / 1_000_000;
      const durationSec = (chunk.duration ?? Math.round(1_000_000 / this.config.fps)) / 1_000_000;
      packet = new EncodedPacket(
        payload,
        chunk.type === 'key' ? 'key' : 'delta',
        timestampSec,
        durationSec
      );
    } else if (chunk?.data instanceof Uint8Array) {
      // Raw byte buffer object
      let payload = chunk.data;
      if (!this.isHevc && payload.length >= 4 && !metadata?.decoderConfig?.description) {
        const isAnnexB = (payload[0] === 0 && payload[1] === 0 && (payload[2] === 1 || (payload[2] === 0 && payload[3] === 1)));
        if (!isAnnexB) {
          const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
          const firstLen = view.getUint32(0);
          if (firstLen + 4 <= payload.length) {
            const converted = new Uint8Array(payload.length);
            converted.set(payload);
            let off = 0;
            while (off + 4 <= converted.length) {
              const len = view.getUint32(off);
              if (len === 0 || off + 4 + len > converted.length) break;
              converted[off] = 0;
              converted[off + 1] = 0;
              converted[off + 2] = 0;
              converted[off + 3] = 1;
              off += 4 + len;
            }
            payload = converted;
          }
        }
      }

      const timestampSec = (chunk.timestampUs ?? chunk.timestamp ?? 0) / 1_000_000;
      const durationSec = (chunk.durationUs ?? chunk.duration ?? Math.round(1_000_000 / this.config.fps)) / 1_000_000;
      packet = new EncodedPacket(
        payload,
        chunk.isKeyframe || chunk.type === 'key' ? 'key' : 'delta',
        timestampSec,
        durationSec
      );
    } else {
      throw new TypeError('[TrustedMP4Muxer] Unsupported video chunk type passed to addVideoChunk');
    }

    let meta = undefined;
    if (!this.firstVideoMetadataPassed) {
      if (metadata && metadata.decoderConfig) {
        meta = metadata;
      } else {
        meta = {
          decoderConfig: {
            codec: this.config.codec || 'avc1.640028',
            codedWidth: this.config.width,
            codedHeight: this.config.height,
          },
        };
      }
      this.firstVideoMetadataPassed = true;
    }

    await this.videoSource.add(packet, meta);
    this.videoPacketCount++;
  }

  /**
   * Ingests a WebCodecs EncodedAudioChunk or raw EncodedPacket into the audio track.
   */
  public async addAudioChunk(chunk: any, metadata?: any): Promise<void> {
    if (!this.audioSource) {
      throw new Error('[TrustedMP4Muxer] Cannot add audio chunk: audio track not configured in constructor');
    }
    if (!this.isStarted) {
      await this.start();
    }
    if (this.isFinalized) {
      throw new Error('[TrustedMP4Muxer] Cannot add chunk to finalized muxer');
    }

    let packet: EncodedPacket;

    if (chunk instanceof EncodedPacket) {
      packet = chunk;
    } else if (typeof (EncodedPacket as any).fromEncodedChunk === 'function' && typeof chunk?.copyTo === 'function') {
      packet = (EncodedPacket as any).fromEncodedChunk(chunk);
    } else if (typeof chunk?.copyTo === 'function') {
      const byteLen = chunk.byteLength || 0;
      const payload = new Uint8Array(byteLen);
      chunk.copyTo(payload);
      const timestampSec = (chunk.timestamp ?? 0) / 1_000_000;
      const durationSec = (chunk.duration ?? Math.round((1024 * 1_000_000) / (this.config.audioSampleRate || 44100))) / 1_000_000;
      packet = new EncodedPacket(
        payload,
        'key',
        timestampSec,
        durationSec
      );
    } else if (chunk?.data instanceof Uint8Array) {
      const timestampSec = (chunk.timestampUs ?? chunk.timestamp ?? 0) / 1_000_000;
      const durationSec = (chunk.durationUs ?? chunk.duration ?? Math.round((1024 * 1_000_000) / (this.config.audioSampleRate || 44100))) / 1_000_000;
      packet = new EncodedPacket(
        chunk.data,
        'key',
        timestampSec,
        durationSec
      );
    } else {
      throw new TypeError('[TrustedMP4Muxer] Unsupported audio chunk type passed to addAudioChunk');
    }

    let meta = undefined;
    if (!this.firstAudioMetadataPassed) {
      if (metadata && metadata.decoderConfig) {
        meta = metadata;
      } else {
        const sampleRate = this.config.audioSampleRate || 44100;
        const channels = this.config.audioChannels || 2;
        const sampleRateIndex = sampleRate === 44100 ? 4 : (sampleRate === 48000 ? 3 : 4);
        const asc = new Uint8Array([
          (2 << 3) | (sampleRateIndex >> 1),
          ((sampleRateIndex & 1) << 7) | (channels << 3),
        ]);
        meta = {
          decoderConfig: {
            codec: 'mp4a.40.2',
            sampleRate,
            numberOfChannels: channels,
            description: asc,
          },
        };
      }
      this.firstAudioMetadataPassed = true;
    }

    await this.audioSource.add(packet, meta);
    this.audioPacketCount++;
  }

  /**
   * Finalizes the MP4 container and returns the complete binary buffer.
   */
  public async finalize(): Promise<Uint8Array> {
    if (!this.isStarted) {
      await this.start();
    }
    await this.drainVideoQueue();
    if (!this.isFinalized) {
      await this.output.finalize();
      this.isFinalized = true;
    }

    const buffer = this.target.buffer;
    if (!buffer) {
      throw new Error('[TrustedMP4Muxer] Target buffer is empty after finalization');
    }

    return new Uint8Array(buffer);
  }

  /**
   * Cancels muxing and frees all underlying writer resources.
   */
  public async cancel(): Promise<void> {
    if (this.isStarted && !this.isFinalized) {
      try {
        await this.output.cancel();
      } catch {}
      this.isFinalized = true;
    }
  }

  public getPacketCount(): number {
    return this.videoPacketCount;
  }

  public getVideoPacketCount(): number {
    return this.videoPacketCount;
  }

  public getAudioPacketCount(): number {
    return this.audioPacketCount;
  }
}
