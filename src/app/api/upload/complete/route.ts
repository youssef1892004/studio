import { NextRequest, NextResponse } from 'next/server';
import { getUserId, verifyProjectOwnership } from '@/lib/project-auth';
import {
    completeDirectUpload,
    parseVerifiedUploadToken,
    MAX_CONTROL_JSON_BYTES,
} from '@/server/storage/direct-upload.service';

export const runtime = 'nodejs';
export const maxDuration = 300; // Allow up to 5 minutes for streaming SHA-256 verification on 250MB uploads

export async function POST(req: NextRequest) {
    try {
        const contentLength = Number(req.headers.get('content-length') || '0');
        if (contentLength > MAX_CONTROL_JSON_BYTES) {
            return NextResponse.json(
                { error: 'Completion request payload too large.' },
                { status: 413 }
            );
        }

        let userId = getUserId(req);
        if (!userId) {
            if (process.env.NODE_ENV === 'development') {
                userId = 'dev-user';
            } else {
                return NextResponse.json(
                    { error: 'Unauthorized: Authentication required to complete upload' },
                    { status: 401 }
                );
            }
        }

        const body = await req.json().catch(() => null);
        const claims = parseVerifiedUploadToken(body?.uploadToken);
        if (!claims) {
            return NextResponse.json(
                { error: 'Invalid or expired upload authorization token.' },
                { status: 401 }
            );
        }

        if ((claims.flow === 'project_asset' || claims.flow === 'project_audio') && userId === 'dev-user') {
            return NextResponse.json(
                { error: 'Unauthorized: Valid user token required.' },
                { status: 401 }
            );
        }

        if (claims.pid && claims.pid !== 'global_effects') {
            const ownership = await verifyProjectOwnership(req, claims.pid);
            if (!ownership.authorized) {
                if (process.env.NODE_ENV === 'development' && claims.flow === 'upload') {
                    console.warn(`[Upload Complete] Bypassing project ownership check for ${claims.pid} in development mode.`);
                } else {
                    return NextResponse.json({ error: ownership.error }, { status: ownership.status });
                }
            }
        }

        const result = await completeDirectUpload({
            claims,
            authenticatedUserId: userId,
        });

        return NextResponse.json(result.body, { status: result.status });
    } catch (err: any) {
        console.error('[Upload Complete API] Error:', err);
        return NextResponse.json(
            { error: err?.message || 'Failed to complete upload.' },
            { status: 500 }
        );
    }
}
