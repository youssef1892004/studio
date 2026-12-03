import type { CreationChatAttachmentRole } from './types';

// Compute browser-side SHA-256 only up to 32MB because Web Crypto subtle.digest requires
// a contiguous ArrayBuffer in browser RAM. Files >32MB up to 250MB skip browser hashing,
// stream directly from disk via XMLHttpRequest, and receive full-file streaming SHA-256
// verification + post-upload deduplication on the server during /api/upload/complete.
const MAX_BROWSER_SHA256_BYTES = 32 * 1024 * 1024;

export interface DirectWasabiUploadOptions {
    file: File;
    projectId?: string | null;
    role?: CreationChatAttachmentRole | string;
    token?: string | null;
    signal?: AbortSignal;
    onProgress?: (loadedBytes: number, totalBytes: number) => void;
}

export interface DirectWasabiUploadedAsset {
    id: string;
    uploadSessionId?: string;
    url: string;
    previewUrl?: string;
    key: string;
    bucket: string;
    name: string;
    type: string;
    mediaCategory: 'image' | 'video' | 'audio' | 'reference';
    size: number;
    created_at: string;
    contentHash: string;
    deduplicated?: boolean;
    reusedFromProjectRegistry?: boolean;
    existingAnalysis?: any;
    warning?: string;
    dbError?: any;
    [key: string]: any;
}

function resolveAuthHeaders(explicitToken?: string | null): Record<string, string> {
    const token =
        explicitToken ??
        (typeof window !== 'undefined' ? window.localStorage?.getItem('token') : null);
    const headers: Record<string, string> = {
        'Content-Type': 'application/json',
    };
    if (token && token !== 'undefined' && token !== 'null') {
        headers['Authorization'] = `Bearer ${token}`;
    }
    return headers;
}

async function tryComputeBrowserSha256(file: File): Promise<string | undefined> {
    if (
        typeof globalThis === 'undefined' ||
        !globalThis.crypto?.subtle?.digest ||
        file.size <= 0 ||
        file.size > MAX_BROWSER_SHA256_BYTES
    ) {
        return undefined;
    }

    try {
        const buffer = await file.arrayBuffer();
        const digest = await globalThis.crypto.subtle.digest('SHA-256', buffer);
        return Array.from(new Uint8Array(digest))
            .map((b) => b.toString(16).padStart(2, '0'))
            .join('');
    } catch {
        return undefined;
    }
}

function putFileToPresignedUrl(params: {
    uploadUrl: string;
    file: File;
    requiredHeaders?: Record<string, string>;
    signal?: AbortSignal;
    onProgress?: (loadedBytes: number, totalBytes: number) => void;
}): Promise<void> {
    const { uploadUrl, file, requiredHeaders = {}, signal, onProgress } = params;

    return new Promise<void>((resolve, reject) => {
        if (signal?.aborted) {
            reject(new DOMException('Upload aborted', 'AbortError'));
            return;
        }

        const xhr = new XMLHttpRequest();
        xhr.open('PUT', uploadUrl, true);
        xhr.withCredentials = false;

        for (const [headerName, headerValue] of Object.entries(requiredHeaders)) {
            if (headerName && typeof headerValue === 'string') {
                xhr.setRequestHeader(headerName, headerValue);
            }
        }

        const onAbort = () => {
            xhr.abort();
            reject(new DOMException('Upload aborted', 'AbortError'));
        };
        if (signal) {
            signal.addEventListener('abort', onAbort, { once: true });
        }

        if (onProgress) {
            xhr.upload.onprogress = (event) => {
                if (event.lengthComputable) {
                    onProgress(event.loaded, event.total);
                }
            };
        }

        xhr.onload = () => {
            if (signal) signal.removeEventListener('abort', onAbort);
            if (xhr.status >= 200 && xhr.status < 300) {
                onProgress?.(file.size, file.size);
                resolve();
            } else {
                reject(new Error(`Direct storage upload failed (HTTP ${xhr.status}).`));
            }
        };

        xhr.onerror = () => {
            if (signal) signal.removeEventListener('abort', onAbort);
            reject(
                new Error(
                    'Direct upload to Wasabi storage failed due to a network or CORS error. Verify network connectivity and that no restrictive custom bucket CORS policy blocks PUT from this origin.'
                )
            );
        };

        xhr.onabort = () => {
            if (signal) signal.removeEventListener('abort', onAbort);
            reject(new DOMException('Upload aborted', 'AbortError'));
        };

        xhr.send(file);
    });
}

/**
 * Authenticated 3-step direct browser-to-Wasabi upload:
 * 1. POST /api/upload/presign (validates auth, ownership, MIME, size, dedup; issues private staging PUT URL)
 * 2. Direct PUT from browser File/Blob to Wasabi private staging key (zero Next.js RAM buffering)
 * 3. POST /api/upload/complete (verifies staging object integrity, promotes to immutable final key, deletes staging key, registers final asset)
 */
export async function uploadFileDirectToWasabi(
    options: DirectWasabiUploadOptions
): Promise<DirectWasabiUploadedAsset> {
    const { file, projectId, role, token, signal, onProgress } = options;
    const headers = resolveAuthHeaders(token);
    const contentHash = await tryComputeBrowserSha256(file);

    // 1. Request upload authorization & presigned PUT URL
    const presignRes = await fetch('/api/upload/presign', {
        method: 'POST',
        headers,
        body: JSON.stringify({
            fileName: file.name,
            fileType: file.type,
            fileSize: file.size,
            projectId: projectId || 'temp',
            ...(role ? { role } : {}),
            ...(contentHash ? { contentHash } : {}),
        }),
        signal,
    });

    const presignData = await presignRes.json().catch(() => ({}));
    if (!presignRes.ok) {
        throw new Error(presignData?.error || `Upload authorization failed (${presignRes.status})`);
    }

    if (presignData?.alreadyUploaded && presignData?.asset) {
        onProgress?.(file.size, file.size);
        return presignData.asset as DirectWasabiUploadedAsset;
    }

    if (!presignData?.uploadUrl || !presignData?.uploadToken) {
        throw new Error('Server did not return a valid presigned upload URL.');
    }

    // 2. Upload file bytes directly from browser to Wasabi S3
    await putFileToPresignedUrl({
        uploadUrl: presignData.uploadUrl,
        file,
        requiredHeaders: presignData.requiredHeaders,
        signal,
        onProgress,
    });

    // 3. Verify uploaded object via HeadObject on server & register asset in DB
    const completeRes = await fetch('/api/upload/complete', {
        method: 'POST',
        headers,
        body: JSON.stringify({
            uploadToken: presignData.uploadToken,
        }),
        signal,
    });

    const completeData = await completeRes.json().catch(() => ({}));
    if (!completeRes.ok) {
        throw new Error(completeData?.error || `Upload completion failed (${completeRes.status})`);
    }

    return completeData as DirectWasabiUploadedAsset;
}
