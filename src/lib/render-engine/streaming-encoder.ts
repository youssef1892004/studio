/**
 * Streaming Pipeline Core
 * 
 * Implements Phase 2 Rules: Strict memory backpressure on VideoEncoder.
 */

export class EncoderPipeline {
    private encoder: VideoEncoder | null = null;
    private maxQueueSize: number = 8;
    private isClosed = false;

    constructor(
        private config: VideoEncoderConfig,
        private onChunk: (chunk: EncodedVideoChunk, meta?: EncodedVideoChunkMetadata) => void,
        private onError: (error: Error) => void
    ) {}

    /**
     * Initializes the WebCodecs Video Encoder.
     */
    public async initialize(): Promise<void> {
        this.encoder = new VideoEncoder({
            output: (chunk, meta) => {
                this.onChunk(chunk, meta);
            },
            error: (e) => {
                this.handleError(e);
            }
        });

        const support = await VideoEncoder.isConfigSupported(this.config);
        if (!support.supported) {
            throw new Error(`Encoder config not supported: codec=${this.config.codec}`);
        }

        this.encoder.configure(this.config);
    }

    /**
     * Enqueue a newly rendered canvas frame for encoding.
     * Appends aggressive backpressure. The loop WILL pause if the queue inflates.
     */
    public async encodeFrame(canvas: HTMLCanvasElement, frameIndex: number, fps: number): Promise<void> {
        if (!this.encoder || this.isClosed) throw new Error("Encoder not initialized or closed");

        // 🚨 MEMORY WATCHDOG (DNA RULE A): Pause execution if the encoding queue is too full.
        // Prevents exponential growth of unencoded frames eating all system RAM.
        while (this.encoder.encodeQueueSize >= this.maxQueueSize) {
            await new Promise(resolve => setTimeout(resolve, 5)); // Yield thread
        }

        const timestampUs = Math.round((frameIndex / fps) * 1_000_000);
        // Copy the frame instantly.
        const frame = new VideoFrame(canvas, { timestamp: timestampUs });

        try {
            // Keyframe every 2 seconds
            const isKeyFrame = frameIndex % (fps * 2) === 0;
            this.encoder.encode(frame, { keyFrame: isKeyFrame });
        } finally {
            // 🚨 GARBAGE COLLECTION (DNA RULE C): Immediately Destroy Texture!
            frame.close(); 
        }
    }

    /**
     * Flushes the remaining queue safely.
     */
    public async finish(): Promise<void> {
        if (!this.encoder || this.isClosed) return;
        try {
            await this.encoder.flush();
        } finally {
            this.encoder.close();
            this.isClosed = true;
        }
    }

    private handleError(err: any): void {
        this.isClosed = true;
        this.onError(new Error(`Encoder Pipeline Failed: ${err.message}`));
    }
}
