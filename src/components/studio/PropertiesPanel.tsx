import React, { useState } from 'react';
import type { PropertiesPanelProps, SelectedItem } from './properties-panel/types';
import { CanvasPropertiesView } from './properties-panel/CanvasPropertiesView';
import { PropertiesHeader } from './properties-panel/PropertiesHeader';
import { TextControls } from './properties-panel/TextControls';
import { AnimationControls } from './properties-panel/AnimationControls';
import { MediaControls } from './properties-panel/MediaControls';
import { AudioControls } from './properties-panel/AudioControls';
import { MotionGraphicsInspector } from './motion-graphics/MotionGraphicsInspector';
import { RemotionInspector } from './remotion/RemotionInspector';
import {
    Layers,
    Trash2,
    Lock,
    X,
    CheckSquare,
} from 'lucide-react';

export type { PropertiesPanelProps } from './properties-panel/types';

function isTextType(type: string) {
    return type === 'text' || type === 'subtitle';
}

function isAudioType(type: string) {
    return (
        type === 'voice' ||
        type === 'music' ||
        type === 'audio' ||
        type === 'sfx'
    );
}

function isVisualMediaType(type: string) {
    return type === 'video' || type === 'image';
}

export default function PropertiesPanel({
    selectedItem,
    selectedItems = [],
    isTrackLocked = false,
    lockedLayerName,
    currentGlobalSpeed,
    onUpdateVolume,
    onApplyVolumeToTrack,
    onUpdateSpeed,
    onDelete,
    onClearSelection,
    onUpdateText,
    onUpdateTransform,
    onUpdateVisibility,
    onUpdateAnimation,
    onUpdateAdjustments,
    onUpdateCrop,
    onUpdateTiming,
    onUpdateMute,
    onUpdateFade,
    onUpdateTrimStart,
    onReplaceMedia,
    onApplyStyleToAllText,
    onAnalyzeVideo,
    onApplyAutoCut,
    onDetachAudio,
    onSplitAtPlayhead,
    onAutoRemoveSilence,
    canvasSettings,
    onUpdateCanvasSettings,
    activePresetId,
    onUpdatePreset,
    onUpdateMotionGraphics,
    projectId,
    projectAssets,
    contextItems,
    onApplyCaptionDesignPlan,
    selectedMotionElementId,
    onSelectMotionElementId,
    currentTime = 0,
    canUndo,
    canRedo,
    onUndo,
    onRedo,
    onApplyMotionScene,
}: PropertiesPanelProps) {
    // Collapsible Inspector section state
    const [openSections, setOpenSections] = useState<Record<string, boolean>>({
        text: true,
        typography: true,
        effects: false,
        animation: true,
        transform: true,
        crop: false,
        style: true,
        timing: true,
        audio: true,
        ai: true,
        composition: true,
        background: true,
        safeZones: true,
        padding: false,
    });

    const [animationTab, setAnimationTab] = useState<'in' | 'out'>('in');

    const toggleSection = (key: string) => {
        setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
    };

    const openSectionsList = Object.entries(openSections)
        .filter(([, v]) => v)
        .map(([k]) => k);

    // 1. EMPTY SELECTION -> Composition / Canvas Properties View
    if (!selectedItem) {
        return (
            <CanvasPropertiesView
                onUpdatePreset={onUpdatePreset}
                activePresetId={activePresetId}
                canvasSettings={canvasSettings}
                onUpdateCanvasSettings={onUpdateCanvasSettings}
                openSections={openSectionsList}
                toggleSection={toggleSection}
            />
        );
    }

    // 2. MULTIPLE SELECTION MODE (When 2+ Timeline items are selected)
    const isMultiSelect = selectedItems && selectedItems.length > 1;
    if (isMultiSelect) {
        const allText = selectedItems.every((i) => isTextType(i.type));
        const allAudio = selectedItems.every((i) => isAudioType(i.type));
        const allVisualMedia = selectedItems.every((i) =>
            isVisualMediaType(i.type)
        );
        const allVideos = selectedItems.every((i) => i.type === 'video');
        const isCompatibleGroup = allText || allAudio || allVisualMedia;

        // Count by type for summary badges
        const typeCounts = selectedItems.reduce<Record<string, number>>(
            (acc, item) => {
                acc[item.type] = (acc[item.type] || 0) + 1;
                return acc;
            },
            {}
        );

        return (
            <div className="h-full w-full bg-[#0d1117] flex flex-col text-slate-300 select-none border-l border-[#1e2636]">
                {/* Multi-Selection Header */}
                <div className="border-b border-[#1e2636] bg-[#111620] px-3.5 py-2.5">
                    <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wider bg-blue-500/15 text-blue-400 border border-blue-500/30">
                                <Layers size={11} />
                                {selectedItems.length} Items Selected
                            </span>
                            {isTrackLocked && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-semibold uppercase tracking-wider bg-amber-500/15 text-amber-400 border border-amber-500/30">
                                    <Lock size={9} />
                                    Locked
                                </span>
                            )}
                        </div>

                        <div className="flex items-center gap-1">
                            {onClearSelection && (
                                <button
                                    type="button"
                                    onClick={onClearSelection}
                                    className="p-1.5 rounded-md border border-[#252f42] bg-[#151b26] text-slate-400 hover:text-white transition-colors"
                                    title="Clear Selection (Esc)"
                                >
                                    <X size={13} />
                                </button>
                            )}
                            <button
                                type="button"
                                disabled={isTrackLocked}
                                onClick={() => onDelete()}
                                className="p-1.5 rounded-md border border-[#252f42] bg-[#151b26] text-slate-400 hover:text-red-400 hover:bg-red-500/10 hover:border-red-500/30 transition-colors disabled:opacity-40 disabled:pointer-events-none"
                                title="Delete Selected Items"
                            >
                                <Trash2 size={13} />
                            </button>
                        </div>
                    </div>

                    <div className="mt-2 flex flex-wrap gap-1">
                        {Object.entries(typeCounts).map(([type, count]) => (
                            <span
                                key={type}
                                className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-[#151b26] border border-[#252f42] text-slate-300 uppercase"
                            >
                                {count} {type}
                            </span>
                        ))}
                    </div>
                </div>

                {/* Locked Track Notice */}
                {isTrackLocked && (
                    <div className="mx-3.5 mt-3 p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 flex items-center gap-2 text-xs text-amber-300">
                        <Lock size={14} className="shrink-0 text-amber-400" />
                        <span>
                            Selected items are on a locked track. Unlock the
                            track in the Timeline to edit properties.
                        </span>
                    </div>
                )}

                <div
                    className={`flex-1 overflow-y-auto custom-scrollbar pb-8 ${isTrackLocked
                            ? 'pointer-events-none opacity-60'
                            : ''
                        }`}
                >
                    {isCompatibleGroup ? (
                        <>
                            <div className="mx-3.5 my-2.5 p-2.5 rounded-lg bg-blue-500/10 border border-blue-500/25 flex items-center gap-2 text-[11px] text-blue-200">
                                <CheckSquare
                                    size={13}
                                    className="text-blue-400 shrink-0"
                                />
                                <span>
                                    Batch editing{' '}
                                    <strong>{selectedItems.length}</strong>{' '}
                                    compatible{' '}
                                    {allText
                                        ? 'text clips'
                                        : allAudio
                                            ? 'audio clips'
                                            : 'media clips'}
                                    . Changes apply to all selected items.
                                </span>
                            </div>

                            {allText && (
                                <>
                                    <TextControls
                                        selectedItem={selectedItem}
                                        openSections={openSections}
                                        toggleSection={toggleSection}
                                        onUpdateText={onUpdateText}
                                        onUpdateTransform={onUpdateTransform}
                                        onApplyStyleToAllText={
                                            onApplyStyleToAllText
                                        }
                                        projectId={projectId}
                                        contextItems={contextItems}
                                        onApplyCaptionDesignPlan={
                                            onApplyCaptionDesignPlan
                                        }
                                    />
                                    <AnimationControls
                                        selectedItem={selectedItem}
                                        openSections={openSections}
                                        toggleSection={toggleSection}
                                        animationTab={animationTab}
                                        setAnimationTab={setAnimationTab}
                                        onUpdateAnimation={onUpdateAnimation}
                                    />
                                </>
                            )}

                            {allVisualMedia && (
                                <>
                                    <MediaControls
                                        selectedItem={selectedItem}
                                        openSections={openSections}
                                        toggleSection={toggleSection}
                                        onUpdateTransform={onUpdateTransform}
                                        onUpdateAdjustments={
                                            onUpdateAdjustments
                                        }
                                        onUpdateCrop={onUpdateCrop}
                                        onApplyAutoCut={onApplyAutoCut}
                                        onAnalyzeVideo={onAnalyzeVideo}
                                        currentGlobalSpeed={currentGlobalSpeed}
                                        onUpdateSpeed={onUpdateSpeed}
                                    />
                                    {allVideos && (
                                        <AudioControls
                                            selectedItem={selectedItem}
                                            openSections={openSections}
                                            toggleSection={toggleSection}
                                            currentGlobalSpeed={
                                                currentGlobalSpeed
                                            }
                                            onUpdateVolume={onUpdateVolume}
                                            onApplyVolumeToTrack={onApplyVolumeToTrack}
                                            onUpdateSpeed={onUpdateSpeed}
                                            onUpdateMute={onUpdateMute}
                                            onUpdateFade={onUpdateFade}
                                        />
                                    )}
                                    <AnimationControls
                                        selectedItem={selectedItem}
                                        openSections={openSections}
                                        toggleSection={toggleSection}
                                        animationTab={animationTab}
                                        setAnimationTab={setAnimationTab}
                                        onUpdateAnimation={onUpdateAnimation}
                                    />
                                </>
                            )}

                            {allAudio && (
                                <AudioControls
                                    selectedItem={selectedItem}
                                    openSections={openSections}
                                    toggleSection={toggleSection}
                                    currentGlobalSpeed={currentGlobalSpeed}
                                    onUpdateVolume={onUpdateVolume}
                                    onApplyVolumeToTrack={onApplyVolumeToTrack}
                                    onUpdateSpeed={onUpdateSpeed}
                                    onUpdateMute={onUpdateMute}
                                    onUpdateFade={onUpdateFade}
                                    onUpdateTrimStart={onUpdateTrimStart}
                                />
                            )}
                        </>
                    ) : (
                        /* Mixed / Incompatible item types selected */
                        <div className="p-4 space-y-4">
                            <div className="p-3.5 rounded-lg bg-[#151b26] border border-[#252f42] space-y-2">
                                <h3 className="text-xs font-semibold text-slate-100">
                                    Mixed Selection ({selectedItems.length}{' '}
                                    Items)
                                </h3>
                                <p className="text-[11px] text-slate-400 leading-relaxed">
                                    You have selected multiple items of
                                    different types. Select items of the same
                                    category (e.g. only Text clips or only Video
                                    clips) to batch-edit shared properties, or
                                    select a single item.
                                </p>
                            </div>

                            <div className="space-y-1.5">
                                <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                                    Selected Clips
                                </span>
                                <div className="space-y-1 max-h-60 overflow-y-auto custom-scrollbar pr-1">
                                    {selectedItems.map((item: SelectedItem) => (
                                        <div
                                            key={item.id}
                                            className="px-2.5 py-2 rounded bg-[#111620] border border-[#1e2636] flex items-center justify-between text-xs"
                                        >
                                            <span className="truncate text-slate-200 max-w-[170px]">
                                                {item.name ||
                                                    item.content ||
                                                    item.id.substring(0, 8)}
                                            </span>
                                            <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-[#151b26] text-slate-400 border border-[#252f42]">
                                                {item.type}
                                            </span>
                                        </div>
                                    ))}
                                </div>
                            </div>

                            <button
                                type="button"
                                disabled={isTrackLocked}
                                onClick={() => onDelete()}
                                className="w-full py-2 px-3 rounded-md bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-red-300 text-xs font-medium flex items-center justify-center gap-2 transition-colors disabled:opacity-40"
                            >
                                <Trash2 size={13} />
                                <span>
                                    Delete All {selectedItems.length} Selected
                                    Items
                                </span>
                            </button>
                        </div>
                    )}
                </div>
            </div>
        );
    }

    // 3. MOTION GRAPHICS SCENE INSPECTOR
    if (selectedItem.motionGraphics) {
        return (
            <div className="h-full w-full bg-[#0d1117] flex flex-col text-slate-300 select-none border-l border-[#1e2636]">
                <PropertiesHeader
                    selectedItem={selectedItem}
                    onDelete={onDelete}
                    onUpdateVisibility={onUpdateVisibility}
                    isTrackLocked={isTrackLocked}
                    lockedLayerName={lockedLayerName}
                />
                {isTrackLocked && (
                    <div className="mx-3.5 mt-2.5 p-2 rounded-lg bg-amber-500/10 border border-amber-500/30 flex items-center gap-2 text-[11px] text-amber-300">
                        <Lock size={13} className="shrink-0 text-amber-400" />
                        <span>
                            Track is locked. Unlock in Timeline to edit scene.
                        </span>
                    </div>
                )}
                <div
                    className={`flex-1 overflow-y-auto custom-scrollbar ${isTrackLocked
                            ? 'pointer-events-none opacity-60'
                            : ''
                        }`}
                >
                    <MotionGraphicsInspector
                        item={selectedItem as any}
                        currentTime={currentTime}
                        selectedElementId={selectedMotionElementId || undefined}
                        onSelectElementId={onSelectMotionElementId}
                        projectId={projectId}
                        projectAssets={projectAssets}
                        canUndo={canUndo}
                        canRedo={canRedo}
                        onUndo={onUndo}
                        onRedo={onRedo}
                        onApplyMotionScene={onApplyMotionScene}
                        onUpdateItem={(updated, isCommit = true) => {
                            if (
                                onUpdateMotionGraphics &&
                                updated.motionGraphics
                            ) {
                                onUpdateMotionGraphics(
                                    updated.motionGraphics,
                                    isCommit
                                );
                            }
                        }}
                    />
                </div>
            </div>
        );
    }

    // 4. REMOTION SCENE INSPECTOR
    if ((selectedItem as any).remotionScene) {
        return (
            <div className="h-full w-full bg-[#0d1117] flex flex-col text-slate-300 select-none border-l border-[#1e2636]">
                <PropertiesHeader
                    selectedItem={selectedItem}
                    onDelete={onDelete}
                    onUpdateVisibility={onUpdateVisibility}
                    isTrackLocked={isTrackLocked}
                    lockedLayerName={lockedLayerName}
                />
                <div className="flex-1 overflow-y-auto custom-scrollbar">
                    <RemotionInspector
                        item={selectedItem as any}
                        projectId={projectId}
                        onUpdateItem={(updated) => {
                            if (onUpdateMotionGraphics) {
                                onUpdateMotionGraphics(updated as any);
                            }
                        }}
                    />
                </div>
            </div>
        );
    }

    // 5. SINGLE ITEM CONTEXT-AWARE INSPECTOR
    const isTextOrSubtitle = isTextType(selectedItem.type);
    const isVisualClip =
        selectedItem.type === 'video' ||
        selectedItem.type === 'image' ||
        selectedItem.type === 'scene';
    const hasAudioSection =
        isAudioType(selectedItem.type) ||
        selectedItem.type === 'video' ||
        (selectedItem.type === 'scene' &&
            Boolean(selectedItem.url || selectedItem.audioUrl));
    const supportsEntranceExitAnimation =
        isTextOrSubtitle ||
        selectedItem.type === 'video' ||
        selectedItem.type === 'image';

    return (
        <div className="h-full w-full bg-[#0d1117] flex flex-col text-slate-300 select-none border-l border-[#1e2636]">
            {/* Item Header with Type Badge, Name, Timing, Visibility & Delete */}
            <PropertiesHeader
                selectedItem={selectedItem}
                onDelete={onDelete}
                onUpdateVisibility={onUpdateVisibility}
                isTrackLocked={isTrackLocked}
                lockedLayerName={lockedLayerName}
            />

            {/* Locked Track Banner */}
            {isTrackLocked && (
                <div className="mx-3.5 mt-3 p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 flex items-center gap-2 text-xs text-amber-300">
                    <Lock size={14} className="shrink-0 text-amber-400" />
                    <span>
                        {lockedLayerName
                            ? `Track "${lockedLayerName}" is locked.`
                            : 'Parent track is locked.'}{' '}
                        Unlock the track in the Timeline to edit this item.
                    </span>
                </div>
            )}

            {/* Context-Aware Scrollable Inspector Body */}
            <div
                className={`flex-1 overflow-y-auto custom-scrollbar pb-8 ${isTrackLocked ? 'pointer-events-none opacity-60' : ''
                    }`}
            >
                {/* A. TEXT & SUBTITLE INSPECTOR */}
                {isTextOrSubtitle && (
                    <TextControls
                        selectedItem={selectedItem}
                        openSections={openSections}
                        toggleSection={toggleSection}
                        onUpdateText={onUpdateText}
                        onUpdateTransform={onUpdateTransform}
                        onUpdateTiming={onUpdateTiming}
                        onApplyStyleToAllText={onApplyStyleToAllText}
                        projectId={projectId}
                        contextItems={contextItems}
                        onApplyCaptionDesignPlan={onApplyCaptionDesignPlan}
                    />
                )}

                {/* B. VISUAL MEDIA INSPECTOR (Video, Image, Non-MG Scene) */}
                {isVisualClip && (
                    <MediaControls
                        selectedItem={selectedItem}
                        openSections={openSections}
                        toggleSection={toggleSection}
                        onUpdateTransform={onUpdateTransform}
                        onUpdateAdjustments={onUpdateAdjustments}
                        onUpdateCrop={onUpdateCrop}
                        onUpdateTiming={onUpdateTiming}
                        onUpdateTrimStart={onUpdateTrimStart}
                        onReplaceMedia={onReplaceMedia}
                        projectAssets={projectAssets}
                        onApplyAutoCut={onApplyAutoCut}
                        onAnalyzeVideo={onAnalyzeVideo}
                        currentGlobalSpeed={currentGlobalSpeed}
                        onUpdateSpeed={onUpdateSpeed}
                        onUpdateVolume={onUpdateVolume}
                        onDetachAudio={onDetachAudio}
                    />
                )}

                {/* C. AUDIO INSPECTOR (Standalone Voice/Music/Audio/SFX + Embedded Video Audio) */}
                {hasAudioSection && (
                    <AudioControls
                        selectedItem={selectedItem}
                        openSections={openSections}
                        toggleSection={toggleSection}
                        currentGlobalSpeed={currentGlobalSpeed}
                        onUpdateVolume={onUpdateVolume}
                        onApplyVolumeToTrack={onApplyVolumeToTrack}
                        onUpdateSpeed={onUpdateSpeed}
                        onUpdateMute={onUpdateMute}
                        onUpdateFade={onUpdateFade}
                        onUpdateTrimStart={onUpdateTrimStart}
                        onUpdateTiming={onUpdateTiming}
                        onDetachAudio={onDetachAudio}
                        onSplitAtPlayhead={onSplitAtPlayhead}
                        onAutoRemoveSilence={onAutoRemoveSilence}
                    />
                )}

                {/* D. ENTRANCE & EXIT ANIMATION INSPECTOR (Text, Subtitle, Video, Image) */}
                {supportsEntranceExitAnimation && (
                    <AnimationControls
                        selectedItem={selectedItem}
                        openSections={openSections}
                        toggleSection={toggleSection}
                        animationTab={animationTab}
                        setAnimationTab={setAnimationTab}
                        onUpdateAnimation={onUpdateAnimation}
                    />
                )}
            </div>
        </div>
    );
}
