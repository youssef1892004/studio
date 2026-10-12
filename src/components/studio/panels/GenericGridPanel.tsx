import React, { useState, useEffect } from 'react';
import { Folder, Film, Image as ImageIcon, Music, Plus, ArrowLeft, Trash2 } from 'lucide-react';
import { executeGraphQL, DELETE_ASSET } from '../../../lib/graphql';
import toast from 'react-hot-toast';
import { useVideoThumbnail } from '../hooks/useVideoThumbnail';

interface Asset {
    id: string;
    name: string;
    type: 'video' | 'image' | 'audio';
    url?: string;
}

interface GenericGridPanelProps {
    title: string;
    description: string;
    itemName: string;
    items?: Asset[];
    projectId?: string;
}

interface FolderItem {
    id: string;
    name: string;
    type: 'video' | 'image' | 'audio' | 'mixed';
    assets: Asset[];
}

const GridVideoThumbnail: React.FC<{ url: string; name: string }> = ({ url, name }) => {
    const thumbUrl = useVideoThumbnail(url);
    if (thumbUrl) return <img src={thumbUrl} alt={name} className="w-full h-full object-cover" />;
    return (
        <div className="w-full h-full flex items-center justify-center fallback bg-white/5">
            <Film className="w-8 h-8 text-white/20" />
        </div>
    );
};

const GenericGridPanel: React.FC<GenericGridPanelProps> = ({ title, description, itemName, items: initialItems = [], projectId }) => {
    const [folders, setFolders] = useState<FolderItem[]>([
        { id: 'videos',  name: 'Videos',        type: 'video', assets: [] },
        { id: 'images',  name: 'Images',         type: 'image', assets: [] },
        { id: 'audio',   name: 'Audio',          type: 'audio', assets: [] },
        { id: 'legacy',  name: 'Legacy Voices',  type: 'mixed', assets: [] },
    ]);

    const [activeFolderId, setActiveFolderId] = useState<string | null>(null);
    const [dbItems, setDbItems] = useState<Asset[]>([]);

    useEffect(() => {
        if (!projectId) return;
        const fetchAssets = async () => {
            try {
                const { executeGraphQL, GET_ASSETS } = await import('../../../lib/graphql');
                const data = await executeGraphQL<any>({ query: GET_ASSETS, variables: { project_id: projectId } });
                if (data.data?.Voice_Studio_Asset) {
                    const mapped = data.data.Voice_Studio_Asset.map((a: any) => {
                        const imageRaw = (a.image_url && a.image_url.length > 0) ? a.image_url : null;
                        const videoRaw = (a.video_url && a.video_url.length > 0) ? a.video_url : null;
                        const voiceRaw = (a.voice_url && a.voice_url.length > 0) ? a.voice_url : null;
                        let type = 'image', rawUrl = null;
                        if (videoRaw)      { type = 'video'; rawUrl = videoRaw; }
                        else if (voiceRaw) { type = 'audio'; rawUrl = voiceRaw; }
                        else               { type = 'image'; rawUrl = imageRaw; }
                        if (Array.isArray(rawUrl)) rawUrl = rawUrl[0];
                        const url = typeof rawUrl === 'string' ? rawUrl : '';
                        const name = url ? (url.split('/').pop() || 'Asset') : 'Asset';
                        return { id: a.id, name, type, url };
                    });
                    setDbItems(mapped);
                }
            } catch (e) {
                console.error('Failed to fetch assets', e);
            }
        };
        fetchAssets();
        const handleRefresh = () => fetchAssets();
        window.addEventListener('project-assets-updated', handleRefresh);
        return () => {
            window.removeEventListener('project-assets-updated', handleRefresh);
        };
    }, [projectId]);

    const items = [...initialItems, ...dbItems];

    const getFolderAssets = (folderId: string) => {
        const folder = folders.find(f => f.id === folderId);
        if (!folder || folder.id === 'legacy' || folder.type === 'mixed') return [];
        return items.filter(item =>
            folder.type === 'video' ? item.type === 'video' :
            folder.type === 'image' ? item.type === 'image' :
            folder.type === 'audio' ? item.type === 'audio' : false
        );
    };

    const handleAddFolder = () => {
        const name = prompt('Enter folder name:');
        if (name) setFolders([...folders, { id: `custom-${Date.now()}`, name, type: 'mixed', assets: [] }]);
    };

    const activeFolder = folders.find(f => f.id === activeFolderId);
    const displayedAssets = activeFolderId ? getFolderAssets(activeFolderId) : [];

    const handleDelete = async (assetId: string) => {
        if (!confirm('Are you sure you want to delete this asset?')) return;
        const toastId = toast.loading('Deleting...');
        try {
            await executeGraphQL({ query: DELETE_ASSET, variables: { id: assetId } });
            setDbItems(prev => prev.filter(i => i.id !== assetId));
            toast.success('Deleted', { id: toastId });
        } catch (e: any) {
            toast.error('Failed to delete: ' + (e.message || 'Unknown'), { id: toastId });
        }
    };

    // Folder icon colours via Tailwind text utilities
    const folderIconClass = (type: string) => {
        if (type === 'video') return 'text-blue-400';
        if (type === 'image') return 'text-green-400';
        if (type === 'audio') return 'text-orange-400';
        return 'text-sky-400';
    };

    return (
        <div className="h-full flex flex-col p-6 space-y-6 overflow-y-auto custom-scrollbar bg-studio-panel text-white">

            {/* Header */}
            <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                    {activeFolder && (
                        <button
                            onClick={() => setActiveFolderId(null)}
                            className="p-2 rounded-lg border border-studio-ui-border bg-studio-bg hover:bg-white/5 transition-colors"
                        >
                            <ArrowLeft className="w-5 h-5 text-white" />
                        </button>
                    )}
                    <div>
                        <h2 className="text-xl font-bold text-white">{activeFolder ? activeFolder.name : title}</h2>
                        <p className="text-sm text-white/50">
                            {activeFolder ? `${displayedAssets.length} items` : description}
                        </p>
                    </div>
                </div>
                {!activeFolderId && (
                    <button
                        onClick={handleAddFolder}
                        className="p-2 rounded-lg bg-studio-bg border border-studio-ui-border hover:bg-white/5 transition-colors"
                    >
                        <Plus className="w-5 h-5 text-white" />
                    </button>
                )}
            </div>

            {/* Folders View */}
            {!activeFolderId && (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                    {folders.map(folder => (
                        <div
                            key={folder.id}
                            onClick={() => setActiveFolderId(folder.id)}
                            className="group p-4 rounded-xl transition-all cursor-pointer flex flex-col items-center justify-center gap-4 aspect-square bg-studio-bg border border-studio-ui-border hover:border-white/70"
                        >
                            {folder.type === 'video' && <Film      className={`w-10 h-10 ${folderIconClass('video')}`} strokeWidth={1.5} />}
                            {folder.type === 'image' && <ImageIcon  className={`w-10 h-10 ${folderIconClass('image')}`} strokeWidth={1.5} />}
                            {folder.type === 'audio' && <Music      className={`w-10 h-10 ${folderIconClass('audio')}`} strokeWidth={1.5} />}
                            {folder.type === 'mixed' && <Folder     className={`w-10 h-10 ${folderIconClass('mixed')}`} strokeWidth={1.5} />}
                            <span className="font-semibold text-white text-center text-sm tracking-wide">{folder.name}</span>
                            <span className="text-[11px] text-white/45">{getFolderAssets(folder.id).length} items</span>
                        </div>
                    ))}
                </div>
            )}

            {/* Assets View */}
            {activeFolderId && (
                <>
                    {displayedAssets.length === 0 ? (
                        <div className="flex flex-col items-center justify-center py-20 text-white/30">
                            <Folder className="w-12 h-12 mb-4 opacity-20" />
                            <p>No assets in this folder yet</p>
                        </div>
                    ) : (
                        <div className="grid grid-cols-2 gap-4">
                            {displayedAssets.map((item, i) => (
                                <div
                                    key={item.id || i}
                                    draggable={!!item.url}
                                    onDragStart={(e) => {
                                        if (!item.url) { e.preventDefault(); return; }
                                        const payload = JSON.stringify({ action: 'add', id: item.id, name: item.name, type: item.type, url: item.url });
                                        e.dataTransfer.setData('application/json', payload);
                                        e.dataTransfer.setData('text/plain', payload);
                                        e.dataTransfer.effectAllowed = 'copy';
                                    }}
                                    className="group relative aspect-square rounded-xl overflow-hidden transition-all cursor-move bg-studio-bg border border-studio-ui-border hover:border-white/50"
                                >
                                    {item.type === 'image' && item.url ? (
                                        <img
                                            src={`/api/asset-proxy?url=${encodeURIComponent(item.url)}`}
                                            alt={item.name}
                                            className="w-full h-full object-cover"
                                            onError={(e) => { e.currentTarget.style.display = 'none'; e.currentTarget.parentElement?.querySelector('.fallback')?.classList.remove('hidden'); }}
                                        />
                                    ) : item.type === 'video' && item.url ? (
                                        <GridVideoThumbnail url={item.url} name={item.name} />
                                    ) : (
                                        <div className="w-full h-full flex items-center justify-center fallback bg-white/5">
                                            {item.type === 'audio'
                                                ? <Music className="w-8 h-8 text-white/20" />
                                                : <div className="w-8 h-8 rounded-full bg-white/10" />
                                            }
                                        </div>
                                    )}
                                    <div className="absolute inset-x-0 bottom-0 p-2 bg-studio-bg/85 backdrop-blur-sm translate-y-full group-hover:translate-y-0 transition-transform flex items-center justify-between">
                                        <p className="text-xs text-white truncate flex-1">{item.name}</p>
                                        <button
                                            onClick={(e) => { e.stopPropagation(); handleDelete(item.id); }}
                                            className="p-1.5 rounded-full text-red-400 hover:text-red-300 hover:bg-white/10 transition-colors"
                                        >
                                            <Trash2 className="w-4 h-4" />
                                        </button>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </>
            )}
        </div>
    );
};

export default GenericGridPanel;
