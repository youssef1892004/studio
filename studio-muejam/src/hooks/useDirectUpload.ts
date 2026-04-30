import { useState } from 'react';

export const useDirectUpload = () => {
  const [isUploading, setIsUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const uploadFile = async (file: File): Promise<string> => {
    setIsUploading(true);
    setProgress(0);
    setError(null);

    try {
      // 1. Get the pre-signed URL from our local API route
      const res = await fetch('/api/upload');
      if (!res.ok) {
        throw new Error('Failed to retrieve pre-signed upload URL.');
      }
      
      const data = await res.json();
      const { url, key } = data;

      if (!url || !key) {
        throw new Error('Invalid response from upload API: missing url or key.');
      }

      // 2. Perform the actual upload to the pre-signed URL
      // We use XMLHttpRequest here specifically to track the upload progress
      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();

        xhr.upload.onprogress = (event) => {
          if (event.lengthComputable) {
            const percentComplete = Math.round((event.loaded / event.total) * 100);
            setProgress(percentComplete);
          }
        };

        xhr.onload = () => {
          // AWS S3 responds with a 2xx status code on successful upload
          if (xhr.status >= 200 && xhr.status < 300) {
            resolve();
          } else {
            reject(new Error(`Upload failed with status ${xhr.status}`));
          }
        };

        xhr.onerror = () => {
          reject(new Error('A network error occurred during the upload process.'));
        };

        xhr.open('PUT', url, true);
        // It's important to send the correct content type matching the file
        xhr.setRequestHeader('Content-Type', file.type);
        xhr.send(file);
      });

      setIsUploading(false);
      setProgress(100);
      
      // Return the generated key so the caller can save it in their database or state
      return key;
      
    } catch (err: any) {
      console.error('Error during direct upload:', err);
      setError(err.message || 'An unknown error occurred during the upload.');
      setIsUploading(false);
      throw err;
    }
  };

  return { uploadFile, isUploading, progress, error };
};
