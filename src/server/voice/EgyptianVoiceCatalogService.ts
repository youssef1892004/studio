/**
 * Muejam Studio — Egyptian Arabic Voice Discovery, Auditioning & Project Integration Service
 *
 * Bridges real ElevenLabs voice discovery, curated catalog persistence in PostgreSQL,
 * standardized cached Round-1 Egyptian auditions on Wasabi S3, and dynamic production resolution.
 */

import crypto from 'node:crypto';
import getMP3Duration from 'get-mp3-duration';
import { ElevenLabsAdapter, type ElevenLabsSharedVoiceRaw } from '@/server/adapters/ElevenLabsAdapter';
import { headS3Object, uploadDeterministicToS3, downloadFromS3 } from '@/lib/s3-server';
import {
  mergeProjectAiMetadataAtomic,
  readProjectBlocksRawSql,
} from '@/server/creation-chat/creation-jobs-db';
import {
  DEFAULT_AUDITION_MODEL_ID,
  EgyptianCatalogBucket,
  EgyptianCatalogVoice,
  STANDARD_EGYPTIAN_AUDITION_SCRIPT,
  STANDARD_AUDITION_SETTINGS,
  VoiceStyleFilterTag,
  buildNarrationCacheFingerprint,
  toVoicePreviewProxyUrl,
} from '@/lib/voice/egyptian-voice-catalog';
import {
  getRecommendedVoiceForBrief,
} from '@/lib/director/voice-profiles';
import type {
  NarrationControlSettings,
  ProjectVoiceSettings,
} from '@/lib/types';
import {
  getCatalogRowByVoiceId,
  getUserFavoriteVoiceIds,
  listCatalogRows,
  markVoiceEnrolled,
  saveCatalogAuditionResult,
} from './voice-catalog-db';

const LIVE_DISCOVERY_TTL_MS = 15 * 60 * 1000;
let liveDiscoveryCache: { ts: number; voices: EgyptianCatalogVoice[] } | null = null;

function inferBucketAndTagsFromShared(v: ElevenLabsSharedVoiceRaw): {
  gender: 'male' | 'female';
  bucket: EgyptianCatalogBucket;
  styleTags: VoiceStyleFilterTag[];
} {
  const gender: 'male' | 'female' =
    (v.gender || '').toLowerCase() === 'female' ? 'female' : 'male';
  const hay = `${v.name || ''} ${v.use_case || ''} ${v.descriptive || ''} ${v.description || ''}`.toLowerCase();

  const tags = new Set<VoiceStyleFilterTag>();
  if (v.use_case === 'advertisement' || /commercial|ad\b|promo|brand/i.test(hay)) tags.add('advertisement');
  if (v.use_case === 'narrative_story' || /documentary|story|audiobook|histor/i.test(hay)) tags.add('documentary');
  if (v.use_case === 'conversational' || v.use_case === 'social_media' || /casual|conversational|dialog|reels/i.test(hay)) {
    tags.add('conversational');
  }
  if (/corporate|banking|executive|business|support|formal|news/i.test(hay)) tags.add('corporate');
  if (/energetic|upbeat|excited|loud|vibrant|dynamic/i.test(hay)) tags.add('energetic');
  if (/calm|soft|soothing|warm|gentle|chill/i.test(hay)) tags.add('calm');
  if (/deep|resonant|baritone|gravitas/i.test(hay)) tags.add('deep');
  if (tags.size === 0) tags.add('conversational');

  let bucket: EgyptianCatalogBucket;
  if (gender === 'female') {
    if (tags.has('advertisement')) bucket = 'female_premium_commercial';
    else if (tags.has('energetic')) bucket = 'female_energetic_social';
    else if (tags.has('documentary')) bucket = 'female_documentary';
    else bucket = 'female_warm_natural';
  } else {
    if (tags.has('advertisement')) bucket = 'male_premium_commercial';
    else if (tags.has('deep') || tags.has('documentary')) bucket = 'male_deep_documentary';
    else if (tags.has('corporate')) bucket = 'male_corporate';
    else bucket = 'male_youthful_natural';
  }

  return { gender, bucket, styleTags: Array.from(tags) };
}

function isStrictEgyptianSharedVoice(v: ElevenLabsSharedVoiceRaw): boolean {
  const accent = (v.accent || '').toLowerCase();
  const locale = (v.locale || '').toLowerCase();
  const hasVerifiedEg = (v.verified_languages || []).some(
    (l) =>
      (l.language || '').toLowerCase() === 'ar' &&
      ((l.accent || '').toLowerCase() === 'egyptian' ||
        (l.locale || '').toLowerCase() === 'ar-eg')
  );
  return accent === 'egyptian' || locale === 'ar-eg' || hasVerifiedEg;
}

export function mapSharedVoiceToCatalogCandidate(
  v: ElevenLabsSharedVoiceRaw,
  enrolledIds: Set<string>
): EgyptianCatalogVoice {
  const { gender, bucket, styleTags } = inferBucketAndTagsFromShared(v);
  const arVerified = (v.verified_languages || []).filter(
    (l) => (l.language || '').toLowerCase() === 'ar'
  );
  const supportedModels = Array.from(
    new Set(arVerified.map((l) => l.model_id).filter((m): m is string => Boolean(m)))
  );
  const preview = v.preview_url || arVerified[0]?.preview_url || '';
  const isEnrolled = enrolledIds.has(v.voice_id);

  return {
    voiceId: v.voice_id,
    publicOwnerId: v.public_owner_id,
    name: v.name,
    displayNameAr: v.name,
    displayNameEn: v.name,
    gender,
    age: v.age || undefined,
    language: v.language || 'ar',
    locale: v.locale || 'ar-EG',
    accent: v.accent || 'egyptian',
    isEgyptianVerified: isStrictEgyptianSharedVoice(v),
    category: v.category || 'professional',
    catalogBucket: bucket,
    styleTags,
    useCase: v.use_case || undefined,
    descriptive: v.descriptive || undefined,
    description: v.description || '',
    descriptionAr: v.description || '',
    descriptionEn: v.description || '',
    previewUrl: preview,
    proxiedPreviewUrl: toVoicePreviewProxyUrl(preview),
    verifiedLanguages: (v.verified_languages || []).map((vl) => ({
      language: vl.language || 'ar',
      modelId: vl.model_id,
      accent: vl.accent,
      locale: vl.locale,
      previewUrl: vl.preview_url,
    })),
    supportedModels:
      supportedModels.length > 0 ? supportedModels : [DEFAULT_AUDITION_MODEL_ID],
    rate: typeof v.rate === 'number' ? v.rate : 1,
    clonedByCount: typeof v.cloned_by_count === 'number' ? v.cloned_by_count : undefined,
    usageCharacterCount1y:
      typeof v.usage_character_count_1y === 'number' ? v.usage_character_count_1y : undefined,
    freeUsersAllowed: v.free_users_allowed !== false,
    liveModerationEnabled: Boolean(v.live_moderation_enabled),
    noticePeriod:
      v.notice_period === null || v.notice_period === undefined ? null : Number(v.notice_period),
    requiresAccountEnrollment: !isEnrolled,
    enrolledInAccount: isEnrolled,
    curationStatus: 'discovered',
  };
}

export class EgyptianVoiceCatalogService {
  /**
   * Discovers genuine Egyptian Arabic shared voices from ElevenLabs without enrolling or consuming slots.
   */
  public static async discoverSharedEgyptianVoices(
    forceRefresh = false
  ): Promise<EgyptianCatalogVoice[]> {
    if (
      !forceRefresh &&
      liveDiscoveryCache &&
      Date.now() - liveDiscoveryCache.ts < LIVE_DISCOVERY_TTL_MS
    ) {
      return liveDiscoveryCache.voices;
    }

    if (!process.env.ELEVENLABS_API_KEY) {
      return [];
    }

    const adapter = new ElevenLabsAdapter();
    let enrolledIds = new Set<string>();
    try {
      const acct = await adapter.getAccountVoicesV2();
      enrolledIds = new Set(acct.map((v) => v.voiceId));
    } catch {}

    const queries = [
      { language: 'ar', accent: 'egyptian', pageSize: 100, maxPages: 2 },
      { search: 'egyptian', pageSize: 100, maxPages: 1 },
      { search: 'arabic egyptian', pageSize: 100, maxPages: 1 },
      { search: 'masri', pageSize: 50, maxPages: 1 },
    ];

    const byId = new Map<string, ElevenLabsSharedVoiceRaw>();
    for (const q of queries) {
      try {
        const list = await adapter.searchSharedVoices(q);
        for (const item of list) {
          if (!item?.voice_id) continue;
          if (!byId.has(item.voice_id)) {
            byId.set(item.voice_id, item);
          }
        }
      } catch (err) {
        console.warn('[EgyptianVoiceCatalogService] Shared query warning:', q, err);
      }
    }

    const egyptianOnly = Array.from(byId.values())
      .filter((v) => isStrictEgyptianSharedVoice(v) && Boolean(v.preview_url))
      .map((v) => mapSharedVoiceToCatalogCandidate(v, enrolledIds))
      .sort((a, b) => (b.usageCharacterCount1y || 0) - (a.usageCharacterCount1y || 0));

    liveDiscoveryCache = { ts: Date.now(), voices: egyptianOnly };
    return egyptianOnly;
  }

  public static async getVoiceLibraryPayload(params?: {
    userId?: string | null;
    projectId?: string | null;
    includeLiveDiscovery?: boolean;
  }) {
    const [curatedRows, favoriteIds, projectVoiceSettings] = await Promise.all([
      listCatalogRows(),
      params?.userId ? getUserFavoriteVoiceIds(params.userId) : Promise.resolve([]),
      params?.projectId ? this.getProjectVoiceSettings(params.projectId) : Promise.resolve(null),
    ]);

    const favSet = new Set(favoriteIds);

    // Sync live enrollment status against account voices if key configured (read-only check, $0 cost)
    let enrolledSet = new Set<string>();
    let availabilitySummary: {
      voiceLimit: number;
      voiceSlotsUsed: number;
      remainingSlots: number;
      tier: string;
    } | null = null;

    if (process.env.ELEVENLABS_API_KEY) {
      try {
        const adapter = new ElevenLabsAdapter();
        const [acctVoices, sub] = await Promise.all([
          adapter.getAccountVoicesV2(),
          adapter.getSubscriptionInfo().catch(() => null),
        ]);
        enrolledSet = new Set(acctVoices.map((v) => v.voiceId));
        if (sub) {
          availabilitySummary = {
            tier: sub.tier,
            voiceLimit: sub.voiceLimit,
            voiceSlotsUsed: sub.voiceSlotsUsed,
            remainingSlots: Math.max(0, sub.voiceLimit - sub.voiceSlotsUsed),
          };
        }
      } catch {}
    }

    const curatedVoices: EgyptianCatalogVoice[] = curatedRows.map((v) => {
      const enrolledNow = enrolledSet.size > 0 ? enrolledSet.has(v.voiceId) : v.enrolledInAccount;
      return {
        ...v,
        enrolledInAccount: enrolledNow,
        requiresAccountEnrollment: !enrolledNow,
        isFavorite: favSet.has(v.voiceId),
        proxiedPreviewUrl: toVoicePreviewProxyUrl(v.previewUrl),
        proxiedAuditionUrl: v.auditionAudioUrl
          ? toVoicePreviewProxyUrl(v.auditionAudioUrl)
          : undefined,
      };
    });

    const shortlistedAuditions = curatedVoices.filter(
      (v) => v.shortlistRound === 1 || v.curationStatus === 'auditioned' || v.curationStatus === 'shortlisted'
    );

    let liveDiscoveredVoices: EgyptianCatalogVoice[] = [];
    if (params?.includeLiveDiscovery) {
      const curatedIdSet = new Set(curatedVoices.map((v) => v.voiceId));
      const allDiscovered = await this.discoverSharedEgyptianVoices(false);
      liveDiscoveredVoices = allDiscovered
        .filter((v) => !curatedIdSet.has(v.voiceId))
        .map((v) => ({
          ...v,
          isFavorite: favSet.has(v.voiceId),
        }));
    }

    return {
      auditionScript: STANDARD_EGYPTIAN_AUDITION_SCRIPT,
      curatedVoices,
      shortlistedAuditions,
      liveDiscoveredVoices,
      favoriteIds,
      projectVoiceSettings,
      availabilitySummary,
    };
  }

  /**
   * Read-only cache lookup for a standardized Egyptian Arabic audition sample.
   * Performs zero ElevenLabs calls and zero account enrollment mutations.
   */
  public static async peekCachedAuditionSample(voiceId: string): Promise<{
    voice: EgyptianCatalogVoice;
    auditionUrl: string;
    proxyUrl: string;
    durationSec: number;
    reused: true;
    charactersUsed: 0;
    enrolledNow: false;
  } | null> {
    const existing = await getCatalogRowByVoiceId(voiceId);
    if (!existing) {
      throw new Error(`Voice "${voiceId}" was not found in the Egyptian voice catalog.`);
    }

    const script = STANDARD_EGYPTIAN_AUDITION_SCRIPT;
    const modelId = DEFAULT_AUDITION_MODEL_ID;
    const controls = STANDARD_AUDITION_SETTINGS;
    const fingerprint = buildNarrationCacheFingerprint(controls, modelId);
    const hash = crypto
      .createHash('sha1')
      .update(`${voiceId}|${fingerprint}|${script}`)
      .digest('hex')
      .slice(0, 12);
    const key = `studio-cache/voice-auditions/audition-v1-${voiceId}-${hash}.mp3`;
    const bucket = process.env.AWS_S3_BUCKET_NAME || process.env.S3_BUCKET_NAME || '';
    const hasWasabi = Boolean(
      process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY && bucket
    );

    if (!hasWasabi) return null;
    const head = await headS3Object(key, bucket);
    if (!head.exists || (head.contentLength ?? 0) <= 500) {
      return null;
    }

    const cachedUrl = `https://s3.eu-south-1.wasabisys.com/${bucket}/${key}`;
    const durationSec = existing.auditionDurationSec || 7.5;
    return {
      voice: existing,
      auditionUrl: cachedUrl,
      proxyUrl: toVoicePreviewProxyUrl(cachedUrl),
      durationSec,
      reused: true,
      charactersUsed: 0,
      enrolledNow: false,
    };
  }

  /**
   * Generates OR reuses from S3/DB cache a standardized Egyptian Arabic audition sample
   * using the fixed comparison script and fixed settings. Never hits ElevenLabs twice for
   * the exact same cached audition!
   */
  public static async generateOrReuseAuditionSample(params: {
    voiceId: string;
    force?: boolean;
  }): Promise<{
    voice: EgyptianCatalogVoice;
    auditionUrl: string;
    proxyUrl: string;
    durationSec: number;
    reused: boolean;
    charactersUsed: number;
    enrolledNow: boolean;
  }> {
    const existing = await getCatalogRowByVoiceId(params.voiceId);
    if (!existing) {
      throw new Error(`Voice "${params.voiceId}" was not found in the Egyptian voice catalog.`);
    }

    const script = STANDARD_EGYPTIAN_AUDITION_SCRIPT;
    const modelId = DEFAULT_AUDITION_MODEL_ID;
    const controls = STANDARD_AUDITION_SETTINGS;
    const fingerprint = buildNarrationCacheFingerprint(controls, modelId);
    const hash = crypto
      .createHash('sha1')
      .update(`${params.voiceId}|${fingerprint}|${script}`)
      .digest('hex')
      .slice(0, 12);
    const key = `studio-cache/voice-auditions/audition-v1-${params.voiceId}-${hash}.mp3`;
    const bucket = process.env.AWS_S3_BUCKET_NAME || process.env.S3_BUCKET_NAME || '';
    const hasWasabi = Boolean(
      process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY && bucket
    );

    // 1. Check DB + Wasabi S3 cache BEFORE any paid ElevenLabs call
    if (!params.force && hasWasabi) {
      const head = await headS3Object(key, bucket);
      if (head.exists && (head.contentLength ?? 0) > 500) {
        const cachedUrl = `https://s3.eu-south-1.wasabisys.com/${bucket}/${key}`;
        let durationSec = existing.auditionDurationSec || 7.5;
        if (!existing.auditionDurationSec) {
          try {
            const obj = await downloadFromS3(key, bucket);
            const ms = getMP3Duration(obj.buffer);
            if (typeof ms === 'number' && Number.isFinite(ms) && ms > 0) {
              durationSec = Number((ms / 1000).toFixed(2));
            }
          } catch {}
        }

        const updated =
          (await saveCatalogAuditionResult({
            voiceId: params.voiceId,
            auditionAudioUrl: cachedUrl,
            auditionCacheKey: key,
            auditionDurationSec: durationSec,
            auditionModelId: modelId,
          })) || existing;

        return {
          voice: updated,
          auditionUrl: cachedUrl,
          proxyUrl: toVoicePreviewProxyUrl(cachedUrl),
          durationSec,
          reused: true,
          charactersUsed: 0,
          enrolledNow: false,
        };
      }
    }

    // 2. Synthesize audition cleanly via ElevenLabsAdapter (lazy enroll if shared voice not yet in account)
    const adapter = new ElevenLabsAdapter();
    let enrolledNow = false;

    const existingInAccount = await adapter.getVoiceById(params.voiceId).catch(() => ({ exists: false }));
    if (!existingInAccount.exists && existing.publicOwnerId) {
      await adapter.addSharedVoice({
        publicOwnerId: existing.publicOwnerId,
        voiceId: params.voiceId,
        newName: `EG Audition - ${existing.name}`,
      });
      enrolledNow = true;
      await markVoiceEnrolled({
        voiceId: params.voiceId,
        requiresAccountEnrollment: false,
        enrolledInAccount: true,
      });
    } else if (existingInAccount.exists && !existing.enrolledInAccount) {
      await markVoiceEnrolled({
        voiceId: params.voiceId,
        requiresAccountEnrollment: false,
        enrolledInAccount: true,
      });
    }

    const audioBuffer = await adapter.generateSpeech({
      text: script,
      voiceId: params.voiceId,
      voiceName: existing.name,
      publicOwnerId: existing.publicOwnerId,
      modelId,
      stability: controls.stability,
      similarityBoost: controls.similarityBoost,
      style: controls.style,
      speed: controls.speed,
      useSpeakerBoost: controls.useSpeakerBoost,
      allowAutoEnroll: true,
      explicitSelection: true,
    });

    let durationSec = Math.max(2, Number(((script.split(/\s+/).length / 135) * 60).toFixed(2)));
    try {
      const ms = getMP3Duration(audioBuffer);
      if (typeof ms === 'number' && Number.isFinite(ms) && ms > 0) {
        durationSec = Number((ms / 1000).toFixed(2));
      }
    } catch {}

    let auditionUrl: string;
    if (hasWasabi) {
      const uploaded = await uploadDeterministicToS3({
        key,
        buffer: audioBuffer,
        contentType: 'audio/mpeg',
        metadata: {
          purpose: 'egyptian_voice_audition',
          'voice-id': params.voiceId,
          'model-id': modelId,
          'duration-sec': String(durationSec),
        },
      });
      auditionUrl = uploaded.url;
    } else {
      auditionUrl = `data:audio/mpeg;base64,${audioBuffer.toString('base64')}`;
    }

    const updated =
      (await saveCatalogAuditionResult({
        voiceId: params.voiceId,
        auditionAudioUrl: auditionUrl,
        auditionCacheKey: key,
        auditionDurationSec: durationSec,
        auditionModelId: modelId,
        requiresAccountEnrollment: false,
        enrolledInAccount: true,
      })) || existing;

    return {
      voice: updated,
      auditionUrl,
      proxyUrl: toVoicePreviewProxyUrl(auditionUrl),
      durationSec,
      reused: false,
      charactersUsed: script.length,
      enrolledNow,
    };
  }

  public static async getProjectVoiceSettings(
    projectId: string
  ): Promise<ProjectVoiceSettings | null> {
    if (!projectId) return null;
    try {
      const blocks = await readProjectBlocksRawSql(projectId);
      return (blocks?.aiMetadata?.voiceSettings as ProjectVoiceSettings | undefined) || null;
    } catch {
      return null;
    }
  }

  public static async saveProjectVoiceSettings(
    projectId: string,
    voiceSettings: ProjectVoiceSettings
  ): Promise<ProjectVoiceSettings> {
    const cleanSettings: ProjectVoiceSettings = {
      defaultVoiceId: voiceSettings.defaultVoiceId,
      defaultVoiceName: voiceSettings.defaultVoiceName,
      defaultPublicOwnerId: voiceSettings.defaultPublicOwnerId,
      narrationControls: voiceSettings.narrationControls || STANDARD_AUDITION_SETTINGS,
      perSceneOverrides: voiceSettings.perSceneOverrides || {},
      updatedAt: new Date().toISOString(),
    };
    await mergeProjectAiMetadataAtomic(projectId, {
      voiceSettings: cleanSettings,
    });
    return cleanSettings;
  }

  /**
   * Resolves the exact authoritative voiceId, publicOwnerId, and narration controls
   * for a given scene:
   * 1. Scene-specific override (`perSceneOverrides[sceneId]`)
   * 2. Explicit project/request default voice (`voiceSettings.defaultVoiceId` / `explicitVoiceId`)
   * 3. Legacy fallback heuristic (`getRecommendedVoiceForBrief`) ONLY when the project has no explicit voice selection.
   */
  public static async resolveVoiceForProduction(params: {
    sceneId?: string;
    projectVoiceSettings?: ProjectVoiceSettings | null;
    explicitVoiceId?: string;
    explicitVoiceName?: string;
    explicitPublicOwnerId?: string;
    explicitControls?: NarrationControlSettings;
    fallbackBrief?: string;
    fallbackLanguage?: 'ar' | 'en' | 'bilingual' | 'auto';
  }): Promise<{
    voiceId: string;
    voiceName?: string;
    publicOwnerId?: string;
    controls: NarrationControlSettings;
    explicitSelection: boolean;
  }> {
    const pvs = params.projectVoiceSettings || null;
    const sceneOverride =
      params.sceneId && pvs?.perSceneOverrides ? pvs.perSceneOverrides[params.sceneId] : undefined;

    let voiceId =
      sceneOverride?.voiceId || params.explicitVoiceId || pvs?.defaultVoiceId || '';
    let voiceName =
      sceneOverride?.voiceName || params.explicitVoiceName || pvs?.defaultVoiceName;
    let publicOwnerId =
      sceneOverride?.publicOwnerId ||
      params.explicitPublicOwnerId ||
      pvs?.defaultPublicOwnerId;
    const explicitSelection = Boolean(voiceId);

    if (!voiceId) {
      const legacy = getRecommendedVoiceForBrief(
        params.fallbackBrief,
        'cinematic',
        params.fallbackLanguage
      );
      voiceId = legacy.voiceId;
      voiceName = legacy.name;
    }

    // Enrich missing publicOwnerId from catalog DB if needed for lazy enrollment
    if (!publicOwnerId && voiceId) {
      try {
        const row = await getCatalogRowByVoiceId(voiceId);
        if (row) {
          publicOwnerId = row.publicOwnerId || publicOwnerId;
          voiceName = voiceName || row.name;
        }
      } catch {}
    }

    const controls: NarrationControlSettings = {
      ...(pvs?.narrationControls || STANDARD_AUDITION_SETTINGS),
      ...(params.explicitControls || {}),
      ...(sceneOverride?.controls || {}),
    };

    return {
      voiceId,
      voiceName,
      publicOwnerId,
      controls,
      explicitSelection,
    };
  }
}
