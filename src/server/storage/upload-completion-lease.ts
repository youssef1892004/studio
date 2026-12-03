import { v4 as uuidv4 } from 'uuid';
import { hasuraPost } from '@/server/hasura-http';

/**
 * Durable Cross-Process Upload Completion Lease & Idempotency Coordinator
 *
 * Uses the existing `"Voice_Studio"."creative_plan_requests"` table via Hasura `/v2/query`
 * with namespaced `idempotency_key = "upload_complete_v1:<sessionId>"` and `plan_json = NULL`
 * (zero database schema changes, zero collision with Creative Brain plan queries which filter
 * `plan_json IS NOT NULL`).
 *
 * Guarantees across multiple Node.js processes / containers:
 * 1. Atomic single-owner lease acquisition via PostgreSQL row-locked `INSERT ... ON CONFLICT`.
 * 2. Fenced ownership token (`ownerId` inside `validation_json`) so expired owners cannot
 *    overwrite or finalize after another instance reclaims an expired lease.
 * 3. Safe lease expiration & failed-state recovery so crashed or failed owners never block retries.
 * 4. Cached authoritative completion response (`telemetry_json`) for deterministic replay.
 */

const LEASE_PREFIX = 'upload_complete_v1:';
const DEV_FALLBACK_USER_UUID = '00000000-0000-0000-0000-000000000000';
const LEASE_DURATION_SECONDS = 180; // 3-minute lease, renewed via heartbeat during large 250MB streams

export interface UploadCompletionLeaseState {
    status: 'running' | 'completed' | 'failed';
    ownerId: string | null;
    cachedResponse: { status: number; body: Record<string, any> } | null;
    errorCode: string | null;
    errorMessage: string | null;
    leaseExpired: boolean;
}

export interface UploadCompletionClaimResult {
    idempotencyKey: string;
    ownerId: string;
    isOwner: boolean;
    state: UploadCompletionLeaseState;
}

function getHasuraSqlEndpoint(): { sqlUrl: string; adminSecret: string } {
    const graphqlUrl =
        process.env.HASURA_GRAPHQL_URL ||
        process.env.NEXT_PUBLIC_HASURA_GRAPHQL_URL ||
        'https://graphql.muejam.com/v1/graphql';
    const sqlUrl = graphqlUrl.replace(/\/v1\/graphql\/?$/, '/v2/query');
    const adminSecret = process.env.HASURA_ADMIN_SECRET || '';
    if (!adminSecret) {
        throw new Error('HASURA_ADMIN_SECRET is required for cross-process upload idempotency.');
    }
    return { sqlUrl, adminSecret };
}

function sqlTextExpr(value: string | null | undefined): string {
    if (value === null || value === undefined) return 'NULL';
    const b64 = Buffer.from(String(value), 'utf8').toString('base64');
    return `convert_from(decode('${b64}', 'base64'), 'UTF8')`;
}

function sqlJsonbExpr(value: unknown): string {
    if (value === null || value === undefined) return 'NULL';
    const b64 = Buffer.from(JSON.stringify(value), 'utf8').toString('base64');
    return `convert_from(decode('${b64}', 'base64'), 'UTF8')::jsonb`;
}

function sqlNullableUuidExpr(value: string | null | undefined): string {
    if (!value) return 'NULL';
    const trimmed = String(value).trim();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trimmed)) {
        return 'NULL';
    }
    return `'${trimmed}'::uuid`;
}

function sqlRequiredUserUuidExpr(userId: string): string {
    const nullable = sqlNullableUuidExpr(userId);
    return nullable === 'NULL' ? `'${DEV_FALLBACK_USER_UUID}'::uuid` : nullable;
}

async function runHasuraSql(
    sql: string,
    readOnly: boolean = false
): Promise<{ columns: string[]; rows: string[][] }> {
    const { sqlUrl, adminSecret } = getHasuraSqlEndpoint();
    let lastErr: any = null;

    for (let attempt = 1; attempt <= 3; attempt++) {
        try {
            const res = await hasuraPost(
                sqlUrl,
                {
                    type: 'run_sql',
                    args: {
                        source: 'default',
                        sql,
                        read_only: readOnly,
                    },
                },
                { 'x-hasura-admin-secret': adminSecret },
                { connectTimeoutsMs: [2500, 4500], requestTimeoutMs: 15_000 }
            );

            if (!res.ok) {
                if (res.status >= 500 && attempt < 3) {
                    await new Promise((r) => setTimeout(r, 300 * attempt));
                    continue;
                }
                throw new Error(`Hasura SQL failed (${res.status}): ${res.text.slice(0, 300)}`);
            }

            const data = JSON.parse(res.text);
            if (data.result_type === 'CommandOk' || !Array.isArray(data.result) || data.result.length === 0) {
                return { columns: [], rows: [] };
            }
            const [columns, ...rows] = data.result as string[][];
            return { columns: columns || [], rows: rows || [] };
        } catch (err: any) {
            lastErr = err;
            if (attempt < 3) {
                await new Promise((r) => setTimeout(r, 300 * attempt));
                continue;
            }
            throw err;
        }
    }

    throw lastErr || new Error('Hasura SQL execution failed.');
}

function parseJsonSafe<T>(raw: string | null | undefined): T | null {
    if (!raw || raw === 'NULL') return null;
    try {
        return JSON.parse(raw) as T;
    } catch {
        return null;
    }
}

function mapLeaseRow(columns: string[], row: string[]): UploadCompletionLeaseState {
    const map: Record<string, string | null> = {};
    columns.forEach((col, i) => {
        map[col] = row[i] === 'NULL' ? null : row[i];
    });

    const validationObj = parseJsonSafe<{ ownerId?: string }>(map.validation_json);
    const telemetryObj = parseJsonSafe<{
        kind?: string;
        httpStatus?: number;
        responseBody?: Record<string, any>;
    }>(map.telemetry_json);

    const status = (map.status as UploadCompletionLeaseState['status']) || 'running';
    const leaseExpired = map.lease_expired === 't' || map.lease_expired === 'true';

    return {
        status,
        ownerId: validationObj?.ownerId || null,
        cachedResponse:
            telemetryObj?.responseBody && typeof telemetryObj.responseBody === 'object'
                ? {
                      status: typeof telemetryObj.httpStatus === 'number' ? telemetryObj.httpStatus : 200,
                      body: telemetryObj.responseBody,
                  }
                : null,
        errorCode: map.error_code || null,
        errorMessage: map.error_message || null,
        leaseExpired,
    };
}

export async function claimUploadCompletionSession(params: {
    sessionId: string;
    userId: string;
    projectId: string | null;
}): Promise<UploadCompletionClaimResult> {
    const idempotencyKey = `${LEASE_PREFIX}${params.sessionId}`;
    const candidateOwnerId = uuidv4();

    const idemExpr = sqlTextExpr(idempotencyKey);
    const userExpr = sqlRequiredUserUuidExpr(params.userId);
    const projExpr = sqlNullableUuidExpr(params.projectId);
    const ownerJsonExpr = sqlJsonbExpr({ ownerId: candidateOwnerId, kind: 'upload_complete_v1' });

    const sql = `
        INSERT INTO "Voice_Studio"."creative_plan_requests" (
            idempotency_key,
            request_fingerprint,
            user_id,
            project_id,
            status,
            revision_number,
            is_explicit_regeneration,
            plan_json,
            validation_json,
            lease_expires_at
        )
        VALUES (
            ${idemExpr},
            ${idemExpr},
            ${userExpr},
            ${projExpr},
            'running',
            1,
            FALSE,
            NULL,
            ${ownerJsonExpr},
            NOW() + INTERVAL '${LEASE_DURATION_SECONDS} seconds'
        )
        ON CONFLICT (idempotency_key)
        DO UPDATE SET
            status = CASE
                WHEN "Voice_Studio"."creative_plan_requests".status = 'failed'
                  OR ("Voice_Studio"."creative_plan_requests".status = 'running'
                      AND "Voice_Studio"."creative_plan_requests".lease_expires_at < NOW())
                THEN 'running'
                ELSE "Voice_Studio"."creative_plan_requests".status
            END,
            validation_json = CASE
                WHEN "Voice_Studio"."creative_plan_requests".status = 'failed'
                  OR ("Voice_Studio"."creative_plan_requests".status = 'running'
                      AND "Voice_Studio"."creative_plan_requests".lease_expires_at < NOW())
                THEN ${ownerJsonExpr}
                ELSE "Voice_Studio"."creative_plan_requests".validation_json
            END,
            lease_expires_at = CASE
                WHEN "Voice_Studio"."creative_plan_requests".status = 'failed'
                  OR ("Voice_Studio"."creative_plan_requests".status = 'running'
                      AND "Voice_Studio"."creative_plan_requests".lease_expires_at < NOW())
                THEN NOW() + INTERVAL '${LEASE_DURATION_SECONDS} seconds'
                ELSE "Voice_Studio"."creative_plan_requests".lease_expires_at
            END,
            error_code = CASE
                WHEN "Voice_Studio"."creative_plan_requests".status = 'failed'
                  OR ("Voice_Studio"."creative_plan_requests".status = 'running'
                      AND "Voice_Studio"."creative_plan_requests".lease_expires_at < NOW())
                THEN NULL
                ELSE "Voice_Studio"."creative_plan_requests".error_code
            END,
            error_message = CASE
                WHEN "Voice_Studio"."creative_plan_requests".status = 'failed'
                  OR ("Voice_Studio"."creative_plan_requests".status = 'running'
                      AND "Voice_Studio"."creative_plan_requests".lease_expires_at < NOW())
                THEN NULL
                ELSE "Voice_Studio"."creative_plan_requests".error_message
            END,
            revision_number = CASE
                WHEN "Voice_Studio"."creative_plan_requests".status = 'failed'
                  OR ("Voice_Studio"."creative_plan_requests".status = 'running'
                      AND "Voice_Studio"."creative_plan_requests".lease_expires_at < NOW())
                THEN "Voice_Studio"."creative_plan_requests".revision_number + 1
                ELSE "Voice_Studio"."creative_plan_requests".revision_number
            END,
            updated_at = CASE
                WHEN "Voice_Studio"."creative_plan_requests".status = 'failed'
                  OR ("Voice_Studio"."creative_plan_requests".status = 'running'
                      AND "Voice_Studio"."creative_plan_requests".lease_expires_at < NOW())
                THEN NOW()
                ELSE "Voice_Studio"."creative_plan_requests".updated_at
            END
        RETURNING
            status,
            validation_json,
            telemetry_json,
            error_code,
            error_message,
            (lease_expires_at < NOW()) AS lease_expired;
    `;

    const res = await runHasuraSql(sql, false);
    if (res.rows.length === 0) {
        throw new Error('Failed to acquire cross-process upload completion lease.');
    }

    const state = mapLeaseRow(res.columns, res.rows[0]);
    const isOwner = state.status === 'running' && state.ownerId === candidateOwnerId;

    return {
        idempotencyKey,
        ownerId: candidateOwnerId,
        isOwner,
        state,
    };
}

export async function readUploadCompletionSession(
    idempotencyKey: string
): Promise<UploadCompletionLeaseState | null> {
    const sql = `
        SELECT
            status,
            validation_json,
            telemetry_json,
            error_code,
            error_message,
            (lease_expires_at < NOW()) AS lease_expired
        FROM "Voice_Studio"."creative_plan_requests"
        WHERE idempotency_key = ${sqlTextExpr(idempotencyKey)}
        LIMIT 1;
    `;
    const res = await runHasuraSql(sql, true);
    if (res.rows.length === 0) return null;
    return mapLeaseRow(res.columns, res.rows[0]);
}

/**
 * Renews the active owner's lease and verifies that `ownerId` still holds the fenced lock.
 * Returns `false` if another instance reclaimed the lease after expiration.
 */
export async function renewAndVerifyUploadLeaseOwnership(
    idempotencyKey: string,
    ownerId: string
): Promise<boolean> {
    const sql = `
        UPDATE "Voice_Studio"."creative_plan_requests"
        SET
            lease_expires_at = NOW() + INTERVAL '${LEASE_DURATION_SECONDS} seconds',
            updated_at = NOW()
        WHERE idempotency_key = ${sqlTextExpr(idempotencyKey)}
          AND status = 'running'
          AND validation_json->>'ownerId' = ${sqlTextExpr(ownerId)}
        RETURNING id;
    `;
    const res = await runHasuraSql(sql, false);
    return res.rows.length > 0;
}

export async function completeUploadLeaseSession(params: {
    idempotencyKey: string;
    ownerId: string;
    httpStatus: number;
    responseBody: Record<string, any>;
}): Promise<boolean> {
    const telemetryPayload = {
        kind: 'upload_complete_v1',
        httpStatus: params.httpStatus,
        responseBody: params.responseBody,
    };

    const sql = `
        UPDATE "Voice_Studio"."creative_plan_requests"
        SET
            status = 'completed',
            telemetry_json = ${sqlJsonbExpr(telemetryPayload)},
            error_code = NULL,
            error_message = NULL,
            completed_at = NOW(),
            updated_at = NOW()
        WHERE idempotency_key = ${sqlTextExpr(params.idempotencyKey)}
          AND validation_json->>'ownerId' = ${sqlTextExpr(params.ownerId)}
        RETURNING id;
    `;
    const res = await runHasuraSql(sql, false);
    return res.rows.length > 0;
}

export interface AtomicUploadFinalizationParams {
    idempotencyKey: string;
    ownerId: string;
    flow: 'upload' | 'project_asset' | 'project_audio';
    authenticatedUserId: string;
    projectId: string | null;
    isProjectScopedDb: boolean;
    mediaCategory: 'image' | 'video' | 'audio' | 'reference';
    verifiedSha256: string;
    fallbackAssetId: string;
    effectiveKey: string;
    effectiveS3Url: string;
    finalS3Url: string;
    previewUrl: string;
    fileName: string;
    mimeType: string;
    expectedSize: number;
    role?: string;
    finalizedAt: string;
    hasMatchedAnalysis: boolean;
    reusedObjectHint: boolean;
    reusedAssetIdHint?: string | null;
    reusedCreatedAtHint?: string | null;
    templateResponseBody: Record<string, any>;
}

export interface AtomicUploadFinalizationResult {
    committed: boolean;
    alreadyCompletedResponse?: { status: number; body: Record<string, any> } | null;
    responseBody?: Record<string, any>;
    reusedDbOrObject?: boolean;
}

/**
 * Executes lease ownership fencing, `"Voice_Studio"."Asset"` deduplication/insertion,
 * `"Voice_Studio"."projects".blocks_json` (`projectAssetRegistry`) atomic merge, and
 * lease `'completed'` transition inside ONE single PostgreSQL statement/transaction.
 *
 * Eliminates the stale-owner TOCTOU gap between checking a lease and writing DB asset records:
 * if `ownerId` no longer owns an unexpired `'running'` lease at the moment PostgreSQL acquires
 * `FOR UPDATE` on the lease row, `can_finalize` evaluates to `FALSE` and ZERO rows are written.
 */
export async function finalizeUploadCompletionAtomically(
    params: AtomicUploadFinalizationParams
): Promise<AtomicUploadFinalizationResult> {
    const idemExpr = sqlTextExpr(params.idempotencyKey);
    const ownerExpr = sqlTextExpr(params.ownerId);
    const projUuidExpr = params.isProjectScopedDb ? sqlNullableUuidExpr(params.projectId) : 'NULL';
    const hasValidProjUuid = projUuidExpr !== 'NULL';

    const needsAssetRow =
        hasValidProjUuid &&
        (params.flow === 'project_asset' ||
            (params.flow === 'upload' &&
                (params.mediaCategory === 'image' ||
                    params.mediaCategory === 'video' ||
                    params.mediaCategory === 'audio')));

    const shouldUpdateRegistry = hasValidProjUuid && params.flow === 'upload';

    const isImage = params.mediaCategory === 'image';
    const isVideo = params.mediaCategory === 'video';
    const isAudio = params.mediaCategory === 'audio';

    const imageUrlJsonbExpr = sqlJsonbExpr(isImage ? [params.effectiveS3Url] : []);
    const videoUrlJsonbExpr = sqlJsonbExpr(isVideo ? [params.effectiveS3Url] : []);
    const voiceUrlJsonbExpr = sqlJsonbExpr(isAudio ? [params.effectiveS3Url] : []);

    const effectiveS3UrlExpr = sqlTextExpr(params.effectiveS3Url);
    const finalS3UrlExpr = sqlTextExpr(params.finalS3Url);
    const sha256TextExpr = sqlTextExpr(params.verifiedSha256);
    const fallbackAssetIdExpr = sqlTextExpr(params.fallbackAssetId);
    const reusedAssetIdHintExpr = params.reusedAssetIdHint ? sqlTextExpr(params.reusedAssetIdHint) : 'NULL';
    const reusedCreatedAtHintExpr = params.reusedCreatedAtHint ? sqlTextExpr(params.reusedCreatedAtHint) : 'NULL';
    const finalizedAtExpr = sqlTextExpr(params.finalizedAt);

    const baseRegEntryObj: Record<string, any> = {
        contentHash: params.verifiedSha256,
        name: params.fileName,
        mimeType: params.mimeType,
        mediaCategory: params.mediaCategory,
        ...(params.role ? { role: params.role } : {}),
        sizeBytes: params.expectedSize,
        key: params.effectiveKey,
        url: params.effectiveS3Url,
        previewUrl: params.previewUrl,
        uploadedBy: params.authenticatedUserId,
        sourceOrigin: 'new_upload',
    };
    const baseRegEntryJsonbExpr = sqlJsonbExpr(baseRegEntryObj);
    const templateResponseJsonbExpr = sqlJsonbExpr(params.templateResponseBody);

    let dynamicResponseExpr: string;
    if (params.flow === 'project_audio') {
        dynamicResponseExpr = `(${templateResponseJsonbExpr})`;
    } else if (params.flow === 'project_asset') {
        dynamicResponseExpr = `jsonb_set(${templateResponseJsonbExpr}, '{asset,id}', to_jsonb(rs.final_asset_id), true)`;
    } else {
        dynamicResponseExpr = `
            (${templateResponseJsonbExpr}) || jsonb_build_object(
                'id', rs.final_asset_id,
                'created_at', rs.final_created_at,
                'deduplicated', (rs.reused_db OR ${params.hasMatchedAnalysis ? 'TRUE' : 'FALSE'}),
                'reusedFromProjectRegistry', rs.reused_db
            )
        `;
    }

    const sql = `
        WITH lock_guard AS (
            SELECT
                CASE
                    WHEN ${hasValidProjUuid ? 'TRUE' : 'FALSE'}
                    THEN pg_advisory_xact_lock(hashtext((${projUuidExpr})::text))::text
                    ELSE 'none'
                END AS advisory_locked
        ),
        lease_lock AS (
            SELECT
                r.id,
                r.status,
                r.validation_json->>'ownerId' AS current_owner,
                (r.lease_expires_at < NOW()) AS is_expired,
                r.telemetry_json
            FROM "Voice_Studio"."creative_plan_requests" r
            CROSS JOIN lock_guard
            WHERE r.idempotency_key = ${idemExpr}
            FOR UPDATE OF r
        ),
        auth_fence AS (
            SELECT
                EXISTS (
                    SELECT 1
                    FROM lease_lock ll
                    WHERE ll.status = 'running'
                      AND NOT ll.is_expired
                      AND ll.current_owner = ${ownerExpr}
                ) AS can_finalize,
                EXISTS (
                    SELECT 1
                    FROM lease_lock ll
                    WHERE ll.status = 'completed'
                ) AS already_completed,
                (SELECT ll.telemetry_json FROM lease_lock ll LIMIT 1) AS prior_telemetry
        ),
        proj_lock AS (
            SELECT
                p.id,
                CASE
                    WHEN p.blocks_json IS NOT NULL AND jsonb_typeof(p.blocks_json) = 'object'
                    THEN p.blocks_json
                    ELSE '{}'::jsonb
                END AS blk
            FROM "Voice_Studio"."projects" p
            JOIN auth_fence af ON af.can_finalize
            WHERE ${hasValidProjUuid ? 'TRUE' : 'FALSE'}
              AND p.id = ${projUuidExpr}
            FOR UPDATE OF p
        ),
        proj_meta AS (
            SELECT
                pl.id,
                pl.blk,
                CASE
                    WHEN (pl.blk->'aiMetadata') IS NOT NULL AND jsonb_typeof(pl.blk->'aiMetadata') = 'object'
                    THEN pl.blk->'aiMetadata'
                    ELSE '{}'::jsonb
                END AS meta
            FROM proj_lock pl
        ),
        proj_reg AS (
            SELECT
                pm.id,
                pm.blk,
                pm.meta,
                CASE
                    WHEN (pm.meta->'projectAssetRegistry') IS NOT NULL
                         AND jsonb_typeof(pm.meta->'projectAssetRegistry') = 'object'
                    THEN pm.meta->'projectAssetRegistry'
                    ELSE '{}'::jsonb
                END AS reg
            FROM proj_meta pm
        ),
        existing_asset AS (
            SELECT a.id::text AS asset_id
            FROM "Voice_Studio"."Asset" a
            JOIN auth_fence af ON af.can_finalize
            WHERE ${needsAssetRow ? 'TRUE' : 'FALSE'}
              AND a.project_id = ${projUuidExpr}
              AND (
                  (jsonb_typeof(a.image_url) = 'array' AND a.image_url @> jsonb_build_array(${effectiveS3UrlExpr}))
                  OR (jsonb_typeof(a.video_url) = 'array' AND a.video_url @> jsonb_build_array(${effectiveS3UrlExpr}))
                  OR (jsonb_typeof(a.voice_url) = 'array' AND a.voice_url @> jsonb_build_array(${effectiveS3UrlExpr}))
                  OR (jsonb_typeof(a.image_url) = 'array' AND a.image_url @> jsonb_build_array(${finalS3UrlExpr}))
                  OR (jsonb_typeof(a.video_url) = 'array' AND a.video_url @> jsonb_build_array(${finalS3UrlExpr}))
                  OR (jsonb_typeof(a.voice_url) = 'array' AND a.voice_url @> jsonb_build_array(${finalS3UrlExpr}))
              )
            ORDER BY a.id DESC
            LIMIT 1
        ),
        inserted_asset AS (
            INSERT INTO "Voice_Studio"."Asset" (project_id, image_url, video_url, voice_url)
            SELECT
                ${projUuidExpr},
                ${imageUrlJsonbExpr},
                ${videoUrlJsonbExpr},
                ${voiceUrlJsonbExpr}
            FROM auth_fence af
            WHERE af.can_finalize
              AND ${needsAssetRow ? 'TRUE' : 'FALSE'}
              AND EXISTS (SELECT 1 FROM proj_lock)
              AND NOT EXISTS (SELECT 1 FROM existing_asset)
            RETURNING id::text AS asset_id
        ),
        resolved_state AS (
            SELECT
                COALESCE(
                    (SELECT ia.asset_id FROM inserted_asset ia LIMIT 1),
                    (SELECT ea.asset_id FROM existing_asset ea LIMIT 1),
                    ${reusedAssetIdHintExpr},
                    ${fallbackAssetIdExpr}
                ) AS final_asset_id,
                (
                    EXISTS (SELECT 1 FROM existing_asset)
                    OR ${params.reusedObjectHint ? 'TRUE' : 'FALSE'}
                ) AS reused_db,
                COALESCE(
                    (SELECT (pr.reg->(${sha256TextExpr}))->>'createdAt' FROM proj_reg pr LIMIT 1),
                    ${reusedCreatedAtHintExpr},
                    ${finalizedAtExpr}
                ) AS final_created_at
            FROM auth_fence af
            WHERE af.can_finalize
        ),
        updated_project AS (
            UPDATE "Voice_Studio"."projects" p
            SET blocks_json = jsonb_set(
                pr.blk,
                '{aiMetadata}',
                jsonb_set(
                    pr.meta,
                    '{projectAssetRegistry}',
                    pr.reg || jsonb_build_object(
                        ${sha256TextExpr},
                        (${baseRegEntryJsonbExpr}) || jsonb_build_object(
                            'assetId', rs.final_asset_id,
                            'createdAt', rs.final_created_at
                        )
                    ),
                    true
                ),
                true
            )
            FROM proj_reg pr, resolved_state rs, auth_fence af
            WHERE af.can_finalize
              AND ${shouldUpdateRegistry ? 'TRUE' : 'FALSE'}
              AND p.id = pr.id
            RETURNING p.id
        ),
        built_response AS (
            SELECT
                (${dynamicResponseExpr}) AS response_body,
                rs.reused_db AS reused_db
            FROM resolved_state rs
        ),
        completed_lease AS (
            UPDATE "Voice_Studio"."creative_plan_requests" r
            SET
                status = 'completed',
                telemetry_json = jsonb_build_object(
                    'kind', 'upload_complete_v1',
                    'httpStatus', 200,
                    'responseBody', br.response_body
                ),
                error_code = NULL,
                error_message = NULL,
                completed_at = NOW(),
                updated_at = NOW()
            FROM built_response br, auth_fence af
            WHERE af.can_finalize
              AND r.idempotency_key = ${idemExpr}
              AND r.validation_json->>'ownerId' = ${ownerExpr}
            RETURNING br.response_body, br.reused_db
        )
        SELECT
            af.can_finalize,
            af.already_completed,
            af.prior_telemetry,
            (SELECT cl.response_body FROM completed_lease cl LIMIT 1) AS committed_response,
            (SELECT cl.reused_db FROM completed_lease cl LIMIT 1) AS committed_reused
        FROM auth_fence af;
    `;

    const res = await runHasuraSql(sql, false);
    if (res.rows.length === 0) {
        return { committed: false };
    }

    const rowMap: Record<string, string | null> = {};
    res.columns.forEach((col, i) => {
        rowMap[col] = res.rows[0][i] === 'NULL' ? null : res.rows[0][i];
    });

    const canFinalize = rowMap.can_finalize === 't' || rowMap.can_finalize === 'true';
    const alreadyCompleted = rowMap.already_completed === 't' || rowMap.already_completed === 'true';
    const committedReused = rowMap.committed_reused === 't' || rowMap.committed_reused === 'true';

    if (canFinalize && rowMap.committed_response) {
        const parsedBody = parseJsonSafe<Record<string, any>>(rowMap.committed_response);
        if (parsedBody) {
            return {
                committed: true,
                responseBody: parsedBody,
                reusedDbOrObject: committedReused,
            };
        }
    }

    if (alreadyCompleted && rowMap.prior_telemetry) {
        const prior = parseJsonSafe<{ httpStatus?: number; responseBody?: Record<string, any> }>(
            rowMap.prior_telemetry
        );
        if (prior?.responseBody) {
            return {
                committed: false,
                alreadyCompletedResponse: {
                    status: typeof prior.httpStatus === 'number' ? prior.httpStatus : 200,
                    body: prior.responseBody,
                },
            };
        }
    }

    return { committed: false };
}

export async function failUploadLeaseSession(params: {
    idempotencyKey: string;
    ownerId: string;
    httpStatus: number;
    errorCode: string;
    errorMessage: string;
    errorBody: Record<string, any>;
}): Promise<void> {
    const telemetryPayload = {
        kind: 'upload_complete_v1',
        httpStatus: params.httpStatus,
        responseBody: params.errorBody,
    };

    const sql = `
        UPDATE "Voice_Studio"."creative_plan_requests"
        SET
            status = 'failed',
            error_code = ${sqlTextExpr(params.errorCode)},
            error_message = ${sqlTextExpr(params.errorMessage)},
            telemetry_json = ${sqlJsonbExpr(telemetryPayload)},
            updated_at = NOW()
        WHERE idempotency_key = ${sqlTextExpr(params.idempotencyKey)}
          AND validation_json->>'ownerId' = ${sqlTextExpr(params.ownerId)};
    `;
    await runHasuraSql(sql, false).catch((err) => {
        console.warn('[UploadCompletionLease] Failed to record lease failure state:', err);
    });
}

export interface CompletedUploadSessionLookup {
    userId: string;
    projectId: string | null;
    responseBody: Record<string, any> | null;
}

/**
 * Authoritative server-side lookup of a completed Direct-to-Wasabi upload session
 * (`upload_complete_v1:<sessionId>`) for downstream routes such as `/api/transcript`.
 */
export async function readCompletedUploadRecordBySessionId(
    sessionId: string
): Promise<CompletedUploadSessionLookup | null> {
    const cleanSessionId = (sessionId || '').trim();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanSessionId)) {
        return null;
    }

    const idempotencyKey = `${LEASE_PREFIX}${cleanSessionId}`;
    const sql = `
        SELECT
            user_id::text AS user_id,
            project_id::text AS project_id,
            telemetry_json
        FROM "Voice_Studio"."creative_plan_requests"
        WHERE idempotency_key = ${sqlTextExpr(idempotencyKey)}
          AND status = 'completed'
        LIMIT 1;
    `;

    const res = await runHasuraSql(sql, true);
    if (res.rows.length === 0) return null;

    const map: Record<string, string | null> = {};
    res.columns.forEach((col, i) => {
        map[col] = res.rows[0][i];
    });

    let telemetryObj: any = null;
    if (map.telemetry_json) {
        try {
            telemetryObj = JSON.parse(map.telemetry_json);
        } catch {
            telemetryObj = null;
        }
    }

    return {
        userId: map.user_id || '',
        projectId: map.project_id || null,
        responseBody:
            telemetryObj?.responseBody && typeof telemetryObj.responseBody === 'object'
                ? telemetryObj.responseBody
                : null,
    };
}

export interface ProjectAssetRowLookup {
    id: string;
    projectId: string;
    videoUrls: string[];
    voiceUrls: string[];
}

/**
 * Authoritative lookup of a `"Voice_Studio"."Asset"` row scoped strictly to `(id, project_id)`.
 */
export async function readProjectAssetRowById(
    projectId: string,
    assetId: string
): Promise<ProjectAssetRowLookup | null> {
    const projUuidExpr = sqlNullableUuidExpr(projectId);
    const assetUuidExpr = sqlNullableUuidExpr(assetId);
    if (projUuidExpr === 'NULL' || assetUuidExpr === 'NULL') {
        return null;
    }

    const sql = `
        SELECT
            id::text AS id,
            project_id::text AS project_id,
            video_url,
            voice_url
        FROM "Voice_Studio"."Asset"
        WHERE id = ${assetUuidExpr}
          AND project_id = ${projUuidExpr}
        LIMIT 1;
    `;

    const res = await runHasuraSql(sql, true);
    if (res.rows.length === 0) return null;

    const map: Record<string, string | null> = {};
    res.columns.forEach((col, i) => {
        map[col] = res.rows[0][i];
    });

    const parseUrlArray = (raw: string | null): string[] => {
        if (!raw) return [];
        try {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) {
                return parsed.filter((u): u is string => typeof u === 'string' && u.length > 0);
            }
        } catch {}
        return [];
    };

    return {
        id: map.id || assetId,
        projectId: map.project_id || projectId,
        videoUrls: parseUrlArray(map.video_url),
        voiceUrls: parseUrlArray(map.voice_url),
    };
}
