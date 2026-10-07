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
import AIAssistantPanel from './panels/AIAssistantPanel';
import VoiceStudioPanel from './VoiceStudioPanel';
import AIAuditPanel from './panels/AIAuditPanel';
import AIReviewPanel from './panels/AIReviewPanel';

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
    onAddImage?: (file: { url: string; width?: number; height?: number; type: string }) => void;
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
}

const DynamicPanel: React.FC<DynamicPanelProps> = ({ activeTool, onGenerateVoice, activeBlock, onUpdateBlock, onDeleteBlock, onClearSelection, onAddGhostBlock, project, onAssetsUpdated, blockIndex, voices = [], onAddText, onAddImage, activeGlobalFilter, onUpdateGlobalFilter, onAddVideo, onAddSubtitles, videoTrackItems = [], onAddVoice, onAddAudio, onVideoTrackUpdate }) => {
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
                return <ImageGenerationPanel />;
            case 'text':
                return <TextPanel onAddText={onAddText} />;
            case 'scenes':
                return <SceneBuilderPanel />;
            case 'characters':
                return <GenericGridPanel title="Characters" description="Manage your AI characters" itemName="character" />;
            case 'uploads':
                return <UploadsPanel project={project} onAssetsUpdated={onAssetsUpdated} onAddAsset={onAddImage} />;
            case 'assets':
                return <GenericGridPanel title="Assets" description="Manage your project assets" itemName="asset" projectId={project?.id} />;
            case 'templates':
                // [FIX] Use dedicated EffectsPanel for sound effects routed to Audio/SFX track
                return <EffectsPanel onAddToTimeline={handleAddEffectToTimeline} />;
            case 'filter':
                return <FiltersPanel activeFilter={activeGlobalFilter || 'none'} onUpdateFilter={onUpdateGlobalFilter || (() => { })} />;
            case 'media':
                return <MediaPanel project={project} onAssetsUpdated={onAssetsUpdated} onAddAsset={onAddImage} />;
            case 'ai_assistant':
                return null; // AIAssistantPanel rendered persistently outside switch
            case 'ai_audit':
                return null; // AIAuditPanel rendered persistently outside switch
            case 'ai_review':
                return <AIReviewPanel project={project} videoTrackItems={videoTrackItems} onVideoTrackUpdate={onVideoTrackUpdate as any} />;
            case 'transcript':
                return null; // TranscriptPanel rendered persistently outside switch
            case 'voice':
                return <VoiceStudioPanel project={project} projectId={project?.id} onAddToTimeline={onAddVoice || (() => {})} videoTrackItems={videoTrackItems} />;

            case 'audio':
                // [FIX] Use EffectsPanel for global sound effects library routed to Audio/SFX track
                return <EffectsPanel onAddToTimeline={handleAddEffectToTimeline} />;
            case 'harakat':
                return (
                    <div className="h-full flex flex-col items-center justify-center text-studio-text-light/50 dark:text-studio-text/50 gap-4 p-8 text-center">
                        <div className="p-4 bg-muted/10 rounded-full mb-2">
                            <div className="text-4xl">ً</div>
                        </div>
                        <h3 className="text-lg font-medium text-foreground">Harakat Editor</h3>
                        <p className="text-sm max-w-xs">Auto-tashkeel and diacritics editing coming soon.</p>
                    </div>
                );
            case 'layers':
                return (
                    <div className="h-full flex flex-col items-center justify-center text-studio-text-light/50 dark:text-studio-text/50 gap-4 p-8 text-center">
                        <div className="p-4 bg-muted/10 rounded-full mb-2">
                            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="lucide lucide-layers w-8 h-8"><path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z" /><path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65" /><path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65" /></svg>
                        </div>
                        <h3 className="text-lg font-medium text-foreground">Layers</h3>
                        <p className="text-sm max-w-xs">Manage timeline layers and stacking order here.</p>
                    </div>
                );
            default:
                return (
                    <div className="h-full flex items-center justify-center text-studio-text-light/50 dark:text-studio-text/50">
                        <p>Select a tool to start editing</p>
                    </div>
                );
        }
    };

    return (
        <div className="flex-1 bg-card border-t border-border overflow-hidden h-full flex flex-col min-h-0 relative">
            {/* TranscriptPanel is ALWAYS mounted to preserve upload/polling state across tab switches */}
            <div style={{ display: activeTool === 'transcript' ? 'flex' : 'none' }} className="h-full flex-1 min-h-0 flex flex-col overflow-hidden">
                <TranscriptPanel
                    project={project}
                    projectId={project?.id}
                    projectAssets={project?.assets || []}
                    onAddVideo={onAddVideo}
                    onAddSubtitles={onAddSubtitles}
                    videoTrackItems={videoTrackItems}
                />
            </div>
            {/* AIAuditPanel is ALWAYS mounted to preserve AI background analysis & loaded results across tab switches */}
            <div style={{ display: activeTool === 'ai_audit' ? 'flex' : 'none' }} className="h-full flex-1 min-h-0 flex flex-col overflow-hidden">
                <AIAuditPanel 
                    project={project} 
                    videoTrackItems={videoTrackItems} 
                />
            </div>
            {/* AIAssistantPanel is ALWAYS mounted to preserve conversation state across tab switches */}
            <div style={{ display: activeTool === 'ai_assistant' ? 'flex' : 'none' }} className="h-full flex-1 min-h-0 flex flex-col overflow-hidden">
                <AIAssistantPanel 
                    project={project} 
                    videoTrackItems={videoTrackItems} 
                />
            </div>
            {/* Other panels render normally */}
            {activeTool !== 'transcript' && activeTool !== 'ai_audit' && activeTool !== 'ai_assistant' && renderPanel()}
        </div>
    );
};

export default DynamicPanel;
