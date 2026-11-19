import { NextResponse } from "next/server";
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { v4 as uuidv4 } from 'uuid';
import { executeGraphQL, INSERT_ASSET } from '../../../lib/graphql';
import { getUserId, verifyProjectOwnership } from '../../../lib/project-auth';

export const runtime = "nodejs";

const AWS_ACCESS_KEY_ID = process.env.AWS_ACCESS_KEY_ID;
const AWS_SECRET_ACCESS_KEY = process.env.AWS_SECRET_ACCESS_KEY;
const S3_BUCKET_NAME = process.env.AWS_S3_BUCKET_NAME;
const AWS_REGION = process.env.AWS_REGION;
const WASABI_ENDPOINT = "https://s3.eu-south-1.wasabisys.com";

const ALLOWED_MIME_PREFIXES = ['audio/', 'video/', 'image/'];
const ALLOWED_REFERENCE_MIMES = new Set([
    'application/pdf',
    'text/plain',
    'text/markdown',
    'text/csv',
    'application/json',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
]);
const ALLOWED_REFERENCE_EXTENSIONS = new Set(['pdf', 'txt', 'md', 'markdown', 'csv', 'json', 'docx', 'pptx']);
const MAX_AUDIO_SIZE = 50 * 1024 * 1024;     // 50 MB
const MAX_IMAGE_SIZE = 25 * 1024 * 1024;     // 25 MB
const MAX_VIDEO_SIZE = 250 * 1024 * 1024;    // 250 MB
const MAX_REFERENCE_SIZE = 15 * 1024 * 1024; // 15 MB

function isReferenceDocumentFile(file: File): boolean {
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    return ALLOWED_REFERENCE_MIMES.has((file.type || '').toLowerCase()) || ALLOWED_REFERENCE_EXTENSIONS.has(ext);
}

export async function POST(req: Request) {
    try {
        let userId = await getUserId(req);
        if (!userId) {
            // In local development mode, allow guest/dev uploads so developers testing
            // the studio locally are not blocked when unauthenticated.
            if (process.env.NODE_ENV === 'development') {
                userId = 'dev-user';
            } else {
                return NextResponse.json({ error: "Unauthorized: Authentication required to upload files" }, { status: 401 });
            }
        }

        const formData = await req.formData();
        const file = formData.get("file");
        const projectIdRaw = formData.get("project_id");

        if (!file || typeof (file as any).arrayBuffer !== 'function' || !((file as any).name)) {
            return NextResponse.json({ error: "Missing or invalid file" }, { status: 400 });
        }

        const fileObj = file as File;

        // Validate MIME type
        const isMediaMime = ALLOWED_MIME_PREFIXES.some(prefix => (fileObj.type || '').startsWith(prefix));
        const isRefDoc = isReferenceDocumentFile(fileObj);
        if (!isMediaMime && !isRefDoc) {
            return NextResponse.json({
                error: "Unsupported file type. Only audio, video, image, and reference documents (PDF/TXT/MD/JSON/CSV/DOCX/PPTX) are permitted."
            }, { status: 400 });
        }

        // Validate file size limit
        let maxAllowed = MAX_AUDIO_SIZE;
        if (fileObj.type.startsWith('video/')) {
            maxAllowed = MAX_VIDEO_SIZE;
        } else if (fileObj.type.startsWith('image/')) {
            maxAllowed = MAX_IMAGE_SIZE;
        } else if (isRefDoc && !isMediaMime) {
            maxAllowed = MAX_REFERENCE_SIZE;
        }

        if (fileObj.size > maxAllowed) {
            return NextResponse.json({ error: `File exceeds maximum allowed size of ${maxAllowed / (1024 * 1024)}MB` }, { status: 413 });
        }

        const projectId = (typeof projectIdRaw === 'string' && projectIdRaw !== 'temp') ? projectIdRaw : null;
        
        // If uploading to a project, verify project ownership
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

        if (!S3_BUCKET_NAME || !AWS_ACCESS_KEY_ID || !AWS_SECRET_ACCESS_KEY) {
            return NextResponse.json({ error: "Server configuration error: S3 keys missing." }, { status: 500 });
        }

        // 1. Upload to Wasabi S3
        const s3Client = new S3Client({
            region: AWS_REGION,
            endpoint: WASABI_ENDPOINT,
            credentials: {
                accessKeyId: AWS_ACCESS_KEY_ID,
                secretAccessKey: AWS_SECRET_ACCESS_KEY,
            },
            forcePathStyle: true // Wasabi often requires this
        });

        const buffer = Buffer.from(await fileObj.arrayBuffer());
        
        // Sanitize extension to alphanumeric only, preventing path traversal
        const rawExtension = (fileObj.name.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '');
        const extension = rawExtension.slice(0, 10) || 'bin';

        // Generate Key with safe prefix
        const uniqueId = uuidv4();
        const safePathPrefix = projectId 
            ? projectId.replace(/[^a-zA-Z0-9_-]/g, '')
            : `temp/${userId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
        const objectKey = `studio-uploads/${safePathPrefix}/${uniqueId}.${extension}`;

        const inferMimeByExtension = (ext: string): string => {
            if (ext === 'png') return 'image/png';
            if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
            if (ext === 'webp') return 'image/webp';
            if (ext === 'gif') return 'image/gif';
            if (ext === 'mp4') return 'video/mp4';
            if (ext === 'webm') return 'video/webm';
            if (ext === 'mov') return 'video/quicktime';
            if (ext === 'mp3') return 'audio/mpeg';
            if (ext === 'wav') return 'audio/wav';
            if (ext === 'm4a') return 'audio/mp4';
            if (ext === 'ogg') return 'audio/ogg';
            if (ext === 'txt') return 'text/plain';
            if (ext === 'md' || ext === 'markdown') return 'text/markdown';
            if (ext === 'csv') return 'text/csv';
            if (ext === 'json') return 'application/json';
            if (ext === 'pdf') return 'application/pdf';
            return 'application/octet-stream';
        };
        const resolvedMimeType = fileObj.type || inferMimeByExtension(extension);

        const uploadParams = {
            Bucket: S3_BUCKET_NAME,
            Key: objectKey,
            Body: buffer,
            ContentType: resolvedMimeType,
            ACL: 'public-read' as any,
        };

        await s3Client.send(new PutObjectCommand(uploadParams));
        const s3Url = `${WASABI_ENDPOINT}/${S3_BUCKET_NAME}/${objectKey}`;

        // 2. Insert into DB (if project_id is present)
        let dbAssetId = uniqueId; // Fallback to S3 UUID if DB fails or no project
        let dbCreatedAt = new Date().toISOString();

        if (projectId) {
            // Initialize as empty arrays to satisfy NOT NULL constraints on jsonb columns
            let imageUrl: string[] = [];
            let videoUrl: string[] = [];
            let voiceUrl: string[] = [];

            // Map type to column            
            const urlPayload = [s3Url];

            if (fileObj.type.startsWith('image/')) {
                imageUrl = urlPayload;
            } else if (fileObj.type.startsWith('video/')) {
                videoUrl = urlPayload;
            } else if (fileObj.type.startsWith('audio/')) {
                voiceUrl = urlPayload;
            } else {
                // Default handling? 
            }

            // Only attempt insert if we identified a type
            if (imageUrl.length > 0 || videoUrl.length > 0 || voiceUrl.length > 0) {
                try {
                    console.log(`[Upload API] Inserting asset for project: ${projectId}`);
                    const dbRes = await executeGraphQL<any>({
                        query: INSERT_ASSET,
                        variables: {
                            project_id: projectId,
                            image_url: imageUrl,
                            video_url: videoUrl,
                            voice_url: voiceUrl
                        }
                    });

                    if (dbRes.errors) {
                        console.error("DB Insert Error:", JSON.stringify(dbRes.errors));
                        // Return this error to the client to debug why persistence failed
                        return NextResponse.json({
                            id: dbAssetId,
                            url: fileObj.type.startsWith('audio/') ? `/api/audio?key=${objectKey}` : s3Url,
                            key: objectKey,
                            bucket: S3_BUCKET_NAME,
                            name: fileObj.name,
                            type: fileObj.type,
                            size: fileObj.size,
                            warning: "File uploaded but DB insert failed",
                            dbError: dbRes.errors
                        });
                    } else if (dbRes.data?.insert_Voice_Studio_Asset?.returning?.[0]) {
                        console.log("[Upload API] DB Insert Success");
                        const row = dbRes.data.insert_Voice_Studio_Asset.returning[0];
                        dbAssetId = row.id;
                        // row.created_at is not selected in INSERT_ASSET currently? 
                        // Let's check INSERT_ASSET definition in graphql.ts. 
                        // It selects: id, project_id, image_url... 
                        // We can assume created_at is recent.
                    }
                } catch (dbErr: any) {
                    console.error("DB Insert Exception:", dbErr);
                    return NextResponse.json({
                        id: dbAssetId,
                        url: s3Url,
                        key: objectKey,
                        bucket: S3_BUCKET_NAME,
                        name: fileObj.name,
                        type: fileObj.type,
                        size: fileObj.size,
                        warning: "File uploaded but DB exception occurred",
                        dbError: dbErr?.message || dbErr
                    });
                }
            } else {
                console.log("[Upload API] Stored reference file in S3 (no Voice_Studio_Asset insert needed):", fileObj.name);
            }
        } else {
            console.warn("[Upload API] No project_id provided, skipping DB insert.");
        }

        const isAudioUpload = resolvedMimeType.startsWith('audio/');
        const isVideoUpload = resolvedMimeType.startsWith('video/');
        const isImageUpload = resolvedMimeType.startsWith('image/');
        const canonicalUrl = isAudioUpload ? `/api/audio?key=${objectKey}` : s3Url;
        const previewUrl = isAudioUpload
            ? canonicalUrl
            : isImageUpload || isVideoUpload
                ? `/api/asset-proxy?url=${encodeURIComponent(s3Url)}`
                : canonicalUrl;

        return NextResponse.json({
            id: dbAssetId, // The DB ID (UUID)
            url: canonicalUrl,
            previewUrl,
            key: objectKey,
            bucket: S3_BUCKET_NAME,
            name: fileObj.name,
            type: resolvedMimeType,
            mediaCategory: isVideoUpload
                ? 'video'
                : isImageUpload
                    ? 'image'
                    : isAudioUpload
                        ? 'audio'
                        : 'reference',
            size: fileObj.size,
            created_at: dbCreatedAt
        });

    } catch (e: any) {
        console.error(e);
        return NextResponse.json({ error: e?.message || "Upload error" }, { status: 500 });
    }
}
