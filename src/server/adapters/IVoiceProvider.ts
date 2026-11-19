export interface Voice {
  voiceId: string;
  name: string;
  previewUrl?: string;
}

export interface VoiceGenerationOptions {
  text: string;
  voiceId: string;
  modelId?: string;
  signal?: AbortSignal;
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
