/**
 * Muejam Studio — Phase 1 AI Creation Chat Project Persistence Sync
 *
 * Ensures the conversational creation flow (/projects/[id]/create) and the
 * professional Studio (/[locale]/studio/[id]) read/write the EXACT same persistent
 * Hasura project (Voice_Studio_projects.blocks_json + Voice_Studio_Asset), preserving
 * existing timelines, voice cards, AI Director jobs, and audit data without duplication.
 */

import { executeGraphQL, GET_ASSETS, getProjectById } from '@/lib/graphql';
import { structureTimelineData } from '@/lib/timeline-adapters';
import { assetIntelligenceManager } from '@/lib/director/asset-intelligence-manager';
import {
  LoadedTimeline,
  parseTimelineFromBlocksJson,
} from '@/components/studio/studio-page/utils/projectLoading';
import { resolveChatMediaDisplayUrl } from '@/lib/creation-chat/chat-helpers';
import type {
  AssetVisionAnalysis,
  ClassicDirectorProductionSnapshot,
  CreationAIEngine,
  CreationChatAttachment,
  CreationChatState,
  Project,
  ProjectAIMetadata,
} from '@/lib/types';
import type { CreativeProductionPlan } from '@/lib/creative-brain/types';
import type { CompiledCreativeProject } from '@/lib/creative-brain/compiler/types';

export interface HydratedCreationProject {
  project: Project;
  rawBlocksJson: Record<string, any>;
  parsedTimeline: LoadedTimeline | null;
  creationChat: CreationChatState;
  activeCreationEngine: CreationAIEngine;
  creativeProductionPlan: CreativeProductionPlan | null;
  compiledCreativeProject: CompiledCreativeProject | null;
  classicDirectorPlan: Record<string, any> | null;
  classicDirectorProduction: ClassicDirectorProductionSnapshot | null;
  assetAnalyses: Record<string, AssetVisionAnalysis>;
  existingProjectAssets: CreationChatAttachment[];
  excludedAssetIds: string[];
}

function parseRawBlocksObject(raw: any): Record<string, any> {
  if (!raw) return {};
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
  return typeof raw === 'object' && !Array.isArray(raw) ? { ...raw } : {};
}

function buildDefaultCreationChatState(): CreationChatState {
  return {
    version: '1.0',
    stage: 'collecting_brief',
    selectedEngine: 'creative_brain',
    attachments: [],
    messages: [],
  };
}

/**
 * Pure non-destructive merger building the authoritative ProjectDataV2 JSONB payload
 * while preserving all existing timeline layers, scenes, slots, and sibling AI metadata keys.
 */
export function buildMergedProjectBlocksPayload(params: {
  existingRawBlocksJson: any;
  parsedTimeline: LoadedTimeline | null;
  aiMetadataPatch: Partial<ProjectAIMetadata>;
  presetIdFallback?: string;
}): Record<string, any> {
  const existingRaw = parseRawBlocksObject(params.existingRawBlocksJson);
  const timeline = params.parsedTimeline;

  const items = timeline?.items || [];
  const layers = timeline?.layers || [];
  const layerCount = timeline?.layerCount || Math.max(1, layers.length || 2);
  const activePresetId = timeline?.activePresetId || params.presetIdFallback || 'youtube';
  const existingAiMeta = timeline?.aiMetadata || existingRaw.aiMetadata || {};

  const mergedAiMetadata: ProjectAIMetadata = {
    ...existingAiMeta,
    ...params.aiMetadataPatch,
    assetAnalyses: {
      ...(existingAiMeta.assetAnalyses || {}),
      ...(params.aiMetadataPatch.assetAnalyses || {}),
    },
  };

  const structuredV2 = structureTimelineData(items, layerCount, activePresetId, layers, {
    scenes: timeline?.scenes,
    assetSlots: timeline?.assetSlots,
    styleTokens: timeline?.styleTokens,
    aiMetadata: mergedAiMetadata,
    schemaRevision: timeline?.schemaRevision || '2.1',
  });

  return {
    ...existingRaw,
    ...structuredV2,
  };
}

function normalizeHasuraAssetRows(
  rows: Array<{
    id: string;
    image_url?: string[];
    video_url?: string[];
    voice_url?: string[];
  }>,
  analyses: Record<string, AssetVisionAnalysis>
): CreationChatAttachment[] {
  const items: CreationChatAttachment[] = [];
  const seenUrls = new Set<string>();

  for (const row of rows) {
    const processList = (urls: string[] | undefined, mediaType: 'image' | 'video' | 'audio') => {
      for (const u of urls || []) {
        if (!u || seenUrls.has(u)) continue;
        seenUrls.add(u);
        const filename = u.split('/').pop()?.split('?')[0] || `${mediaType}-${row.id.slice(0, 6)}`;
        const analysis = analyses[row.id];
        const role =
          mediaType === 'video'
            ? 'main_footage'
            : mediaType === 'audio'
              ? 'voiceover'
              : analysis?.detectedRole === 'logo' || /logo/i.test(filename)
                ? 'logo'
                : analysis?.detectedRole === 'screenshot'
                  ? 'ui_screenshot'
                  : 'supporting_visual';

        items.push({
          id: row.id,
          assetId: row.id,
          name: analysis?.assetName || filename,
          url: u,
          previewUrl: resolveChatMediaDisplayUrl(u),
          mimeType:
            mediaType === 'image'
              ? 'image/png'
              : mediaType === 'video'
                ? 'video/mp4'
                : 'audio/mpeg',
          mediaType,
          role,
          status: 'ready',
          analysisStage: 'ready',
          analysis,
        });
      }
    };

    processList(row.image_url, 'image');
    processList(row.video_url, 'video');
    processList(row.voice_url, 'audio');
  }

  return items;
}

function getAttachmentMatchKeys(att: Pick<CreationChatAttachment, 'id' | 'assetId' | 'url'>): string[] {
  const keys: string[] = [];
  if (att.id) keys.push(att.id);
  if (att.assetId) keys.push(att.assetId);
  if (att.url && !att.url.startsWith('blob:')) keys.push(att.url);
  return keys;
}

/**
 * Reconciles composer-tray attachments across Hasura `Voice_Studio_Asset` rows and persisted `creationChat`:
 * - Any attachment explicitly deleted pre-send (`excludedAssetIds`) never comes back.
 * - Any attachment already submitted inside `messages[].attachments` remains inside message history and is omitted from the composer tray.
 * - Pre-existing Studio assets (not deleted or sent) remain available in the composer tray alongside active draft uploads.
 */
export function reconcileHydratedCreationAttachments(params: {
  savedChat?: CreationChatState | null;
  existingProjectAssets: CreationChatAttachment[];
  excludedAssetIds?: string[];
  assetAnalyses: Record<string, AssetVisionAnalysis>;
}): CreationChatAttachment[] {
  const { savedChat, existingProjectAssets, excludedAssetIds, assetAnalyses } = params;
  const excludedSet = new Set((excludedAssetIds || []).filter(Boolean));
  const alreadySentSet = new Set<string>();

  for (const msg of savedChat?.messages || []) {
    for (const sentAtt of msg.attachments || []) {
      for (const k of getAttachmentMatchKeys(sentAtt)) {
        alreadySentSet.add(k);
      }
    }
  }

  const isOmitted = (att: Pick<CreationChatAttachment, 'id' | 'assetId' | 'url'>): boolean =>
    getAttachmentMatchKeys(att).some((k) => excludedSet.has(k) || alreadySentSet.has(k));

  const savedAttachments = Array.isArray(savedChat?.attachments) ? savedChat.attachments : [];
  const mergedByKey = new Map<string, CreationChatAttachment>();

  for (const dbAsset of existingProjectAssets) {
    if (!dbAsset.url || isOmitted(dbAsset)) continue;
    mergedByKey.set(dbAsset.url, dbAsset);
  }

  for (const chatAtt of savedAttachments) {
    if (!chatAtt.url || isOmitted(chatAtt)) continue;
    const canonicalId = chatAtt.assetId || chatAtt.id;
    const hydratedAnalysis = chatAtt.analysis || assetAnalyses[canonicalId];
    const settledStatus =
      chatAtt.status === 'uploading' || chatAtt.status === 'analyzing'
        ? chatAtt.url.startsWith('blob:')
          ? 'error'
          : 'ready'
        : chatAtt.status;
    mergedByKey.set(chatAtt.url, {
      ...chatAtt,
      previewUrl: resolveChatMediaDisplayUrl(chatAtt.url),
      analysis: hydratedAnalysis,
      status: settledStatus,
      analysisStage: settledStatus === 'error' ? 'error' : 'ready',
    });
  }

  return Array.from(mergedByKey.values());
}

export async function hydrateProjectCreationContext(
  projectId: string
): Promise<HydratedCreationProject> {
  const project = await getProjectById(projectId);
  if (!project) {
    const err = new Error('PROJECT_NOT_FOUND');
    throw err;
  }

  const rawBlocksJson = parseRawBlocksObject(project.blocks_json);
  const parsedTimeline = project.blocks_json ? parseTimelineFromBlocksJson(project.blocks_json) : null;
  const aiMeta = parsedTimeline?.aiMetadata || (rawBlocksJson.aiMetadata as ProjectAIMetadata | undefined) || {};

  if (aiMeta) {
    assetIntelligenceManager.hydrateFromProjectMetadata(projectId, aiMeta);
  }

  const assetAnalyses: Record<string, AssetVisionAnalysis> = {
    ...(aiMeta.assetAnalyses || {}),
    ...assetIntelligenceManager.getProjectAnalyses(projectId),
  };

  let existingProjectAssets: CreationChatAttachment[] = [];
  try {
    const assetRes = await executeGraphQL<{ Voice_Studio_Asset: any[] }>({
      query: GET_ASSETS,
      variables: { project_id: projectId },
    });
    if (Array.isArray(assetRes?.data?.Voice_Studio_Asset)) {
      existingProjectAssets = normalizeHasuraAssetRows(assetRes.data.Voice_Studio_Asset, assetAnalyses);
    }
  } catch (err) {
    console.warn('[CreationChatSync] Non-fatal error loading Voice_Studio_Asset rows:', err);
  }

  const normalizeMessageAttachments = (msgList: CreationChatState['messages']) =>
    (msgList || []).map((msg) => ({
      ...msg,
      attachments: msg.attachments?.map((a) => ({
        ...a,
        previewUrl: resolveChatMediaDisplayUrl(a.url),
      })),
    }));

  const savedChat = aiMeta.creationChat;
  const excludedAssetIds = Array.isArray(aiMeta.excludedAssetIds) ? aiMeta.excludedAssetIds : [];
  const trayAttachments = reconcileHydratedCreationAttachments({
    savedChat,
    existingProjectAssets,
    excludedAssetIds,
    assetAnalyses,
  });

  const activeCreationEngine: CreationAIEngine =
    savedChat?.selectedEngine === 'classic_director' || aiMeta.activeCreationEngine === 'classic_director'
      ? savedChat?.selectedEngine || aiMeta.activeCreationEngine || 'classic_director'
      : savedChat?.selectedEngine || aiMeta.activeCreationEngine || 'creative_brain';

  const creationChat: CreationChatState = savedChat
    ? {
        ...savedChat,
        selectedEngine: savedChat.selectedEngine || activeCreationEngine,
        attachments: trayAttachments,
        messages: normalizeMessageAttachments(savedChat.messages),
      }
    : {
        ...buildDefaultCreationChatState(),
        selectedEngine: activeCreationEngine,
        attachments: trayAttachments,
        stage:
          aiMeta.compiledCreativeProject || aiMeta.classicDirectorProduction
            ? 'ready'
            : aiMeta.creativeProductionPlan || aiMeta.classicDirectorPlan
              ? 'awaiting_approval'
              : 'collecting_brief',
      };

  return {
    project,
    rawBlocksJson,
    parsedTimeline,
    creationChat,
    activeCreationEngine,
    creativeProductionPlan: aiMeta.creativeProductionPlan || null,
    compiledCreativeProject: aiMeta.compiledCreativeProject || null,
    classicDirectorPlan: aiMeta.classicDirectorPlan || null,
    classicDirectorProduction: aiMeta.classicDirectorProduction || null,
    assetAnalyses,
    existingProjectAssets,
    excludedAssetIds,
  };
}

export async function persistCreationChatProjectState(params: {
  projectId: string;
  token?: string | null;
  existingRawBlocksJson: Record<string, any>;
  parsedTimeline: LoadedTimeline | null;
  creationChat: CreationChatState;
  activeCreationEngine?: CreationAIEngine;
  creativeProductionPlan?: CreativeProductionPlan | null;
  compiledCreativeProject?: CompiledCreativeProject | null;
  classicDirectorPlan?: Record<string, any> | null;
  classicDirectorProduction?: ClassicDirectorProductionSnapshot | null;
  assetAnalyses?: Record<string, AssetVisionAnalysis>;
  excludedAssetIds?: string[];
  generationPrompt?: string;
}): Promise<Record<string, any>> {
  const {
    projectId,
    token,
    existingRawBlocksJson,
    parsedTimeline,
    creationChat,
    activeCreationEngine,
    creativeProductionPlan,
    compiledCreativeProject,
    classicDirectorPlan,
    classicDirectorProduction,
    assetAnalyses,
    excludedAssetIds,
    generationPrompt,
  } = params;

  const existingMeta = parsedTimeline?.aiMetadata || existingRawBlocksJson.aiMetadata || {};
  const existingHistory = existingMeta.creativePlanHistory || [];
  let nextHistory = existingHistory;

  if (creativeProductionPlan) {
    const entry = {
      planId: creativeProductionPlan.planId,
      title: creativeProductionPlan.title,
      createdAt: creativeProductionPlan.createdAt,
      sceneCount: creativeProductionPlan.scenes.length,
      schemaVersion: creativeProductionPlan.schemaVersion,
    };
    nextHistory = [
      entry,
      ...existingHistory.filter((h: any) => h.planId !== creativeProductionPlan.planId),
    ].slice(0, 10);
  }

  const aiMetadataPatch: Partial<ProjectAIMetadata> = {
    creationChat,
    ...(activeCreationEngine || creationChat.selectedEngine
      ? { activeCreationEngine: activeCreationEngine || creationChat.selectedEngine }
      : {}),
    ...(generationPrompt ? { generationPrompt } : {}),
    ...(creativeProductionPlan !== undefined
      ? {
          creativeProductionPlan: creativeProductionPlan || undefined,
          creativeDirection: creativeProductionPlan?.creativeDirection?.overallCreativeConcept,
          generatedAt: creativeProductionPlan?.createdAt,
          creativePlanHistory: nextHistory,
        }
      : {}),
    ...(compiledCreativeProject !== undefined
      ? { compiledCreativeProject: compiledCreativeProject || undefined }
      : {}),
    ...(classicDirectorPlan !== undefined
      ? { classicDirectorPlan: classicDirectorPlan || undefined }
      : {}),
    ...(classicDirectorProduction !== undefined
      ? { classicDirectorProduction: classicDirectorProduction || undefined }
      : {}),
    ...(assetAnalyses ? { assetAnalyses } : {}),
    ...(excludedAssetIds !== undefined ? { excludedAssetIds } : {}),
  };

  const mergedPayload = buildMergedProjectBlocksPayload({
    existingRawBlocksJson,
    parsedTimeline,
    aiMetadataPatch,
    presetIdFallback: creationChat.activeBrief?.aspectRatio === '9:16'
      ? 'tiktok'
      : creationChat.activeBrief?.aspectRatio === '1:1'
        ? 'instagram'
        : 'youtube',
  });

  const authToken = token || (typeof window !== 'undefined' ? localStorage.getItem('token') : null);
  const res = await fetch('/api/project/save-timeline', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
    },
    body: JSON.stringify({
      projectId,
      blocksJson: mergedPayload,
    }),
  });

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody.error || `Failed to save project state (${res.status})`);
  }

  return mergedPayload;
}
