/**
 * Muejam Studio — Persistent PostgreSQL Repository for Curated Egyptian Arabic Voice Catalog
 *
 * Uses Hasura /v2/query (`run_sql`) with safe base64-encoded UTF-8 literals via
 * `creation-jobs-db.ts` helpers. Ensures idempotent schema & seeding across requests.
 */

import {
  runSql,
  sqlJsonbExpr,
  sqlTextExpr,
  sqlUuidExpr,
} from '@/server/creation-chat/creation-jobs-db';
import {
  EgyptianCatalogBucket,
  EgyptianCatalogVoice,
  EgyptianVoiceCurationStatus,
  SEEDED_EGYPTIAN_VOICES,
  VoiceStyleFilterTag,
  toVoicePreviewProxyUrl,
} from '@/lib/voice/egyptian-voice-catalog';

let ensurePromise: Promise<void> | null = null;
let seededOnce = false;

export async function ensureVoiceCatalogTables(): Promise<void> {
  if (!ensurePromise) {
    ensurePromise = (async () => {
      const ddlSql = `
        CREATE TABLE IF NOT EXISTS "Voice_Studio"."egyptian_voice_catalog" (
          voice_id TEXT PRIMARY KEY,
          public_owner_id TEXT,
          name TEXT NOT NULL,
          display_name_ar TEXT NOT NULL,
          display_name_en TEXT NOT NULL,
          gender TEXT NOT NULL,
          age TEXT,
          language TEXT NOT NULL DEFAULT 'ar',
          locale TEXT DEFAULT 'ar-EG',
          accent TEXT NOT NULL DEFAULT 'egyptian',
          is_egyptian_verified BOOLEAN NOT NULL DEFAULT TRUE,
          category TEXT NOT NULL DEFAULT 'professional',
          catalog_bucket TEXT NOT NULL,
          style_tags_json JSONB NOT NULL DEFAULT '[]'::jsonb,
          use_case TEXT,
          descriptive TEXT,
          description TEXT NOT NULL DEFAULT '',
          description_ar TEXT NOT NULL DEFAULT '',
          description_en TEXT NOT NULL DEFAULT '',
          preview_url TEXT NOT NULL,
          verified_languages_json JSONB NOT NULL DEFAULT '[]'::jsonb,
          supported_models_json JSONB NOT NULL DEFAULT '[]'::jsonb,
          rate DOUBLE PRECISION,
          cloned_by_count INTEGER,
          usage_character_count_1y BIGINT,
          free_users_allowed BOOLEAN DEFAULT TRUE,
          live_moderation_enabled BOOLEAN DEFAULT FALSE,
          notice_period INTEGER,
          requires_account_enrollment BOOLEAN NOT NULL DEFAULT TRUE,
          enrolled_in_account BOOLEAN NOT NULL DEFAULT FALSE,
          curation_status TEXT NOT NULL DEFAULT 'discovered',
          shortlist_round INTEGER,
          audition_audio_url TEXT,
          audition_cache_key TEXT,
          audition_duration_sec DOUBLE PRECISION,
          audition_model_id TEXT,
          auditioned_at TIMESTAMPTZ,
          approved_at TIMESTAMPTZ,
          curation_notes TEXT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS "Voice_Studio"."user_voice_favorites" (
          user_id UUID NOT NULL,
          voice_id TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          PRIMARY KEY (user_id, voice_id)
        );
      `;
      await runSql(ddlSql, false);
    })().catch((err) => {
      ensurePromise = null;
      throw err;
    });
  }
  await ensurePromise;
}

function rowToObject(columns: string[], row: any[]): Record<string, any> {
  const obj: Record<string, any> = {};
  columns.forEach((c, idx) => {
    const val = row[idx];
    // Hasura /v2/query returns PostgreSQL NULL cells as the literal string "NULL"
    obj[c] = val === 'NULL' ? null : val;
  });
  return obj;
}

function parseJsonCol<T>(val: any, fallback: T): T {
  if (val === null || val === undefined) return fallback;
  if (typeof val === 'string') {
    try {
      return JSON.parse(val) as T;
    } catch {
      return fallback;
    }
  }
  return val as T;
}

function parseBool(val: any, fallback = false): boolean {
  if (typeof val === 'boolean') return val;
  if (val === 't' || val === 'true' || val === '1' || val === 1) return true;
  if (val === 'f' || val === 'false' || val === '0' || val === 0) return false;
  return fallback;
}

function parseNum(val: any): number | undefined {
  if (val === null || val === undefined || val === '') return undefined;
  const n = Number(val);
  return Number.isFinite(n) ? n : undefined;
}

function mapRowToCatalogVoice(columns: string[], row: any[]): EgyptianCatalogVoice {
  const o = rowToObject(columns, row);
  const previewUrl = String(o.preview_url || '');
  const auditionAudioUrl = o.audition_audio_url ? String(o.audition_audio_url) : undefined;
  return {
    voiceId: String(o.voice_id),
    publicOwnerId: o.public_owner_id ? String(o.public_owner_id) : undefined,
    name: String(o.name),
    displayNameAr: String(o.display_name_ar || o.name),
    displayNameEn: String(o.display_name_en || o.name),
    gender: o.gender === 'female' ? 'female' : 'male',
    age: o.age ? String(o.age) : undefined,
    language: String(o.language || 'ar'),
    locale: o.locale ? String(o.locale) : undefined,
    accent: String(o.accent || 'egyptian'),
    isEgyptianVerified: parseBool(o.is_egyptian_verified, true),
    category: String(o.category || 'professional'),
    catalogBucket: (o.catalog_bucket || 'male_premium_commercial') as EgyptianCatalogBucket,
    styleTags: parseJsonCol<VoiceStyleFilterTag[]>(o.style_tags_json, []),
    useCase: o.use_case ? String(o.use_case) : undefined,
    descriptive: o.descriptive ? String(o.descriptive) : undefined,
    description: String(o.description || ''),
    descriptionAr: String(o.description_ar || ''),
    descriptionEn: String(o.description_en || ''),
    previewUrl,
    proxiedPreviewUrl: toVoicePreviewProxyUrl(previewUrl),
    verifiedLanguages: parseJsonCol(o.verified_languages_json, []),
    supportedModels: parseJsonCol<string[]>(o.supported_models_json, []),
    rate: parseNum(o.rate),
    clonedByCount: parseNum(o.cloned_by_count),
    usageCharacterCount1y: parseNum(o.usage_character_count_1y),
    freeUsersAllowed: parseBool(o.free_users_allowed, true),
    liveModerationEnabled: parseBool(o.live_moderation_enabled, false),
    noticePeriod: o.notice_period === null || o.notice_period === undefined ? null : parseNum(o.notice_period),
    requiresAccountEnrollment: parseBool(o.requires_account_enrollment, true),
    enrolledInAccount: parseBool(o.enrolled_in_account, false),
    curationStatus: (o.curation_status || 'discovered') as EgyptianVoiceCurationStatus,
    shortlistRound: parseNum(o.shortlist_round),
    auditionAudioUrl,
    proxiedAuditionUrl: auditionAudioUrl ? toVoicePreviewProxyUrl(auditionAudioUrl) : undefined,
    auditionCacheKey: o.audition_cache_key ? String(o.audition_cache_key) : undefined,
    auditionDurationSec: parseNum(o.audition_duration_sec),
    auditionModelId: o.audition_model_id ? String(o.audition_model_id) : undefined,
    auditionedAt: o.auditioned_at ? String(o.auditioned_at) : undefined,
    approvedAt: o.approved_at ? String(o.approved_at) : undefined,
    curationNotes: o.curation_notes ? String(o.curation_notes) : undefined,
  };
}

export async function seedCuratedEgyptianVoices(force = false): Promise<void> {
  await ensureVoiceCatalogTables();
  if (seededOnce && !force) return;

  const statements = SEEDED_EGYPTIAN_VOICES.map((v) => `
    INSERT INTO "Voice_Studio"."egyptian_voice_catalog" (
      voice_id, public_owner_id, name, display_name_ar, display_name_en,
      gender, age, language, locale, accent, is_egyptian_verified,
      category, catalog_bucket, style_tags_json, use_case, descriptive,
      description, description_ar, description_en, preview_url,
      verified_languages_json, supported_models_json,
      rate, cloned_by_count, usage_character_count_1y,
      free_users_allowed, live_moderation_enabled, notice_period,
      requires_account_enrollment, enrolled_in_account,
      curation_status, shortlist_round
    )
    VALUES (
      ${sqlTextExpr(v.voiceId)},
      ${sqlTextExpr(v.publicOwnerId ?? null)},
      ${sqlTextExpr(v.name)},
      ${sqlTextExpr(v.displayNameAr)},
      ${sqlTextExpr(v.displayNameEn)},
      ${sqlTextExpr(v.gender)},
      ${sqlTextExpr(v.age ?? null)},
      ${sqlTextExpr(v.language)},
      ${sqlTextExpr(v.locale ?? null)},
      ${sqlTextExpr(v.accent)},
      ${v.isEgyptianVerified ? 'TRUE' : 'FALSE'},
      ${sqlTextExpr(v.category)},
      ${sqlTextExpr(v.catalogBucket)},
      ${sqlJsonbExpr(v.styleTags)},
      ${sqlTextExpr(v.useCase ?? null)},
      ${sqlTextExpr(v.descriptive ?? null)},
      ${sqlTextExpr(v.description)},
      ${sqlTextExpr(v.descriptionAr)},
      ${sqlTextExpr(v.descriptionEn)},
      ${sqlTextExpr(v.previewUrl)},
      ${sqlJsonbExpr(v.verifiedLanguages)},
      ${sqlJsonbExpr(v.supportedModels)},
      ${typeof v.rate === 'number' ? v.rate : 'NULL'},
      ${typeof v.clonedByCount === 'number' ? Math.round(v.clonedByCount) : 'NULL'},
      ${typeof v.usageCharacterCount1y === 'number' ? Math.round(v.usageCharacterCount1y) : 'NULL'},
      ${v.freeUsersAllowed === false ? 'FALSE' : 'TRUE'},
      ${v.liveModerationEnabled ? 'TRUE' : 'FALSE'},
      ${typeof v.noticePeriod === 'number' ? Math.round(v.noticePeriod) : 'NULL'},
      ${v.requiresAccountEnrollment ? 'TRUE' : 'FALSE'},
      ${v.enrolledInAccount ? 'TRUE' : 'FALSE'},
      ${sqlTextExpr(v.curationStatus)},
      ${typeof v.shortlistRound === 'number' ? Math.round(v.shortlistRound) : 'NULL'}
    )
    ON CONFLICT (voice_id) DO NOTHING;
  `).join('\n');

  await runSql(`BEGIN;\n${statements}\nCOMMIT;`, false);
  seededOnce = true;
}

const CATALOG_SELECT_COLUMNS = `
  voice_id, public_owner_id, name, display_name_ar, display_name_en,
  gender, age, language, locale, accent, is_egyptian_verified,
  category, catalog_bucket, style_tags_json, use_case, descriptive,
  description, description_ar, description_en, preview_url,
  verified_languages_json, supported_models_json,
  rate, cloned_by_count, usage_character_count_1y,
  free_users_allowed, live_moderation_enabled, notice_period,
  requires_account_enrollment, enrolled_in_account,
  curation_status, shortlist_round,
  audition_audio_url, audition_cache_key, audition_duration_sec,
  audition_model_id, auditioned_at, approved_at, curation_notes
`;

export async function listCatalogRows(): Promise<EgyptianCatalogVoice[]> {
  await seedCuratedEgyptianVoices();
  const res = await runSql(
    `
      SELECT ${CATALOG_SELECT_COLUMNS}
      FROM "Voice_Studio"."egyptian_voice_catalog"
      ORDER BY
        CASE curation_status
          WHEN 'approved' THEN 1
          WHEN 'auditioned' THEN 2
          WHEN 'shortlisted' THEN 3
          WHEN 'discovered' THEN 4
          ELSE 5
        END ASC,
        COALESCE(shortlist_round, 99) ASC,
        gender ASC,
        created_at ASC;
    `,
    true
  );
  return res.rows.map((r) => mapRowToCatalogVoice(res.columns, r));
}

export async function getCatalogRowByVoiceId(voiceId: string): Promise<EgyptianCatalogVoice | null> {
  await seedCuratedEgyptianVoices();
  const res = await runSql(
    `
      SELECT ${CATALOG_SELECT_COLUMNS}
      FROM "Voice_Studio"."egyptian_voice_catalog"
      WHERE voice_id = ${sqlTextExpr(voiceId)}
      LIMIT 1;
    `,
    true
  );
  if (res.rows.length === 0) return null;
  return mapRowToCatalogVoice(res.columns, res.rows[0]);
}

export async function upsertCatalogVoice(v: EgyptianCatalogVoice): Promise<void> {
  await ensureVoiceCatalogTables();
  const sql = `
    INSERT INTO "Voice_Studio"."egyptian_voice_catalog" (
      voice_id, public_owner_id, name, display_name_ar, display_name_en,
      gender, age, language, locale, accent, is_egyptian_verified,
      category, catalog_bucket, style_tags_json, use_case, descriptive,
      description, description_ar, description_en, preview_url,
      verified_languages_json, supported_models_json,
      rate, cloned_by_count, usage_character_count_1y,
      free_users_allowed, live_moderation_enabled, notice_period,
      requires_account_enrollment, enrolled_in_account,
      curation_status, shortlist_round
    )
    VALUES (
      ${sqlTextExpr(v.voiceId)},
      ${sqlTextExpr(v.publicOwnerId ?? null)},
      ${sqlTextExpr(v.name)},
      ${sqlTextExpr(v.displayNameAr)},
      ${sqlTextExpr(v.displayNameEn)},
      ${sqlTextExpr(v.gender)},
      ${sqlTextExpr(v.age ?? null)},
      ${sqlTextExpr(v.language)},
      ${sqlTextExpr(v.locale ?? null)},
      ${sqlTextExpr(v.accent)},
      ${v.isEgyptianVerified ? 'TRUE' : 'FALSE'},
      ${sqlTextExpr(v.category)},
      ${sqlTextExpr(v.catalogBucket)},
      ${sqlJsonbExpr(v.styleTags)},
      ${sqlTextExpr(v.useCase ?? null)},
      ${sqlTextExpr(v.descriptive ?? null)},
      ${sqlTextExpr(v.description)},
      ${sqlTextExpr(v.descriptionAr)},
      ${sqlTextExpr(v.descriptionEn)},
      ${sqlTextExpr(v.previewUrl)},
      ${sqlJsonbExpr(v.verifiedLanguages)},
      ${sqlJsonbExpr(v.supportedModels)},
      ${typeof v.rate === 'number' ? v.rate : 'NULL'},
      ${typeof v.clonedByCount === 'number' ? Math.round(v.clonedByCount) : 'NULL'},
      ${typeof v.usageCharacterCount1y === 'number' ? Math.round(v.usageCharacterCount1y) : 'NULL'},
      ${v.freeUsersAllowed === false ? 'FALSE' : 'TRUE'},
      ${v.liveModerationEnabled ? 'TRUE' : 'FALSE'},
      ${typeof v.noticePeriod === 'number' ? Math.round(v.noticePeriod) : 'NULL'},
      ${v.requiresAccountEnrollment ? 'TRUE' : 'FALSE'},
      ${v.enrolledInAccount ? 'TRUE' : 'FALSE'},
      ${sqlTextExpr(v.curationStatus)},
      ${typeof v.shortlistRound === 'number' ? Math.round(v.shortlistRound) : 'NULL'}
    )
    ON CONFLICT (voice_id) DO UPDATE SET
      public_owner_id = COALESCE(EXCLUDED.public_owner_id, "Voice_Studio"."egyptian_voice_catalog".public_owner_id),
      preview_url = COALESCE(NULLIF(EXCLUDED.preview_url, ''), "Voice_Studio"."egyptian_voice_catalog".preview_url),
      updated_at = NOW();
  `;
  await runSql(sql, false);
}

export async function updateCatalogCurationStatus(params: {
  voiceId: string;
  curationStatus: EgyptianVoiceCurationStatus;
  curationNotes?: string;
}): Promise<EgyptianCatalogVoice | null> {
  await seedCuratedEgyptianVoices();
  const approvedExpr =
    params.curationStatus === 'approved'
      ? 'NOW()'
      : params.curationStatus === 'rejected'
        ? 'NULL'
        : 'approved_at';
  const sql = `
    UPDATE "Voice_Studio"."egyptian_voice_catalog"
       SET curation_status = ${sqlTextExpr(params.curationStatus)},
           approved_at = ${approvedExpr},
           curation_notes = COALESCE(${sqlTextExpr(params.curationNotes ?? null)}, curation_notes),
           updated_at = NOW()
     WHERE voice_id = ${sqlTextExpr(params.voiceId)}
    RETURNING ${CATALOG_SELECT_COLUMNS};
  `;
  const res = await runSql(sql, false);
  if (res.rows.length === 0) return null;
  return mapRowToCatalogVoice(res.columns, res.rows[0]);
}

export async function saveCatalogAuditionResult(params: {
  voiceId: string;
  auditionAudioUrl: string;
  auditionCacheKey: string;
  auditionDurationSec: number;
  auditionModelId: string;
  requiresAccountEnrollment?: boolean;
  enrolledInAccount?: boolean;
}): Promise<EgyptianCatalogVoice | null> {
  await seedCuratedEgyptianVoices();
  const sql = `
    UPDATE "Voice_Studio"."egyptian_voice_catalog"
       SET audition_audio_url = ${sqlTextExpr(params.auditionAudioUrl)},
           audition_cache_key = ${sqlTextExpr(params.auditionCacheKey)},
           audition_duration_sec = ${Number(params.auditionDurationSec.toFixed(2))},
           audition_model_id = ${sqlTextExpr(params.auditionModelId)},
           auditioned_at = COALESCE(auditioned_at, NOW()),
           curation_status = CASE
             WHEN curation_status IN ('discovered', 'shortlisted') THEN 'auditioned'
             ELSE curation_status
           END,
           requires_account_enrollment = COALESCE(${
             params.requiresAccountEnrollment === undefined
               ? 'NULL'
               : params.requiresAccountEnrollment
                 ? 'TRUE'
                 : 'FALSE'
           }, requires_account_enrollment),
           enrolled_in_account = COALESCE(${
             params.enrolledInAccount === undefined
               ? 'NULL'
               : params.enrolledInAccount
                 ? 'TRUE'
                 : 'FALSE'
           }, enrolled_in_account),
           updated_at = NOW()
     WHERE voice_id = ${sqlTextExpr(params.voiceId)}
    RETURNING ${CATALOG_SELECT_COLUMNS};
  `;
  const res = await runSql(sql, false);
  if (res.rows.length === 0) return null;
  return mapRowToCatalogVoice(res.columns, res.rows[0]);
}

export async function markVoiceEnrolled(params: {
  voiceId: string;
  requiresAccountEnrollment: boolean;
  enrolledInAccount: boolean;
}): Promise<void> {
  await seedCuratedEgyptianVoices();
  const sql = `
    UPDATE "Voice_Studio"."egyptian_voice_catalog"
       SET requires_account_enrollment = ${params.requiresAccountEnrollment ? 'TRUE' : 'FALSE'},
           enrolled_in_account = ${params.enrolledInAccount ? 'TRUE' : 'FALSE'},
           updated_at = NOW()
     WHERE voice_id = ${sqlTextExpr(params.voiceId)};
  `;
  await runSql(sql, false);
}

export async function getUserFavoriteVoiceIds(userId: string): Promise<string[]> {
  if (!userId || !/^[0-9a-f-]{36}$/i.test(userId)) return [];
  await ensureVoiceCatalogTables();
  const res = await runSql(
    `
      SELECT voice_id
      FROM "Voice_Studio"."user_voice_favorites"
      WHERE user_id = ${sqlUuidExpr(userId)};
    `,
    true
  );
  return res.rows.map((r) => String(r[0]));
}

export async function setUserFavoriteVoice(params: {
  userId: string;
  voiceId: string;
  isFavorite: boolean;
}): Promise<string[]> {
  await ensureVoiceCatalogTables();
  if (params.isFavorite) {
    await runSql(
      `
        INSERT INTO "Voice_Studio"."user_voice_favorites" (user_id, voice_id)
        VALUES (${sqlUuidExpr(params.userId)}, ${sqlTextExpr(params.voiceId)})
        ON CONFLICT (user_id, voice_id) DO NOTHING;
      `,
      false
    );
  } else {
    await runSql(
      `
        DELETE FROM "Voice_Studio"."user_voice_favorites"
        WHERE user_id = ${sqlUuidExpr(params.userId)}
          AND voice_id = ${sqlTextExpr(params.voiceId)};
      `,
      false
    );
  }
  return getUserFavoriteVoiceIds(params.userId);
}
