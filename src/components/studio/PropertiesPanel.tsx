import React, { useEffect } from 'react';
import { AnimationControls } from './properties-panel/AnimationControls';
import { AudioControls } from './properties-panel/AudioControls';
import { CanvasPropertiesView } from './properties-panel/CanvasPropertiesView';
import { MediaControls } from './properties-panel/MediaControls';
import { PropertiesHeader } from './properties-panel/PropertiesHeader';
import { TextControls } from './properties-panel/TextControls';
import type { PropertiesPanelProps } from './properties-panel/types';

const PropertiesPanel: React.FC<PropertiesPanelProps> = ({
    selectedItem,
    currentGlobalSpeed,
    onUpdateVolume,
    onUpdateSpeed,
    onDelete,
    onUpdateText,
    onUpdateTransform,
    onUpdateVisibility,
    onUpdateAnimation,
    onUpdateAdjustments,
    onUpdateCrop,
    onUpdateMute,
    onUpdateFade,
    onUpdateTrimStart,
    onApplyStyleToAllText,
    onAnalyzeVideo,
    onApplyAutoCut,
    onDetachAudio,
    onSplitAtPlayhead,
    onAutoRemoveSilence,
    canvasSettings,
    onUpdateCanvasSettings,
    activePresetId = 'tiktok',
    onUpdatePreset,
}) => {
    const [animationTab, setAnimationTab] = React.useState<'in' | 'out'>('in');
    const [openSections, setOpenSections] = React.useState<string[]>([
        'composition',
        'background',
        'safeZones',
        'padding',
        'transform',
        'content',
        'typography',
        'crop',
        'style',
        'timing',
        'audio',
        'animation',
        'ai_tools',
    ]);

    const toggleSection = (section: string) => {
        setOpenSections((prev) =>
            prev.includes(section)
                ? prev.filter((s) => s !== section)
                : [...prev, section],
        );
    };

    useEffect(() => {
        const handleFocus = () => {
            const input = document.getElementById('properties-text-editor');
            if (input) {
                input.focus();
                (input as HTMLTextAreaElement).select();
                if (!openSections.includes('content')) {
                    setOpenSections((prev) => [...prev, 'content']);
                }
            }
        };
        window.addEventListener('studio:focus-text', handleFocus);
        return () =>
            window.removeEventListener('studio:focus-text', handleFocus);
    }, [openSections]);

    if (!selectedItem) {
        return (
            <CanvasPropertiesView
                canvasSettings={canvasSettings}
                onUpdateCanvasSettings={onUpdateCanvasSettings}
                activePresetId={activePresetId}
                onUpdatePreset={onUpdatePreset}
                openSections={openSections}
                toggleSection={toggleSection}
            />
        );
    }

    return (
        <div className="h-full w-full bg-[#121212] flex flex-col text-gray-300 select-none border-l border-[#333]/30">
            {/* Header */}
            <PropertiesHeader selectedItem={selectedItem} onDelete={onDelete} />

            {/* Content */}
            <div className="flex-1 overflow-y-auto custom-scrollbar pb-8">
                {/* 1. TEXT CONTROLS */}
                {selectedItem.type === 'text' && onUpdateText && (
                    <TextControls
                        selectedItem={selectedItem}
                        onUpdateText={onUpdateText}
                        onApplyStyleToAllText={onApplyStyleToAllText}
                        openSections={openSections}
                        toggleSection={toggleSection}
                    />
                )}

                {/* 2. MEDIA CONTROLS (Video, Image, Scene) */}
                {(selectedItem.type === 'video' ||
                    selectedItem.type === 'image' ||
                    selectedItem.type === 'scene') && (
                    <MediaControls
                        selectedItem={selectedItem}
                        onUpdateTransform={onUpdateTransform}
                        onUpdateCrop={onUpdateCrop}
                        onUpdateAdjustments={onUpdateAdjustments}
                        onApplyAutoCut={onApplyAutoCut}
                        onAnalyzeVideo={onAnalyzeVideo}
                        currentGlobalSpeed={currentGlobalSpeed}
                        onUpdateSpeed={onUpdateSpeed}
                        onUpdateVolume={onUpdateVolume}
                        onDetachAudio={onDetachAudio}
                        openSections={openSections}
                        toggleSection={toggleSection}
                    />
                )}

                {/* 3. AUDIO ONLY (Voice/Music) */}
                {(selectedItem.type === 'voice' ||
                    selectedItem.type === 'music') && (
                    <AudioControls
                        selectedItem={selectedItem}
                        onUpdateMute={onUpdateMute}
                        onUpdateVolume={onUpdateVolume}
                        onUpdateSpeed={onUpdateSpeed}
                        onSplitAtPlayhead={onSplitAtPlayhead}
                        onAutoRemoveSilence={onAutoRemoveSilence}
                        onUpdateFade={onUpdateFade}
                        openSections={openSections}
                        toggleSection={toggleSection}
                    />
                )}

                {/* 4. ANIMATION (Generic) */}
                {onUpdateAnimation && (
                    <AnimationControls
                        selectedItem={selectedItem}
                        onUpdateAnimation={onUpdateAnimation}
                        animationTab={animationTab}
                        setAnimationTab={setAnimationTab}
                        openSections={openSections}
                        toggleSection={toggleSection}
                    />
                )}
            </div>
        </div>
    );
};

export default PropertiesPanel;
