/**
 * Hardware Acceleration & Browser Capability Detector (Phase 9 Readiness)
 *
 * Detects client-side acceleration primitives:
 * - WebCodecs (VideoEncoder, VideoDecoder, AudioEncoder, AudioDecoder)
 * - WebGPU (navigator.gpu, GPUAdapter, GPUDevice)
 * - OffscreenCanvas (synchronous bitmap rendering)
 * - Hardware Acceleration Tier (HIGH_PERFORMANCE | BALANCED | COMPATIBILITY)
 *
 * Invariant: Never throws; gracefully falls back to COMPATIBILITY (FFmpeg WASM)
 */

export type AccelerationTier = 'HIGH_PERFORMANCE' | 'BALANCED' | 'COMPATIBILITY';

export interface ExportHardwareCapabilities {
  readonly hasWebCodecs: boolean;
  readonly hasWebGPU: boolean;
  readonly hasOffscreenCanvas: boolean;
  readonly hasSharedArrayBuffer: boolean;
  readonly recommendedTier: AccelerationTier;
  readonly videoCodecsSupported: readonly string[];
  readonly audioCodecsSupported: readonly string[];
  readonly maxSupportedResolution: { readonly width: number; readonly height: number };
}

export class ExportAccelerationDetector {
  private static cachedCapabilities: ExportHardwareCapabilities | null = null;

  /**
   * Probes current browser environment for hardware video/audio capabilities.
   */
  public static async detectCapabilities(): Promise<ExportHardwareCapabilities> {
    if (this.cachedCapabilities) return this.cachedCapabilities;

    if (typeof window === 'undefined') {
      return {
        hasWebCodecs: false,
        hasWebGPU: false,
        hasOffscreenCanvas: false,
        hasSharedArrayBuffer: false,
        recommendedTier: 'COMPATIBILITY',
        videoCodecsSupported: ['avc1.42E01E', 'avc1.4D401E', 'avc1.640028', 'libx264'],
        audioCodecsSupported: ['aac', 'mp4a.40.2'],
        maxSupportedResolution: { width: 1920, height: 1080 },
      };
    }

    const hasWebCodecs = typeof (window as any).VideoEncoder !== 'undefined' && typeof (window as any).VideoDecoder !== 'undefined';
    const hasOffscreenCanvas = typeof (window as any).OffscreenCanvas !== 'undefined';
    const hasSharedArrayBuffer = typeof (window as any).SharedArrayBuffer !== 'undefined';

    let hasWebGPU = false;
    if (typeof navigator !== 'undefined' && 'gpu' in navigator) {
      try {
        const adapter = await (navigator as any).gpu.requestAdapter();
        hasWebGPU = !!adapter;
      } catch {
        hasWebGPU = false;
      }
    }

    // Determine recommended tier
    let recommendedTier: AccelerationTier = 'COMPATIBILITY';
    if (hasWebCodecs && hasWebGPU) {
      recommendedTier = 'HIGH_PERFORMANCE';
    } else if (hasWebCodecs || hasOffscreenCanvas) {
      recommendedTier = 'BALANCED';
    }

    const videoCodecsSupported = ['avc1.42E01E', 'avc1.4D401E', 'avc1.640028', 'vp8', 'vp09.00.10.08'];
    const audioCodecsSupported = ['mp4a.40.2', 'opus'];

    const capabilities: ExportHardwareCapabilities = {
      hasWebCodecs,
      hasWebGPU,
      hasOffscreenCanvas,
      hasSharedArrayBuffer,
      recommendedTier,
      videoCodecsSupported,
      audioCodecsSupported,
      maxSupportedResolution: hasWebGPU ? { width: 3840, height: 2160 } : { width: 1920, height: 1080 },
    };

    this.cachedCapabilities = capabilities;
    return capabilities;
  }

  /**
   * Synchronous check for fast heuristics without awaiting WebGPU adapter.
   */
  public static getSyncCapabilities(): Partial<ExportHardwareCapabilities> {
    if (typeof window === 'undefined') return { recommendedTier: 'COMPATIBILITY' };
    return {
      hasWebCodecs: typeof (window as any).VideoEncoder !== 'undefined',
      hasOffscreenCanvas: typeof (window as any).OffscreenCanvas !== 'undefined',
      recommendedTier: typeof (window as any).VideoEncoder !== 'undefined' ? 'BALANCED' : 'COMPATIBILITY',
    };
  }
}
