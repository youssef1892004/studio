import React from 'react';
import {
    Eye,
    EyeOff,
    Lock,
    Unlock,
    Volume2,
    VolumeX,
    Layers as LayersIcon,
    Film,
    Music,
    Plus,
} from 'lucide-react';
import ImageGenerationPanel from './panels/ImageGenerationPanel';

import SceneBuilderPanel from './panels/SceneBuilderPanel';
import GenericGridPanel from './panels/GenericGridPanel';
import UploadsPanel from './panels/UploadsPanel';
import MediaPanel from './panels/MediaPanel';
import TextPanel from './panels/TextPanel';
import EffectsPanel from './panels/EffectsPanel';
import FiltersPanel from './panels/FiltersPanel';
import TranscriptPanel from './panels/TranscriptPanel';
import VoiceStudioPanel from './VoiceStudioPanel';
import AIAuditPanel from './panels/AIAuditPanel';
import AIReviewPanel from './panels/AIReviewPanel';
import TransitionsPanel from './panels/TransitionsPanel';
import AIDirectorPanel from './panels/AIDirectorPanel';
import { MotionGraphicsPanel } from './panels/MotionGraphicsPanel';

interface DynamicPanelProps {
    activeTool: string;
    onGenerateVoice?: (text: string, voice: any, provider: string, speed: number, pitch: number) => Promise<void>;
    activeBlock?: any;
    onUpdateBlock?: (blockId: string, text: string, voice: any, provider: string, speed: number, pitch: number) => Promise<void>;
    onDeleteBlock?: (blockId: string) => Promise<void>;
    onClearSelection?: () => void;
    onAddGhostBlock?: (text: string, voice: any, provider: string, speed: number, pitch: number) => void;
    project?: any;
    onAssetsUpdated?: (newAssets: any[]) => void;
    blockIndex?: number;
    voices?: any[];
    onAddText?: (type: string, customStyle?: any, customContent?: string) => void;
    onAddImage?: (file: { url: string; name?: string; text?: string; width?: number; height?: number; duration?: number; type: string; assetId?: string; generationId?: string }) => void;
    activeGlobalFilter?: string;
    onUpdateGlobalFilter?: (filter: string) => void;
    // Transcript callbacks
    onAddVideo?: (file: { url: string; type: string; duration?: number }) => void;
    onAddSubtitles?: (segments: { text: string; start: number; end: number }[]) => void;
    videoTrackItems?: any[];
    onAddVoice?: (assetData: {
        assetId: string;
        generationId: string;
        url: string;
        text: string;
        duration: number;
        voiceName?: string;
    }) => void;
    onAddAudio?: (assetData: {
        assetId?: string;
        generationId?: string;
        url: string;
        name?: string;
        text?: string;
        duration: number;
        voiceName?: string;
    }) => void;
    onVideoTrackUpdate?: (newItems: any[]) => void;
    onInsertAIStockClip?: (clip: any) => string | null;
    onRemoveAIClip?: (itemId: string) => void;
    onApplyCaptionDesignPlan?: (plan: any, selectedIds?: string[]) => void;
    selectedItem?: any;
    onUpdateText?: (content: string, style: any) => void;
    onSeek?: (time: number) => void;
    onSelectItem?: (id: string) => void;
    onOpenThumbnailStudio?: () => void;
    studio?: any;
}

const DynamicPanel: React.FC<DynamicPanelProps> = ({ 
    activeTool, 
    onGenerateVoice, 
    activeBlock, 
    onUpdateBlock, 
    onDeleteBlock, 
    onClearSelection, 
    onAddGhostBlock, 
    project, 
    onAssetsUpdated, 
    blockIndex, 
    voices = [], 
    onAddText, 
    onAddImage, 
    activeGlobalFilter, 
    onUpdateGlobalFilter, 
    onAddVideo, 
    onAddSubtitles, 
    videoTrackItems = [], 
    onAddVoice, 
    onAddAudio, 
    onVideoTrackUpdate, 
    onInsertAIStockClip, 
    onRemoveAIClip,
    onApplyCaptionDesignPlan,
    selectedItem,
    onUpdateText,
    onSeek,
    onSelectItem,
    onOpenThumbnailStudio,
    studio,
}) => {
    const handleAddEffectToTimeline = onAddAudio
        ? onAddAudio
        : onAddVoice
            ? (data: { assetId?: string; generationId?: string; url: string; name?: string; text?: string; duration: number; voiceName?: string }) => {
                onAddVoice({
                    assetId: data.assetId || '',
                    generationId: data.generationId || '',
                    url: data.url,
                    text: data.text || data.name || '',
                    duration: data.duration,
                    voiceName: data.voiceName,
                });
            }
            : undefined;

    const renderPanel = () => {
        switch (activeTool) {
            case 'image':
                return null; // ImageGenerationPanel rendered persistently outside switch
            case 'text':
                return null; // TextPanel rendered persistently outside switch
            case 'scenes':
                return <SceneBuilderPanel />;
            case 'characters':
                return <GenericGridPanel title="Characters" description="Manage your AI characters" itemName="character" />;
            case 'uploads':
                return (
                    <UploadsPanel
                        project={project}
                        onAssetsUpdated={onAssetsUpdated}
                        onAddAsset={onAddImage}
                        videoTrackItems={videoTrackItems}
                        onPauseTimeline={() => {
                            studio?.setIsPlaying?.(false);
                            studio?.timelineRef?.current?.pause?.();
                        }}
                    />
                );
            case 'assets':
                return (
                    <GenericGridPanel
                        title="Assets"
                        description="Manage your project assets"
                        itemName="asset"
                        projectId={project?.id}
                        project={project}
                        cards={studio?.cards}
                        videoTrackItems={videoTrackItems}
                        onAddAsset={onAddImage}
                        onAddVoice={onAddVoice}
                        onPauseTimeline={() => {
                            studio?.setIsPlaying?.(false);
                            studio?.timelineRef?.current?.pause?.();
                        }}
                    />
                );
            case 'templates':
                // [FIX] Use dedicated EffectsPanel for sound effects routed to Audio/SFX track
                return <EffectsPanel onAddToTimeline={handleAddEffectToTimeline} />;
            case 'filter':
                return <FiltersPanel activeFilter={activeGlobalFilter || 'none'} onUpdateFilter={onUpdateGlobalFilter || (() => { })} />;
            case 'media':
                return (
                    <MediaPanel
                        project={project}
                        cards={studio?.cards}
                        videoTrackItems={videoTrackItems}
                        onAssetsUpdated={onAssetsUpdated}
                        onAddAsset={onAddImage}
                        onAddVoice={onAddVoice}
                        onPauseTimeline={() => {
                            studio?.setIsPlaying?.(false);
                            studio?.timelineRef?.current?.pause?.();
                        }}
                    />
                );
            case 'motion':
                return (
                    <MotionGraphicsPanel
                        onInsertScene={(item) => {
                            if (studio?.handleAddMotionGraphicsScene) {
                                studio.handleAddMotionGraphicsScene(item);
                            } else if (studio?.onInsertMotionGraphics) {
                                studio.onInsertMotionGraphics(item);
                            } else if (onVideoTrackUpdate) {
                                onVideoTrackUpdate([...videoTrackItems, item]);
                            }
                        }}
                    />
                );
            case 'ai_audit':
                return null; // AIAuditPanel rendered persistently outside switch
            case 'ai_review':
                return <AIReviewPanel project={project} videoTrackItems={videoTrackItems} onVideoTrackUpdate={onVideoTrackUpdate as any} />;
            case 'transcript':
                return null; // TranscriptPanel rendered persistently outside switch
            case 'transitions':
                return (
                    <TransitionsPanel
                        timelineItems={videoTrackItems}
                        onUpdateTimelineItems={onVideoTrackUpdate}
                        onSeek={onSeek}
                    />
                );
            case 'voice':
                return <VoiceStudioPanel project={project} projectId={project?.id} onAddToTimeline={onAddVoice || (() => {})} videoTrackItems={videoTrackItems} />;

            case 'audio':
                // [FIX] Use EffectsPanel for global sound effects library routed to Audio/SFX track
                return <EffectsPanel onAddToTimeline={handleAddEffectToTimeline} />;
            case 'harakat':
                return (
                    <div className="h-full flex flex-col items-center justify-center gap-4 p-8 text-center bg-studio-panel">
                        <div className="p-4 rounded-full mb-2 bg-studio-bg border border-studio-ui-border">
                            <div className="text-4xl text-white">ً</div>
                        </div>
                        <h3 className="text-lg font-medium text-white">Harakat Editor</h3>
                        <p className="text-sm max-w-xs text-white/45">Auto-tashkeel and diacritics editing coming soon.</p>
                    </div>
                );
            case 'layers': {
                const layersList = Array.isArray(studio?.layersState) ? studio.layersState : [];
                const sortedLayers = [...layersList].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
                return (
                    <div className="h-full flex flex-col overflow-hidden bg-studio-panel text-white" dir="rtl">
                        <div className="px-4 py-3 border-b border-studio-ui-border/30 flex items-center justify-between">
                            <div>
                                <h3 className="text-xs font-bold text-white flex items-center gap-1.5">
                                    <LayersIcon className="w-3.5 h-3.5 text-[#00B4D8]" />
                                    <span>الطبقات والمسارات ({sortedLayers.length})</span>
                                </h3>
                                <p className="text-[10px] text-white/50">إظهار / إخفاء، كتم، أو قفل مسارات التايم لاين</p>
                            </div>
                            <div className="flex items-center gap-1">
                                {studio?.handleRequestAddLayer && (
                                    <button
                                        type="button"
                                        onClick={() => studio.handleRequestAddLayer('visual')}
                                        className="px-2 py-1 rounded bg-[#00B4D8]/15 hover:bg-[#00B4D8]/25 border border-[#00B4D8]/30 text-[10px] text-[#38bdf8] flex items-center gap-1"
                                        title="إضافة مسار بصري"
                                    >
                                        <Plus className="w-3 h-3" />
                                        <span>مرئي</span>
                                    </button>
                                )}
                                {studio?.handleRequestAddAudioLayer && (
                                    <button
                                        type="button"
                                        onClick={() => studio.handleRequestAddAudioLayer()}
                                        className="px-2 py-1 rounded bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-[10px] text-emerald-300 flex items-center gap-1"
                                        title="إضافة مسار صوتي"
                                    >
                                        <Plus className="w-3 h-3" />
                                        <span>صوتي</span>
                                    </button>
                                )}
                            </div>
                        </div>
                        <div className="flex-1 overflow-y-auto custom-scrollbar p-3 space-y-2">
                            {sortedLayers.length === 0 ? (
                                <div className="p-6 text-center text-xs text-white/45">
                                    لا توجد طبقات بعد. أضف وسائط أو شغّل المخرج الذكي.
                                </div>
                            ) : (
                                sortedLayers.map((layer) => {
                                    const layerItems = (videoTrackItems || [])
                                        .filter((it: any) => it.layerId === layer.id || (it.layerIndex === layer.order && (layer.type === 'audio' ? ['audio', 'music', 'voice', 'sfx'].includes(it.type) : !['audio', 'music', 'voice', 'sfx'].includes(it.type))))
                                        .sort((a: any, b: any) => (a.start || 0) - (b.start || 0));
                                    const isAudio = layer.type === 'audio';
                                    return (
                                        <div key={layer.id} className="rounded-xl bg-studio-bg border border-white/10 p-2.5 space-y-2">
                                            <div className="flex items-center justify-between gap-2">
                                                <div className="flex items-center gap-2 min-w-0">
                                                    {isAudio ? (
                                                        <Music className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                                                    ) : (
                                                        <Film className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                                                    )}
                                                    <span className="text-xs font-semibold truncate">{layer.name}</span>
                                                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/5 text-white/60 font-mono">
                                                        {layerItems.length}
                                                    </span>
                                                </div>
                                                <div className="flex items-center gap-1 shrink-0">
                                                    <button
                                                        type="button"
                                                        onClick={() => studio?.handleLayerUpdate?.(layer.id, { isVisible: !layer.isVisible })}
                                                        className={`p-1 rounded ${layer.isVisible ? 'text-white/75 hover:bg-white/10' : 'text-amber-400 bg-amber-500/10'}`}
                                                        title={layer.isVisible ? 'إخفاء المسار' : 'إظهار المسار'}
                                                    >
                                                        {layer.isVisible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => studio?.handleLayerUpdate?.(layer.id, { isMuted: !layer.isMuted })}
                                                        className={`p-1 rounded ${!layer.isMuted ? 'text-white/75 hover:bg-white/10' : 'text-rose-400 bg-rose-500/10'}`}
                                                        title={layer.isMuted ? 'تشغيل الصوت' : 'كتم الصوت'}
                                                    >
                                                        {layer.isMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => studio?.handleLayerUpdate?.(layer.id, { isLocked: !layer.isLocked })}
                                                        className={`p-1 rounded ${!layer.isLocked ? 'text-white/75 hover:bg-white/10' : 'text-amber-300 bg-amber-500/15'}`}
                                                        title={layer.isLocked ? 'فك القفل' : 'قفل المسار'}
                                                    >
                                                        {layer.isLocked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                                                    </button>
                                                </div>
                                            </div>
                                            {/* Direct Track Volume Control (0% - 300% boost) */}
                                            <div className="flex items-center gap-2 pt-1 border-t border-white/5">
                                                <Volume2 className={`w-3.5 h-3.5 shrink-0 ${((layerItems[0]?.volume ?? 1) > 1 && !layer.isMuted) ? 'text-[#3b82f6]' : 'text-white/50'}`} />
                                                <input
                                                    dir="ltr"
                                                    type="range"
                                                    min="0"
                                                    max="3"
                                                    step="0.05"
                                                    value={layer.isMuted ? 0 : (layerItems[0]?.volume ?? 1)}
                                                    onChange={(e) => {
                                                        const nextVol = parseFloat(e.target.value);
                                                        if (layer.isMuted && nextVol > 0) {
                                                            studio?.handleLayerUpdate?.(layer.id, { isMuted: false });
                                                        }
                                                        const trackId = isAudio
                                                            ? `t-music-${layer.order ?? 0}`
                                                            : `t-video-${layer.order ?? 0}`;
                                                        if (studio?.handleTrackVolumeChange) {
                                                            studio.handleTrackVolumeChange(trackId, nextVol);
                                                        } else if (onVideoTrackUpdate) {
                                                            onVideoTrackUpdate(
                                                                (videoTrackItems || []).map((it: any) => {
                                                                    const sameTrack = it.layerId
                                                                        ? it.layerId === layer.id
                                                                        : (it.layerIndex ?? 0) === (layer.order ?? 0) && (isAudio ? ['audio', 'music', 'voice', 'sfx'].includes(it.type) : !['audio', 'music', 'voice', 'sfx'].includes(it.type));
                                                                    return sameTrack ? { ...it, volume: nextVol, isMuted: nextVol === 0 } : it;
                                                                })
                                                            );
                                                        }
                                                    }}
                                                    className="flex-1 h-1 accent-[#3b82f6] cursor-pointer bg-[#252c3b] rounded-lg appearance-none"
                                                    title="التحكم في صوت كامل المسار (0% - 300%)"
                                                />
                                                <span
                                                    dir="ltr"
                                                    className={`text-[10px] font-mono w-9 text-right shrink-0 ${
                                                        ((layerItems[0]?.volume ?? 1) > 1 && !layer.isMuted)
                                                            ? 'text-[#3b82f6] font-bold'
                                                            : 'text-white/60'
                                                    }`}
                                                >
                                                    {layer.isMuted ? '0%' : `${Math.round((layerItems[0]?.volume ?? 1) * 100)}%`}
                                                </span>
                                            </div>
                                            {layerItems.length > 0 && (
                                                <div className="flex flex-wrap gap-1 pt-1 border-t border-white/5">
                                                    {layerItems.slice(0, 10).map((it: any) => (
                                                        <button
                                                            key={it.id}
                                                            type="button"
                                                            onClick={() => {
                                                                onSelectItem?.(it.id);
                                                                onSeek?.(it.start || 0);
                                                            }}
                                                            className="text-[10px] px-2 py-0.5 rounded bg-white/5 hover:bg-[#00B4D8]/20 border border-white/10 text-white/80 truncate max-w-[150px]"
                                                            title={`${it.name || it.type} (${Number(it.start || 0).toFixed(1)}s)`}
                                                        >
                                                            {it.name || it.type}
                                                        </button>
                                                    ))}
                                                </div>
                                            )}
                                        </div>
                                    );
                                })
                            )}
                        </div>
                    </div>
                );
            }
            default:
                return (
                    <div className="h-full flex items-center justify-center bg-studio-panel text-white/45">
                        <p>Select a tool to start editing</p>
                    </div>
                );
        }
    };

    return (
        <div className="flex-1 border-t border-border overflow-hidden h-full flex flex-col min-h-0 relative bg-studio-panel">
            {/* TextPanel is ALWAYS mounted to preserve AI caption designer, generation state, and form inputs across tab switches */}
            <div style={{ display: activeTool === 'text' ? 'flex' : 'none' }} className="h-full flex-1 min-h-0 flex flex-col overflow-hidden">
                <TextPanel
                    onAddText={onAddText}
                    projectId={project?.id}
                    videoTrackItems={videoTrackItems}
                    onApplyCaptionDesignPlan={onApplyCaptionDesignPlan}
                    selectedItem={selectedItem}
                    onUpdateText={onUpdateText}
                    onSeek={onSeek}
                    onSelectItem={onSelectItem}
                    onVideoTrackUpdate={onVideoTrackUpdate}
                />
            </div>
            {/* ImageGenerationPanel is ALWAYS mounted to preserve AI image generation state across tab switches */}
            <div style={{ display: activeTool === 'image' ? 'flex' : 'none' }} className="h-full flex-1 min-h-0 flex flex-col overflow-hidden">
                <ImageGenerationPanel
                    project={project}
                    onAddImage={onAddImage}
                    onAssetsUpdated={onAssetsUpdated}
                    onOpenThumbnailStudio={onOpenThumbnailStudio}
                />
            </div>
            {/* TranscriptPanel is ALWAYS mounted to preserve upload/polling state across tab switches */}
            <div style={{ display: activeTool === 'transcript' ? 'flex' : 'none' }} className="h-full flex-1 min-h-0 flex flex-col overflow-hidden">
                <TranscriptPanel
                    project={project}
                    projectId={project?.id}
                    projectAssets={project?.assets || []}
                    onAddVideo={onAddVideo}
                    onAddSubtitles={onAddSubtitles}
                    videoTrackItems={videoTrackItems}
                    onApplyCaptionDesignPlan={onApplyCaptionDesignPlan}
                />
            </div>
            {/* AIAuditPanel is ALWAYS mounted to preserve AI background analysis & loaded results across tab switches */}
            <div style={{ display: activeTool === 'ai_audit' ? 'flex' : 'none' }} className="h-full flex-1 min-h-0 flex flex-col overflow-hidden">
                <AIAuditPanel 
                    project={project} 
                    videoTrackItems={videoTrackItems} 
                    onInsertAIStockClip={onInsertAIStockClip}
                    onRemoveAIClip={onRemoveAIClip}
                    onAssetsUpdated={onAssetsUpdated}
                />
            </div>
            {/* AIDirectorPanel is ALWAYS mounted to preserve AI scene planning, prompt inputs, and review state across tab switches */}
            <div style={{ display: (activeTool === 'ai_director' || activeTool === 'scenes') ? 'flex' : 'none' }} className="h-full flex-1 min-h-0 flex flex-col overflow-hidden">
                {studio && <AIDirectorPanel studio={studio} />}
            </div>
            {/* Other panels render normally */}
            {activeTool !== 'text' && activeTool !== 'image' && activeTool !== 'transcript' && activeTool !== 'ai_audit' && activeTool !== 'ai_director' && activeTool !== 'scenes' && renderPanel()}
        </div>
    );
};

export default DynamicPanel;
