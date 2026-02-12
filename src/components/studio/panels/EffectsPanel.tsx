import React, { useState, useEffect, useRef } from 'react';
import { Music, Play, Pause, Search } from 'lucide-react';
import { executeGraphQL, GET_EFFECTS } from '../../../lib/graphql';
import toast from 'react-hot-toast';

interface EffectAsset {
    id: string;
    name: string;
    kind: string;
    cdn_url?: string; // Prefer this
    s3_key?: string; // Fallback
    duration_ms?: number;
    tags?: string[];
}

const EffectsPanel: React.FC = () => {
    const [effects, setEffects] = useState<EffectAsset[]>([]);
    const [loading, setLoading] = useState(true);
    const [searchQuery, setSearchQuery] = useState('');
    const [playingId, setPlayingId] = useState<string | null>(null);
    const audioRef = useRef<HTMLAudioElement | null>(null);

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

    const filteredEffects = effects.filter(effect =>
        effect.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        effect.tags?.some(tag => tag.toLowerCase().includes(searchQuery.toLowerCase()))
    );

    const getUrl = (effect: EffectAsset) => {
        // Return valid URL or fallback
        return effect.cdn_url || (effect.s3_key ? `https://pub-2f782c5e53304a08af7e201c107be618.r2.dev/${effect.s3_key}` : '');
    };

    return (
        <div className="h-full flex flex-col bg-card overflow-hidden">
            {/* Header */}
            <div className="p-4 border-b border-border space-y-4">
                <div>
                    <h2 className="text-xl font-bold text-foreground">Sound Effects</h2>
                    <p className="text-sm text-muted-foreground">Drag and drop sounds to your timeline</p>
                </div>
                <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                    <input
                        type="text"
                        placeholder="Search effects..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="w-full pl-9 pr-4 py-2 bg-muted rounded-lg border border-border focus:border-primary/50 focus:outline-none text-sm"
                    />
                </div>
            </div>

            {/* List */}
            <div className="flex-1 overflow-y-auto p-4">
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
                        {filteredEffects.map((effect) => {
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
                                        e.dataTransfer.setData('application/json', payload);
                                        e.dataTransfer.effectAllowed = 'copy';
                                    }}
                                    className="group flex items-center gap-3 p-3 rounded-lg hover:bg-muted border border-transparent hover:border-border transition-all cursor-grab active:cursor-grabbing"
                                >
                                    <button
                                        onClick={() => togglePlay(url, effect.id)}
                                        className="w-8 h-8 flex items-center justify-center rounded-full bg-primary/10 text-primary hover:bg-primary hover:text-white transition-colors flex-shrink-0"
                                    >
                                        {playingId === effect.id ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                                    </button>

                                    <div className="flex-1 min-w-0">
                                        <h3 className="font-medium text-sm text-foreground truncate">{effect.name}</h3>
                                        <div className="flex items-center gap-2 text-xs text-muted-foreground">
                                            <span>{effect.duration_ms ? `${(effect.duration_ms / 1000).toFixed(1)}s` : 'Unknown'}</span>
                                            {effect.kind && <span className="px-1.5 py-0.5 rounded-sm bg-muted-foreground/10 uppercase text-[10px]">{effect.kind}</span>}
                                        </div>
                                    </div>

                                    <Music className="w-4 h-4 text-muted-foreground/30 group-hover:text-muted-foreground transition-colors" />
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
