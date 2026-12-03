export interface Voice {
  voiceId: string;
  name: string;
  previewUrl?: string;
  category?: string;
  labels?: Record<string, string>;
  description?: string;
  verifiedLanguages?: Array<{
    language?: string;
    modelId?: string;
    accent?: string;
    locale?: string | null;
    previewUrl?: string;
  }>;
}

export interface VoiceGenerationOptions {
  text: string;
  voiceId: string;
  modelId?: string;
  signal?: AbortSignal;
  stability?: number;
  similarityBoost?: number;
  style?: number;
  speed?: number;
  useSpeakerBoost?: boolean;
  languageCode?: string;
  publicOwnerId?: string;
  voiceName?: string;
  allowAutoEnroll?: boolean;
  explicitSelection?: boolean;
}

export interface IVoiceProvider {
  /**
   * Fetches the list of available voices from the provider.
   */
  getVoices(): Promise<Voice[]>;

  /**
   * Generates speech from text and returns a Buffer containing the audio data.
   */
  generateSpeech(options: VoiceGenerationOptions): Promise<Buffer>;
}
