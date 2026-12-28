import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { 
    Music, Play, Pause, Search, Plus, Loader2, Upload, 
    X, Sparkles, Volume2, GripVertical, Check, Filter,
    Layers, RefreshCw
} from 'lucide-react';
import { uploadFileDirectToWasabi } from '@/lib/direct-upload-client';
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

interface EffectsPanelProps {
    onAddToTimeline?: (assetData: {
        assetId?: string;
        generationId?: string;
        url: string;
        name?: string;
        text?: string;
        duration: number;
        voiceName?: string;
    }) => void;
}

// Module-level cache for instant zero-latency rendering across tab switches
let cachedEffects: EffectAsset[] | null = null;

// Category Filters configuration
const CATEGORIES = [
    { id: 'all', labelAr: 'الكل', labelEn: 'All', keywords: [] },
    { id: 'whoosh', labelAr: 'هووش وانتقالات', labelEn: 'Whoosh', keywords: ['whoosh', 'swoosh', 'swish', 'sweep'] },
    { id: 'impact', labelAr: 'ضربات وارتطام', labelEn: 'Impact & Hit', keywords: ['hit', 'impact', 'metal', 'strike', 'punch', 'clap', 'thud'] },
    { id: 'riser', labelAr: 'تصاعد وإثارة', labelEn: 'Risers & FX', keywords: ['riser', 'downlifter', 'rise', 'fountain', 'reverse', 'haas'] },
    { id: 'pop', labelAr: 'نقر وبوب', labelEn: 'Pop & Click', keywords: ['pop', 'click', 'switch', 'tap', 'button'] },
    { id: 'meme', labelAr: 'ميمز وكوميديا', labelEn: 'Memes & Fun', keywords: ['cena', 'meme', 'slow beat', 'crowd', 'fun', 'robobird', 'alarm'] },
    { id: 'music', labelAr: 'موسيقى وأجواء', labelEn: 'Music & Vibe', keywords: ['saxophone', 'beat', 'vocal', 'slow', 'music', 'ambient', 'fountain'] },
];

export default function EffectsPanel({ onAddToTimeline }: EffectsPanelProps) {
    const [effects, setEffects] = useState<EffectAsset[]>(() => cachedEffects || []);
    const [loading, setLoading] = useState<boolean>(!cachedEffects);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [searchQuery, setSearchQuery] = useState('');
    const [selectedCategory, setSelectedCategory] = useState<string>('all');
    const [activeTab, setActiveTab] = useState<'ALL' | 'SOUND EFFECTS' | 'MUSIC'>('ALL');
    const [playingId, setPlayingId] = useState<string | null>(null);
    const [isUploading, setIsUploading] = useState(false);
    const [page, setPage] = useState(1);
    const ITEMS_PER_PAGE = 30;

    const audioRef = useRef<HTMLAudioElement | null>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);

    // 1. Fetch & Deduplicate Audio Effects with in-memory caching
    const fetchEffects = useCallback(async (isRefresh = false) => {
        if (!isRefresh && cachedEffects && cachedEffects.length > 0) {
            setEffects(cachedEffects);
            setLoading(false);
            return;
        }

        try {
            setLoadError(null);
            if (!cachedEffects) setLoading(true);
            const storedToken =
                typeof window !== 'undefined' ? localStorage.getItem('token') : null;
            const res = await fetch('/api/effects', {
                credentials: 'include',
                headers: storedToken ? { Authorization: `Bearer ${storedToken}` } : undefined,
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                throw new Error(data?.error || `HTTP ${res.status}`);
            }
            const rawList: EffectAsset[] = Array.isArray(data?.effects) ? data.effects : [];

            // Strict client-side deduplication by normalized name
            const seen = new Set<string>();
            const uniqueList: EffectAsset[] = [];

            for (const item of rawList) {
                const normName = (item.name || '').trim().toLowerCase();
                if (!normName || seen.has(normName)) continue;
                seen.add(normName);
                uniqueList.push(item);
            }

            cachedEffects = uniqueList;
            setEffects(uniqueList);

            if (typeof window !== 'undefined') {
                try {
                    sessionStorage.setItem('studo_cached_effects', JSON.stringify(uniqueList));
                } catch {}
            }
        } catch (e: any) {
            console.error("Failed to fetch effects", e);
            setLoadError(e?.message || "فشل تحميل المؤثرات الصوتية");
            toast.error("تعذر الاتصال بالمكتبة الصوتية، جرب التحديث");
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        // Try to restore from sessionStorage if module cache was cleared
        if (!cachedEffects && typeof window !== 'undefined') {
            try {
                const saved = sessionStorage.getItem('studo_cached_effects');
                if (saved) {
                    const parsed = JSON.parse(saved);
                    if (Array.isArray(parsed) && parsed.length > 0) {
                        cachedEffects = parsed;
                        setEffects(parsed);
                        setLoading(false);
                    }
                }
            } catch {}
        }
        fetchEffects();
    }, [fetchEffects]);

    // Cleanup audio playback on unmount
    useEffect(() => {
        return () => {
            if (audioRef.current) {
                audioRef.current.pause();
                audioRef.current = null;
            }
        };
    }, []);

    // 2. Audio URL resolver
    const getUrl = useCallback((effect: EffectAsset) => {
        if (effect.cdn_url) return effect.cdn_url;
        if (effect.s3_key) return `/api/audio?key=${encodeURIComponent(effect.s3_key)}`;
        return '';
    }, []);

    // 3. Audio Preview Toggle
    const togglePlay = useCallback((url: string, id: string) => {
        if (playingId === id) {
            audioRef.current?.pause();
            setPlayingId(null);
            return;
        }

        if (audioRef.current) {
            audioRef.current.pause();
        }

        const audio = new Audio(url);
        audio.onended = () => setPlayingId(null);
        audio.onerror = () => {
            toast.error("تعذر تشغيل الصوت");
            setPlayingId(null);
        };

        audio.play()
            .then(() => {
                audioRef.current = audio;
                setPlayingId(id);
            })
            .catch(err => {
                console.error("Playback failed", err);
                setPlayingId(null);
            });
    }, [playingId]);

    // 4. Quick Add to Timeline
    const handleQuickAdd = useCallback((effect: EffectAsset) => {
        const url = getUrl(effect);
        if (!url) {
            toast.error("الرابط غير متاح");
            return;
        }

        const durationSec = effect.duration_ms ? effect.duration_ms / 1000 : 5;

        if (onAddToTimeline) {
            onAddToTimeline({
                assetId: effect.id,
                generationId: effect.id,
                url,
                name: effect.name,
                text: effect.name,
                duration: durationSec,
                voiceName: effect.name,
            });
        } else {
            toast("اسحب المؤثر لإفلاته في التيم لاين");
        }
    }, [getUrl, onAddToTimeline]);

    // 5. File Upload Handler (Clean & Compact)
    const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        if (!e.target.files?.length) return;
        const files = Array.from(e.target.files);
        setIsUploading(true);
        const toastId = toast.loading(`جاري رفع ${files.length} ملف صوتي...`);

        try {
            for (const file of files) {
                const duration = await new Promise<number>((resolve) => {
                    const audio = new Audio(URL.createObjectURL(file));
                    audio.onloadedmetadata = () => resolve(audio.duration * 1000);
                    audio.onerror = () => resolve(3000);
                });

                const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
                const uploadData = await uploadFileDirectToWasabi({
                    file,
                    projectId: 'global_effects',
                    token,
                });

                const variables = {
                    name: file.name.replace(/\.[^/.]+$/, ""),
                    kind: 'sfx',
                    s3_bucket: uploadData.bucket,
                    s3_key: uploadData.key,
                    cdn_url: uploadData.url || `/api/audio?key=${encodeURIComponent(uploadData.key)}`,
                    mime_type: file.type || 'audio/mpeg',
                    file_ext: file.name.split('.').pop() || 'mp3',
                    size_bytes: file.size,
                    duration_ms: Math.round(duration),
                    is_public: true,
                    created_by: 'user'
                };

                const storedToken =
                    typeof window !== 'undefined' ? localStorage.getItem('token') : null;
                const saveRes = await fetch('/api/effects', {
                    method: 'POST',
                    credentials: 'include',
                    headers: {
                        'Content-Type': 'application/json',
                        ...(storedToken ? { Authorization: `Bearer ${storedToken}` } : {}),
                    },
                    body: JSON.stringify(variables),
                });
                if (!saveRes.ok) {
                    const errJson = await saveRes.json().catch(() => ({}));
                    throw new Error(errJson?.error || 'Failed to save effect');
                }
            }

            toast.success('تم رفع الأصوات بنجاح!', { id: toastId });
            await fetchEffects(true);
        } catch (error) {
            console.error(error);
            toast.error('فشل رفع الملف الصوتي', { id: toastId });
        } finally {
            setIsUploading(false);
            if (fileInputRef.current) fileInputRef.current.value = '';
        }
    };

    // 6. Fast In-Memory Filtering by Tab, Category and Search Query
    const filteredEffects = useMemo(() => {
        const query = searchQuery.trim().toLowerCase();
        const activeCategory = CATEGORIES.find(c => c.id === selectedCategory);

        return effects.filter(effect => {
            const name = (effect.name || '').toLowerCase();
            const tags = (effect.tags || []).map(t => t.toLowerCase());

            // Tab filtering
            if (activeTab === 'MUSIC') {
                const isMusicLike = name.includes('music') || name.includes('beat') || name.includes('saxophone') || name.includes('ambient') || (effect.duration_ms || 0) > 30000;
                if (!isMusicLike) return false;
            } else if (activeTab === 'SOUND EFFECTS') {
                const isMusicLike = name.includes('music') || (effect.duration_ms || 0) > 40000;
                if (isMusicLike) return false;
            }

            // Category tag filtering
            if (activeCategory && activeCategory.keywords.length > 0) {
                const matchesCategory = activeCategory.keywords.some(kw => 
                    name.includes(kw) || tags.some(t => t.includes(kw))
                );
                if (!matchesCategory) return false;
            }

            // Search query filtering
            if (query) {
                const matchesName = name.includes(query);
                const matchesTags = tags.some(t => t.includes(query));
                if (!matchesName && !matchesTags) return false;
            }

            return true;
        });
    }, [effects, searchQuery, selectedCategory, activeTab]);

    const displayedEffects = useMemo(() => {
        return filteredEffects.slice(0, page * ITEMS_PER_PAGE);
    }, [filteredEffects, page]);

    const formatDuration = (ms?: number) => {
        if (!ms) return '0:02';
        const totalSecs = Math.round(ms / 1000);
        const mins = Math.floor(totalSecs / 60);
        const secs = totalSecs % 60;
        return `${mins}:${secs.toString().padStart(2, '0')}`;
    };

    return (
        <div className="h-full flex flex-col bg-studio-bg text-studio-text select-none overflow-hidden">
            
            {/* Top Bar: Title & Total Count & Upload Button */}
            <div className="p-3 border-b border-studio-border bg-studio-panel/90 backdrop-blur-sm flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2">
                    <div className="w-7 h-7 rounded-lg bg-[#00A6FB]/15 border border-[#00A6FB]/30 flex items-center justify-center text-[#00A6FB]">
                        <Music className="w-4 h-4" />
                    </div>
                    <div>
                        <h2 className="text-xs font-bold text-studio-text flex items-center gap-1.5">
                            المكتبة الصوتية
                            <span className="text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-[#00A6FB]/15 text-[#00A6FB] border border-[#00A6FB]/30 font-semibold">
                                {effects.length} صوت
                            </span>
                        </h2>
                    </div>
                </div>

                <div className="flex items-center gap-1.5">
                    {/* Compact Upload Audio Button */}
                    <button
                        onClick={() => fileInputRef.current?.click()}
                        disabled={isUploading}
                        title="رفع صوت MP3 / WAV"
                        className="px-2.5 py-1.5 bg-studio-bg hover:bg-studio-highlight/40 border border-studio-border hover:border-[#00A6FB]/40 text-xs font-semibold text-studio-text rounded-lg transition-colors flex items-center gap-1 shadow-sm"
                    >
                        {isUploading ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#00A6FB]" />
                        ) : (
                            <Upload className="w-3.5 h-3.5 text-[#00A6FB]" />
                        )}
                        <span className="hidden sm:inline">رفع صوت</span>
                    </button>

                    <button
                        onClick={() => fetchEffects(true)}
                        title="تحديث القائمة"
                        className="p-1.5 bg-studio-bg hover:bg-studio-highlight/40 border border-studio-border text-studio-text-muted hover:text-studio-text rounded-lg transition-colors"
                    >
                        <RefreshCw className="w-3.5 h-3.5" />
                    </button>

                    <input
                        type="file"
                        ref={fileInputRef}
                        onChange={handleFileUpload}
                        className="hidden"
                        accept="audio/mp3,audio/mpeg,audio/wav,.mp3,.wav"
                        multiple
                    />
                </div>
            </div>

            {/* Type Filter Sub-Tabs */}
            <div className="flex items-center border-b border-studio-border bg-studio-panel/50 px-3 text-xs font-medium shrink-0">
                {(['ALL', 'SOUND EFFECTS', 'MUSIC'] as const).map(tab => (
                    <button
                        key={tab}
                        onClick={() => {
                            setActiveTab(tab);
                            setPage(1);
                        }}
                        className={`px-3 py-2 border-b-2 text-xs font-semibold transition-colors ${
                            activeTab === tab
                                ? 'text-[#00A6FB] border-[#00A6FB] bg-[#00A6FB]/10'
                                : 'text-studio-text-muted border-transparent hover:text-studio-text'
                        }`}
                    >
                        {tab === 'ALL' ? 'الكل' : (tab === 'SOUND EFFECTS' ? 'مؤثرات SFX' : 'موسيقى وخلفيات')}
                    </button>
                ))}
            </div>

            {/* Search Input Bar (Ultra Fast Real-time Filter) */}
            <div className="p-3 border-b border-studio-border bg-studio-bg shrink-0 space-y-2">
                <div className="relative">
                    <Search className="w-4 h-4 text-studio-text-muted absolute start-2.5 top-1/2 -translate-y-1/2" />
                    <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => {
                            setSearchQuery(e.target.value);
                            setPage(1);
                        }}
                        placeholder="بحث فوري في المؤثرات (Whoosh, Hit, Pop...)..."
                        className="w-full bg-studio-panel border border-studio-border focus:border-[#00A6FB] text-studio-text text-xs rounded-lg ps-8 pe-8 py-2 outline-none transition-colors placeholder:text-studio-text-muted"
                    />
                    {searchQuery && (
                        <button
                            onClick={() => {
                                setSearchQuery('');
                                setPage(1);
                            }}
                            className="absolute end-2.5 top-1/2 -translate-y-1/2 text-studio-text-muted hover:text-studio-text p-0.5"
                        >
                            <X className="w-3.5 h-3.5" />
                        </button>
                    )}
                </div>

                {/* Category Pills */}
                <div className="flex flex-wrap gap-1.5 py-0.5">
                    {CATEGORIES.map(cat => (
                        <button
                            key={cat.id}
                            onClick={() => {
                                setSelectedCategory(cat.id);
                                setPage(1);
                            }}
                            className={`px-2.5 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap transition-colors border ${
                                selectedCategory === cat.id
                                    ? 'bg-[#00A6FB] text-white border-[#00A6FB] shadow-sm'
                                    : 'bg-studio-panel border-studio-border text-studio-text-muted hover:text-studio-text hover:bg-studio-highlight/30'
                            }`}
                        >
                            {cat.labelAr}
                        </button>
                    ))}
                </div>
            </div>

            {/* Live Counter & Drag Hint */}
            <div className="px-3 py-1.5 bg-studio-panel/40 border-b border-studio-border/60 flex items-center justify-between text-[11px] text-studio-text-muted shrink-0">
                <span>
                    {filteredEffects.length} {filteredEffects.length === 1 ? 'صوت' : 'أصوات'} مطابقة
                </span>
                <span className="flex items-center gap-1 text-[10px] text-[#00A6FB]">
                    <GripVertical className="w-3 h-3" />
                    <span>اسحب للتيم لاين أو اضغط (+)</span>
                </span>
            </div>

            {/* Scrollable Audio List */}
            <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5 custom-scrollbar min-h-0">
                {loading ? (
                    <div className="h-48 flex flex-col items-center justify-center gap-2 text-studio-text-muted">
                        <Loader2 className="w-6 h-6 animate-spin text-[#00A6FB]" />
                        <span className="text-xs">جاري تحميل الأصوات...</span>
                    </div>
                ) : displayedEffects.length === 0 ? (
                    <div className="h-48 flex flex-col items-center justify-center gap-2 text-studio-text-muted text-center p-4">
                        <Volume2 className="w-8 h-8 opacity-40 text-[#00A6FB]" />
                        <p className="text-xs text-studio-text font-bold">
                            {loadError ? 'تعذر تحميل المكتبة الصوتية مؤقتاً' : 'لا توجد مؤثرات مطابقة للبحث'}
                        </p>
                        <p className="text-[11px] text-studio-text-muted">
                            {loadError ? 'حدث خطأ مؤقت في الخادم، يمكنك إعادة المحاولة الآن.' : 'جرب البحث بكلمة أخرى أو اختر تصنيف "الكل"'}
                        </p>
                        {loadError && (
                            <button
                                onClick={() => fetchEffects(true)}
                                className="mt-2 px-3 py-1.5 bg-[#00A6FB] hover:bg-[#00B4D8] text-slate-950 font-bold rounded-lg text-xs transition-colors"
                            >
                                إعادة المحاولة
                            </button>
                        )}
                        {searchQuery && (
                            <button
                                onClick={() => setSearchQuery('')}
                                className="mt-2 px-3 py-1 bg-studio-panel border border-studio-border rounded-lg text-xs text-[#00A6FB] hover:bg-studio-highlight/40"
                            >
                                مسح البحث
                            </button>
                        )}
                    </div>
                ) : (
                    displayedEffects.map((effect, idx) => {
                        const url = getUrl(effect);
                        if (!url) return null;

                        const isPlaying = playingId === effect.id;
                        const durationStr = formatDuration(effect.duration_ms);

                        return (
                            <div
                                key={effect.id}
                                draggable={true}
                                onDragStart={(e) => {
                                    const payload = JSON.stringify({
                                        action: 'add',
                                        type: 'audio',
                                        id: effect.id,
                                        name: effect.name,
                                        url: url,
                                        duration: effect.duration_ms ? effect.duration_ms / 1000 : 5
                                    });
                                    e.dataTransfer.setData('application/json', payload);
                                    e.dataTransfer.setData('text/plain', payload);
                                    e.dataTransfer.effectAllowed = 'copy';
                                }}
                                className={`group flex items-center justify-between gap-2 p-2 rounded-lg border transition-all cursor-grab active:cursor-grabbing ${
                                    isPlaying
                                        ? 'bg-[#00A6FB]/10 border-[#00A6FB]/50 shadow-md'
                                        : 'bg-studio-panel/70 border-studio-border hover:bg-studio-panel hover:border-[#00A6FB]/40'
                                }`}
                            >
                                {/* Left Side: Play/Pause button + Info */}
                                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                    {/* Play / Pause Button */}
                                    <button
                                        type="button"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            togglePlay(url, effect.id);
                                        }}
                                        title={isPlaying ? "إيقاف مؤقت" : "استماع"}
                                        className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-transform active:scale-95 shadow-sm ${
                                            isPlaying
                                                ? 'bg-[#00A6FB] text-white shadow-[#00A6FB]/30'
                                                : 'bg-studio-bg text-studio-text hover:bg-studio-highlight hover:text-[#00A6FB] border border-studio-border'
                                        }`}
                                    >
                                        {isPlaying ? (
                                            <Pause className="w-3.5 h-3.5 fill-current" />
                                        ) : (
                                            <Play className="w-3.5 h-3.5 fill-current ms-0.5" />
                                        )}
                                    </button>

                                    {/* Details */}
                                    <div className="min-w-0 flex-1">
                                        <h4 
                                            title={effect.name} 
                                            className={`text-xs font-semibold truncate transition-colors ${
                                                isPlaying ? 'text-[#00A6FB]' : 'text-studio-text group-hover:text-white'
                                            }`}
                                        >
                                            {effect.name}
                                        </h4>
                                        <div className="flex items-center gap-2 mt-0.5 text-[10px] text-studio-text-muted font-mono">
                                            <span>{durationStr}</span>
                                            <span>•</span>
                                            <span className="capitalize">{effect.kind || 'sfx'}</span>
                                        </div>
                                    </div>
                                </div>

                                {/* Right Side: Drag handle indicator + Add to Timeline (+) button */}
                                <div className="flex items-center gap-1 shrink-0">
                                    {/* Direct Add Button */}
                                    <button
                                        type="button"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            handleQuickAdd(effect);
                                        }}
                                        title="إضافة للتيم لاين (+)"
                                        className="p-1.5 bg-studio-bg hover:bg-[#00A6FB] text-studio-text-muted hover:text-white border border-studio-border hover:border-[#00A6FB] rounded-md transition-all shadow-sm active:scale-90"
                                    >
                                        <Plus className="w-3.5 h-3.5" />
                                    </button>

                                    {/* Drag Handle */}
                                    <div 
                                        title="اسحب وأفلت في التيم لاين" 
                                        className="p-1 text-studio-text-muted group-hover:text-studio-text cursor-grab active:cursor-grabbing"
                                    >
                                        <GripVertical className="w-4 h-4 opacity-50 group-hover:opacity-100" />
                                    </div>
                                </div>
                            </div>
                        );
                    })
                )}

                {/* Show More Button if results exceed initial page */}
                {filteredEffects.length > displayedEffects.length && (
                    <div className="pt-2 pb-4 text-center">
                        <button
                            onClick={() => setPage(p => p + 1)}
                            className="w-full py-2 bg-studio-panel hover:bg-studio-highlight/40 border border-studio-border text-xs font-semibold text-studio-text rounded-lg transition-colors"
                        >
                            عرض المزيد ({filteredEffects.length - displayedEffects.length} متبقي)
                        </button>
                    </div>
                )}
            </div>
        </div>
    );
}
