import React, { useState, useEffect, useRef } from 'react';
import { Music, Play, Pause, Search, Loader2, Upload, Mic, Languages, User, Sparkles } from 'lucide-react';
import { executeGraphQL, GET_EFFECTS, INSERT_EFFECTS_MUTATION } from '../../../lib/graphql';
import toast from 'react-hot-toast';

interface EffectAsset {
    id: string;
    name: string;
    kind: string;
    cdn_url?: string;
    s3_key?: string;
    duration_ms?: number;
    tags?: string[];
    created_at?: string;
}

type SortOrder = 'newest' | 'oldest' | 'az';

// ─── Design tokens ───────────────────────────────────────────────
const BG_MAIN   = '#0A1C29';
const BG_SECOND = '#03131F';
const BORDER    = 'rgba(228,235,240,0.7)';
const BTN_BG    = '#03131F';      // action buttons bg
const BTN_HOVER = '#0A1C29';
// ─────────────────────────────────────────────────────────────────

const EffectsPanel: React.FC = () => {
    const [effects, setEffects] = useState<EffectAsset[]>([]);
    const [loading, setLoading] = useState(true);
    const [searchQuery, setSearchQuery] = useState('');
    const [playingId, setPlayingId] = useState<string | null>(null);
    const audioRef = useRef<HTMLAudioElement | null>(null);

    const [isUploading, setIsUploading] = useState(false);
    const fileInputRef = useRef<HTMLInputElement>(null);

    const [sortOrder, setSortOrder] = useState<SortOrder>('newest');
    const [activeTab, setActiveTab] = useState<'ALL' | 'MUSIC' | 'SOUND EFFECTS'>('ALL');

    const [page, setPage] = useState(1);
    const ITEMS_PER_PAGE = 20;

    useEffect(() => { setPage(1); }, [searchQuery, sortOrder]);

    useEffect(() => {
        const fetchEffects = async () => {
            try {
                const data = await executeGraphQL<any>({ query: GET_EFFECTS });
                if (data.data?.Voice_Studio_effects) setEffects(data.data.Voice_Studio_effects);
            } catch (e) {
                console.error('Failed to fetch effects', e);
                toast.error('Failed to load sound effects');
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
            if (audioRef.current) audioRef.current.pause();
            const audio = new Audio(url);
            audio.onended = () => setPlayingId(null);
            audio.play().catch(e => console.error('Playback failed', e));
            audioRef.current = audio;
            setPlayingId(id);
        }
    };

    useEffect(() => {
        return () => { if (audioRef.current) audioRef.current.pause(); };
    }, []);

    const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        if (!e.target.files?.length) return;
        const files = Array.from(e.target.files);
        setIsUploading(true);
        const toastId = toast.loading(`Uploading ${files.length} effects...`);
        try {
            for (const file of files) {
                const duration = await new Promise<number>((resolve) => {
                    const audio = new Audio(URL.createObjectURL(file));
                    audio.onloadedmetadata = () => resolve(audio.duration * 1000);
                    audio.onerror = () => resolve(0);
                });
                const formData = new FormData();
                formData.append('file', file);
                formData.append('project_id', 'global_effects');
                const uploadRes = await fetch('/api/upload', { method: 'POST', body: formData });
                if (!uploadRes.ok) throw new Error('Upload failed');
                const uploadData = await uploadRes.json();
                await executeGraphQL({
                    query: INSERT_EFFECTS_MUTATION,
                    variables: {
                        name: file.name.replace(/\.[^/.]+$/, ''),
                        kind: 'sfx',
                        s3_bucket: uploadData.bucket,
                        s3_key: uploadData.key,
                        cdn_url: uploadData.url,
                        mime_type: file.type,
                        file_ext: file.name.split('.').pop(),
                        size_bytes: file.size,
                        duration_ms: Math.round(duration),
                        is_public: true,
                        created_by: 'admin',
                    },
                });
            }
            toast.success('Effects uploaded!', { id: toastId });
            const data = await executeGraphQL<any>({ query: GET_EFFECTS });
            if (data.data?.Voice_Studio_effects) setEffects(data.data.Voice_Studio_effects);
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
            if (sortOrder === 'newest') return new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime();
            if (sortOrder === 'oldest') return new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime();
            if (sortOrder === 'az') return a.name.localeCompare(b.name);
            return 0;
        });

    const displayedEffects = filteredEffects.slice(0, page * ITEMS_PER_PAGE);

    const getUrl = (effect: EffectAsset) =>
        effect.cdn_url || (effect.s3_key ? `https://pub-2f782c5e53304a08af7e201c107be618.r2.dev/${effect.s3_key}` : '');

    return (
        <div className="h-full flex flex-col overflow-hidden custom-scrollbar" style={{ backgroundColor: BG_MAIN, color: '#FFFFFF' }}>

            <div className="px-4 pt-4 pb-3 border-b border-studio-ui-border/30">
                <div className="flex gap-1 p-1 rounded-lg">
                    {(['ALL', 'MUSIC', 'SOUND EFFECTS'] as const).map(tab => (
                        <button
                            key={tab}
                            onClick={() => setActiveTab(tab as any)}
                            className={[
                                "flex-1 py-1.5 text-[11px] font-bold tracking-wider rounded-lg transition-all",
                                activeTab === tab
                                    ? "bg-studio-bg text-white"
                                    : "bg-transparent border border-transparent text-white/40 hover:text-white/70",
                            ].join(" ")}
                        >
                            {tab}
                        </button>
                    ))}
                </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-6 custom-scrollbar">

                {/* ── Actions Section ── */}
                <div className="space-y-3">
                    {/* Big Upload Button */}
                    <button
                        onClick={() => fileInputRef.current?.click()}
                        className="w-full flex flex-col items-center justify-center gap-2 py-6 rounded-xl transition-colors"
                        style={{ backgroundColor: BG_SECOND, border: `1px solid ${BORDER}` }}
                    >
                        <Upload className="w-6 h-6" style={{ color: 'rgba(255,255,255,0.7)' }} strokeWidth={1.5} />
                        <span className="text-sm font-medium" style={{ color: 'rgba(255,255,255,0.9)' }}>Upload or Paste a Link</span>
                    </button>

                    <input
                        type="file"
                        ref={fileInputRef}
                        onChange={handleFileUpload}
                        className="hidden"
                        accept="audio/mp3,audio/mpeg,.mp3"
                        multiple
                    />

                    {/* 2×2 Grid */}
                    <div className="grid grid-cols-2 gap-3">
                        {[
                            { icon: <div className="w-5 h-5 rounded-full border-2 flex items-center justify-center" style={{ borderColor: 'rgba(255,255,255,0.7)' }}><div className="w-2 h-2 rounded-full" style={{ backgroundColor: 'rgba(255,255,255,0.7)' }} /></div>, label: 'Upload MP3', disabled: false, onClick: () => fileInputRef.current?.click() },
                            { icon: <Mic className="w-5 h-5" style={{ color: 'rgba(255,255,255,0.7)' }} strokeWidth={1.5} />, label: 'Text to Speech', disabled: true, maintenance: true },
                            { icon: <Languages className="w-5 h-5" style={{ color: 'rgba(255,255,255,0.7)' }} strokeWidth={1.5} />, label: 'Dub Video', disabled: false },
                            { icon: <User className="w-5 h-5" style={{ color: 'rgba(255,255,255,0.7)' }} strokeWidth={1.5} />, label: 'Clone Voice', disabled: true, maintenance: true },
                        ].map(({ icon, label, disabled, maintenance, onClick }: any) => (
                            <button
                                key={label}
                                disabled={disabled}
                                onClick={onClick}
                                className={`flex flex-col items-center justify-center gap-2 py-5 rounded-xl transition-colors relative overflow-hidden group ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`}
                                style={{ backgroundColor: BG_SECOND, border: `1px solid ${BORDER}` }}
                            >
                                {icon}
                                <span className="text-xs font-medium" style={{ color: 'rgba(255,255,255,0.9)' }}>{label}</span>
                                {maintenance && (
                                    <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity backdrop-blur-sm" style={{ backgroundColor: 'rgba(0,0,0,0.6)' }}>
                                        <span className="text-[10px] font-bold text-yellow-400">تحت الصيانة</span>
                                    </div>
                                )}
                            </button>
                        ))}
                    </div>
                </div>

                {/* ── Music Section ── */}
                {(activeTab === 'ALL' || activeTab === 'MUSIC') && (
                    <div className="space-y-3">
                        <div className="flex items-center justify-between px-1">
                            <h3 className="font-bold text-base text-white">Music</h3>
                            <button className="flex items-center gap-1.5 text-xs" style={{ color: 'rgba(255,255,255,0.6)' }}>
                                <Search className="w-3.5 h-3.5" /><span>Search</span>
                            </button>
                        </div>

                        {/* Tags */}
                        <div className="flex gap-2 overflow-x-auto pb-2 custom-scrollbar hide-scroll-arrows">
                            {['Upbeat', 'Lofi', 'Hopeful', 'Instrumental', 'RnB'].map(tag => (
                                <button
                                    key={tag}
                                    className="px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap"
                                    style={{ backgroundColor: BG_SECOND, border: `1px solid ${BORDER}`, color: 'rgba(255,255,255,0.8)' }}
                                >
                                    {tag}
                                </button>
                            ))}
                        </div>

                        {/* List */}
                        <div className="space-y-1">
                            {loading ? (
                                <div className="flex justify-center py-4"><Loader2 className="w-5 h-5 animate-spin" style={{ color: 'rgba(255,255,255,0.5)' }} /></div>
                            ) : displayedEffects.slice(0, 5).map((effect, idx) => {
                                const url = getUrl(effect);
                                if (!url) return null;
                                const colors = ['bg-blue-900', 'bg-orange-600', 'bg-rose-900', 'bg-neutral-800', 'bg-purple-900'];
                                return (
                                    <div
                                        key={effect.id}
                                        draggable
                                        onDragStart={(e) => {
                                            const payload = JSON.stringify({ action: 'add', type: 'audio', id: effect.id, name: effect.name, url, duration: effect.duration_ms ? effect.duration_ms / 1000 : 5 });
                                            e.dataTransfer.setData('application/json', payload);
                                            e.dataTransfer.effectAllowed = 'copy';
                                        }}
                                        className="group flex items-center gap-3 p-2 rounded-lg transition-colors cursor-grab"
                                        style={{ '&:hover': { backgroundColor: 'rgba(255,255,255,0.05)' } } as any}
                                        onMouseEnter={e => (e.currentTarget.style.backgroundColor = 'rgba(255,255,255,0.05)')}
                                        onMouseLeave={e => (e.currentTarget.style.backgroundColor = 'transparent')}
                                    >
                                        <div className={`relative w-12 h-12 rounded flex-shrink-0 flex items-center justify-center overflow-hidden ${colors[idx % colors.length]}`}>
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
                                                <h4 className="text-sm font-semibold truncate" style={{ color: 'rgba(255,255,255,0.9)' }}>{effect.name}</h4>
                                                <p className="text-[11px] truncate" style={{ color: 'rgba(255,255,255,0.5)' }}>
                                                    {effect.duration_ms ? `${Math.floor(effect.duration_ms / 60000)}:${String(Math.floor((effect.duration_ms % 60000) / 1000)).padStart(2, '0')}` : '2:10'} • Studio
                                                </p>
                                            </div>
                                            <Sparkles className="w-4 h-4 text-yellow-500/70 opacity-0 group-hover:opacity-100 transition-opacity" />
                                        </div>
                                    </div>
                                );
                            })}
                        </div>

                        <button
                            className="w-full py-2.5 rounded-lg text-xs font-semibold transition-colors"
                            style={{ backgroundColor: BG_SECOND, border: `1px solid ${BORDER}`, color: 'rgba(255,255,255,0.9)' }}
                        >
                            See More
                        </button>
                    </div>
                )}

                {/* ── Sound Effects Section ── */}
                {(activeTab === 'ALL' || activeTab === 'SOUND EFFECTS') && (
                    <div className="space-y-3 pt-2">
                        <div className="flex items-center justify-between px-1">
                            <h3 className="font-bold text-base text-white">Sound Effects</h3>
                            <button className="flex items-center gap-1.5 text-xs" style={{ color: 'rgba(255,255,255,0.6)' }}>
                                <Search className="w-3.5 h-3.5" /><span>Search</span>
                            </button>
                        </div>

                        {/* Tags */}
                        <div className="flex gap-2 overflow-x-auto pb-2 custom-scrollbar hide-scroll-arrows">
                            {['Transition', 'Animation', 'Meme', 'Win', 'Gaming'].map(tag => (
                                <button
                                    key={tag}
                                    className="px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap"
                                    style={{ backgroundColor: BG_SECOND, border: `1px solid ${BORDER}`, color: 'rgba(255,255,255,0.8)' }}
                                >
                                    {tag}
                                </button>
                            ))}
                        </div>

                        {/* List */}
                        <div className="space-y-1">
                            {loading ? (
                                <div className="flex justify-center py-4"><Loader2 className="w-5 h-5 animate-spin" style={{ color: 'rgba(255,255,255,0.5)' }} /></div>
                            ) : displayedEffects.slice(5, 10).map((effect) => {
                                const url = getUrl(effect);
                                if (!url) return null;
                                return (
                                    <div
                                        key={effect.id}
                                        draggable
                                        onDragStart={(e) => {
                                            const payload = JSON.stringify({ action: 'add', type: 'audio', id: effect.id, name: effect.name, url, duration: effect.duration_ms ? effect.duration_ms / 1000 : 5 });
                                            e.dataTransfer.setData('application/json', payload);
                                            e.dataTransfer.effectAllowed = 'copy';
                                        }}
                                        className="group flex items-center gap-3 p-2 rounded-lg transition-colors cursor-grab"
                                        onMouseEnter={e => (e.currentTarget.style.backgroundColor = 'rgba(255,255,255,0.05)')}
                                        onMouseLeave={e => (e.currentTarget.style.backgroundColor = 'transparent')}
                                    >
                                        <div
                                            className="relative w-12 h-12 rounded flex-shrink-0 flex items-center justify-center"
                                            style={{ backgroundColor: BG_SECOND, border: `1px solid ${BORDER}` }}
                                        >
                                            <button
                                                onClick={() => togglePlay(url, effect.id)}
                                                className="relative z-10 w-6 h-6 flex items-center justify-center rounded-full transition-colors"
                                                style={{ backgroundColor: 'rgba(255,255,255,0.2)', color: '#FFFFFF' }}
                                                onMouseEnter={e => (e.currentTarget.style.backgroundColor = 'rgba(255,255,255,0.3)')}
                                                onMouseLeave={e => (e.currentTarget.style.backgroundColor = 'rgba(255,255,255,0.2)')}
                                            >
                                                {playingId === effect.id ? <Pause className="w-3 h-3" fill="currentColor" /> : <Play className="w-3 h-3 ml-0.5" fill="currentColor" />}
                                            </button>
                                        </div>
                                        <div className="flex-1 min-w-0">
                                            <h4 className="text-sm truncate" style={{ color: 'rgba(255,255,255,0.9)' }}>"{effect.name}" - Sound Effect</h4>
                                            <p className="text-[11px] truncate" style={{ color: 'rgba(255,255,255,0.5)' }}>
                                                {effect.duration_ms ? `${Math.floor(effect.duration_ms / 60000)}:${String(Math.floor((effect.duration_ms % 60000) / 1000)).padStart(2, '0')}` : '0:15'}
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
