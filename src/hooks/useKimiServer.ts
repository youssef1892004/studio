import { useState, useCallback } from 'react';

// Define the shape of the hook's return object
interface UseKimiServerResult {
  processTranscript: (transcript: string) => Promise<any>;
  data: any | null;       // The parsed JSON response from the API
  isLoading: boolean;     // Loading state
  error: string | null;   // Error message, if any
}

export function useKimiServer(): UseKimiServerResult {
  // State variables to manage the API lifecycle
  const [data, setData] = useState<any | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Use useCallback to memoize the function and prevent unnecessary re-renders
  const processTranscript = useCallback(async (transcript: string) => {
    setIsLoading(true);
    setError(null);
    setData(null);

    try {
      // Execute the standard fetch POST request to our local Next.js API route
      const response = await fetch('/api/kimi', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ transcript }),
      });

      // Attempt to parse the returned JSON
      const result = await response.json();

      if (!response.ok) {
        // If the server responded with an error, throw it so it hits the catch block
        throw new Error(result.error || `Request failed with status ${response.status}`);
      }

      // On success, update the state with the returned AI data
      setData(result);
      
      // Optionally return the result to the caller as well
      return result;
      
    } catch (err: any) {
      // Catch network errors, timeouts, or API errors thrown from above
      const errorMessage = err instanceof Error ? err.message : 'An unexpected error occurred while processing the transcript.';
      setError(errorMessage);
      throw err;
    } finally {
      // Always stop loading, regardless of success or failure
      setIsLoading(false);
    }
  }, []);

  return {
    processTranscript,
    data,
    isLoading,
    error,
  };
}
