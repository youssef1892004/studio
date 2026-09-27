import React, { useRef, useState, useEffect, useCallback, useMemo } from 'react';
import { getS3BaseUrl } from '../../../lib/s3-url-action';
import { createPortal } from 'react-dom';
import { UploadCloud, File, MoreVertical, Loader2, Image as ImageIcon, Music, Video, Trash2, Edit2, X, Check, Plus } from 'lucide-react';
import toast from 'react-hot-toast';
import GenericGridPanel from './GenericGridPanel';
import { executeGraphQL, DELETE_ASSET } from '../../../lib/graphql';

interface UploadsPanelProps {
    project?: any;
    onAssetsUpdated?: (newAssets: any[]) => void;
    onAddAsset?: (file: { url: string; width?: number; height?: number; type: string }) => void;
    isHeadless?: boolean; // Added Prop
}

interface Asset {
    clientId: string; // Stable client-side ID for React keys
    id?: string;      // Server ID
    url: string;      // Server URL/Key or Local Blob URL
    name: string;
    type: string;
    size?: number;
    created_at?: string;
    status: 'uploading' | 'pending' | 'ready' | 'error';
    localUrl?: string; // For cleanup
    uploadLoadedBytes?: number; // Progress tracking
}

const UploadsPanel: React.FC<UploadsPanelProps> = ({ project, onAssetsUpdated, onAddAsset, isHeadless = false }) => {
    const fileInputRef = useRef<HTMLInputElement>(null);
    const [isUploading, setIsUploading] = useState(false);
    const [activeMenuId, setActiveMenuId] = useState<string | null>(null);
    const [renamingAssetId, setRenamingAssetId] = useState<string | null>(null);
    const [newName, setNewName] = useState('');
    const [activeTab, setActiveTab] = useState<'uploads' | 'assets'>('uploads');

    const [assets, setAssets] = useState<Asset[]>([]);
    const [s3Base, setS3Base] = useState<string>('');
    const [refreshKey, setRefreshKey] = useState(0); // Trigger for DB refetch

    // --- Blob Management (V3 Fix) ---
    const blobUrlsRef = useRef<Set<string>>(new Set());

    const trackBlob = (url?: string) => {
        if (url?.startsWith('blob:')) blobUrlsRef.current.add(url);
    };

    const revokeBlob = (url?: string) => {
        if (!url?.startsWith('blob:')) return;
        if (blobUrlsRef.current.has(url)) {
            // [V5 FIX]: Do NOT revoke object URLs here. 
            // If the user drags a local blob into the Timeline, the Timeline permanently references it.
            // Revoking it here (on upload finish or component unmount) will cause NetworkErrors during Export.
            // URL.revokeObjectURL(url); 
            blobUrlsRef.current.delete(url);
        }
    };

    // Cleanup on unmount
    useEffect(() => {
        return () => {
            // [V5 FIX]: Disabled revoke to protect Timeline assets referencing these blobs
            // for (const url of blobUrlsRef.current) URL.revokeObjectURL(url);
            blobUrlsRef.current.clear();
        };
    }, []);

    // Load S3 Base URL
    useEffect(() => {
        getS3BaseUrl().then((url: string) => setS3Base(url));
    }, []);


    // --- HELPER: Resolve Stable URL ---
    const resolveAssetUrl = useCallback((asset: Asset) => {
        // 1. Optimistic/Fallback Local (V4 Fix: If local exists, use it!)
        if (asset.localUrl) {
            return asset.localUrl;
        }

        // 2. Already Full URL (HTTP/Blob) - IMPORTANT: Check this before S3 logic
        if (asset.url.startsWith('http') || asset.url.startsWith('blob:')) {
            return asset.url;
        }

        // 3. S3 Base Check (V3 Fix: Prevent broken relative URLs)
        if (!s3Base) {
            console.warn('[UploadsPanel] S3 base not loaded yet, returning empty');
            return ''; // Not ready yet
        }

        // 4. S3 Relative Key -> Full URL
        // Note: The S3 key might already include the path structure
        // Just prepend the base endpoint + bucket
        return `${s3Base}/${asset.url}`;
    }, [s3Base]);

    // --- DB Source (V5 Unification) ---
    const GET_PROJECT_ASSETS = `
      query GetProjectAssets($project_id: uuid!) {
        Voice_Studio_Asset(
          where: { project_id: { _eq: $project_id } }
          order_by: { created_at: desc }
        ) {
          id
          image_url
          video_url
          voice_url
          created_at
        }
      }
    `;

    // Helper: Map DB/Server shape to Asset Model
    const mapServerToAsset = (item: any): Asset => {
        // GenericGridPanel Logic Copy
        const imageRaw = (item.image_url && item.image_url.length > 0) ? item.image_url : null;
        const videoRaw = (item.video_url && item.video_url.length > 0) ? item.video_url : null;
        const voiceRaw = (item.voice_url && item.voice_url.length > 0) ? item.voice_url : null;

        let type = 'image';
        let rawUrl = null;

        if (videoRaw) {
            type = 'video';
            rawUrl = videoRaw;
        } else if (voiceRaw) {
            type = 'audio';
            rawUrl = voiceRaw;
        } else {
            type = 'image';
            rawUrl = imageRaw;
        }

        if (Array.isArray(rawUrl)) rawUrl = rawUrl[0];
        const url = typeof rawUrl === 'string' ? rawUrl : '';

        // Fallback name parsing if not explicit
        const name = item.name || (url ? (url.split('/').pop() || 'Asset') : item.id);

        return {
            clientId: item.id || url, // Stable ID preference
            id: item.id,
            url: url,
            name: name,
            type: type,
            created_at: item.created_at,
            status: 'ready' as const,
        };
    };

    // Helper: Merge Strategy (Optimistic + DB)
    const mergeAssets = (prev: Asset[], serverItems: Asset[]) => {
        const serverByUrl = new Map(serverItems.map(s => [s.url, s]));
        const serverById = new Map(
            serverItems.filter(s => s.id).map(s => [s.id as string, s])
        );

        // 1. Promote/Update Local Items
        const promoted = prev.map(p => {
            const hit = serverByUrl.get(p.url) || (p.id ? serverById.get(p.id) : undefined);

            if (!hit) {
                // Keep pending/uploading/error locally even if not on server yet
                if (p.status === 'uploading' || p.status === 'pending' || p.status === 'error') {
                    return p;
                }
                return p;
            }

            // Found on server -> Ready!

            // V4 Logic: Conditional Revoke
            const canResolveRemote = hit.url?.startsWith('http') || (!!s3Base && !!project?.id);

            if (canResolveRemote && p.localUrl) {
                revokeBlob(p.localUrl);
                return { ...p, ...hit, clientId: p.clientId, status: 'ready' as const, localUrl: undefined };
            } else {
                // Keep localUrl if can't resolve remote yet
                return { ...p, ...hit, clientId: p.clientId, status: 'ready' as const };
            }
        });

        // Refined Merge:
        const currentIds = new Set(promoted.map(a => a.id).filter(Boolean));
        const currentUrls = new Set(promoted.map(a => a.url));

        const newItems = serverItems.filter(s => {
            if (s.id && currentIds.has(s.id)) return false;
            if (currentUrls.has(s.url)) return false;
            return true;
        });

        const finalPromoted = promoted.filter(p => {
            if (p.status !== 'ready') return true; // Keep pending stuff

            const inServerById = p.id && serverById.has(p.id);
            const inServerByUrl = serverByUrl.has(p.url);

            return inServerById || inServerByUrl;
        });

        return [...finalPromoted, ...newItems];
    };

    // 1. DB Fetch Effect (Primary Source)
    useEffect(() => {
        if (!project?.id) return;

        const fetchDBAssets = async () => {
            try {
                const res = await executeGraphQL<any>({
                    query: GET_PROJECT_ASSETS,
                    variables: { project_id: project.id }
                });

                if (res.data?.Voice_Studio_Asset) {
                    const dbAssets = res.data.Voice_Studio_Asset.map(mapServerToAsset);
                    setAssets(prev => mergeAssets(prev, dbAssets));
                }
            } catch (e) {
                console.error("Failed to fetch DB assets for UpladsPanel", e);
            }
        };

        fetchDBAssets();
    }, [project?.id, refreshKey, s3Base]);


    // 2. Fallback Sync: project.image_url 
    const serverSig = useMemo(() => {
        const arr = project?.image_url || [];
        //  Uncomment this after testing {BATOL}

        return arr.map((x: any) => (x.id || x.url)).join('|');

    }, [project?.image_url]);

    useEffect(() => {
        if (!project?.image_url) return;
        const rawList = project.image_url as any[];

        //  Uncomment this after testing {BATOL}
        const fallbackAssets = rawList.map(item => ({
            clientId: item.id || item.url,
            id: item.id,
            url: item.url,
            name: item.name,
            type: item.type,
            size: item.size,
            created_at: item.created_at,
            status: 'ready' as const,
        }));

        setAssets(prev => mergeAssets(prev, fallbackAssets));
    }, [serverSig, s3Base, project?.id]);


    const [previewAsset, setPreviewAsset] = useState<Asset | null>(null);

    // Helpers
    const getFileIcon = (mimeType: string) => {
        if (!mimeType) return <File className="w-5 h-5 text-gray-400" />;
        if (mimeType.startsWith('image/')) return <ImageIcon className="w-5 h-5 text-blue-400" />;
        if (mimeType.startsWith('video/')) return <Video className="w-5 h-5 text-purple-400" />;
        if (mimeType.startsWith('audio/')) return <Music className="w-5 h-5 text-green-400" />;
        return <File className="w-5 h-5 text-gray-400" />;
    };

    const formatSize = (bytes?: number) => {
        if (!bytes) return '';
        const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB'];
        if (bytes === 0) return '0 Byte';
        const i = parseInt(Math.floor(Math.log(bytes) / Math.log(1024)).toString());
        return Math.round(bytes / Math.pow(1024, i)) + ' ' + sizes[i];
    };

    const handleManageAsset = async (clientId: string, action: 'delete' | 'rename', newNameValue?: string) => {
        if (action === 'delete') {
            if (!confirm('Are you sure you want to delete this asset?')) return;
            const toastId = toast.loading('Deleting...');
            try {
                // Optimistic Delete
                const item = assets.find(a => a.clientId === clientId);
                if (item) revokeBlob(item.localUrl); // Cleanup

                // Server-side Delete (DB)
                if (item?.id) {
                    await executeGraphQL({
                        query: DELETE_ASSET,
                        variables: { id: item.id }
                    });
                }

                const newAssets = assets.filter(a => a.clientId !== clientId);
                setAssets(newAssets);

                const serverSchemaList = newAssets
                    .filter(a => a.status === 'ready' || a.status === 'pending')
                    .map(({ localUrl, clientId, status, ...rest }) => rest);

                onAssetsUpdated?.(serverSchemaList);

                toast.success('Deleted', { id: toastId });
            } catch (e: any) {
                console.error("Delete failed:", e);
                toast.error('Failed to delete: ' + (e.message || 'Unknown error'), { id: toastId });
                // Revert optimistic update? (Optional, but safe to keep purely client-side if DB fail)
            }
        } else if (action === 'rename' && newNameValue) {
            const newAssets = assets.map(a =>
                a.clientId === clientId ? { ...a, name: newNameValue } : a
            );
            setAssets(newAssets);

            const serverSchemaList = newAssets
                .filter(a => a.status === 'ready' || a.status === 'pending')
                .map(({ localUrl, clientId, status, ...rest }) => rest);

            onAssetsUpdated?.(serverSchemaList);
            setRenamingAssetId(null);
            toast.success('Renamed');
        }
        setActiveMenuId(null);
    };

    const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
        if (!e.target.files || e.target.files.length === 0) return;

        const files = Array.from(e.target.files);
        setIsUploading(true);
        const toastId = toast.loading(`Uploading ${files.length} files...`);

        // 1. Create Optimistic Assets
        const newAssets = files.map(file => {
            const clientId = crypto.randomUUID();
            const localUrl = URL.createObjectURL(file);
            trackBlob(localUrl);
            return {
                clientId,
                id: undefined,
                url: localUrl,
                name: file.name,
                type: file.type,
                size: file.size,
                created_at: new Date().toISOString(),
                status: 'uploading' as const,
                localUrl: localUrl
            };
        });

        // Add all to UI immediately
        setAssets(prev => [...newAssets, ...prev]);

        // Helper: Upload Single File
        const uploadSingle = async (asset: Asset, file: File) => {
            return new Promise((resolve, reject) => {
                const formData = new FormData();
                formData.append('file', file);
                formData.append('project_id', project?.id || 'temp');

                const xhr = new XMLHttpRequest();
                xhr.open('POST', '/api/upload');

                xhr.upload.onprogress = (e) => {
                    if (e.lengthComputable) {
                        setAssets(prev => prev.map(a => 
                            a.clientId === asset.clientId 
                                ? { ...a, uploadLoadedBytes: e.loaded } 
                                : a
                        ));
                    }
                };

                xhr.onload = () => {
                    if (xhr.status >= 200 && xhr.status < 300) {
                        try {
                            const data = JSON.parse(xhr.responseText);
                            
                            if (data.warning || data.dbError) {
                                console.warn(`[${file.name}] Upload Warning:`, data.warning, data.dbError);
                            }

                            setAssets(prev => prev.map(a => {
                                if (a.clientId === asset.clientId) {
                                    return {
                                        ...a,
                                        id: data.id || a.id,
                                        url: data.url,
                                        created_at: data.created_at || a.created_at,
                                        status: 'pending' as const,
                                        uploadLoadedBytes: undefined
                                    };
                                }
                                return a;
                            }));
                            resolve(data);
                        } catch (err) {
                            reject(err);
                        }
                    } else {
                        let errorMessage = `Upload failed with status ${xhr.status}`;
                        try {
                            const errorData = JSON.parse(xhr.responseText);
                            errorMessage = errorData.error || errorData.message || errorMessage;
                        } catch (e) {}
                        
                        console.error(`[${file.name}] Failed:`, errorMessage);
                        setAssets(prev => prev.map(a => a.clientId === asset.clientId ? { ...a, status: 'error', uploadLoadedBytes: undefined } : a));
                        reject(new Error(errorMessage));
                    }
                };

                xhr.onerror = () => {
                    console.error(`[${file.name}] Failed: Network Error`);
                    setAssets(prev => prev.map(a => a.clientId === asset.clientId ? { ...a, status: 'error', uploadLoadedBytes: undefined } : a));
                    reject(new Error('Network Error'));
                };

                xhr.send(formData);
            });
        };

        // 2. Process All
        try {
            await Promise.all(newAssets.map((asset, i) => uploadSingle(asset, files[i])));

            toast.success('Batch upload complete', { id: toastId });

            // 3. Trigger DB Sync
            setRefreshKey(k => k + 1);

            // 4. Notify Parent 
            // We do a rough sync here, but `onAssetsUpdated` might not be robust for batch updates if called repeatedly.
            // Using a timeout/effect might be better, but let's do a single flush here if possible.
            // The assets state is async updated. We rely above on `setAssets`.
            // Let's rely on the user refreshing or useEffects for extensive sync, but trigger one callback.
            // Or actually, `onAssetsUpdated` is usually for updating the "Project JSON" blob.
            // If we use DB, this might be less critical.

        } catch (error) {
            toast.error('Some uploads failed', { id: toastId });
        } finally {
            setIsUploading(false);
            if (fileInputRef.current) fileInputRef.current.value = '';
        }
    };

    return (
        // <h1> Uploads Panel </h1>
        <div className={`h-full flex flex-col bg-transparent space-y-4 overflow-y-auto custom-scrollbar relative ${isHeadless ? 'p-0' : 'p-6'}`}>
            {/* Header - Hidden in Headless */}
            {!isHeadless && (
                <div className="flex items-center justify-between">
                    <div>
                        <h2 className="text-xl font-bold text-foreground">
                            المكتبة
                        </h2>
                        <p className="text-sm text-muted-foreground">
                            إدارة الملفات والأصول
                        </p>
                    </div>
                </div>
            )}

            {/* Tabs - Hidden in Headless */}
            {!isHeadless && (
                <div className="flex p-1 bg-muted/50 rounded-xl">
                    <button
                        onClick={() => setActiveTab('uploads')}
                        className={`flex-1 py-2 text-sm font-medium rounded-lg transition-all ${activeTab === 'uploads' ? 'bg-background shadow text-primary' : 'text-muted-foreground hover:text-foreground'}`}
                    >
                        الرفوعات
                    </button>
                    <button
                        onClick={() => setActiveTab('assets')}
                        className={`flex-1 py-2 text-sm font-medium rounded-lg transition-all ${activeTab === 'assets' ? 'bg-background shadow text-primary' : 'text-muted-foreground hover:text-foreground'}`}
                    >
                        الأصول
                    </button>
                </div>
            )}


            {activeTab === 'assets' ? (
                <div className="flex-1 -m-6 mt-0">
                    <GenericGridPanel title="الأصول" description="أصول المشروع الجاهزة" itemName="asset" projectId={project?.id} />
                </div>
            ) : (
                <>
                    {/* Upload Area */}
                    <div
                        onClick={() => !isUploading && fileInputRef.current?.click()}
                        className={`border border-dashed border-[studio-border] bg-[#03131F] rounded-xl p-5 flex flex-col items-center justify-center text-center transition-all cursor-pointer ${isUploading ? 'opacity-50 cursor-not-allowed' : 'hover:bg-[#03131F]/60 hover:border-[studio-border]'}`}
                    >
                        <input
                            type="file"
                            ref={fileInputRef}
                            onChange={handleFileSelect}
                            className="hidden"
                            accept="image/*,audio/*,video/*"
                            multiple // Supported!
                        />
                        <div className="p-3 bg-[studio-border]/50 rounded-full mb-1">
                            {isUploading ? <Loader2 className="w-6 h-6 text-studio-text animate-spin" /> : <UploadCloud className="w-6 h-6 text-studio-text" />}
                        </div>
                        <div className="space-y-1">
                            <p className="text-sm font-medium text-studio-text">
                                {isUploading ? 'جاري الرفع...' : 'اضغط للرفع'}
                            </p>
                            <p className="text-[10px] text-studio-text-muted">
                                صور، صوت، فيديو
                            </p>
                        </div>
                    </div>

                    {/* File List */}
                    <div className="space-y-3">
                        <h3 className="text-sm font-semibold text-studio-text-light dark:text-studio-text">
                            الملفات المرفوعة ({assets.length})
                        </h3>
                        <div className="space-y-2 pb-20">
                            {assets.length === 0 ? (
                                <p className="text-sm text-studio-text-light/50 dark:text-studio-text/50 text-center py-4">
                                    لا توجد ملفات مرفوعة
                                </p>
                            ) : (
                                assets.map((file) => {
                                    // Resolve URL safely
                                    const fullUrl = resolveAssetUrl(file);
                                    // V3/4: isReady if fullUrl is resolvable
                                    const isResolved = !!fullUrl;
                                    const isReady = isResolved && file.status !== 'uploading' && file.status !== 'error';

                                    return (
                                        <div
                                            key={file.clientId} // KPI: Stable Client Key
                                            draggable={isReady}
                                            onDragStart={(e) => {
                                                if (!isReady) {
                                                    e.preventDefault();
                                                    return;
                                                }
                                                const payload = JSON.stringify({
                                                    action: 'add',
                                                    url: fullUrl,
                                                    name: file.name,
                                                    type: file.type
                                                });
                                                e.dataTransfer.setData('application/json', payload);
                                                e.dataTransfer.setData('text/plain', payload);
                                                e.dataTransfer.effectAllowed = 'copy';
                                            }}
                                            onClick={() => {
                                                // [Mod] Click now only previews, does NOT add to timeline
                                                if (!isReady) return;
                                                setPreviewAsset(file);
                                            }}
                                            className={`flex items-center gap-3 p-2 bg-[studio-panel] rounded-lg border border-[studio-border]/30 group hover:border-[studio-border] transition-all relative ${isReady ? 'cursor-pointer active:scale-[0.98]' : 'opacity-70 cursor-wait'}`}
                                            style={{ zIndex: activeMenuId === file.clientId ? 50 : 1 }}
                                        >
                                            <div className="p-2 bg-[studio-bg] rounded-md relative shrink-0">
                                                {/* Status Indicator */}
                                                {file.status === 'uploading' && (
                                                    <div className="absolute inset-0 bg-black/50 flex items-center justify-center rounded-md">
                                                        <Loader2 className="w-3 h-3 animate-spin text-white" />
                                                    </div>
                                                )}
                                                {file.status === 'error' && (
                                                    <div className="absolute inset-0 bg-red-500/20 flex items-center justify-center rounded-md">
                                                        <X className="w-3 h-3 text-red-500" />
                                                    </div>
                                                )}
                                                {getFileIcon(file.type || '')}
                                            </div>

                                            {renamingAssetId === file.clientId ? (
                                                <div className="flex-1 flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                                                    <input
                                                        type="text"
                                                        value={newName}
                                                        onChange={(e) => setNewName(e.target.value)}
                                                        className="flex-1 bg-muted border border-border rounded px-2 py-1 text-sm text-foreground focus:outline-none focus:border-primary"
                                                        autoFocus
                                                    />
                                                    <button
                                                        onClick={(e) => { e.stopPropagation(); handleManageAsset(file.clientId, 'rename', newName); }}
                                                        className="p-1 text-green-500 hover:bg-green-500/10 rounded"
                                                    >
                                                        <Check className="w-4 h-4" />
                                                    </button>
                                                    <button
                                                        onClick={(e) => { e.stopPropagation(); setRenamingAssetId(null); }}
                                                        className="p-1 text-red-500 hover:bg-red-500/10 rounded"
                                                    >
                                                        <X className="w-4 h-4" />
                                                    </button>
                                                </div>
                                            ) : (
                                                <div className="flex-1 min-w-0">
                                                    <p className="text-[13px] font-medium text-studio-text truncate" title={file.name}>
                                                        {file.name}
                                                    </p>
                                                    <div className="flex items-center gap-2">
                                                        {file.status === 'uploading' && file.uploadLoadedBytes !== undefined ? (
                                                            <p className="text-[10px] text-studio-text-muted whitespace-nowrap">
                                                                {formatSize(file.uploadLoadedBytes)} / {formatSize(file.size || 0)}
                                                            </p>
                                                        ) : (
                                                            <p className="text-[10px] text-studio-text-muted">
                                                                {formatSize(file.size || 0)}
                                                            </p>
                                                        )}
                                                        {file.status === 'uploading' && <span className="text-[10px] text-studio-text">جاري الرفع...</span>}
                                                        {file.status === 'pending' && <span className="text-[10px] text-yellow-500/70">مزامنة...</span>}
                                                        {file.status === 'error' && <span className="text-[10px] text-red-500">فشل الرفع</span>}
                                                    </div>
                                                </div>
                                            )}

                                            {isReady && (
                                                <div className="relative flex items-center gap-1">
                                                    {/* [Mod] Add to Timeline Button */}
                                                    <button
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            if (file.type?.startsWith('image/') && onAddAsset) {
                                                                const img = new Image();
                                                                const src = fullUrl.startsWith('blob:') ? fullUrl : `/api/asset-proxy?url=${encodeURIComponent(fullUrl)}`;
                                                                img.src = src;
                                                                img.onload = () => onAddAsset({ ...file, url: fullUrl, width: img.naturalWidth, height: img.naturalHeight });
                                                                img.onerror = () => onAddAsset({ ...file, url: fullUrl });
                                                            } else if (onAddAsset) {
                                                                onAddAsset({ ...file, url: fullUrl });
                                                            }
                                                        }}
                                                        className="p-2 bg-primary/10 text-primary hover:bg-primary hover:text-white rounded-full transition-colors mr-1"
                                                        title="Add to Timeline"
                                                    >
                                                        <Plus className="w-4 h-4" />
                                                    </button>

                                                    <button
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            setActiveMenuId(activeMenuId === file.clientId ? null : file.clientId);
                                                        }}
                                                        className="p-2 text-studio-text-light/70 dark:text-studio-text/70 hover:text-studio-text-light dark:hover:text-studio-text hover:bg-black/5 dark:hover:bg-white/5 rounded-full transition-colors"
                                                    >
                                                        <MoreVertical className="w-4 h-4" />
                                                    </button>

                                                    {activeMenuId === file.clientId && (
                                                        <>
                                                            <div
                                                                className="fixed inset-0 z-40"
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    setActiveMenuId(null);
                                                                }}
                                                            />
                                                            <div className="absolute end-0 top-full mt-1 w-32 bg-studio-panel-light dark:bg-studio-panel border border-studio-border-light dark:border-studio-border rounded-lg shadow-lg z-50 overflow-hidden">
                                                                <button
                                                                    onClick={(e) => {
                                                                        e.stopPropagation();
                                                                        setRenamingAssetId(file.clientId);
                                                                        setNewName(file.name);
                                                                        setActiveMenuId(null);
                                                                    }}
                                                                    className="w-full text-start px-3 py-2 text-sm text-studio-text-light dark:text-studio-text hover:bg-black/5 dark:hover:bg-white/5 flex items-center gap-2"
                                                                >
                                                                    <Edit2 className="w-3 h-3" /> إعادة تسمية
                                                                </button>
                                                                <button
                                                                    onClick={(e) => {
                                                                        e.stopPropagation();
                                                                        if (confirm('هل أنت متأكد من حذف هذا الملف؟')) {
                                                                            handleManageAsset(file.clientId, 'delete');
                                                                        }
                                                                        setActiveMenuId(null);
                                                                    }}
                                                                    className="w-full text-start px-3 py-2 text-sm text-red-500 hover:bg-red-500/10 flex items-center gap-2"
                                                                >
                                                                    <Trash2 className="w-3 h-3" /> حذف
                                                                </button>
                                                            </div>
                                                        </>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    );
                                })
                            )}
                        </div>
                    </div>
                </>
            )}


            {/* Preview Modal */}
            {
                previewAsset && typeof document !== 'undefined' && createPortal(
                    <div
                        className="fixed inset-0 z-[9999] bg-black/80 flex items-center justify-center p-4 backdrop-blur-sm"
                        onClick={() => setPreviewAsset(null)}
                    >
                        <div
                            className="bg-studio-panel-light dark:bg-studio-panel rounded-xl overflow-hidden w-full max-w-3xl max-h-[90vh] flex flex-col shadow-2xl relative mx-4 animate-in fade-in zoom-in duration-200"
                            onClick={(e) => e.stopPropagation()}
                        >
                            <div className="flex items-center justify-between p-4 border-b border-studio-border-light dark:border-studio-border">
                                <h3 className="font-medium text-studio-text-light dark:text-studio-text truncate max-w-md">
                                    {previewAsset.name}
                                </h3>
                                <button
                                    onClick={() => setPreviewAsset(null)}
                                    className="p-1 hover:bg-black/5 dark:hover:bg-white/5 rounded-full transition-colors"
                                >
                                    <X className="w-6 h-6 text-studio-text-light dark:text-studio-text" />
                                </button>
                            </div>
                            <div className="p-8 flex-1 overflow-auto flex items-center justify-center bg-black/5 dark:bg-black/20 min-h-[400px]">
                                {(() => {
                                    const url = resolveAssetUrl(previewAsset);
                                    const proxyUrl = url.startsWith('blob:') ? url : `/api/asset-proxy?url=${encodeURIComponent(url)}`;

                                    if (previewAsset.type?.startsWith('image/')) {
                                        return (
                                            <img
                                                src={proxyUrl}
                                                alt={previewAsset.name}
                                                className="max-w-full max-h-[70vh] object-contain rounded"
                                            />
                                        );
                                    }
                                    if (previewAsset.type?.startsWith('video/')) {
                                        return (
                                            <video
                                                src={proxyUrl}
                                                controls
                                                className="max-w-full max-h-[70vh] rounded"
                                            />
                                        );
                                    }
                                    if (previewAsset.type?.startsWith('audio/')) {
                                        return (
                                            <div className="w-full max-w-md flex flex-col items-center gap-4">
                                                <div className="w-20 h-20 bg-purple-500/20 rounded-full flex items-center justify-center">
                                                    <Music className="w-10 h-10 text-purple-500" />
                                                </div>
                                                <audio
                                                    src={proxyUrl}
                                                    controls
                                                    className="w-full"
                                                />
                                            </div>
                                        );
                                    }
                                    return (
                                        <div className="flex flex-col items-center gap-2 text-studio-text-light/50 dark:text-studio-text/50">
                                            <File className="w-16 h-16" />
                                            <p>Preview not available</p>
                                        </div>
                                    );
                                })()}
                            </div>
                        </div>
                    </div>,
                    document.body
                )
            }
        </div >
    );
};

export default UploadsPanel;
