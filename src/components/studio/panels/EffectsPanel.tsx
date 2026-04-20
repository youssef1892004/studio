import React, { useState, useEffect, useRef } from 'react';
import { Music, Play, Pause, Search, Plus, Loader2 } from 'lucide-react';
import { executeGraphQL, GET_EFFECTS, INSERT_EFFECTS_MUTATION } from '../../../lib/graphql';
import toast from 'react-hot-toast';

interface EffectAsset {
    id: string;
    name: string;
    kind: string;
    cdn_url?: string; // Prefer this
    s3_key?: string; // Fallback
    duration_ms?: number;
    tags?: string[];
    created_at?: string;
}

type SortOrder = 'newest' | 'oldest' | 'az';

const EffectsPanel: React.FC = () => {
    const [effects, setEffects] = useState<EffectAsset[]>([]);
    const [loading, setLoading] = useState(true);
    const [searchQuery, setSearchQuery] = useState('');
    const [playingId, setPlayingId] = useState<string | null>(null);
    const audioRef = useRef<HTMLAudioElement | null>(null);

    // Upload State
    const [isUploading, setIsUploading] = useState(false);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const [isAdminMode, setIsAdminMode] = useState(false);

    const [sortOrder, setSortOrder] = useState<SortOrder>('newest');

    const [page, setPage] = useState(1);
    const ITEMS_PER_PAGE = 20;

    useEffect(() => {
        setPage(1);
    }, [searchQuery, sortOrder]);

    useEffect(() => {
        const fetchEffects = async () => {
            try {
                const data = await executeGraphQL<any>({ query: GET_EFFECTS });
                if (data.data?.Voice_Studio_effects) {
                    setEffects(data.data.Voice_Studio_effects);
                }
            } catch (e) {
                console.error("Failed to fetch effects", e);
                toast.error("Failed to load sound effects");
            } finally {
                setLoading(false);
            }
        };
        fetchEffects();
    }, []);

    const togglePlay = (url: string, id: string) => {
        if (playingId === id) {
            audioRef.current?.pause();
            setPlayingId(null);
        } else {
            if (audioRef.current) {
                audioRef.current.pause();
            }
            const audio = new Audio(url);
            audio.onended = () => setPlayingId(null);
            audio.play().catch(e => console.error("Playback failed", e));
            audioRef.current = audio;
            setPlayingId(id);
        }
    };

    // Cleanup audio on unmount
    useEffect(() => {
        return () => {
            if (audioRef.current) {
                audioRef.current.pause();
            }
        };
    }, []);

    const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        if (!e.target.files?.length) return;
        const files = Array.from(e.target.files);
        setIsUploading(true);
        const toastId = toast.loading(`Uploading ${files.length} effects...`);

        try {
            for (const file of files) {
                // 1. Get Duration
                const duration = await new Promise<number>((resolve) => {
                    const audio = new Audio(URL.createObjectURL(file));
                    audio.onloadedmetadata = () => resolve(audio.duration * 1000); // ms
                    audio.onerror = () => resolve(0);
                });

                // 2. Upload to S3
                const formData = new FormData();
                formData.append('file', file);
                formData.append('project_id', 'global_effects'); // Special folder

                const uploadRes = await fetch('/api/upload', {
                    method: 'POST',
                    body: formData
                });

                if (!uploadRes.ok) throw new Error('Upload failed');
                const uploadData = await uploadRes.json();

                // 3. Insert into DB
                const variables = {
                    name: file.name.replace(/\.[^/.]+$/, ""), // Remove extension
                    kind: 'sfx', // Default kind
                    s3_bucket: uploadData.bucket,
                    s3_key: uploadData.key,
                    cdn_url: uploadData.url,
                    mime_type: file.type,
                    file_ext: file.name.split('.').pop(),
                    size_bytes: file.size,
                    duration_ms: Math.round(duration),
                    is_public: true,
                    created_by: 'admin' // Or current user if available
                };

                await executeGraphQL({
                    query: INSERT_EFFECTS_MUTATION,
                    variables
                });
            }

            toast.success('Effects uploaded!', { id: toastId });
            // Refresh
            const data = await executeGraphQL<any>({ query: GET_EFFECTS });
            if (data.data?.Voice_Studio_effects) {
                setEffects(data.data.Voice_Studio_effects);
            }
        } catch (error) {
            console.error(error);
            toast.error('Failed to upload effects', { id: toastId });
        } finally {
            setIsUploading(false);
            if (fileInputRef.current) fileInputRef.current.value = '';
        }
    };

    const filteredEffects = effects
        .filter(effect =>
            effect.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
            effect.tags?.some(tag => tag.toLowerCase().includes(searchQuery.toLowerCase()))
        )
        .sort((a, b) => {
            if (sortOrder === 'newest') {
                return new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime();
            } else if (sortOrder === 'oldest') {
                return new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime();
            } else if (sortOrder === 'az') {
                return a.name.localeCompare(b.name);
            }
            return 0;
        });

    const displayedEffects = filteredEffects.slice(0, page * ITEMS_PER_PAGE);

    const getUrl = (effect: EffectAsset) => {
        // Return valid URL or fallback
        return effect.cdn_url || (effect.s3_key ? `https://pub-2f782c5e53304a08af7e201c107be618.r2.dev/${effect.s3_key}` : '');
    };

    const cycleSort = () => {
        setSortOrder(prev => {
            if (prev === 'newest') return 'oldest';
            if (prev === 'oldest') return 'az';
            return 'newest';
        });
    };

    const getSortIcon = () => {
        // We can reuse Lucide icons, simple text, or custom logic
        // Let's use text for clarity + icon
        return <div className="flex items-center gap-1 text-xs font-semibold text-studio-text">
            {sortOrder === 'newest' && <span>Newest</span>}
            {sortOrder === 'oldest' && <span>Oldest</span>}
            {sortOrder === 'az' && <span>A-Z</span>}
        </div>
    };

    return (
        <div className="h-full flex flex-col bg-[studio-bg] text-studio-text overflow-hidden">
            {/* Header */}
            <div className="p-4 pb-2 space-y-4">
                <div className="flex items-center justify-between">
                    <div>
                        <h2
                            className="text-xl font-bold text-studio-text cursor-pointer select-none"
                            onDoubleClick={() => {
                                setIsAdminMode(prev => {
                                    const newState = !prev;
                                    toast(newState ? "Admin Upload Mode: ON" : "Admin Upload Mode: OFF", { icon: newState ? '🔓' : '🔒' });
                                    return newState;
                                });
                            }}
                            title="Double click to toggle Admin Upload"
                        >
                            Sound Effects
                        </h2>
                        <p className="text-sm text-studio-text-muted">Drag and drop sounds to your timeline</p>
                    </div>
                    {isAdminMode && (
                        <button
                            onClick={() => fileInputRef.current?.click()}
                            disabled={isUploading}
                            className="p-2 bg-[studio-border] text-studio-text rounded-full hover:bg-[studio-border]/80 transition-colors disabled:opacity-50"
                            title="Upload Effect"
                        >
                            {isUploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                        </button>
                    )}
                    <input
                        type="file"
                        ref={fileInputRef}
                        onChange={handleFileUpload}
                        className="hidden"
                        accept="audio/*"
                        multiple
                    />
                </div>
                <div className="flex gap-2">
                    <div className="relative flex-1">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-studio-text-muted" />
                        <input
                            type="text"
                            placeholder="Search effects..."
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            className="w-full pl-9 pr-4 py-2 bg-[studio-panel] rounded-lg border border-[studio-border]/30 text-studio-text focus:border-[studio-border] focus:outline-none text-sm placeholder:text-studio-text-muted"
                        />
                    </div>
                    <button
                        onClick={cycleSort}
                        className="px-3 py-2 bg-[studio-panel] hover:bg-[studio-border]/50 rounded-lg border border-[studio-border]/30 text-studio-text transition-colors min-w-[80px]"
                        title="Change Sort Order"
                    >
                        {getSortIcon()}
                    </button>
                </div>
            </div>

            {/* List */}
            <div 
                className="flex-1 overflow-y-auto p-4 custom-scrollbar"
                onScroll={(e) => {
                    const { scrollTop, scrollHeight, clientHeight } = e.currentTarget;
                    if (scrollHeight - scrollTop <= clientHeight + 100) {
                        if (page * ITEMS_PER_PAGE < filteredEffects.length) {
                            setPage(prev => prev + 1);
                        }
                    }
                }}
            >
                {loading ? (
                    <div className="flex items-center justify-center h-40">
                        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
                    </div>
                ) : filteredEffects.length === 0 ? (
                    <div className="flex flex-col items-center justify-center h-40 text-muted-foreground/50">
                        <Music className="w-12 h-12 mb-2 opacity-20" />
                        <p>No effects found</p>
                    </div>
                ) : (
                    <div className="grid grid-cols-1 gap-2">
                        {displayedEffects.map((effect) => {
                            const url = getUrl(effect);
                            if (!url) return null;

                            return (
                                <div
                                    key={effect.id}
                                    draggable
                                    onDragStart={(e) => {
                                        const payload = JSON.stringify({
                                            action: 'add',
                                            type: 'audio', // Generic audio type for timeline
                                            id: effect.id,
                                            name: effect.name,
                                            url: url,
                                            duration: effect.duration_ms ? effect.duration_ms / 1000 : 5 // Convert ms to s or default
                                        });
                                        // Standard formats
                                        e.dataTransfer.setData('application/json', payload);
                                        e.dataTransfer.effectAllowed = 'copy';
                                    }}
                                    className="group flex items-center gap-3 p-3 rounded-lg bg-[studio-panel] border border-[studio-border]/30 hover:border-[#F97316]/50 transition-all cursor-grab active:cursor-grabbing mb-2"
                                >
                                    <button
                                        onClick={() => togglePlay(url, effect.id)}
                                        className="w-10 h-10 flex items-center justify-center rounded-full bg-[studio-bg] text-[#F97316] hover:bg-[#F97316] hover:text-white transition-colors flex-shrink-0 border border-[studio-border]/50"
                                    >
                                        {playingId === effect.id ? <Pause className="w-5 h-5" fill="currentColor" /> : <Play className="w-5 h-5" fill="currentColor" />}
                                    </button>

                                    <div className="flex-1 min-w-0">
                                        <h3 className="font-semibold text-sm text-studio-text truncate mb-0.5">{effect.name}</h3>
                                        <div className="flex items-center gap-2 text-xs text-studio-text-muted">
                                            <span className="bg-[studio-bg] px-1.5 py-0.5 rounded text-[10px] text-[#A1A1AA]">
                                                {effect.duration_ms ? `${(effect.duration_ms / 1000).toFixed(1)}s` : 'Unknown'}
                                            </span>
                                            {effect.kind && <span className="px-1.5 py-0.5 rounded-sm bg-[studio-bg] uppercase text-[10px] border border-[studio-border]/30">{effect.kind}</span>}
                                        </div>
                                    </div>

                                    <Music className="w-5 h-5 text-[#F97316]/40 group-hover:text-[#F97316] transition-colors" strokeWidth={2} />
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>
        </div>
    );
};

export default EffectsPanel;
