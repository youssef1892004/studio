import {
  ITranscriptProvider,
  JobSubmissionResult,
  JobStatusResult,
  TranscriptResult,
} from './ITranscriptProvider';

export class KimiTranscriptProvider implements ITranscriptProvider {
  readonly providerType = 'async' as const;

  private get baseUrl(): string {
    return "https://kimi-0b05f102fff9.hosted.ghaymah.systems";
  }

  async submitJob(videoUrl: string, uploadId?: string): Promise<JobSubmissionResult> {
    // Strip any query string so presigned URL parameters can never enter jobId
    const sanitizedUrlPath = (videoUrl || '').split('?')[0];
    let jobId = uploadId || sanitizedUrlPath;
    
    // If videoUrl was passed and uploadId wasn't, try to extract the S3 key/upload path
    if (!uploadId && sanitizedUrlPath.includes('/uploads/')) {
      const match = sanitizedUrlPath.match(/(uploads\/.*)/);
      if (match) jobId = match[1];
    }
    
    return { jobId };
  }

  async getJobStatus(jobId: string): Promise<JobStatusResult> {
    const url = `${this.baseUrl}/ai/status/${jobId}?debug=transcript`;
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    
    if (!res.ok) {
      if (res.status === 404) {
        return { status: 'PROCESSING', progress: 0 };
      }
      throw new Error(`Kimi API error: ${res.status}`);
    }
    
    const data = await res.json();
    
    if (data.full_text || (data.segments && data.segments.length > 0)) {
      return {
        status: 'COMPLETED',
        progress: 100,
      };
    }
    
    return {
      status: 'PROCESSING',
      progress: 50, // Mock progress
    };
  }

  async getJobResult(jobId: string): Promise<TranscriptResult> {
    const url = `${this.baseUrl}/ai/status/${jobId}?debug=transcript`;
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    
    if (!res.ok) {
      throw new Error(`Kimi API error: ${res.status}`);
    }
    
    const data = await res.json();
    
    if (!data.full_text && !(data.segments && data.segments.length > 0)) {
      throw new Error(`Job is not completed or has no data. Response: ${JSON.stringify(data)}`);
    }
    
    return {
      text: data.full_text || "",
      segments: data.segments || [],
    };
  }
}
