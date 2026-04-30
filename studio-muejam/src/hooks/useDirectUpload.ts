import { useState, useCallback } from 'react';

interface UseDirectUploadResult {
  uploadFile: (file: File) => Promise<string>;
  progress: number;
  isUploading: boolean;
  error: string | null;
  fileKey: string | null;
}

export function useDirectUpload(): UseDirectUploadResult {
  const [progress, setProgress] = useState<number>(0);
  const [isUploading, setIsUploading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [fileKey, setFileKey] = useState<string | null>(null);

  const uploadFile = useCallback((file: File): Promise<string> => {
    return new Promise(async (resolve, reject) => {
      setIsUploading(true);
      setProgress(0);
      setError(null);
      setFileKey(null);

      try {
        // 1. Fetch our local /api/upload endpoint to get the pre-signed URL
        const res = await fetch('/api/upload');
        if (!res.ok) {
          const errorData = await res.json().catch(() => ({}));
          throw new Error(errorData.error || 'Failed to fetch pre-signed URL');
        }

        const data = await res.json();
        const { presignedUrl, fileKey: generatedFileKey } = data;

        if (!presignedUrl || !generatedFileKey) {
          throw new Error('Invalid response received from upload API');
        }

        setFileKey(generatedFileKey);

        // 2. Upload the file directly to S3 using XMLHttpRequest for progress tracking
        const xhr = new XMLHttpRequest();
        
        xhr.upload.onprogress = (event) => {
          if (event.lengthComputable) {
            const percentComplete = Math.round((event.loaded / event.total) * 100);
            setProgress(percentComplete);
          }
        };

        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300) {
            setProgress(100);
            setIsUploading(false);
            resolve(generatedFileKey);
          } else {
            setIsUploading(false);
            const errMsg = `S3 upload failed with status ${xhr.status}`;
            setError(errMsg);
            reject(new Error(errMsg));
          }
        };

        xhr.onerror = () => {
          setIsUploading(false);
          const errMsg = 'A network error occurred during the S3 upload';
          setError(errMsg);
          reject(new Error(errMsg));
        };

        xhr.open('PUT', presignedUrl, true);
        
        // AWS S3 typically expects the Content-Type header to match the file being uploaded
        // This is especially important if you want the file to serve correctly in the browser later
        xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
        
        xhr.send(file);
      } catch (err: any) {
        setIsUploading(false);
        const errorMessage = err instanceof Error ? err.message : 'An unexpected error occurred';
        setError(errorMessage);
        reject(new Error(errorMessage));
      }
    });
  }, []);

  return {
    uploadFile,
    progress,
    isUploading,
    error,
    fileKey,
  };
}
