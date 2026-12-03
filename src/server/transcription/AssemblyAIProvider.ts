import {
  ITranscriptProvider,
  JobSubmissionResult,
  JobStatusResult,
  TranscriptResult,
  Segment
} from './ITranscriptProvider';
import { redactPresignedUrls } from './transcription-safety';

export class AssemblyAIProvider implements ITranscriptProvider {
  readonly providerType = 'async' as const;

  private get apiKey(): string {
    const key = process.env.TRANSCRIPTION_API_KEY;
    if (!key) {
      throw new Error("Missing TRANSCRIPTION_API_KEY for AssemblyAIProvider");
    }
    return key;
  }

  private get headers() {
    return {
      "Authorization": this.apiKey,
      "Content-Type": "application/json"
    };
  }

  async submitJob(videoUrl: string, uploadId?: string): Promise<JobSubmissionResult> {
    const response = await fetch("https://api.assemblyai.com/v2/transcript", {
      method: "POST",
      headers: this.headers,
      body: JSON.stringify({
        audio_url: videoUrl,
        language_detection: true // Auto-detect language
      }),
      signal: AbortSignal.timeout(30_000),
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => "");
      console.error("[AssemblyAI] Failed to submit job:", redactPresignedUrls(errText).slice(0, 500));
      throw new Error(`AssemblyAI submission failed: ${response.status}`);
    }

    const data = await response.json();
    return { jobId: data.id };
  }

  async getJobStatus(jobId: string): Promise<JobStatusResult> {
    const response = await fetch(`https://api.assemblyai.com/v2/transcript/${jobId}`, {
      method: "GET",
      headers: this.headers
    });

    if (!response.ok) {
      throw new Error(`AssemblyAI status fetch failed: ${response.status}`);
    }

    const data = await response.json();

    let status: JobStatusResult['status'] = 'PROCESSING';
    if (data.status === 'completed') {
      status = 'COMPLETED';
    } else if (data.status === 'error') {
      status = 'FAILED';
    }

    // AssemblyAI doesn't give a granular progress percentage, so we mock it based on status
    let progress = 10;
    if (data.status === 'processing') progress = 50;
    if (data.status === 'completed') progress = 100;

    return {
      status,
      progress,
      error: data.error
    };
  }

  async getJobResult(jobId: string): Promise<TranscriptResult> {
    const response = await fetch(`https://api.assemblyai.com/v2/transcript/${jobId}`, {
      method: "GET",
      headers: this.headers
    });

    if (!response.ok) {
      throw new Error(`AssemblyAI result fetch failed: ${response.status}`);
    }

    const data = await response.json();

    if (data.status !== 'completed') {
      throw new Error(`Job is not completed. Current status: ${data.status}`);
    }

    // Group words into reasonable sentence-like segments
    const segments: Segment[] = [];
    const words: any[] = data.words || [];

    let currentSegment: Segment | null = null;
    let wordCount = 0;

    for (const word of words) {
      const isEnd = /[.!?]$/.test(word.text);
      const startSec = word.start / 1000;
      const endSec = word.end / 1000;

      if (!currentSegment) {
        currentSegment = { start: startSec, end: endSec, text: word.text };
        wordCount = 1;
      } else {
        currentSegment.end = endSec;
        currentSegment.text += " " + word.text;
        wordCount++;
      }

      if (isEnd || wordCount >= 12) {
        segments.push(currentSegment);
        currentSegment = null;
        wordCount = 0;
      }
    }

    // Push remainder
    if (currentSegment) {
      segments.push(currentSegment);
    }

    return {
      text: data.text,
      segments
    };
  }
}
