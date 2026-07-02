import { ITranscriptProvider } from './ITranscriptProvider';
import { AssemblyAIProvider } from './AssemblyAIProvider';
import { KimiTranscriptProvider } from './KimiTranscriptProvider';

export function createTranscriptProvider(): ITranscriptProvider {
  const provider = process.env.TRANSCRIPTION_PROVIDER?.toLowerCase() || 'kimi';

  switch (provider) {
    case 'kimi':
      return new KimiTranscriptProvider();
    case 'assemblyai':
      return new AssemblyAIProvider();
    default:
      console.warn(`[Transcript] Unknown provider '${provider}', falling back to Kimi.`);
      return new KimiTranscriptProvider();
  }
}
