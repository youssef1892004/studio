let wasmModule: any = null;
let isReady = false;

export const initWasm = async () => {
    if (isReady) return;
    try {
        // Load dynamically avoiding Webpack static resolution errors on missing files
        // @ts-ignore
        wasmModule = await import(/* webpackIgnore: true */ '/wasm/media_engine.js');
        await wasmModule.default('/wasm/media_engine_bg.wasm');
        isReady = true;
        console.log("🦀 WebAssembly Module Loaded Successfully!");
    } catch (e) {
        console.warn("⚠️ WebAssembly module could not be loaded. UI mock mode enabled for designers.", e);
        // Do not throw, allow the app to run in mock mode
        isReady = false;
    }
};

export const generateWaveform = async (audioData: Uint8Array, points: number) => {
    if (!isReady) await initWasm();
    
    // If it still failed to load, return mock data for UI designers
    if (!isReady || !wasmModule) {
        console.log("Mocking waveform generation...");
        return new Float32Array(points).fill(0.1).map(() => Math.random());
    }
    
    return wasmModule.generate_waveform_wasm(audioData, points);
};

export const validateMediaItem = async (json: string) => {
    if (!isReady) await initWasm();
    
    // If failed to load, return mock valid response
    if (!isReady || !wasmModule) {
        console.log("Mocking media validation...");
        return { is_valid: true, parsed: JSON.parse(json) };
    }
    
    return wasmModule.validate_media_item_wasm(json);
};
