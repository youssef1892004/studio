import { executeGraphQL } from "@/lib/graphql";

export interface VoiceHistoryItem {
  id: string;
  projectId: string | null;
  textContent: string;
  voiceId: string;
  voiceName: string;
  createdAt: string;
  assetUrl: string;
  duration: number;
}

export class VoiceHistoryService {
  /**
   * Fetches the generated voices history for a specific user using a manual join pattern
   * to avoid relying on Hasura GraphQL tracked relationships which might be unstable.
   */
  async getProjectVoiceHistory(projectId: string): Promise<VoiceHistoryItem[]> {
    // 1. Fetch voice generations for the project
    const generationsQuery = `
      query GetProjectVoiceGenerations($projectId: uuid!) {
        Voice_Studio_voice_generations(
          where: { project_id: { _eq: $projectId } },
          order_by: { created_at: desc }
        ) {
          id
          project_id
          audio_asset_id
          text_content
          voice_id
          voice_name
          created_at
        }
      }
    `;

    const genRes = await executeGraphQL<any>({
      query: generationsQuery,
      variables: { projectId }
    });

    if (genRes.errors) {
      console.error("[VoiceHistoryService] Failed to fetch voice_generations:", genRes.errors);
      throw new Error("Failed to fetch voice history");
    }

    const generations = genRes.data?.Voice_Studio_voice_generations || [];

    if (generations.length === 0) {
      return [];
    }

    // 2. Extract asset IDs
    const assetIds = generations
      .map((g: any) => g.audio_asset_id)
      .filter(Boolean);

    if (assetIds.length === 0) {
      // Return early with empty URLs if no assets are linked
      return generations.map((g: any) => ({
        id: g.id,
        projectId: g.project_id,
        textContent: g.text_content,
        voiceId: g.voice_id,
        voiceName: g.voice_name || "Unknown Voice",
        createdAt: g.created_at,
        assetUrl: "",
        duration: 0
      }));
    }

    // 3. Fetch related audio assets using IN query
    const assetsQuery = `
      query GetAudioAssets($assetIds: [uuid!]!) {
        Voice_Studio_audio_assets(where: { id: { _in: $assetIds } }) {
          id
          url
          duration
        }
      }
    `;

    const assetRes = await executeGraphQL<any>({
      query: assetsQuery,
      variables: { assetIds }
    });

    if (assetRes.errors) {
      console.error("[VoiceHistoryService] Failed to fetch audio_assets:", assetRes.errors);
      // We will gracefully degrade by returning empty URLs rather than crashing the history
    }

    const assets = assetRes.data?.Voice_Studio_audio_assets || [];
    const assetMap = new Map<string, { url: string; duration: number }>();
    
    for (const asset of assets) {
      assetMap.set(asset.id, {
        url: asset.url,
        duration: asset.duration || 0
      });
    }

    // 4. Manual Join
    return generations.map((g: any) => {
      const assetInfo = g.audio_asset_id ? assetMap.get(g.audio_asset_id) : undefined;
      return {
        id: g.id,
        projectId: g.project_id,
        textContent: g.text_content,
        voiceId: g.voice_id,
        voiceName: g.voice_name || "Unknown Voice",
        createdAt: g.created_at,
        assetUrl: assetInfo?.url || "",
        duration: assetInfo?.duration || 0
      };
    });
  }

  /**
   * Deletes a voice generation record from the library without deleting the underlying audio asset.
   * This prevents Data Orphans while ensuring the generation is removed from the user's library.
   */
  async deleteVoiceGeneration(generationId: string): Promise<boolean> {
    const deleteQuery = `
      mutation DeleteVoiceGeneration($id: uuid!) {
        delete_Voice_Studio_voice_generations_by_pk(id: $id) {
          id
        }
      }
    `;

    const res = await executeGraphQL<any>({
      query: deleteQuery,
      variables: { id: generationId }
    });

    if (res.errors) {
      console.error("[VoiceHistoryService] Failed to delete voice_generation:", res.errors);
      throw new Error("Failed to delete voice generation from library");
    }

    return !!res.data?.delete_Voice_Studio_voice_generations_by_pk;
  }
}
