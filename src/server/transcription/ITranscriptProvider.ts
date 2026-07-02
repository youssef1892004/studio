export interface Segment {
  start: number;
  end: number;
  text: string;
}

export interface TranscriptResult {
  text: string;
  segments: Segment[];
}

export interface JobSubmissionResult {
  jobId: string;
}

export interface JobStatusResult {
  status: 'PROCESSING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';
  progress?: number;
  error?: string;
}

export interface ITranscriptProvider {
  /**
   * Submit an audio/video URL for asynchronous transcription.
   * @param videoUrl The remote URL of the media
   * @param uploadId The internal upload ID from the proxy (optional, used by internal providers)
   */
  submitJob(videoUrl: string, uploadId?: string): Promise<JobSubmissionResult>;

  /**
   * Check the status of a submitted job.
   */
  getJobStatus(jobId: string): Promise<JobStatusResult>;

  /**
   * Fetch the final transcription result once the job is COMPLETED.
   */
  getJobResult(jobId: string): Promise<TranscriptResult>;
}
