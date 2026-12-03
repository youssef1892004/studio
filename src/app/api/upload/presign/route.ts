import { NextRequest, NextResponse } from 'next/server';
import { getUserId, verifyProjectOwnership } from '@/lib/project-auth';
import {
    authorizeDirectUpload,
    MAX_CONTROL_JSON_BYTES,
} from '@/server/storage/direct-upload.service';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
    try {
        const contentLength = Number(req.headers.get('content-length') || '0');
        if (contentLength > MAX_CONTROL_JSON_BYTES) {
            return NextResponse.json(
                { error: 'Presign request payload too large. Send file metadata only, not file bytes.' },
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
            return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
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
                    console.warn(`[Upload Presign] Bypassing project ownership check for ${projectId} in development mode.`);
                } else {
                    return NextResponse.json({ error: ownership.error }, { status: ownership.status });
                }
            }
        }

        const result = await authorizeDirectUpload({
            flow: body.flow === 'project_asset' || body.flow === 'project_audio' ? body.flow : 'upload',
            userId,
            projectId,
            fileName: body.fileName,
            fileType: body.fileType,
            fileSize: body.fileSize,
            role: body.role,
            contentHash: body.contentHash,
        });

        return NextResponse.json(result.body, { status: result.status });
    } catch (err: any) {
        console.error('[Upload Presign API] Error:', err);
        return NextResponse.json(
            { error: err?.message || 'Failed to authorize upload.' },
            { status: 500 }
        );
    }
}
