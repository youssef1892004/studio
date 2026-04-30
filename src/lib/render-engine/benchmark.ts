export interface BenchmarkResult {
    webCodecsSupported: boolean;
    hardwareAccelerationAccurate: boolean;
    maxResolution: '1080p' | '720p' | '480p' | null;
    fps: number;
    encodeLatencyMs: number;
    droppedFrames: number;
    queueStable: boolean;
    isClientCapable: boolean;
    errorReason?: string;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function runMicroBenchmark(strictMode = true): Promise<BenchmarkResult> {
    const result: BenchmarkResult = {
        webCodecsSupported: false,
        hardwareAccelerationAccurate: false,
        maxResolution: null,
        fps: 0,
        encodeLatencyMs: 0,
        droppedFrames: 0,
        queueStable: false,
        isClientCapable: false,
    };

    // 1. Initial API Check
    if (typeof window === 'undefined' || !('VideoEncoder' in window)) {
        result.errorReason = 'WebCodecs API not supported';
        return result;
    }

    result.webCodecsSupported = true;

    try {
        // 2. Hardware Config Detection (1080p target)
        const codecsToTry = [
            'avc1.4d002a', // H.264 Main Profile
            'avc1.42E01E', // H.264 Baseline Profile (Better compatibility)
            'vp8',         // VP8 (Excellent cross-browser support)
            'vp09.00.10.08'// VP9 
        ];

        let selectedConfig: VideoEncoderConfig | null = null;

        for (const codec of codecsToTry) {
            for (const hwAccel of ['prefer-hardware', 'no-preference'] as HardwareAcceleration[]) {
                const config: VideoEncoderConfig = {
                    codec: codec,
                    width: 1920,
                    height: 1080,
                    bitrate: 5_000_000,
                    framerate: 30,
                    hardwareAcceleration: hwAccel,
                };

                const support = await VideoEncoder.isConfigSupported(config);
                if (support.supported) {
                    selectedConfig = config;
                    result.maxResolution = '1080p';
                    break;
                } else {
                    // Downscale fallback
                    config.width = 1280;
                    config.height = 720;
                    const fallbackSupport = await VideoEncoder.isConfigSupported(config);
                    if (fallbackSupport.supported) {
                        selectedConfig = config;
                        result.maxResolution = '720p';
                        break;
                    }
                }
            }
            if (selectedConfig) break;
        }

        if (!selectedConfig) {
            result.errorReason = 'No supported VideoEncoder configuration found (tried H.264, VP8, VP9)';
            return result;
        }

        // 3. Active Render Pipeline Benchmark (1 Sec / 30 Frames)
        const targetFrames = 30;
        let encodedFrames = 0;
        let totalEncodeTimeMs = 0;
        let maxQueueSize = 0;
        
        const canvas = document.createElement('canvas');
        canvas.width = selectedConfig.width || 1920;
        canvas.height = selectedConfig.height || 1080;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        
        if (!ctx) {
            result.errorReason = 'Canvas 2D context not available';
            return result;
        }

        const startTime = performance.now();

        await new Promise<void>((resolve, reject) => {
            let encoder: VideoEncoder | null = null;
            let timeoutId = setTimeout(() => reject(new Error("Timeout during benchmark")), 5000);

            try {
                encoder = new VideoEncoder({
                    output: (chunk, meta) => {
                        encodedFrames++;
                    },
                    error: (e) => {
                        clearTimeout(timeoutId);
                        reject(e);
                    }
                });

                encoder.configure(selectedConfig!);

                // Simulate heavy streaming loop with backpressure constraint checks
                (async () => {
                    try {
                        for (let i = 0; i < targetFrames; i++) {
                            // Fake GPU render load
                            ctx.fillStyle = i % 2 === 0 ? 'red' : 'blue';
                            ctx.fillRect(0, 0, canvas.width, canvas.height);
                            ctx.fillStyle = 'white';
                            ctx.font = '50px Arial';
                            ctx.fillText(`Frame ${i}`, 50, 100);

                            const frame = new VideoFrame(canvas, { timestamp: i * 33333 }); // ~30fps
                            
                            // Check Encoder Queue limit to prevent Memory crash (DNA Rule A)
                            if (encoder!.encodeQueueSize > 5) {
                                maxQueueSize = Math.max(maxQueueSize, encoder!.encodeQueueSize);
                                // Wait for the queue to drain slightly (simulate thread yielding)
                                await sleep(10); 
                            }

                            const encodeStart = performance.now();
                            encoder!.encode(frame, { keyFrame: i === 0 });
                            totalEncodeTimeMs += (performance.now() - encodeStart);
                            
                            frame.close(); // Crucial: Immediate manual garbage collection (DNA Rule C)
                        }
                        
                        await encoder!.flush(); // Waits for all frames to be outputted
                        clearTimeout(timeoutId);
                        encoder!.close();
                        resolve();
                    } catch (err) {
                        clearTimeout(timeoutId);
                        reject(err);
                    }
                })();

            } catch (err) {
                clearTimeout(timeoutId);
                if (encoder && encoder.state !== 'closed') encoder.close();
                reject(err);
            }
        });

        const totalElapsedTime = performance.now() - startTime;

        result.fps = Math.round((targetFrames / totalElapsedTime) * 1000);
        result.encodeLatencyMs = Number((totalEncodeTimeMs / targetFrames).toFixed(2));
        result.droppedFrames = targetFrames - encodedFrames;
        result.queueStable = maxQueueSize <= 10; // If it ballooned, memory control is unstable

        // 4. Decision Matrix
        // If FPS > 25, latency per frame is less than 33ms, and the queue did not explode
        if (result.fps >= 25 && result.encodeLatencyMs < 40 && result.queueStable && result.droppedFrames === 0) {
            result.isClientCapable = true;
        } else {
            result.errorReason = `Benchmark failed thresholds (FPS: ${result.fps}, Latency: ${result.encodeLatencyMs}ms, MaxQueue: ${maxQueueSize})`;
        }

    } catch (err: any) {
        result.errorReason = err.message || 'Fatal error during benchmark execution';
    }

    return result;
}
