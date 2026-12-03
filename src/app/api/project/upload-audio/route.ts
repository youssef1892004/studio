import { NextRequest, NextResponse } from 'next/server';
import { getUserId, verifyProjectOwnership } from '@/lib/project-auth';
import {
    authorizeDirectUpload,
    completeDirectUpload,
    parseVerifiedUploadToken,
    MAX_CONTROL_JSON_BYTES,
} from '@/server/storage/direct-upload.service';

export const runtime = 'nodejs';
export const maxDuration = 300;

/**
 * Project Audio Upload Endpoint (Direct-to-Wasabi Presigned Flow)
 *
 * Replaces legacy Base64 audio buffering (up to 50MB in Node.js memory)
 * with authenticated presigned PUT authorization + HeadObject verification.
 */
export async function POST(request: NextRequest) {
    try {
        const contentLength = Number(request.headers.get('content-length') || '0');
        if (contentLength > MAX_CONTROL_JSON_BYTES) {
            return NextResponse.json(
                {
                    error: 'Base64/in-memory audio upload is disabled. Request a presigned upload URL first.',
                    code: 'DIRECT_UPLOAD_REQUIRED',
                },
                { status: 413 }
            );
        }

        const userId = await getUserId(request);
        if (!userId) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }

        const body = await request.json().catch(() => null);
        if (!body || typeof body !== 'object') {
            return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
        }

        if (body.dataUrl) {
            return NextResponse.json(
                {
                    error: 'Base64 dataUrl audio uploads are disabled for memory safety. Use presigned direct-to-Wasabi upload.',
                    code: 'DIRECT_UPLOAD_REQUIRED',
                },
                { status: 413 }
            );
        }

        if (body.action === 'complete' || typeof body.uploadToken === 'string') {
            const claims = parseVerifiedUploadToken(body.uploadToken);
            if (!claims) {
                return NextResponse.json({ error: 'Invalid or expired upload authorization token.' }, { status: 401 });
            }
            if (!claims.pid) {
                return NextResponse.json({ error: 'Missing projectId in upload session.' }, { status: 400 });
            }

            const ownership = await verifyProjectOwnership(request, claims.pid);
            if (!ownership.authorized) {
                return NextResponse.json({ error: ownership.error }, { status: ownership.status });
            }

            const completed = await completeDirectUpload({
                claims,
                authenticatedUserId: userId,
                expectedFlow: 'project_audio',
            });
            return NextResponse.json(completed.body, { status: completed.status });
        }

        const { projectId, fileName = 'audio.mp3', fileType = 'audio/mpeg', fileSize } = body;
        if (!projectId || fileSize === undefined) {
            return NextResponse.json(
                { error: 'Missing required parameters: projectId and fileSize.' },
                { status: 400 }
            );
        }

        const ownership = await verifyProjectOwnership(request, projectId);
        if (!ownership.authorized) {
            return NextResponse.json({ error: ownership.error }, { status: ownership.status });
        }

        const authorized = await authorizeDirectUpload({
            flow: 'project_audio',
            userId,
            projectId,
            fileName,
            fileType,
            fileSize,
        });

        return NextResponse.json(authorized.body, { status: authorized.status });
    } catch (error: any) {
        console.error('CRITICAL WASABI UPLOAD ERROR:', error);
        return NextResponse.json(
            {
                error: error.message || 'An unexpected server error occurred during upload.',
            },
            { status: 500 }
        );
    }
}
