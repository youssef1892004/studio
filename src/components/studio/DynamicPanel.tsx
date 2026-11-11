import React from 'react';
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
            case 'layers':
                return (
                    <div className="h-full flex flex-col items-center justify-center gap-4 p-8 text-center bg-studio-panel">
                        <div className="p-4 rounded-full mb-2 bg-studio-bg border border-studio-ui-border">
                            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-8 h-8"><path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z" /><path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65" /><path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65" /></svg>
                        </div>
                        <h3 className="text-lg font-medium text-white">Layers</h3>
                        <p className="text-sm max-w-xs text-white/45">Manage timeline layers and stacking order here.</p>
                    </div>
                );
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
