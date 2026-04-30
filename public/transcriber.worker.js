// public/transcriber.worker.js
import { pipeline, env } from '@xenova/transformers';

// Disable local models to force downloading from the Hugging Face Hub
env.allowLocalModels = false;

// Define a singleton class to ensure we only load the model once
class PipelineFactory {
    static task = 'automatic-speech-recognition';
    static model = 'Xenova/whisper-tiny.en'; // Using the English-only model for speed
    static instance = null;

    static async getInstance(progress_callback = null) {
        if (this.instance === null) {
            try {
                console.log("Attempting to load Whisper via WebGPU...");
                this.instance = await pipeline(this.task, this.model, {
                    progress_callback,
                    device: 'webgpu', // Try GPU first
                });
                console.log("WebGPU initialization successful!");
            } catch (error) {
                console.warn("WebGPU initialization failed. Falling back to CPU (Wasm)...", error);
                // Fallback to WASM
                this.instance = await pipeline(this.task, this.model, {
                    progress_callback,
                    device: 'wasm', 
                });
                console.log("Wasm (CPU) fallback initialized.");
            }
        }
        return this.instance;
    }
}

// Listen for messages from the main thread
self.addEventListener('message', async (event) => {
    // We expect the main thread to send us an AudioBuffer's Float32Array
    const { audioData } = event.data;

    if (!audioData) {
        self.postMessage({ status: 'error', message: 'No audio data received' });
        return;
    }

    try {
        // Get or initialize the pipeline. 
        // We pass a callback to report download progress back to the UI.
        const transcriber = await PipelineFactory.getInstance((data) => {
            self.postMessage({ status: 'progress', data });
        });

        self.postMessage({ status: 'processing', message: 'Starting transcription...' });

        // Run the audio through the Whisper model
        const result = await transcriber(audioData, {
            chunk_length_s: 30,
            stride_length_s: 5,
            return_timestamps: true, // We want the segment timestamps!
        });

        // Send the final result back
        self.postMessage({ status: 'complete', result });

    } catch (error) {
        console.error("Transcription error:", error);
        self.postMessage({ status: 'error', message: error.message });
    }
});
