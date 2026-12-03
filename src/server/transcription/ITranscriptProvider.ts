export interface TranscriptWord {
  word: string;
  start: number;
  end: number;
  probability?: number;
}

export interface Segment {
  start: number;
  end: number;
  text: string;
  words?: TranscriptWord[];
}

export interface TranscriptMetadata {
  language?: string;
  duration?: number;
  processingTime?: number;
  provider?: string;
  model?: string;
  profile?: string;
  device?: string;
}

export interface TranscriptResult {
  text: string;
  segments: Segment[];
  metadata?: TranscriptMetadata;
}

export interface JobSubmissionResult {
  jobId: string;
  status?: 'SUBMITTED' | 'PROCESSING' | 'COMPLETED' | 'FAILED';
  result?: TranscriptResult;
}

export interface JobStatusResult {
  status: 'PROCESSING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';
  progress?: number;
  error?: string;
}

export interface TranscribeOptions {
  filePath?: string;
  fileBuffer?: Buffer;
  fileName?: string;
  mimeType?: string;
  language?: string;
  profile?: string;
  signal?: AbortSignal;
}

export interface ITranscriptProvider {
  readonly providerType: 'async' | 'sync';
  readonly requiresFileBuffer?: boolean;

  /**
   * Submit an audio/video for transcription.
   * @param videoUrl The remote URL of the media (for async/S3 providers)
   * @param uploadId The internal upload ID from the proxy (optional, for async providers)
   * @param options Additional payload options (fileBuffer, language, profile) for direct sync providers
   */
  submitJob(
    videoUrl: string,
    uploadId?: string,
    options?: TranscribeOptions
  ): Promise<JobSubmissionResult>;

  /**
   * Check the status of a submitted job.
   */
  getJobStatus(jobId: string): Promise<JobStatusResult>;

  /**
   * Fetch the final transcription result once the job is COMPLETED.
   */
  getJobResult(jobId: string): Promise<TranscriptResult>;
}

