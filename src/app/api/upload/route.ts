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
const MAX_AUDIO_SIZE = 50 * 1024 * 1024;    // 50 MB
const MAX_IMAGE_SIZE = 25 * 1024 * 1024;    // 25 MB
const MAX_VIDEO_SIZE = 250 * 1024 * 1024;   // 250 MB

export async function POST(req: Request) {
    try {
        const userId = await getUserId(req);
        if (!userId) {
            return NextResponse.json({ error: "Unauthorized: Authentication required to upload files" }, { status: 401 });
        }

        const formData = await req.formData();
        const file = formData.get("file");
        const projectIdRaw = formData.get("project_id");

        if (!file || typeof (file as any).arrayBuffer !== 'function' || !((file as any).name)) {
            return NextResponse.json({ error: "Missing or invalid file" }, { status: 400 });
        }

        const fileObj = file as File;

        // Validate MIME type
        const isAllowedMime = ALLOWED_MIME_PREFIXES.some(prefix => (fileObj.type || '').startsWith(prefix));
        if (!isAllowedMime) {
            return NextResponse.json({ error: "Unsupported file type. Only audio, video, and image files are permitted." }, { status: 400 });
        }

        // Validate file size limit
        let maxAllowed = MAX_AUDIO_SIZE;
        if (fileObj.type.startsWith('video/')) {
            maxAllowed = MAX_VIDEO_SIZE;
        } else if (fileObj.type.startsWith('image/')) {
            maxAllowed = MAX_IMAGE_SIZE;
        }

        if (fileObj.size > maxAllowed) {
            return NextResponse.json({ error: `File exceeds maximum allowed size of ${maxAllowed / (1024 * 1024)}MB` }, { status: 413 });
        }

        const projectId = (typeof projectIdRaw === 'string' && projectIdRaw !== 'temp') ? projectIdRaw : null;
        
        // If uploading to a project, verify project ownership
        if (projectId && projectId !== 'global_effects') {
            const ownership = await verifyProjectOwnership(req, projectId);
            if (!ownership.authorized) {
                return NextResponse.json({ error: ownership.error }, { status: ownership.status });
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
        
        // Authoritative MIME-to-extension mapping for trusted storage naming
        const MIME_EXTENSION_MAP: Record<string, string> = {
            'image/jpeg': 'jpg',
            'image/png': 'png',
            'image/webp': 'webp',
            'image/gif': 'gif',
            'video/mp4': 'mp4',
            'video/webm': 'webm',
            'video/quicktime': 'mov',
            'audio/mpeg': 'mp3',
            'audio/mp3': 'mp3',
            'audio/wav': 'wav',
            'audio/x-wav': 'wav',
            'audio/mp4': 'm4a',
            'audio/x-m4a': 'm4a',
            'audio/ogg': 'ogg',
            'audio/webm': 'webm',
            'audio/aac': 'aac',
        };

        const rawExtension = (fileObj.name.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 10);
        const extension = MIME_EXTENSION_MAP[fileObj.type] || rawExtension || 'bin';

        // Generate Key with safe prefix
        const uniqueId = uuidv4();
        const safePathPrefix = projectId 
            ? projectId.replace(/[^a-zA-Z0-9_-]/g, '')
            : `temp/${userId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
        const objectKey = `studio-uploads/${safePathPrefix}/${uniqueId}.${extension}`;

        const uploadParams = {
            Bucket: S3_BUCKET_NAME,
            Key: objectKey,
            Body: buffer,
            ContentType: fileObj.type,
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
                console.warn("[Upload API] No suitable column found for type:", fileObj.type);
            }
        } else {
            console.warn("[Upload API] No project_id provided, skipping DB insert.");
        }

        return NextResponse.json({
            id: dbAssetId, // The DB ID (UUID)
            url: fileObj.type.startsWith('audio/') ? `/api/audio?key=${objectKey}` : s3Url,
            key: objectKey,
            bucket: S3_BUCKET_NAME,
            name: fileObj.name,
            type: fileObj.type,
            size: fileObj.size,
            created_at: dbCreatedAt
        });

    } catch (e: any) {
        console.error(e);
        return NextResponse.json({ error: e?.message || "Upload error" }, { status: 500 });
    }
}
