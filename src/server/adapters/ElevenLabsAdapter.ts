import { IVoiceProvider, Voice, VoiceGenerationOptions } from "./IVoiceProvider";
import { normalizeNarrationControlsForModel } from "@/lib/voice/egyptian-voice-catalog";

export class VoiceUnavailableError extends Error {
  public readonly code: "VOICE_UNAVAILABLE" | "VOICE_SLOTS_FULL" | "VOICE_NOT_FOUND";
  public readonly voiceId: string;
  public readonly messageAr: string;
  public readonly messageEn: string;

  constructor(params: {
    code: "VOICE_UNAVAILABLE" | "VOICE_SLOTS_FULL" | "VOICE_NOT_FOUND";
    voiceId: string;
    messageAr: string;
    messageEn: string;
  }) {
    super(params.messageEn);
    this.name = "VoiceUnavailableError";
    this.code = params.code;
    this.voiceId = params.voiceId;
    this.messageAr = params.messageAr;
    this.messageEn = params.messageEn;
  }
}

export interface ElevenLabsSharedVoiceRaw {
  voice_id: string;
  public_owner_id: string;
  name: string;
  language?: string;
  locale?: string | null;
  accent?: string | null;
  gender?: string | null;
  age?: string | null;
  description?: string | null;
  category?: string | null;
  use_case?: string | null;
  descriptive?: string | null;
  preview_url?: string | null;
  verified_languages?: Array<{
    language?: string;
    model_id?: string;
    accent?: string;
    locale?: string | null;
    preview_url?: string;
  }>;
  rate?: number | null;
  fiat_rate?: number | null;
  cloned_by_count?: number | null;
  usage_character_count_1y?: number | null;
  free_users_allowed?: boolean;
  live_moderation_enabled?: boolean;
  notice_period?: number | null;
  featured?: boolean;
}

export interface ElevenLabsCharacterAlignment {
  characters: string[];
  character_start_times_seconds: number[];
  character_end_times_seconds: number[];
}

export interface SpeechWithTimestampsResult {
  audioBuffer: Buffer;
  alignment: ElevenLabsCharacterAlignment | null;
  normalizedAlignment: ElevenLabsCharacterAlignment | null;
}

export interface ElevenLabsSubscriptionInfo {
  tier: string;
  status: string;
  characterCount: number;
  characterLimit: number;
  voiceLimit: number;
  voiceSlotsUsed: number;
  professionalVoiceLimit: number;
  canUseInstantVoiceCloning: boolean;
  canUseProfessionalVoiceCloning: boolean;
}

export class ElevenLabsAdapter implements IVoiceProvider {
  private apiKey: string;
  private baseUrl = "https://api.elevenlabs.io/v1";
  private baseUrlV2 = "https://api.elevenlabs.io/v2";

  constructor() {
    if (!process.env.ELEVENLABS_API_KEY) {
      console.warn("ELEVENLABS_API_KEY is not defined in environment variables.");
    }
    this.apiKey = process.env.ELEVENLABS_API_KEY || "";
  }

  private assertConfigured() {
    if (!this.apiKey || this.apiKey === "dummy" || this.apiKey.length < 5) {
      throw new Error("Voice synthesis service is not configured on the server.");
    }
  }

  async getVoices(): Promise<Voice[]> {
    return this.getAccountVoicesV2();
  }

  async getAccountVoicesV2(pageSize = 100): Promise<Voice[]> {
    this.assertConfigured();
    const collected: Voice[] = [];
    let nextPageToken: string | null = null;
    let pages = 0;

    do {
      const url = new URL(`${this.baseUrlV2}/voices`);
      url.searchParams.set("page_size", String(pageSize));
      if (nextPageToken) url.searchParams.set("next_page_token", nextPageToken);

      const res = await fetch(url.toString(), {
        method: "GET",
        headers: {
          "xi-api-key": this.apiKey,
          "Content-Type": "application/json",
        },
      });

      if (!res.ok) {
        // Graceful fallback to /v1/voices if v2 isn't available
        if (pages === 0 && (res.status === 404 || res.status === 400)) {
          return this.getAccountVoicesV1Fallback();
        }
        const text = await res.text();
        throw new Error(`Failed to fetch voices: ${res.status} - ${text.slice(0, 300)}`);
      }

      const data = await res.json();
      for (const v of data.voices || []) {
        collected.push({
          voiceId: v.voice_id,
          name: v.name,
          previewUrl: v.preview_url,
          category: v.category,
          labels: v.labels || {},
          description: v.description || undefined,
          verifiedLanguages: Array.isArray(v.verified_languages)
            ? v.verified_languages.map((vl: any) => ({
                language: vl.language,
                modelId: vl.model_id,
                accent: vl.accent,
                locale: vl.locale,
                previewUrl: vl.preview_url,
              }))
            : [],
        });
      }

      nextPageToken = data.next_page_token || null;
      pages += 1;
    } while (nextPageToken && pages < 10);

    return collected;
  }

  private async getAccountVoicesV1Fallback(): Promise<Voice[]> {
    const res = await fetch(`${this.baseUrl}/voices`, {
      method: "GET",
      headers: {
        "xi-api-key": this.apiKey,
        "Content-Type": "application/json",
      },
    });
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Failed to fetch voices: ${res.statusText} - ${text.slice(0, 300)}`);
    }
    const data = await res.json();
    return (data.voices || []).map((v: any) => ({
      voiceId: v.voice_id,
      name: v.name,
      previewUrl: v.preview_url,
      category: v.category,
      labels: v.labels || {},
    }));
  }

  async searchSharedVoices(params: {
    language?: string;
    accent?: string;
    search?: string;
    gender?: string;
    useCases?: string;
    pageSize?: number;
    maxPages?: number;
  }): Promise<ElevenLabsSharedVoiceRaw[]> {
    this.assertConfigured();
    const collected: ElevenLabsSharedVoiceRaw[] = [];
    let page = 0;
    let hasMore = true;
    const pageSize = Math.min(100, Math.max(10, params.pageSize || 100));
    const maxPages = Math.min(5, Math.max(1, params.maxPages || 2));

    while (hasMore && page < maxPages) {
      const url = new URL(`${this.baseUrl}/shared-voices`);
      url.searchParams.set("page_size", String(pageSize));
      url.searchParams.set("page", String(page));
      if (params.language) url.searchParams.set("language", params.language);
      if (params.accent) url.searchParams.set("accent", params.accent);
      if (params.search) url.searchParams.set("search", params.search);
      if (params.gender) url.searchParams.set("gender", params.gender);
      if (params.useCases) url.searchParams.set("use_cases", params.useCases);

      const res = await fetch(url.toString(), {
        method: "GET",
        headers: {
          "xi-api-key": this.apiKey,
          "Content-Type": "application/json",
        },
      });

      if (!res.ok) {
        const text = await res.text();
        throw new Error(`Shared voice discovery failed (${res.status}): ${text.slice(0, 300)}`);
      }

      const data = await res.json();
      const list = Array.isArray(data.voices) ? data.voices : [];
      collected.push(...list);
      hasMore = Boolean(data.has_more) && list.length > 0;
      page += 1;
    }

    return collected;
  }

  async getSubscriptionInfo(signal?: AbortSignal): Promise<ElevenLabsSubscriptionInfo> {
    if (signal?.aborted) {
      const abortErr = new Error("JOB_CANCELLED");
      abortErr.name = "AbortError";
      throw abortErr;
    }
    this.assertConfigured();
    const res = await fetch(`${this.baseUrl}/user/subscription`, {
      method: "GET",
      signal,
      headers: {
        "xi-api-key": this.apiKey,
        "Content-Type": "application/json",
      },
    });
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Failed to fetch subscription info (${res.status}): ${text.slice(0, 250)}`);
    }
    const d = await res.json();
    return {
      tier: String(d.tier || "unknown"),
      status: String(d.status || "unknown"),
      characterCount: Number(d.character_count || 0),
      characterLimit: Number(d.character_limit || 0),
      voiceLimit: Number(d.voice_limit || 0),
      voiceSlotsUsed: Number(d.voice_slots_used || 0),
      professionalVoiceLimit: Number(d.professional_voice_limit || 0),
      canUseInstantVoiceCloning: Boolean(d.can_use_instant_voice_cloning),
      canUseProfessionalVoiceCloning: Boolean(d.can_use_professional_voice_cloning),
    };
  }

  async getVoiceById(voiceId: string): Promise<{ exists: boolean; voice?: Voice }> {
    this.assertConfigured();
    const res = await fetch(`${this.baseUrl}/voices/${encodeURIComponent(voiceId)}`, {
      method: "GET",
      headers: { "xi-api-key": this.apiKey },
    });
    if (!res.ok) {
      return { exists: false };
    }
    const v = await res.json();
    return {
      exists: true,
      voice: {
        voiceId: v.voice_id,
        name: v.name,
        previewUrl: v.preview_url,
        category: v.category,
        labels: v.labels || {},
      },
    };
  }

  async addSharedVoice(params: {
    publicOwnerId: string;
    voiceId: string;
    newName: string;
    signal?: AbortSignal;
  }): Promise<{ voiceId: string; enrolled: boolean }> {
    if (params.signal?.aborted) {
      const abortErr = new Error("JOB_CANCELLED");
      abortErr.name = "AbortError";
      throw abortErr;
    }
    this.assertConfigured();
    const sub = await this.getSubscriptionInfo(params.signal);
    if (sub.voiceLimit > 0 && sub.voiceSlotsUsed >= sub.voiceLimit) {
      throw new VoiceUnavailableError({
        code: "VOICE_SLOTS_FULL",
        voiceId: params.voiceId,
        messageAr: `تم الوصول للحد الأقصى للأصوات المفعلة في الحساب (${sub.voiceSlotsUsed}/${sub.voiceLimit}). يرجى تحرير خانة أو اختيار صوت مفعل مسبقاً.`,
        messageEn: `Account custom voice slot limit reached (${sub.voiceSlotsUsed}/${sub.voiceLimit}). Choose an already enrolled voice or free a slot.`,
      });
    }

    if (params.signal?.aborted) {
      const abortErr = new Error("JOB_CANCELLED");
      abortErr.name = "AbortError";
      throw abortErr;
    }

    const res = await fetch(
      `${this.baseUrl}/voices/add/${encodeURIComponent(params.publicOwnerId)}/${encodeURIComponent(params.voiceId)}`,
      {
        method: "POST",
        signal: params.signal,
        headers: {
          "xi-api-key": this.apiKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          new_name: params.newName.slice(0, 80) || "Egyptian Arabic Voice",
        }),
      }
    );

    const text = await res.text();
    if (!res.ok) {
      throw new VoiceUnavailableError({
        code: "VOICE_UNAVAILABLE",
        voiceId: params.voiceId,
        messageAr: `تعذّر تفعيل الصوت المختار (${params.voiceId}). يرجى اختيار صوت مصري بديل من المكتبة.`,
        messageEn: `Unable to enroll voice ${params.voiceId}: ${text.slice(0, 220)}. Please pick an alternative voice.`,
      });
    }

    let parsed: any = {};
    try {
      parsed = JSON.parse(text);
    } catch {}
    return {
      voiceId: parsed.voice_id || params.voiceId,
      enrolled: true,
    };
  }

  async generateSpeech(options: VoiceGenerationOptions): Promise<Buffer> {
    if (options.signal?.aborted) {
      const abortErr = new Error("JOB_CANCELLED");
      abortErr.name = "AbortError";
      throw abortErr;
    }
    this.assertConfigured();
    const {
      text,
      voiceId,
      modelId = "eleven_multilingual_v2",
      signal,
      stability,
      similarityBoost,
      style,
      speed,
      useSpeakerBoost,
      languageCode,
      publicOwnerId,
      voiceName,
      allowAutoEnroll = false,
      explicitSelection = false,
    } = options;

    const normalized = normalizeNarrationControlsForModel(
      {
        stability,
        similarityBoost,
        style,
        speed,
        useSpeakerBoost,
        languageCode,
        modelId,
      },
      modelId
    );

    const callTts = async (targetVoiceId: string) => {
      if (signal?.aborted) {
        const abortErr = new Error("JOB_CANCELLED");
        abortErr.name = "AbortError";
        throw abortErr;
      }
      const requestBody: Record<string, any> = {
        text,
        model_id: normalized.modelId,
        voice_settings: normalized.voiceSettings,
      };
      if (normalized.languageCode) {
        requestBody.language_code = normalized.languageCode;
      }

      return fetch(`${this.baseUrl}/text-to-speech/${encodeURIComponent(targetVoiceId)}`, {
        method: "POST",
        signal,
        headers: {
          "xi-api-key": this.apiKey,
          "Content-Type": "application/json",
          Accept: "audio/mpeg",
        },
        body: JSON.stringify(requestBody),
      });
    };

    let res = await callTts(voiceId);

    if (!res.ok) {
      const errorText = await res.text();
      const isNotFoundOrRemoved =
        res.status === 404 ||
        (res.status === 400 && /voice_not_found|does not exist|not_found/i.test(errorText)) ||
        /voice_not_found|does not exist|removed/i.test(errorText);

      // Lazily enroll shared voice only when explicitly needed for synthesis/audition
      if (isNotFoundOrRemoved && allowAutoEnroll && publicOwnerId) {
        const enrolled = await this.addSharedVoice({
          publicOwnerId,
          voiceId,
          newName: voiceName || `EG - ${voiceId.slice(0, 8)}`,
          signal,
        });
        res = await callTts(enrolled.voiceId);
        if (res.ok) {
          const buf = await res.arrayBuffer();
          return Buffer.from(buf);
        }
        const retryErr = await res.text();
        throw new VoiceUnavailableError({
          code: "VOICE_UNAVAILABLE",
          voiceId,
          messageAr: `تعذّر توليد الصوت المختار (${voiceName || voiceId}). يرجى اختيار صوت آخر بدلاً من الاستبدال التلقائي.`,
          messageEn: `Selected voice "${voiceName || voiceId}" failed after enrollment (${res.status}): ${retryErr.slice(0, 200)}`,
        });
      }

      if (isNotFoundOrRemoved || res.status === 403 || res.status === 422) {
        if (explicitSelection) {
          throw new VoiceUnavailableError({
            code: "VOICE_UNAVAILABLE",
            voiceId,
            messageAr: `الصوت المختار (${voiceName || voiceId}) لم يعد متاحاً حالياً. يرجى اختيار صوت بديل من مكتبة الأصوات المصرية.`,
            messageEn: `Selected voice "${voiceName || voiceId}" is no longer available (${res.status}). Please choose an alternative voice instead of silent substitution.`,
          });
        }
      }

      throw new Error(`Speech synthesis failed: ${res.status} - ${errorText.slice(0, 280)}`);
    }

    const arrayBuffer = await res.arrayBuffer();
    return Buffer.from(arrayBuffer);
  }

  async generateSpeechWithTimestamps(
    options: VoiceGenerationOptions
  ): Promise<SpeechWithTimestampsResult> {
    if (options.signal?.aborted) {
      const abortErr = new Error("JOB_CANCELLED");
      abortErr.name = "AbortError";
      throw abortErr;
    }
    this.assertConfigured();
    const {
      text,
      voiceId,
      modelId = "eleven_multilingual_v2",
      signal,
      stability,
      similarityBoost,
      style,
      speed,
      useSpeakerBoost,
      languageCode,
      publicOwnerId,
      voiceName,
      allowAutoEnroll = false,
      explicitSelection = false,
    } = options;

    const normalized = normalizeNarrationControlsForModel(
      {
        stability,
        similarityBoost,
        style,
        speed,
        useSpeakerBoost,
        languageCode,
        modelId,
      },
      modelId
    );

    const callTtsWithTimestamps = async (targetVoiceId: string) => {
      if (signal?.aborted) {
        const abortErr = new Error("JOB_CANCELLED");
        abortErr.name = "AbortError";
        throw abortErr;
      }
      const requestBody: Record<string, any> = {
        text,
        model_id: normalized.modelId,
        voice_settings: normalized.voiceSettings,
      };
      if (normalized.languageCode) {
        requestBody.language_code = normalized.languageCode;
      }

      return fetch(
        `${this.baseUrl}/text-to-speech/${encodeURIComponent(targetVoiceId)}/with-timestamps`,
        {
          method: "POST",
          signal,
          headers: {
            "xi-api-key": this.apiKey,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify(requestBody),
        }
      );
    };

    const parsePayload = async (response: Response): Promise<SpeechWithTimestampsResult> => {
      const payload = await response.json();
      const b64 = typeof payload?.audio_base64 === "string" ? payload.audio_base64 : "";
      if (!b64) {
        throw new Error("ElevenLabs with-timestamps response missing audio_base64.");
      }
      const normalizeAlign = (raw: any): ElevenLabsCharacterAlignment | null => {
        if (
          raw &&
          Array.isArray(raw.characters) &&
          Array.isArray(raw.character_start_times_seconds) &&
          Array.isArray(raw.character_end_times_seconds)
        ) {
          return {
            characters: raw.characters.map((c: unknown) => String(c ?? "")),
            character_start_times_seconds: raw.character_start_times_seconds.map((t: unknown) =>
              Number(t) || 0
            ),
            character_end_times_seconds: raw.character_end_times_seconds.map((t: unknown) =>
              Number(t) || 0
            ),
          };
        }
        return null;
      };

      return {
        audioBuffer: Buffer.from(b64, "base64"),
        alignment: normalizeAlign(payload?.alignment),
        normalizedAlignment: normalizeAlign(payload?.normalized_alignment),
      };
    };

    let res = await callTtsWithTimestamps(voiceId);

    if (!res.ok) {
      const errorText = await res.text();
      const isNotFoundOrRemoved =
        res.status === 404 ||
        (res.status === 400 && /voice_not_found|does not exist|not_found/i.test(errorText)) ||
        /voice_not_found|does not exist|removed/i.test(errorText);

      if (isNotFoundOrRemoved && allowAutoEnroll && publicOwnerId) {
        const enrolled = await this.addSharedVoice({
          publicOwnerId,
          voiceId,
          newName: voiceName || `EG - ${voiceId.slice(0, 8)}`,
          signal,
        });
        res = await callTtsWithTimestamps(enrolled.voiceId);
        if (res.ok) {
          return parsePayload(res);
        }
        const retryErr = await res.text();
        throw new VoiceUnavailableError({
          code: "VOICE_UNAVAILABLE",
          voiceId,
          messageAr: `تعذّر توليد الصوت المختار (${voiceName || voiceId}). يرجى اختيار صوت آخر بدلاً من الاستبدال التلقائي.`,
          messageEn: `Selected voice "${voiceName || voiceId}" failed after enrollment (${res.status}): ${retryErr.slice(0, 200)}`,
        });
      }

      if (isNotFoundOrRemoved || res.status === 403 || res.status === 422) {
        if (explicitSelection) {
          throw new VoiceUnavailableError({
            code: "VOICE_UNAVAILABLE",
            voiceId,
            messageAr: `الصوت المختار (${voiceName || voiceId}) لم يعد متاحاً حالياً. يرجى اختيار صوت بديل من مكتبة الأصوات المصرية.`,
            messageEn: `Selected voice "${voiceName || voiceId}" is no longer available (${res.status}). Please choose an alternative voice instead of silent substitution.`,
          });
        }
      }

      throw new Error(
        `Speech synthesis with timestamps failed: ${res.status} - ${errorText.slice(0, 280)}`
      );
    }

    return parsePayload(res);
  }
}
