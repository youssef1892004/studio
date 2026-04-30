// Step 1: Import the Emscripten-compiled WebAssembly JavaScript wrapper
importScripts('whisper.js');

let wasmModule = null;

// Helper to initialize and cache the Emscripten WASM module
async function initWasm() {
  if (wasmModule) return wasmModule;
  
  console.log('[Transcriber Worker] Initializing WebAssembly Module...');
  try {
    // Await the global Module factory provided by the whisper.js script
    wasmModule = await Module();
    console.log('[Transcriber Worker] WebAssembly Module initialized successfully.');
    return wasmModule;
  } catch (error) {
    console.error('[Transcriber Worker] Failed to initialize WebAssembly Module:', error);
    throw error;
  }
}

// Step 2: Set up the main asynchronous message listener
self.onmessage = async (e) => {
  console.log('[Transcriber Worker] Received message payload from main thread.');
  
  // Step 3: Extract the audioData Float32Array from the incoming object
  const { audioData } = e.data;

  // Strict validation to ensure we received standard PCM data
  if (!(audioData instanceof Float32Array)) {
    console.error('[Transcriber Worker] Invalid payload: audioData must be a Float32Array.');
    self.postMessage({ success: false, error: 'audioData must be a Float32Array' });
    return;
  }

  try {
    // Ensure the WebAssembly module is fully loaded
    const mod = await initWasm();
    
    console.log(`[Transcriber Worker] Processing audio buffer. Total samples: ${audioData.length}`);

    // Calculate the number of bytes required (4 bytes per 32-bit float)
    const numBytes = audioData.length * Float32Array.BYTES_PER_ELEMENT;

    // Step 4: Allocate memory directly inside the WebAssembly heap
    const audioDataPointer = mod._malloc(numBytes);
    
    if (!audioDataPointer) {
      throw new Error('Failed to allocate necessary memory inside the WebAssembly heap.');
    }

    let transcriptionString = "";

    try {
      // Step 4: Copy the JavaScript Float32Array into the allocated WebAssembly heap memory
      // We divide the pointer by BYTES_PER_ELEMENT because HEAPF32 expects an index, not a byte offset
      mod.HEAPF32.set(audioData, audioDataPointer / Float32Array.BYTES_PER_ELEMENT);

      console.log('[Transcriber Worker] Audio data copied into Wasm heap. Invoking C++ inference engine...');

      // Step 4: Call the Whisper C++ transcription function exported to JavaScript.
      // We use ccall to safely invoke it, passing the memory pointer and the array length.
      // Assumes the C++ signature is something like: const char* whisper_transcribe(float* audio, int length)
      const resultStringPointer = mod.ccall(
        'whisper_transcribe',      // The explicit name of the exported C/C++ function
        'number',                  // The expected return type (a pointer address to the text string)
        ['number', 'number'],      // The types of arguments being passed
        [audioDataPointer, audioData.length] // The actual arguments
      );

      // Step 5: Read the returned string directly from Wasm memory into JavaScript memory
      if (resultStringPointer) {
        transcriptionString = mod.UTF8ToString(resultStringPointer);
      } else {
        throw new Error('The transcription engine returned a null pointer instead of a valid string.');
      }

    } finally {
      // Step 5: ALWAYS free the allocated Wasm memory, even if transcription failed,
      // to prevent the browser tab from running out of memory during long videos.
      mod._free(audioDataPointer);
      console.log('[Transcriber Worker] Wasm memory allocation safely freed.');
    }

    console.log('[Transcriber Worker] Audio chunk transcription completely successful.');
    
    // Step 5: postMessage the final transcribed string back to the React UI main thread
    self.postMessage({
      success: true,
      text: transcriptionString
    });

  } catch (error) {
    console.error('[Transcriber Worker] Critical error during transcription process:', error);
    
    self.postMessage({
      success: false,
      error: error.message || 'An unexpected runtime error occurred inside the WebAssembly module.'
    });
  }
};
