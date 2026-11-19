import { IVoiceProvider, Voice, VoiceGenerationOptions } from "./IVoiceProvider";

export class ElevenLabsAdapter implements IVoiceProvider {
  private apiKey: string;
  private baseUrl = "https://api.elevenlabs.io/v1";

  constructor() {
    if (!process.env.ELEVENLABS_API_KEY) {
      console.warn("ELEVENLABS_API_KEY is not defined in environment variables.");
    }
    this.apiKey = process.env.ELEVENLABS_API_KEY || "";
  }

  async getVoices(): Promise<Voice[]> {
    const res = await fetch(`${this.baseUrl}/voices`, {
      method: "GET",
      headers: {
        "xi-api-key": this.apiKey,
        "Content-Type": "application/json"
      }
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Failed to fetch voices: ${res.statusText} - ${text}`);
    }

    const data = await res.json();
    return data.voices.map((v: any) => ({
      voiceId: v.voice_id,
      name: v.name,
      previewUrl: v.preview_url,
    }));
  }

  async generateSpeech(options: VoiceGenerationOptions): Promise<Buffer> {
    const { text, voiceId, modelId = "eleven_multilingual_v2", signal } = options;

    const res = await fetch(`${this.baseUrl}/text-to-speech/${voiceId}`, {
      method: "POST",
      signal,
      headers: {
        "xi-api-key": this.apiKey,
        "Content-Type": "application/json",
        "Accept": "audio/mpeg"
      },
      body: JSON.stringify({
        text,
        model_id: modelId,
        voice_settings: {
          stability: 0.5,
          similarity_boost: 0.75,
        }
      })
    });

    if (!res.ok) {
      const errorText = await res.text();
      throw new Error(`ElevenLabs generation failed: ${res.status} - ${errorText}`);
    }

    const arrayBuffer = await res.arrayBuffer();
    return Buffer.from(arrayBuffer);
  }
}
