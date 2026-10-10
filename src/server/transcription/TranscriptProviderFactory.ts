import { ITranscriptProvider } from './ITranscriptProvider';
import { AssemblyAIProvider } from './AssemblyAIProvider';
import { KimiTranscriptProvider } from './KimiTranscriptProvider';
import { RunPodTranscriptProvider } from './RunPodTranscriptProvider';

export function createTranscriptProvider(overrideProvider?: string): ITranscriptProvider {
  const provider = (
    overrideProvider !== undefined ? overrideProvider : (process.env.TRANSCRIPTION_PROVIDER || 'kimi')
  ).toLowerCase().trim();

  if (provider === '' || provider === 'kimi') {
    return new KimiTranscriptProvider();
  }

  switch (provider) {
    case 'runpod':
      return new RunPodTranscriptProvider();
    case 'assemblyai':
      return new AssemblyAIProvider();
    default:
      throw new Error(
        `Unsupported TRANSCRIPTION_PROVIDER: '${provider}'. Valid options are: 'kimi', 'runpod', 'assemblyai'.`
      );
  }
}

