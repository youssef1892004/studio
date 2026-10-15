import { ITranscriptProvider } from './ITranscriptProvider';
import { AssemblyAIProvider } from './AssemblyAIProvider';
import { KimiTranscriptProvider } from './KimiTranscriptProvider';
import { RunPodTranscriptProvider } from './RunPodTranscriptProvider';

export function createTranscriptProvider(overrideProvider?: string): ITranscriptProvider {
  const provider = (
    overrideProvider !== undefined ? overrideProvider : (process.env.TRANSCRIPTION_PROVIDER || 'runpod')
  ).toLowerCase().trim();

  if (provider === '' || provider === 'runpod' || provider === 'pro' || provider === 'basic' || provider === 'kimi') {
    return new RunPodTranscriptProvider();
  }

  switch (provider) {
    case 'assemblyai':
      return new AssemblyAIProvider();
    default:
      return new RunPodTranscriptProvider();
  }
}

