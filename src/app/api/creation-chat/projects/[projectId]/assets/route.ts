import { NextRequest, NextResponse } from 'next/server';
import { verifyProjectOwnership } from '@/lib/project-auth';
import { executeGraphQL, GET_ASSETS } from '@/lib/graphql';
import { readProjectBlocksRawSql } from '@/server/creation-chat/creation-jobs-db';
import {
  CURRENT_ASSET_ANALYSIS_VERSION,
  findMatchingAnalysis,
  normalizeMediaUrlForIdentity,
} from '@/lib/creation-chat/asset-dedup';
import {
  inferAttachmentCategoryAndRole,
  mapAttachmentRoleFromVision,
  resolveChatMediaDisplayUrl,
} from '@/lib/creation-chat/chat-helpers';
import type {
  AssetVisionAnalysis,
  CreationChatAttachment,
  CreationChatAttachmentRole,
  ProjectAIMetadata,
  ProjectAssetRegistryEntry,
} from '@/lib/types';

export const runtime = 'nodejs';

export type ProjectLibraryCategory =
  | 'logo'
  | 'image'
  | 'video'
  | 'audio'
  | 'reference'
  | 'generated_visual'
  | 'generated_audio';

export interface ProjectLibraryAssetItem {
  id: string;
  assetId?: string;
  contentHash?: string;
  name: string;
  url: string;
  previewUrl: string;
  mimeType: string;
  mediaType: 'image' | 'video' | 'audio' | 'reference';
  category: ProjectLibraryCategory;
  role: CreationChatAttachmentRole;
  sizeBytes?: number;
  createdAt?: string;
  analysis?: AssetVisionAnalysis;
  analysisStatus: 'completed' | 'pending' | 'failed';
  analysisVersion?: string;
  analysisSummary?: string;
  dominantColors?: string[];
  width?: number;
  height?: number;
  durationSec?: number;
  usedInCount: number;
  sourceOrigin: 'project_library';
}

function classifyLibraryCategory(params: {
  mediaType: 'image' | 'video' | 'audio' | 'reference';
  role: CreationChatAttachmentRole;
  isGenerated?: boolean;
}): ProjectLibraryCategory {
  if (params.isGenerated) {
    return params.mediaType === 'audio' ? 'generated_audio' : 'generated_visual';
  }
  if (params.role === 'logo') return 'logo';
  if (params.mediaType === 'video') return 'video';
  if (params.mediaType === 'audio') return 'audio';
  if (params.mediaType === 'reference') return 'reference';
  return 'image';
}

/**
 * GET /api/creation-chat/projects/[projectId]/assets
 *
 * Returns deduplicated, analysis-enriched project assets across Wasabi / PostgreSQL
 * `Voice_Studio_Asset`, `aiMetadata.projectAssetRegistry`, `aiMetadata.assetAnalyses`,
 * Creation Chat message attachments, and generated visual/audio outputs.
 */
export async function GET(
  req: NextRequest,
  context: { params: Promise<{ projectId: string }> }
) {
  const { projectId } = await context.params;
  if (!projectId) {
    return NextResponse.json({ error: 'Project ID is required' }, { status: 400 });
  }

  const ownership = await verifyProjectOwnership(req, projectId);
  if (!ownership.authorized) {
    return NextResponse.json({ error: ownership.error }, { status: ownership.status });
  }

  try {
    const [blocksJson, dbAssetsRes] = await Promise.all([
      readProjectBlocksRawSql(projectId),
      executeGraphQL<{ Voice_Studio_Asset: any[] }>({
        query: GET_ASSETS,
        variables: { project_id: projectId },
      }).catch(() => ({ data: { Voice_Studio_Asset: [] } })),
    ]);

    const aiMeta: ProjectAIMetadata = blocksJson?.aiMetadata || {};
    const assetAnalyses: Record<string, AssetVisionAnalysis> = aiMeta.assetAnalyses || {};
    const registryByHash: Record<string, ProjectAssetRegistryEntry> =
      aiMeta.projectAssetRegistry || {};
    const dbRows = Array.isArray(dbAssetsRes?.data?.Voice_Studio_Asset)
      ? dbAssetsRes.data.Voice_Studio_Asset
      : [];

    // Count message references per normalized URL / assetId / hash
    const usageCountMap = new Map<string, number>();
    const bumpUsage = (keys: Array<string | undefined>) => {
      for (const k of keys) {
        if (!k) continue;
        usageCountMap.set(k, (usageCountMap.get(k) || 0) + 1);
      }
    };

    const rawCandidates: Array<{
      id: string;
      assetId?: string;
      contentHash?: string;
      name: string;
      url: string;
      mimeType: string;
      mediaType: 'image' | 'video' | 'audio' | 'reference';
      role: CreationChatAttachmentRole;
      sizeBytes?: number;
      createdAt?: string;
      isGenerated?: boolean;
      existingAttachment?: CreationChatAttachment;
    }> = [];

    const hashByUrl = new Map<string, string>();
    const hashByAssetId = new Map<string, string>();
    const regByUrl = new Map<string, ProjectAssetRegistryEntry>();

    for (const [hash, entry] of Object.entries(registryByHash)) {
      if (!entry?.url) continue;
      const normUrl = normalizeMediaUrlForIdentity(entry.url);
      if (normUrl) {
        hashByUrl.set(normUrl, hash);
        regByUrl.set(normUrl, entry);
      }
      if (entry.assetId) hashByAssetId.set(entry.assetId, hash);
      rawCandidates.push({
        id: entry.assetId || `reg_${hash.slice(0, 12)}`,
        assetId: entry.assetId,
        contentHash: hash,
        name: entry.name || `asset-${hash.slice(0, 8)}`,
        url: entry.mediaCategory === 'audio' && entry.key ? `/api/audio?key=${entry.key}` : entry.url,
        mimeType: entry.mimeType || 'application/octet-stream',
        mediaType: entry.mediaCategory || 'image',
        role:
          entry.role ||
          inferAttachmentCategoryAndRole(entry.name || '', entry.mimeType || '').defaultRole,
        sizeBytes: entry.sizeBytes,
        createdAt: entry.createdAt,
      });
    }

    for (const analysis of Object.values(assetAnalyses)) {
      if (!analysis?.contentHash) continue;
      const normUrl = normalizeMediaUrlForIdentity(analysis.assetUrl);
      if (normUrl && !hashByUrl.has(normUrl)) {
        hashByUrl.set(normUrl, analysis.contentHash);
      }
      if (analysis.assetId && !hashByAssetId.has(analysis.assetId)) {
        hashByAssetId.set(analysis.assetId, analysis.contentHash);
      }
    }

    // Process Voice_Studio_Asset DB rows
    for (const row of dbRows) {
      const addUrls = (urls: string[] | undefined, mediaType: 'image' | 'video' | 'audio') => {
        for (const u of urls || []) {
          if (!u) continue;
          const normUrl = normalizeMediaUrlForIdentity(u);
          const reg = normUrl ? regByUrl.get(normUrl) : undefined;
          const contentHash = reg?.contentHash || hashByAssetId.get(row.id) || (normUrl ? hashByUrl.get(normUrl) : undefined);
          const analysis = findMatchingAnalysis({
            analyses: assetAnalyses,
            assetId: row.id,
            assetUrl: u,
            contentHash,
          });
          const fallbackName =
            reg?.name ||
            analysis?.assetName ||
            u.split('/').pop()?.split('?')[0] ||
            `${mediaType}-${String(row.id).slice(0, 6)}`;
          const baseRole: CreationChatAttachmentRole =
            mediaType === 'video'
              ? 'main_footage'
              : mediaType === 'audio'
                ? 'voiceover'
                : reg?.role ||
                  inferAttachmentCategoryAndRole(fallbackName, `image/png`).defaultRole;
          const refinedRole = analysis ? mapAttachmentRoleFromVision(analysis, baseRole) : baseRole;
          rawCandidates.push({
            id: row.id,
            assetId: row.id,
            contentHash,
            name: fallbackName,
            url: u,
            mimeType:
              reg?.mimeType ||
              (mediaType === 'image' ? 'image/png' : mediaType === 'video' ? 'video/mp4' : 'audio/mpeg'),
            mediaType,
            role: refinedRole,
            sizeBytes: reg?.sizeBytes,
            createdAt: reg?.createdAt || analysis?.analyzedAt,
          });
        }
      };

      addUrls(row.image_url, 'image');
      addUrls(row.video_url, 'video');
      addUrls(row.voice_url, 'audio');
    }

    // Collect Creation Chat message + tray attachments (also tracks usage count)
    const chat = aiMeta.creationChat;
    for (const msg of chat?.messages || []) {
      for (const att of msg.attachments || []) {
        if (!att?.url || att.url.startsWith('blob:')) continue;
        const norm = normalizeMediaUrlForIdentity(att.url);
        bumpUsage([att.contentHash, att.assetId, norm || undefined]);
        if (att.status !== 'ready') continue;
        rawCandidates.push({
          id: att.id,
          assetId: att.assetId,
          contentHash: att.contentHash || (norm ? hashByUrl.get(norm) : undefined),
          name: att.name,
          url: att.url,
          mimeType: att.mimeType,
          mediaType: att.mediaType,
          role: att.role,
          sizeBytes: att.sizeBytes,
          createdAt: att.createdAt || msg.createdAt,
          existingAttachment: att,
        });
      }
    }

    for (const att of chat?.attachments || []) {
      if (!att?.url || att.url.startsWith('blob:') || att.status !== 'ready') continue;
      const norm = normalizeMediaUrlForIdentity(att.url);
      rawCandidates.push({
        id: att.id,
        assetId: att.assetId,
        contentHash: att.contentHash || (norm ? hashByUrl.get(norm) : undefined),
        name: att.name,
        url: att.url,
        mimeType: att.mimeType,
        mediaType: att.mediaType,
        role: att.role,
        sizeBytes: att.sizeBytes,
        createdAt: att.createdAt,
        existingAttachment: att,
      });
    }

    // Include generated visual & audio deliverables from compiled production when available
    const compiled = aiMeta.compiledCreativeProject;
    if (compiled?.scenes) {
      for (const sc of compiled.scenes) {
        const seenSceneUrls = new Set<string>();
        for (const el of sc.document?.elements || []) {
          const assetUrl = (el as any)?.assetUrl as string | undefined;
          if (!assetUrl || assetUrl.startsWith('data:') || seenSceneUrls.has(assetUrl)) continue;
          const isGenerated =
            assetUrl.includes('/generated-plates/') ||
            Boolean(sc.assetBindings?.some((b) => b.resolvedUrl === assetUrl && b.provider === 'deepinfra_flux'));
          if (!isGenerated) continue;
          seenSceneUrls.add(assetUrl);
          rawCandidates.push({
            id: `gen_${sc.sceneId}_${el.id || 'plate'}`,
            name: `${sc.title || sc.sceneId} — Plate`,
            url: assetUrl,
            mimeType: 'image/png',
            mediaType: 'image',
            role: 'supporting_visual',
            createdAt: compiled.compiledAt,
            isGenerated: true,
          });
        }
        const voUrl = sc.audioSpec?.narration?.resolvedAudioUrl;
        if (voUrl) {
          rawCandidates.push({
            id: `gen_vo_${sc.sceneId}`,
            name: `${sc.title || sc.sceneId} — Voiceover`,
            url: voUrl,
            mimeType: 'audio/mpeg',
            mediaType: 'audio',
            role: 'voiceover',
            createdAt: compiled.compiledAt,
            isGenerated: true,
          });
        }
        for (const [sfxIdx, sfxCue] of (sc.audioSpec?.soundEffects || []).entries()) {
          if (!sfxCue?.resolvedAudioUrl) continue;
          rawCandidates.push({
            id: `gen_sfx_${sc.sceneId}_${sfxIdx}`,
            name: sfxCue.title || `${sc.title || sc.sceneId} — SFX ${sfxIdx + 1}`,
            url: sfxCue.resolvedAudioUrl,
            mimeType: 'audio/mpeg',
            mediaType: 'audio',
            role: 'supporting_visual',
            createdAt: compiled.compiledAt,
            isGenerated: true,
          });
        }
      }
      for (const tlItem of compiled.masterTimelineItems || []) {
        const tlMeta = tlItem?.metadata || (tlItem as { meta?: Record<string, any> })?.meta;
        if (tlItem?.type === 'audio' && tlItem.content && tlMeta?.trackRole === 'background_music') {
          rawCandidates.push({
            id: `gen_music_${compiled.sourcePlanId || 'bg'}`,
            name: tlMeta?.label || tlItem.name || 'Soundtrack Bed',
            url: tlItem.content,
            mimeType: 'audio/wav',
            mediaType: 'audio',
            role: 'music',
            createdAt: compiled.compiledAt,
            isGenerated: true,
          });
        }
      }
    }

    // Deduplicate primarily by contentHash, falling back to normalized canonical URL / assetId
    const dedupMap = new Map<string, ProjectLibraryAssetItem>();

    for (const c of rawCandidates) {
      if (!c.url) continue;

      const normUrl = normalizeMediaUrlForIdentity(c.url);
      const effectiveHash =
        c.contentHash?.trim().toLowerCase() ||
        (c.assetId ? hashByAssetId.get(c.assetId) : undefined) ||
        (normUrl ? hashByUrl.get(normUrl) : undefined);

      const dedupKey = effectiveHash
        ? `hash:${effectiveHash}`
        : normUrl
          ? `url:${normUrl}`
          : c.assetId
            ? `asset:${c.assetId}`
            : `id:${c.id}`;

      const matchedAnalysis =
        c.existingAttachment?.analysis ||
        findMatchingAnalysis({
          analyses: assetAnalyses,
          assetId: c.assetId || c.id,
          assetUrl: c.url,
          contentHash: effectiveHash,
        });

      const resolvedRole = matchedAnalysis
        ? mapAttachmentRoleFromVision(matchedAnalysis, c.role)
        : c.role;
      const category = classifyLibraryCategory({
        mediaType: c.mediaType,
        role: resolvedRole,
        isGenerated: c.isGenerated,
      });

      const usageCount =
        (effectiveHash ? usageCountMap.get(effectiveHash) : undefined) ||
        (c.assetId ? usageCountMap.get(c.assetId) : undefined) ||
        (normUrl ? usageCountMap.get(normUrl) : undefined) ||
        0;

      const candidateItem: ProjectLibraryAssetItem = {
        id: c.assetId || c.id,
        assetId: c.assetId || c.id,
        contentHash: effectiveHash,
        name: c.name,
        url: c.url,
        previewUrl: resolveChatMediaDisplayUrl(c.url),
        mimeType: c.mimeType,
        mediaType: c.mediaType,
        category,
        role: resolvedRole,
        sizeBytes: c.sizeBytes,
        createdAt: c.createdAt || matchedAnalysis?.analyzedAt,
        analysis: matchedAnalysis || undefined,
        analysisStatus: matchedAnalysis?.status === 'completed' ? 'completed' : 'pending',
        analysisVersion: matchedAnalysis?.modelVersion || (matchedAnalysis ? CURRENT_ASSET_ANALYSIS_VERSION : undefined),
        analysisSummary:
          c.existingAttachment?.analysisSummaryEn ||
          matchedAnalysis?.description ||
          undefined,
        dominantColors: matchedAnalysis?.dominantColors,
        width: c.existingAttachment?.mediaMetadata?.width || matchedAnalysis?.imageWidth,
        height: c.existingAttachment?.mediaMetadata?.height || matchedAnalysis?.imageHeight,
        durationSec: c.existingAttachment?.mediaMetadata?.durationSec,
        usedInCount: usageCount,
        sourceOrigin: 'project_library',
      };

      const existing = dedupMap.get(dedupKey);
      if (!existing) {
        dedupMap.set(dedupKey, candidateItem);
      } else {
        // Merge richest metadata onto canonical entry
        dedupMap.set(dedupKey, {
          ...existing,
          name: existing.name.startsWith('image-') || existing.name.startsWith('asset-') ? candidateItem.name : existing.name,
          assetId: existing.assetId || candidateItem.assetId,
          contentHash: existing.contentHash || candidateItem.contentHash,
          sizeBytes: existing.sizeBytes || candidateItem.sizeBytes,
          createdAt: existing.createdAt || candidateItem.createdAt,
          analysis: existing.analysis || candidateItem.analysis,
          analysisStatus:
            existing.analysisStatus === 'completed' || candidateItem.analysisStatus === 'completed'
              ? 'completed'
              : 'pending',
          analysisVersion: existing.analysisVersion || candidateItem.analysisVersion,
          analysisSummary: existing.analysisSummary || candidateItem.analysisSummary,
          dominantColors: existing.dominantColors?.length ? existing.dominantColors : candidateItem.dominantColors,
          width: existing.width || candidateItem.width,
          height: existing.height || candidateItem.height,
          durationSec: existing.durationSec || candidateItem.durationSec,
          usedInCount: Math.max(existing.usedInCount, candidateItem.usedInCount),
        });
      }
    }

    const items = Array.from(dedupMap.values()).sort((a, b) => {
      const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      return tb - ta;
    });

    return NextResponse.json({
      success: true,
      projectId,
      totalRawCandidates: rawCandidates.length,
      deduplicatedCount: items.length,
      items,
    });
  } catch (err: any) {
    console.error('[API /api/creation-chat/projects/[projectId]/assets] Error:', err);
    return NextResponse.json(
      { error: err?.message || 'Failed to load project asset library' },
      { status: 500 }
    );
  }
}
