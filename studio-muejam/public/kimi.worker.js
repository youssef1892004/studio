// Import the WebAssembly Go runtime provided by the Go installation
importScripts('/wasm_exec.js');

// Initialize the Go WebAssembly runtime environment
const go = new Go();
let wasmInstanceReady = false;

// Fetch and instantiate the compiled WebAssembly module
WebAssembly.instantiateStreaming(fetch('/kimi.wasm'), go.importObject)
  .then((result) => {
    // Run the Go program. Because main() ends with <-c, it blocks in Go
    // but yields control back to the JS event loop, allowing the worker to continue.
    go.run(result.instance);
    
    wasmInstanceReady = true;
    
    // Notify the main thread that the worker is fully initialized and ready
    postMessage({ type: 'READY' });
  })
  .catch((err) => {
    console.error('Failed to load WebAssembly module:', err);
    postMessage({ type: 'ERROR', error: 'Failed to instantiate WebAssembly module: ' + err.message });
  });

// Listen for messages from the main browser thread
self.onmessage = async (event) => {
  if (!wasmInstanceReady) {
    postMessage({ 
      type: 'ERROR', 
      id: event.data?.id, 
      error: 'WASM module is not yet initialized' 
    });
    return;
  }

  try {
    const { payload, id } = event.data;
    
    // Ensure the payload is a string, since runKimiTask expects a JSON string
    const payloadStr = typeof payload === 'string' ? payload : JSON.stringify(payload);
    
    // Call the globally exposed function injected by Go's main()
    // We await it because we configured runKimiTask to return a JS Promise
    const result = await self.runKimiTask(payloadStr);
    
    // Post the successful response back to the main thread
    postMessage({ type: 'SUCCESS', id, result });
  } catch (error) {
    // Handle failures gracefully and pass them back to the caller
    postMessage({ 
      type: 'ERROR', 
      id: event.data?.id, 
      error: error.toString() 
    });
  }
};
