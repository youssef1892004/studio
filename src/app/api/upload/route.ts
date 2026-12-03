import { NextRequest, NextResponse } from 'next/server';
import { getUserId, verifyProjectOwnership } from '../../../lib/project-auth';
import {
    authorizeDirectUpload,
    completeDirectUpload,
    parseVerifiedUploadToken,
    MAX_CONTROL_JSON_BYTES,
} from '../../../server/storage/direct-upload.service';

export const runtime = 'nodejs';
export const maxDuration = 300;

/**
 * Direct-to-Wasabi Upload Control Endpoint
 *
 * Eliminates server-side file buffering in Next.js memory (up to 250MB) by enforcing
 * short-lived presigned Wasabi PUT URLs + HeadObject completion verification.
 * Supports `{ action: "presign" }` and `{ action: "complete" }` (mirrors /api/upload/presign and /api/upload/complete).
 */
export async function POST(req: NextRequest) {
    try {
        const contentType = (req.headers.get('content-type') || '').toLowerCase();
        const contentLength = Number(req.headers.get('content-length') || '0');

        if (contentType.includes('multipart/form-data') || contentLength > MAX_CONTROL_JSON_BYTES) {
            return NextResponse.json(
                {
                    error: 'Direct-to-Wasabi presigned upload is required. Binary file buffering on the Next.js server is disabled.',
                    code: 'DIRECT_UPLOAD_REQUIRED',
                },
                { status: 413 }
            );
        }

        let userId = getUserId(req);
        if (!userId) {
            if (process.env.NODE_ENV === 'development') {
                userId = 'dev-user';
            } else {
                return NextResponse.json(
                    { error: 'Unauthorized: Authentication required to upload files' },
                    { status: 401 }
                );
            }
        }

        const body = await req.json().catch(() => null);
        if (!body || typeof body !== 'object') {
            return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 });
        }

        if (body.action === 'complete' || typeof body.uploadToken === 'string') {
            const claims = parseVerifiedUploadToken(body.uploadToken);
            if (!claims) {
                return NextResponse.json(
                    { error: 'Invalid or expired upload authorization token.' },
                    { status: 401 }
                );
            }

            if (claims.pid && claims.pid !== 'global_effects') {
                const ownership = await verifyProjectOwnership(req, claims.pid);
                if (!ownership.authorized) {
                    if (process.env.NODE_ENV === 'development') {
                        console.warn(`[Upload API] Bypassing project ownership check for ${claims.pid} in development mode.`);
                    } else {
                        return NextResponse.json({ error: ownership.error }, { status: ownership.status });
                    }
                }
            }

            const completed = await completeDirectUpload({
                claims,
                authenticatedUserId: userId,
                expectedFlow: 'upload',
            });
            return NextResponse.json(completed.body, { status: completed.status });
        }

        const projectIdRaw = body.projectId ?? body.project_id;
        const projectId =
            typeof projectIdRaw === 'string' && projectIdRaw.trim() && projectIdRaw.trim() !== 'temp'
                ? projectIdRaw.trim()
                : null;

        if (projectId && projectId !== 'global_effects') {
            const ownership = await verifyProjectOwnership(req, projectId);
            if (!ownership.authorized) {
                if (process.env.NODE_ENV === 'development') {
                    console.warn(`[Upload API] Bypassing project ownership check for ${projectId} in development mode.`);
                } else {
                    return NextResponse.json({ error: ownership.error }, { status: ownership.status });
                }
            }
        }

        const authorized = await authorizeDirectUpload({
            flow: 'upload',
            userId,
            projectId,
            fileName: body.fileName,
            fileType: body.fileType,
            fileSize: body.fileSize,
            role: body.role,
            contentHash: body.contentHash,
        });

        return NextResponse.json(authorized.body, { status: authorized.status });
    } catch (e: any) {
        console.error('[Upload API] Error:', e);
        return NextResponse.json({ error: e?.message || 'Upload error' }, { status: 500 });
    }
}
