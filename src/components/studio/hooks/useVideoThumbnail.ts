import { useState, useEffect } from 'react';
import { MediaClassifier } from '@/lib/media/MediaClassifier';

const globalThumbnailCache = new Map<string, string>();
const pendingThumbnails = new Map<string, Promise<string>>();

const isImageFile = (url?: string) => {
    if (!url) return false;
    return MediaClassifier.isImage(url);
};

export async function generateVideoThumbnail(url: string, time: number = 0): Promise<string> {
    if (!url) return '';
    if (isImageFile(url)) return url;
    
    // We cache by URL. If you want time-specific caching, append ?t=time to the key
    const cacheKey = `${url}?t=${time}`;

    if (globalThumbnailCache.has(cacheKey)) {
        return globalThumbnailCache.get(cacheKey)!;
    }

    if (pendingThumbnails.has(cacheKey)) {
        return pendingThumbnails.get(cacheKey)!;
    }

    const generate = new Promise<string>((resolve, reject) => {
        const video = document.createElement('video');
        video.crossOrigin = 'anonymous';
        video.muted = true;
        video.autoplay = false;
        video.playsInline = true;

        const onSeeked = () => {
            try {
                const canvas = document.createElement('canvas');
                // Use a smaller dimension for thumbnails to save memory
                const aspect = video.videoWidth / video.videoHeight;
                canvas.width = 320;
                canvas.height = 320 / (aspect || 1);
                
                const ctx = canvas.getContext('2d');
                if (ctx) {
                    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
                    const dataUrl = canvas.toDataURL('image/jpeg', 0.5);
                    globalThumbnailCache.set(cacheKey, dataUrl);
                    resolve(dataUrl);
                } else {
                    reject(new Error('Canvas context is null'));
                }
            } catch (err) {
                reject(err);
            } finally {
                cleanup();
            }
        };

        const onLoadedMetadata = () => {
            if (time > 0 && video.duration >= time) {
                video.currentTime = time;
            } else {
                // If duration is less than time, just seek to 0.1 to avoid blank first frame
                video.currentTime = Math.min(0.1, video.duration || 0);
            }
        };

        const cleanup = () => {
            video.removeEventListener('seeked', onSeeked);
            video.removeEventListener('loadeddata', onLoadedMetadata);
            video.removeEventListener('error', onError);
            pendingThumbnails.delete(cacheKey);
            video.src = '';
            video.remove();
        };

        const onError = () => {
            cleanup();
            reject(new Error(`Failed to load video from URL: ${url.substring(0, 50)}...`));
        };

        video.addEventListener('seeked', onSeeked);
        video.addEventListener('loadeddata', onLoadedMetadata);
        video.addEventListener('error', onError);

        if (!url.startsWith('blob:') && !url.startsWith('data:') && !url.startsWith('/')) {
            video.src = `/api/asset-proxy?url=${encodeURIComponent(url)}`;
        } else {
            video.src = url;
        }

        video.load();
    });

    pendingThumbnails.set(cacheKey, generate);
    return generate;
}

export function useVideoThumbnail(url?: string, time: number = 0) {
    const cacheKey = url ? `${url}?t=${time}` : '';
    const [thumbnailUrl, setThumbnailUrl] = useState<string | undefined>(cacheKey ? globalThumbnailCache.get(cacheKey) : undefined);

    useEffect(() => {
        if (!url) {
            setThumbnailUrl(undefined);
            return;
        }
        if (isImageFile(url)) {
            setThumbnailUrl(url);
            return;
        }

        let isMounted = true;

        generateVideoThumbnail(url, time)
            .then(thumbUrl => {
                if (isMounted) setThumbnailUrl(thumbUrl);
            })
            .catch(err => {
                // If it's a blob URL that expired, we can just ignore it silently
                if (url?.startsWith('blob:')) {
                    // Silent failure for expired blobs
                } else {
                    console.warn('[VideoThumbnail] Failed to generate thumbnail:', err.message);
                }
            });

        return () => {
            isMounted = false;
        };
    }, [url, time]);

    return thumbnailUrl;
}
