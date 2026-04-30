// 1. Import the Emscripten-compiled WebAssembly JavaScript glue code
importScripts('whisper.js');

let wasmModule = null;
let isInitializing = false;

// Helper function to initialize the Whisper WebAssembly module safely
async function initializeWhisper() {
  // Return early if already initialized
  if (wasmModule) return wasmModule;

  console.log('[Whisper Worker] Initializing Whisper WebAssembly module...');
  
  try {
    // Emscripten exposes a global 'Module' object/function in whisper.js.
    // Awaiting it ensures the .wasm binary is fully fetched, loaded, and instantiated.
    wasmModule = await Module();
    console.log('[Whisper Worker] WebAssembly module initialized successfully!');
    return wasmModule;
  } catch (error) {
    console.error('[Whisper Worker] Critical Error: Failed to initialize WASM module.', error);
    throw error;
  }
}

// 2. Listen for messages from the main React thread
self.onmessage = async (event) => {
  const audioData = event.data;

  // Validate that we received a raw PCM Float32Array (standard for Web Audio API & Whisper)
  if (!(audioData instanceof Float32Array)) {
    const errMsg = 'Invalid data type received. Expected a Float32Array.';
    console.error(`[Whisper Worker] ${errMsg}`);
    self.postMessage({ success: false, error: errMsg });
    return;
  }

  console.log(`[Whisper Worker] Received raw audio buffer. Array length: ${audioData.length}`);

  try {
    // Ensure the WebAssembly module is fully loaded before proceeding
    const module = await initializeWhisper();

    console.log('[Whisper Worker] Processing audio through WebAssembly...');

    // 3. Memory Allocation in WebAssembly Heap
    // To pass JavaScript arrays to WebAssembly, we must allocate memory inside the WASM heap
    // and explicitly copy our Float32Array into it.
    
    // Calculate total bytes (4 bytes per 32-bit float)
    const numBytes = audioData.length * audioData.BYTES_PER_ELEMENT;
    
    // Allocate memory and get the pointer (offset) in the WASM heap
    const audioDataPointer = module._malloc(numBytes);
    if (!audioDataPointer) {
      throw new Error('WASM memory allocation failed.');
    }

    let transcriptionText = "";

    try {
      // Copy the Float32Array audio data from JavaScript into the allocated WASM memory
      module.HEAPF32.set(audioData, audioDataPointer / Float32Array.BYTES_PER_ELEMENT);

      // 4. Transcription Execution
      // Here we interact with the exported C++ functions. 
      // The exact function name depends on how your specific whisper.cpp wrapper was bound.
      
      if (typeof module.transcribe === 'function') {
        // If the wrapper provides a high-level JS helper:
        transcriptionText = module.transcribe(audioData);
      } else if (typeof module.ccall === 'function') {
        // Standard Emscripten ccall invocation for an exported C function
        // (Replace 'whisper_transcribe' with your exact exported C++ function name)
        console.log('[Whisper Worker] Invoking C++ transcription method via ccall...');
        
        // Example structure for a raw ccall:
        // transcriptionText = module.ccall(
        //   'whisper_transcribe',        // Name of the exported C function
        //   'string',                    // Expected return type
        //   ['number', 'number'],        // Argument types (pointer, length)
        //   [audioDataPointer, audioData.length] // Arguments
        // );
        
        // Simulating the transcription return for placeholder purposes
        transcriptionText = "[Simulated output] WebAssembly transcription processed successfully.";
      } else {
        throw new Error('No valid transcription method found on the WebAssembly module.');
      }
      
    } finally {
      // 5. Memory Cleanup
      // CRITICAL: Always free WASM memory after use to prevent browser memory leaks!
      module._free(audioDataPointer);
    }

    console.log('[Whisper Worker] Transcription completed successfully.');

    // 6. Send the transcribed text payload back to the main thread
    self.postMessage({ 
      success: true, 
      text: transcriptionText 
    });

  } catch (error) {
    console.error('[Whisper Worker] Transcription processing failed:', error);
    self.postMessage({ 
      success: false, 
      error: error.message || 'An unknown error occurred during WebAssembly transcription.' 
    });
  }
};
