import { uploadDeterministicToS3, uploadToS3 } from "@/lib/s3-server";
import { executeGraphQL } from "@/lib/graphql";

export interface SaveGenerationInput {
  projectId?: string;
  userId?: string;
  textContent: string;
  voiceId: string;
  voiceName?: string;
  audioBuffer: Buffer;
  duration?: number;
  deterministicKey?: string;
  metadata?: Record<string, string>;
  signal?: AbortSignal;
}

export class AudioAssetService {
  /**
   * Uploads the generated audio to Wasabi S3 and creates records in DB.
   * Returns the Wasabi URL, S3 key, reuse status, and the DB IDs.
   */
  async saveGeneratedAudio(input: SaveGenerationInput): Promise<{
    assetId: string;
    generationId: string;
    url: string;
    key?: string;
    reused?: boolean;
  }> {
    const {
      projectId,
      textContent,
      voiceId,
      voiceName,
      audioBuffer,
      duration,
      deterministicKey,
      metadata,
      signal,
    } = input;

    if (signal?.aborted) {
      const abortErr = new Error("JOB_CANCELLED");
      abortErr.name = "AbortError";
      throw abortErr;
    }

    // Use a placeholder or generic project if none provided
    const effectiveProjectId = projectId || '00000000-0000-0000-0000-000000000000';

    // 1. Upload to S3 (deterministic content-sensitive key when provided)
    let s3Url: string;
    let s3Key: string | undefined;
    let reused: boolean | undefined;
    if (deterministicKey) {
      const uploaded = await uploadDeterministicToS3({
        key: deterministicKey,
        buffer: audioBuffer,
        contentType: "audio/mpeg",
        metadata,
        signal,
      });
      s3Url = uploaded.url;
      s3Key = uploaded.key;
      reused = uploaded.reused;
    } else {
      s3Url = await uploadToS3(audioBuffer, "audio/mpeg", effectiveProjectId, "mp3", signal);
    }

    if (signal?.aborted) {
      const abortErr = new Error("JOB_CANCELLED");
      abortErr.name = "AbortError";
      throw abortErr;
    }

    // 2. Insert into audio_assets
    const insertAssetMutation = `
      mutation InsertAudioAsset($projectId: uuid, $url: String!, $duration: numeric) {
        insert_Voice_Studio_audio_assets_one(object: {
          project_id: $projectId,
          url: $url,
          duration: $duration,
          format: "mp3"
        }) {
          id
        }
      }
    `;

    const assetRes = await executeGraphQL<any>({
      query: insertAssetMutation,
      variables: {
        projectId: projectId || null,
        url: s3Url,
        duration: duration || null
      }
    });

    if (assetRes.errors || !assetRes.data?.insert_Voice_Studio_audio_assets_one) {
      throw new Error(`Failed to insert audio_asset: ${JSON.stringify(assetRes.errors)}`);
    }
    const assetId = assetRes.data.insert_Voice_Studio_audio_assets_one.id;

    // 3. Insert into voice_generations
    const insertGenerationMutation = `
      mutation InsertVoiceGeneration($projectId: uuid, $assetId: uuid, $textContent: String!, $voiceId: String!, $voiceName: String) {
        insert_Voice_Studio_voice_generations_one(object: {
          project_id: $projectId,
          audio_asset_id: $assetId,
          text_content: $textContent,
          voice_id: $voiceId,
          voice_name: $voiceName,
          provider: "elevenlabs"
        }) {
          id
        }
      }
    `;

    const genRes = await executeGraphQL<any>({
      query: insertGenerationMutation,
      variables: {
        projectId: projectId || null,
        assetId,
        textContent,
        voiceId,
        voiceName: voiceName || null
      }
    });

    if (genRes.errors || !genRes.data?.insert_Voice_Studio_voice_generations_one) {
      throw new Error(`Failed to insert voice_generation: ${JSON.stringify(genRes.errors)}`);
    }

    return {
      assetId,
      generationId: genRes.data.insert_Voice_Studio_voice_generations_one.id,
      url: s3Url,
      key: s3Key,
      reused,
    };
  }
}

