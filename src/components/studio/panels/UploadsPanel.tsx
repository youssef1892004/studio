import React, { useRef, useState, useEffect, useCallback, useMemo } from 'react';
import { getS3BaseUrl } from '../../../lib/s3-url-action';
import { createPortal } from 'react-dom';
import { UploadCloud, File, MoreVertical, Loader2, Image as ImageIcon, Music, Video, Trash2, Edit2, X, Check } from 'lucide-react';
import toast from 'react-hot-toast';
import GenericGridPanel from './GenericGridPanel';

interface UploadsPanelProps {
    project?: any;
    onAssetsUpdated?: (newAssets: any[]) => void;
    onAddAsset?: (file: { url: string; width?: number; height?: number; type: string }) => void;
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
}

const UploadsPanel: React.FC<UploadsPanelProps> = ({ project, onAssetsUpdated, onAddAsset }) => {
    const fileInputRef = useRef<HTMLInputElement>(null);
    const [isUploading, setIsUploading] = useState(false);
    const [activeMenuId, setActiveMenuId] = useState<string | null>(null);
    const [renamingAssetId, setRenamingAssetId] = useState<string | null>(null);
    const [newName, setNewName] = useState('');
    const [activeTab, setActiveTab] = useState<'uploads' | 'assets'>('uploads');

    const [assets, setAssets] = useState<Asset[]>([]);
    const [s3Base, setS3Base] = useState<string>('');

    // --- Blob Management (V3 Fix) ---
    const blobUrlsRef = useRef<Set<string>>(new Set());

    const trackBlob = (url?: string) => {
        if (url?.startsWith('blob:')) blobUrlsRef.current.add(url);
    };

    const revokeBlob = (url?: string) => {
        if (!url?.startsWith('blob:')) return;
        if (blobUrlsRef.current.has(url)) {
            URL.revokeObjectURL(url);
            blobUrlsRef.current.delete(url);
        }
    };

    // Cleanup on unmount
    useEffect(() => {
        return () => {
            for (const url of blobUrlsRef.current) URL.revokeObjectURL(url);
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
        // This covers simple 'uploading' stats AND 'ready' items that kept localUrl because remote wasn't resolvable yet.
        if (asset.localUrl) {
            return asset.localUrl;
        }

        // 2. Already Full URL (HTTP/Blob)
        if (asset.url.startsWith('http') || asset.url.startsWith('blob:')) {
            return asset.url;
        }

        // 3. S3 Base Check (V3 Fix: Prevent broken relative URLs)
        if (!s3Base) {
            return ''; // Not ready yet
        }

        // 4. S3 Relative Key -> Full URL
        if (project?.id) {
            return `${s3Base}/${project.id}/${asset.url}`;
        }

        // 5. Fallback
        return asset.url;
    }, [s3Base, project?.id]);

    // --- SYNC STRATEGY: Strict Server Truth (V3 + V4 Fixes) ---

    // V4 Optimization: Signature to prevent re-runs on identical ref
    const serverSig = useMemo(() => {
        const arr = project?.image_url || [];
        return arr.map((x: any) => (x.id || x.url)).join('|');
    }, [project?.image_url]);

    useEffect(() => {
        if (!project?.image_url) return;

        setAssets(prev => {
            const serverRaw = project.image_url as any[];

            const serverAssets: Asset[] = serverRaw.map(item => ({
                clientId: item.id || item.url,
                id: item.id,
                url: item.url,
                name: item.name,
                type: item.type,
                size: item.size,
                created_at: item.created_at,
                status: 'ready',
            }));

            const serverByUrl = new Map(serverAssets.map(s => [s.url, s]));
            const serverById = new Map(
                serverAssets.filter(s => s.id).map(s => [s.id as string, s])
            );

            // 1) Promote pending/uploading/error ONLY if found on server
            const promoted = prev.map(p => {
                if (p.status !== 'pending' && p.status !== 'uploading' && p.status !== 'error') return p;

                const hit = serverByUrl.get(p.url) || (p.id ? serverById.get(p.id) : undefined);
                if (!hit) return p; // Still waiting

                // Found on server -> Ready!

                // V4 Fix: Only revoke local if we can resolve remote
                // If S3 base not ready, resolveAssetUrl returns '' for remote, so we'd have a blank image if we revoked now.
                const canResolveRemote = hit.url?.startsWith('http') || (!!s3Base && !!project?.id);

                if (canResolveRemote) {
                    revokeBlob(p.localUrl); // Safe to switch
                    return {
                        ...p,
                        ...hit,
                        clientId: p.clientId,
                        status: 'ready' as const,
                        localUrl: undefined,
                    };
                } else {
                    // Not resolvable yet, but logically matched. 
                    // Mark ready (so we stop checking sync?), but KEEP localUrl for visual continuity
                    return {
                        ...p,
                        ...hit,
                        clientId: p.clientId,
                        status: 'ready' as const,
                        // localUrl kept! resolveAssetUrl will use it.
                    };
                }
            });

            const serverIdSet = new Set(serverAssets.map(s => s.id).filter(Boolean));
            const serverUrlSet = new Set(serverAssets.map(s => s.url));

            const keptFromLocal = promoted.filter(p => {
                // Keep if transient
                if (p.status === 'uploading' || p.status === 'pending' || p.status === 'error') return true;

                // Keep if matched (to preserve clientId)
                const matchesServer = serverUrlSet.has(p.url) || (p.id && serverIdSet.has(p.id));
                return matchesServer;
            });

            const keptUrls = new Set(keptFromLocal.map(a => a.url));
            const keptIds = new Set(keptFromLocal.map(a => a.id).filter(Boolean) as string[]);

            const newServerItems = serverAssets.filter(s =>
                !keptUrls.has(s.url) && (!s.id || !keptIds.has(s.id))
            );

            return [...keptFromLocal, ...newServerItems];
        });
    }, [serverSig, s3Base, project?.id]); // V4: Use signature + env deps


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

                const newAssets = assets.filter(a => a.clientId !== clientId);
                setAssets(newAssets);

                const serverSchemaList = newAssets
                    .filter(a => a.status === 'ready' || a.status === 'pending')
                    .map(({ localUrl, clientId, status, ...rest }) => rest);

                onAssetsUpdated?.(serverSchemaList);
                toast.success('Deleted', { id: toastId });
            } catch (e) {
                toast.error('Failed to delete', { id: toastId });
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

        const file = e.target.files[0];
        setIsUploading(true);
        const toastId = toast.loading('Uploading...');

        // 1. Create Optimistic Asset with Client ID
        const clientId = crypto.randomUUID();
        const localUrl = URL.createObjectURL(file);
        trackBlob(localUrl); // Track immediately

        const optimisticAsset: Asset = {
            clientId,
            id: undefined,
            url: localUrl,
            name: file.name,
            type: file.type,
            size: file.size,
            created_at: new Date().toISOString(),
            status: 'uploading',
            localUrl: localUrl
        };

        // 2. Insert into State Immediately
        setAssets(prev => [optimisticAsset, ...prev]);

        try {
            // 3. Upload
            const formData = new FormData();
            formData.append('file', file);
            formData.append('project_id', project?.id || 'temp');

            const res = await fetch('/api/upload', {
                method: 'POST',
                body: formData
            });

            if (!res.ok) throw new Error('Upload failed');

            const data = await res.json();

            // 4. Update on Success (Mark PENDING)
            setAssets(prev => {
                const updatedList = prev.map(a => {
                    if (a.clientId === clientId) {
                        return {
                            ...a,
                            id: data.id || a.id,
                            url: data.url, // Server Key
                            status: 'pending' as const, // Waiting for project.image_url sync
                        };
                    }
                    return a;
                });

                // V4 Fix: Only send ready/pending to parent to avoid leaks
                const cleanListForParent = updatedList
                    .filter(a => a.status === 'ready' || a.status === 'pending')
                    .map(({ localUrl, status, clientId, ...rest }) => rest);

                onAssetsUpdated?.(cleanListForParent);

                return updatedList;
            });

            toast.success('Uploaded successfully', { id: toastId });

        } catch (error) {
            console.error(error);
            toast.error('Upload failed', { id: toastId });
            setAssets(prev => prev.map(a => a.clientId === clientId ? { ...a, status: 'error' } : a));
        } finally {
            setIsUploading(false);
            if (fileInputRef.current) fileInputRef.current.value = '';
        }
    };

    return (
        <div className="h-full flex flex-col bg-card p-6 space-y-6 overflow-y-auto custom-scrollbar relative">
            {/* Header */}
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

            {/* Tabs */}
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

            {activeTab === 'assets' ? (
                <div className="flex-1 -m-6 mt-0">
                    <GenericGridPanel title="الأصول" description="أصول المشروع الجاهزة" itemName="asset" projectId={project?.id} />
                </div>
            ) : (
                <>
                    {/* Upload Area */}
                    <div
                        onClick={() => !isUploading && fileInputRef.current?.click()}
                        className={`border-2 border-dashed border-border rounded-xl p-8 flex flex-col items-center justify-center text-center transition-all cursor-pointer ${isUploading ? 'opacity-50 cursor-not-allowed' : 'hover:bg-muted/50 hover:border-primary'}`}
                    >
                        <input
                            type="file"
                            ref={fileInputRef}
                            onChange={handleFileSelect}
                            className="hidden"
                            accept="image/*,audio/*,video/*"
                        />
                        <div className="p-3 bg-primary/10 rounded-full mb-3">
                            {isUploading ? <Loader2 className="w-6 h-6 text-primary animate-spin" /> : <UploadCloud className="w-6 h-6 text-primary" />}
                        </div>
                        <p className="text-sm font-medium text-foreground">
                            {isUploading ? 'جاري الرفع...' : 'اضغط للرفع'}
                        </p>
                        <p className="text-xs text-muted-foreground mt-1">
                            صور، صوت، فيديو (بحد أقصى 50 ميجا)
                        </p>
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
                                                e.dataTransfer.setData('application/json', JSON.stringify({
                                                    action: 'add',
                                                    url: fullUrl,
                                                    name: file.name,
                                                    type: file.type
                                                }));
                                                e.dataTransfer.effectAllowed = 'copy';
                                            }}
                                            onClick={() => {
                                                if (!isReady) return;

                                                if (file.type?.startsWith('image/') && onAddAsset) {
                                                    const img = new Image();
                                                    // For blobs, direct. For remotes, proxy.
                                                    const src = fullUrl.startsWith('blob:') ? fullUrl : `/api/asset-proxy?url=${encodeURIComponent(fullUrl)}`;

                                                    img.src = src;
                                                    img.onload = () => {
                                                        onAddAsset({ ...file, url: fullUrl, width: img.naturalWidth, height: img.naturalHeight });
                                                    };
                                                    img.onerror = () => {
                                                        onAddAsset({ ...file, url: fullUrl }); // Fallback
                                                    };
                                                } else if (onAddAsset) {
                                                    onAddAsset({ ...file, url: fullUrl });
                                                } else {
                                                    setPreviewAsset(file);
                                                }
                                            }}
                                            className={`flex items-center gap-3 p-3 bg-muted rounded-lg border border-border group hover:border-primary/50 transition-colors relative ${isReady ? 'cursor-pointer active:scale-[0.98]' : 'opacity-70 cursor-wait'}`}
                                            style={{ zIndex: activeMenuId === file.clientId ? 50 : 1 }}
                                        >
                                            <div className="p-2 bg-black/5 dark:bg-white/5 rounded-lg relative">
                                                {/* Status Indicator */}
                                                {file.status === 'uploading' && (
                                                    <div className="absolute inset-0 bg-background/50 flex items-center justify-center rounded-lg">
                                                        <Loader2 className="w-3 h-3 animate-spin text-primary" />
                                                    </div>
                                                )}
                                                {file.status === 'error' && (
                                                    <div className="absolute inset-0 bg-red-500/20 flex items-center justify-center rounded-lg">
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
                                                    <p className="text-sm font-medium text-foreground truncate" title={file.name}>
                                                        {file.name}
                                                    </p>
                                                    <p className="text-xs text-muted-foreground">
                                                        {formatSize(file.size || 0)}
                                                    </p>
                                                    {file.status === 'uploading' && <span className="text-[10px] text-primary">جاري الرفع...</span>}
                                                    {file.status === 'pending' && <span className="text-[10px] text-yellow-500/70">مزامنة...</span>}
                                                    {file.status === 'error' && <span className="text-[10px] text-red-500">فشل الرفع</span>}
                                                </div>
                                            )}

                                            {isReady && (
                                                <div className="relative">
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
            {previewAsset && typeof document !== 'undefined' && createPortal(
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
            )}
        </div>
    );
};

export default UploadsPanel;
