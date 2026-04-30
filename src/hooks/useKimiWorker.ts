import { useState, useEffect, useRef, useCallback } from 'react';

// Define the expected payload structure for the WebAssembly module
export interface KimiPayload {
  transcript: string;
  ghaymahApiKey?: string;
  ghaymahBaseUrl?: string;
  ghaymahModel?: string;
}

export const useKimiWorker = () => {
  const workerRef = useRef<Worker | null>(null);
  
  // Track the worker's lifecycle and current state
  const [isWorkerReady, setIsWorkerReady] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);

  // Map to store promise resolvers to allow tracking multiple concurrent requests if needed
  const resolvers = useRef<{ [key: string]: { resolve: (val: any) => void, reject: (err: any) => void } }>({});

  useEffect(() => {
    // Only instantiate the worker on the client side
    if (typeof window === 'undefined') return;

    // 1. Instantiate the worker from the public directory
    workerRef.current = new Worker('/kimi.worker.js');

    // 2. Set up the message listener to handle incoming messages
    workerRef.current.onmessage = (event) => {
      const { type, id, result: payloadResult, error: payloadError } = event.data;

      switch (type) {
        case 'READY':
          setIsWorkerReady(true);
          break;
          
        case 'SUCCESS':
          setIsProcessing(false);
          setResult(payloadResult);
          if (id && resolvers.current[id]) {
            resolvers.current[id].resolve(payloadResult);
            delete resolvers.current[id];
          }
          break;
          
        case 'ERROR':
          setIsProcessing(false);
          setError(payloadError);
          if (id && resolvers.current[id]) {
            resolvers.current[id].reject(new Error(payloadError));
            delete resolvers.current[id];
          }
          break;
          
        default:
          console.warn('Received unknown message type from kimi.worker.js:', type);
      }
    };

    // 3. Cleanup function when component unmounts
    return () => {
      if (workerRef.current) {
        workerRef.current.terminate();
        workerRef.current = null;
      }
    };
  }, []);

  // Expose a function to trigger the worker execution
  const runTask = useCallback((payload: KimiPayload): Promise<any> => {
    if (!workerRef.current) {
      return Promise.reject(new Error('Web Worker is not supported or not instantiated.'));
    }
    
    if (!isWorkerReady) {
      return Promise.reject(new Error('Web Worker is still initializing. Please wait.'));
    }

    setIsProcessing(true);
    setError(null);
    setResult(null);

    return new Promise((resolve, reject) => {
      // Create a unique ID for this specific task cycle
      const taskId = crypto.randomUUID();
      resolvers.current[taskId] = { resolve, reject };

      // Send the payload to the worker to process
      workerRef.current?.postMessage({
        id: taskId,
        payload
      });
    });
  }, [isWorkerReady]);

  return { runTask, isWorkerReady, isProcessing, result, error };
};
