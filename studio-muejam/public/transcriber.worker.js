// transcriber.worker.js
// Loads the compiled whisper.cpp WebAssembly module and exposes transcription
// to the main thread via postMessage.

// importScripts loads the Emscripten-generated JS glue synchronously.
// whisper.js defines and auto-runs the Module, exposing init(), full_default(), etc.
importScripts('/whisper.js');

// ─── State ────────────────────────────────────────────────────────────────────

let whisperModule = null;   // The resolved Emscripten Module object
let contextIndex  = null;   // Handle returned by whisper.init(), 1-based
let isReady       = false;

// ─── Module Initialisation ────────────────────────────────────────────────────
// The Emscripten-generated whisper.js sets a global `Module` promise (or object).
// We wait for its `onRuntimeInitialized` callback before declaring ourselves ready.

function waitForModule() {
  return new Promise((resolve, reject) => {
    try {
      // whisper.js attaches the Module to `self` in a worker context
      if (self.Module && self.Module.onRuntimeInitialized === undefined) {
        // Already fully initialised
        resolve(self.Module);
        return;
      }

      const originalCallback = (typeof self.Module !== 'undefined' && self.Module.onRuntimeInitialized)
        ? self.Module.onRuntimeInitialized
        : null;

      // Ensure Module exists (importScripts may have already created it)
      self.Module = self.Module || {};
      self.Module.onRuntimeInitialized = () => {
        if (originalCallback) originalCallback();
        resolve(self.Module);
      };
    } catch (err) {
      reject(err);
    }
  });
}

// Boot sequence: resolve the module then signal readiness to the main thread.
(async () => {
  try {
    whisperModule = await waitForModule();
    isReady = true;
    postMessage({ type: 'READY' });
  } catch (err) {
    postMessage({ type: 'ERROR', error: 'Whisper module failed to initialize: ' + err.message });
  }
})();

// ─── Message Handler ──────────────────────────────────────────────────────────

self.onmessage = async (event) => {
  const { type, id, audio, modelPath, language = 'auto', threads = 4, translate = false } = event.data;

  // ── Load a model ──────────────────────────────────────────────────────────
  if (type === 'LOAD_MODEL') {
    try {
      if (!isReady) throw new Error('WASM runtime is not yet initialized.');

      // Free any previously loaded model context
      if (contextIndex !== null) {
        whisperModule.free(contextIndex);
        contextIndex = null;
      }

      const path = modelPath || '/ggml-tiny.bin';
      const index = whisperModule.init(path);

      if (!index) throw new Error(`Failed to load Whisper model from: ${path}`);

      contextIndex = index;
      postMessage({ type: 'MODEL_LOADED', id });
    } catch (err) {
      postMessage({ type: 'ERROR', id, error: 'Model load failed: ' + err.message });
    }
    return;
  }

  // ── Transcribe audio ──────────────────────────────────────────────────────
  if (type === 'TRANSCRIBE') {
    try {
      if (!isReady)        throw new Error('WASM runtime is not yet initialized.');
      if (contextIndex === null) throw new Error('No model loaded. Send a LOAD_MODEL message first.');
      if (!audio)          throw new Error('No audio buffer provided.');

      // Ensure we have a proper Float32Array (the main thread may transfer an ArrayBuffer)
      const pcmf32 = audio instanceof Float32Array ? audio : new Float32Array(audio);

      // Run inference — this is synchronous and blocks the worker thread (that's fine,
      // workers run off the main thread so the UI stays responsive).
      const result = whisperModule.full_default(
        contextIndex,
        pcmf32,
        language,
        threads,
        translate
      );

      if (result !== 0) {
        throw new Error(`Whisper full_default returned error code: ${result}`);
      }

      // Collect all transcript segments
      const nSegments = whisperModule.full_n_segments();
      let transcript = '';
      for (let i = 0; i < nSegments; i++) {
        transcript += whisperModule.full_get_segment_text(i);
      }

      postMessage({ type: 'TRANSCRIPT', id, transcript: transcript.trim() });
    } catch (err) {
      postMessage({ type: 'ERROR', id, error: 'Transcription failed: ' + err.message });
    }
    return;
  }

  // ── Unknown message type ──────────────────────────────────────────────────
  postMessage({
    type: 'ERROR',
    id: event.data?.id,
    error: `Unknown message type: "${type}". Expected LOAD_MODEL or TRANSCRIBE.`,
  });
};
