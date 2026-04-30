import React, { useState, useEffect, useRef } from 'react';
import { Music, Play, Pause, Search, Plus, Loader2, Upload, Mic, Languages, User, Sparkles } from 'lucide-react';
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
    const [activeTab, setActiveTab] = useState<'ALL' | 'MUSIC' | 'SOUND EFFECTS'>('ALL');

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
        return <div className="flex items-center gap-1 text-xs font-semibold text-studio-text">
            {sortOrder === 'newest' && <span>Newest</span>}
            {sortOrder === 'oldest' && <span>Oldest</span>}
            {sortOrder === 'az' && <span>A-Z</span>}
        </div>
    };

    const handleUploadClick = () => {
        if (fileInputRef.current) {
            fileInputRef.current.click();
        }
    };

    return (
        <div className="h-full flex flex-col bg-[#1A1A1A] text-white overflow-hidden custom-scrollbar">
            {/* Top Tabs */}
            <div className="flex items-center gap-6 px-5 pt-4 pb-0 border-b border-white/5">
                {['ALL', 'MUSIC', 'SOUND EFFECTS'].map(tab => (
                    <button
                        key={tab}
                        onClick={() => setActiveTab(tab as any)}
                        className={`text-[11px] font-bold tracking-wider pb-3 border-b-2 transition-colors ${activeTab === tab ? 'text-white border-white' : 'text-white/50 border-transparent hover:text-white/80'}`}
                    >
                        {tab}
                    </button>
                ))}
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-6 custom-scrollbar">
                
                {/* Actions Section */}
                <div className="space-y-3">
                    {/* Big Upload Button */}
                    <button 
                        onClick={handleUploadClick}
                        className="w-full flex flex-col items-center justify-center gap-2 py-6 bg-[#262626] hover:bg-[#333333] transition-colors rounded-xl border border-white/5"
                    >
                        <Upload className="w-6 h-6 text-white/70" strokeWidth={1.5} />
                        <span className="text-sm font-medium text-white/90">Upload or Paste a Link</span>
                    </button>

                    <input
                        type="file"
                        ref={fileInputRef}
                        onChange={handleFileUpload}
                        className="hidden"
                        accept="audio/mp3,audio/mpeg,.mp3"
                        multiple
                    />

                    {/* 2x2 Grid */}
                    <div className="grid grid-cols-2 gap-3">
                        <button 
                            onClick={handleUploadClick}
                            className="flex flex-col items-center justify-center gap-2 py-5 bg-[#262626] hover:bg-[#333333] transition-colors rounded-xl border border-white/5"
                        >
                            <div className="w-5 h-5 rounded-full border-2 border-white/70 flex items-center justify-center">
                                <div className="w-2 h-2 rounded-full bg-white/70" />
                            </div>
                            <span className="text-xs font-medium text-white/90">Upload MP3</span>
                        </button>
                        
                        <button 
                            disabled
                            className="flex flex-col items-center justify-center gap-2 py-5 bg-[#262626] opacity-50 cursor-not-allowed rounded-xl border border-white/5 relative overflow-hidden group"
                        >
                            <Mic className="w-5 h-5 text-white/70" strokeWidth={1.5} />
                            <span className="text-xs font-medium text-white/90">Text to Speech</span>
                            <div className="absolute inset-0 bg-black/60 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity backdrop-blur-sm">
                                <span className="text-[10px] font-bold text-yellow-400">تحت الصيانة</span>
                            </div>
                        </button>

                        <button className="flex flex-col items-center justify-center gap-2 py-5 bg-[#262626] hover:bg-[#333333] transition-colors rounded-xl border border-white/5">
                            <Languages className="w-5 h-5 text-white/70" strokeWidth={1.5} />
                            <span className="text-xs font-medium text-white/90">Dub Video</span>
                        </button>

                        <button 
                            disabled
                            className="flex flex-col items-center justify-center gap-2 py-5 bg-[#262626] opacity-50 cursor-not-allowed rounded-xl border border-white/5 relative overflow-hidden group"
                        >
                            <User className="w-5 h-5 text-white/70" strokeWidth={1.5} />
                            <span className="text-xs font-medium text-white/90">Clone Voice</span>
                            <div className="absolute inset-0 bg-black/60 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity backdrop-blur-sm">
                                <span className="text-[10px] font-bold text-yellow-400">تحت الصيانة</span>
                            </div>
                        </button>
                    </div>
                </div>

                {/* Music Section */}
                {(activeTab === 'ALL' || activeTab === 'MUSIC') && (
                    <div className="space-y-3">
                        <div className="flex items-center justify-between px-1">
                            <h3 className="font-bold text-base">Music</h3>
                            <button className="flex items-center gap-1.5 text-white/60 hover:text-white text-xs">
                                <Search className="w-3.5 h-3.5" />
                                <span>Search</span>
                            </button>
                        </div>
                        
                        {/* Tags */}
                        <div className="flex gap-2 overflow-x-auto pb-2 custom-scrollbar hide-scroll-arrows">
                            {['Upbeat', 'Lofi', 'Hopeful', 'Instrumental', 'RnB'].map(tag => (
                                <button key={tag} className="px-3 py-1.5 bg-[#262626] hover:bg-[#333333] rounded-md text-xs font-medium text-white/80 whitespace-nowrap">
                                    {tag}
                                </button>
                            ))}
                        </div>

                        {/* List */}
                        <div className="space-y-1">
                            {loading ? (
                                <div className="flex justify-center py-4"><Loader2 className="w-5 h-5 animate-spin text-white/50" /></div>
                            ) : displayedEffects.slice(0, 5).map((effect, idx) => {
                                const url = getUrl(effect);
                                if (!url) return null;
                                // Generate a deterministic color for the album art mock
                                const colors = ['bg-blue-900', 'bg-orange-600', 'bg-rose-900', 'bg-neutral-800', 'bg-purple-900'];
                                const color = colors[idx % colors.length];

                                return (
                                    <div
                                        key={effect.id}
                                        draggable
                                        onDragStart={(e) => {
                                            const payload = JSON.stringify({ action: 'add', type: 'audio', id: effect.id, name: effect.name, url: url, duration: effect.duration_ms ? effect.duration_ms / 1000 : 5 });
                                            e.dataTransfer.setData('application/json', payload);
                                            e.dataTransfer.effectAllowed = 'copy';
                                        }}
                                        className="group flex items-center gap-3 p-2 rounded-lg hover:bg-white/5 transition-colors cursor-grab"
                                    >
                                        <div className={`relative w-12 h-12 rounded flex-shrink-0 flex items-center justify-center overflow-hidden ${color}`}>
                                            <div className="absolute inset-0 bg-black/20" />
                                            <button 
                                                onClick={() => togglePlay(url, effect.id)}
                                                className="relative z-10 w-6 h-6 flex items-center justify-center rounded-full bg-white/90 text-black hover:scale-110 transition-transform"
                                            >
                                                {playingId === effect.id ? <Pause className="w-3 h-3" fill="currentColor" /> : <Play className="w-3 h-3 ml-0.5" fill="currentColor" />}
                                            </button>
                                        </div>
                                        <div className="flex-1 min-w-0 flex items-center justify-between">
                                            <div>
                                                <h4 className="text-sm font-semibold text-white/90 truncate">{effect.name}</h4>
                                                <p className="text-[11px] text-white/50 truncate">
                                                    {effect.duration_ms ? `${Math.floor(effect.duration_ms/60000)}:${String(Math.floor((effect.duration_ms%60000)/1000)).padStart(2, '0')}` : '2:10'} • {'Studio'}
                                                </p>
                                            </div>
                                            <Sparkles className="w-4 h-4 text-yellow-500/70 opacity-0 group-hover:opacity-100 transition-opacity" />
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                        
                        <button className="w-full py-2.5 bg-[#262626] hover:bg-[#333333] transition-colors rounded-lg text-xs font-semibold text-white/90">
                            See More
                        </button>
                    </div>
                )}

                {/* Sound Effects Section */}
                {(activeTab === 'ALL' || activeTab === 'SOUND EFFECTS') && (
                    <div className="space-y-3 pt-2">
                        <div className="flex items-center justify-between px-1">
                            <h3 className="font-bold text-base">Sound Effects</h3>
                            <button className="flex items-center gap-1.5 text-white/60 hover:text-white text-xs">
                                <Search className="w-3.5 h-3.5" />
                                <span>Search</span>
                            </button>
                        </div>
                        
                        {/* Tags */}
                        <div className="flex gap-2 overflow-x-auto pb-2 custom-scrollbar hide-scroll-arrows">
                            {['Transition', 'Animation', 'Meme', 'Win', 'Gaming'].map(tag => (
                                <button key={tag} className="px-3 py-1.5 bg-[#262626] hover:bg-[#333333] rounded-md text-xs font-medium text-white/80 whitespace-nowrap">
                                    {tag}
                                </button>
                            ))}
                        </div>

                        {/* List */}
                        <div className="space-y-1">
                            {loading ? (
                                <div className="flex justify-center py-4"><Loader2 className="w-5 h-5 animate-spin text-white/50" /></div>
                            ) : displayedEffects.slice(5, 10).map((effect, idx) => {
                                const url = getUrl(effect);
                                if (!url) return null;

                                return (
                                    <div
                                        key={effect.id}
                                        draggable
                                        onDragStart={(e) => {
                                            const payload = JSON.stringify({ action: 'add', type: 'audio', id: effect.id, name: effect.name, url: url, duration: effect.duration_ms ? effect.duration_ms / 1000 : 5 });
                                            e.dataTransfer.setData('application/json', payload);
                                            e.dataTransfer.effectAllowed = 'copy';
                                        }}
                                        className="group flex items-center gap-3 p-2 rounded-lg hover:bg-white/5 transition-colors cursor-grab"
                                    >
                                        <div className="relative w-12 h-12 bg-[#262626] border border-white/5 rounded flex-shrink-0 flex items-center justify-center">
                                            <button 
                                                onClick={() => togglePlay(url, effect.id)}
                                                className="relative z-10 w-6 h-6 flex items-center justify-center rounded-full bg-white/20 text-white hover:bg-white/30 transition-colors"
                                            >
                                                {playingId === effect.id ? <Pause className="w-3 h-3" fill="currentColor" /> : <Play className="w-3 h-3 ml-0.5" fill="currentColor" />}
                                            </button>
                                        </div>
                                        <div className="flex-1 min-w-0">
                                            <h4 className="text-sm text-white/90 truncate">"{effect.name}" - Sound Effect</h4>
                                            <p className="text-[11px] text-white/50 truncate">
                                                {effect.duration_ms ? `${Math.floor(effect.duration_ms/60000)}:${String(Math.floor((effect.duration_ms%60000)/1000)).padStart(2, '0')}` : '0:15'}
                                            </p>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
};

export default EffectsPanel;
