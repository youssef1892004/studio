import {
    Maximize2,
    RotateCcw,
    CropIcon,
    Palette,
    Sparkles,
    Clock,
    Scissors,
} from 'lucide-react';
import type { PropertiesPanelProps, SelectedItem } from './types';
import { AccordionItem } from './AccordionItem';
import { VIDEO_FILTERS } from './constants';

interface MediaControlsProps {
    selectedItem: SelectedItem;
    onUpdateTransform: PropertiesPanelProps['onUpdateTransform'];
    onUpdateCrop: PropertiesPanelProps['onUpdateCrop'];
    onUpdateAdjustments: PropertiesPanelProps['onUpdateAdjustments'];
    onApplyAutoCut: PropertiesPanelProps['onApplyAutoCut'];
    onAnalyzeVideo: PropertiesPanelProps['onAnalyzeVideo'];
    currentGlobalSpeed: PropertiesPanelProps['currentGlobalSpeed'];
    onUpdateSpeed: PropertiesPanelProps['onUpdateSpeed'];
    onUpdateVolume: PropertiesPanelProps['onUpdateVolume'];
    onDetachAudio: PropertiesPanelProps['onDetachAudio'];
    openSections: string[];
    toggleSection: (section: string) => void;
}

/** Transform, crop, adjustments, speed, volume and AI tools for video / image / scene clips. */
export function MediaControls({
    selectedItem,
    onUpdateTransform,
    onUpdateCrop,
    onUpdateAdjustments,
    onApplyAutoCut,
    onAnalyzeVideo,
    currentGlobalSpeed,
    onUpdateSpeed,
    onUpdateVolume,
    onDetachAudio,
    openSections,
    toggleSection,
}: MediaControlsProps) {
    return (
        <>
            {/* Transform */}
            {onUpdateTransform && (
                <AccordionItem
                    title="Transform"
                    isOpen={openSections.includes('transform')}
                    onToggle={() => toggleSection('transform')}
                    icon={Maximize2}
                >
                    <div className="space-y-4 pt-1">
                        <div className="space-y-2">
                            <div className="flex justify-between items-center text-xs">
                                <span className="text-gray-400 font-medium">
                                    Scale
                                </span>
                                <span className="text-gray-500 font-mono text-[10px] bg-white/5 px-1.5 py-0.5 rounded">
                                    {Math.round(
                                        (selectedItem.transform?.scale || 1) *
                                            100,
                                    )}
                                    %
                                </span>
                            </div>
                            <input
                                type="range"
                                min="0.1"
                                max="5"
                                step="0.1"
                                value={selectedItem.transform?.scale || 1}
                                onChange={(e) =>
                                    onUpdateTransform({
                                        ...(selectedItem.transform || {
                                            x: 0,
                                            y: 0,
                                            rotation: 0,
                                        }),
                                        scale: parseFloat(e.target.value),
                                    })
                                }
                                className="w-full h-1.5 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-primary hover:accent-primary/90 transition-all"
                            />
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                            <div className="space-y-1.5">
                                <label className="text-[10px] uppercase text-gray-500 font-semibold tracking-wider px-0.5">
                                    X Pos
                                </label>
                                <input
                                    type="number"
                                    value={Math.round(
                                        selectedItem.transform?.x || 0,
                                    )}
                                    onChange={(e) =>
                                        onUpdateTransform({
                                            ...(selectedItem.transform || {
                                                scale: 1,
                                                y: 0,
                                                rotation: 0,
                                            }),
                                            x: parseFloat(e.target.value),
                                        })
                                    }
                                    className="w-full bg-[#1A1A1A] border border-white/5 focus:border-primary/50 text-xs text-white rounded-md py-1.5 px-2 outline-none transition-all font-mono"
                                />
                            </div>
                            <div className="space-y-1.5">
                                <label className="text-[10px] uppercase text-gray-500 font-semibold tracking-wider px-0.5">
                                    Y Pos
                                </label>
                                <input
                                    type="number"
                                    value={Math.round(
                                        selectedItem.transform?.y || 0,
                                    )}
                                    onChange={(e) =>
                                        onUpdateTransform({
                                            ...(selectedItem.transform || {
                                                scale: 1,
                                                x: 0,
                                                rotation: 0,
                                            }),
                                            y: parseFloat(e.target.value),
                                        })
                                    }
                                    className="w-full bg-[#1A1A1A] border border-white/5 focus:border-primary/50 text-xs text-white rounded-md py-1.5 px-2 outline-none transition-all font-mono"
                                />
                            </div>
                        </div>

                        <button
                            onClick={() =>
                                onUpdateTransform({
                                    ...(selectedItem.transform || {
                                        x: 50,
                                        y: 50,
                                        rotation: 0,
                                    }),
                                    scale: 1,
                                    x: 50,
                                    y: 50,
                                    rotation: 0,
                                })
                            }
                            className="w-full py-1.5 text-[10px] font-medium text-gray-400 bg-white/5 hover:bg-white/10 border border-transparent hover:border-white/10 rounded-md transition-all flex items-center justify-center gap-1.5 mt-2"
                        >
                            <RotateCcw size={10} /> Reset Position
                        </button>
                    </div>
                </AccordionItem>
            )}

            {/* Crop */}
            {onUpdateCrop &&
                (selectedItem.type === 'video' ||
                    selectedItem.type === 'image') && (
                    <AccordionItem
                        title="Crop"
                        isOpen={openSections.includes('crop')}
                        onToggle={() => toggleSection('crop')}
                        icon={CropIcon}
                    >
                        <div className="space-y-4 pt-1">
                            <div className="grid grid-cols-2 gap-3">
                                {(
                                    ['top', 'bottom', 'left', 'right'] as const
                                ).map((side) => {
                                    const getValue = () => {
                                        if (side === 'top')
                                            return selectedItem.crop?.y || 0;
                                        if (side === 'bottom')
                                            return (
                                                100 -
                                                (selectedItem.crop?.y || 0) -
                                                (selectedItem.crop?.height ||
                                                    100)
                                            );
                                        if (side === 'left')
                                            return selectedItem.crop?.x || 0;
                                        if (side === 'right')
                                            return (
                                                100 -
                                                (selectedItem.crop?.x || 0) -
                                                (selectedItem.crop?.width ||
                                                    100)
                                            );
                                        return 0;
                                    };
                                    const updateCrop = (val: number) => {
                                        const value = Math.min(
                                            80,
                                            Math.max(0, val),
                                        );
                                        const current = selectedItem.crop || {
                                            x: 0,
                                            y: 0,
                                            width: 100,
                                            height: 100,
                                        };
                                        let next = { ...current };
                                        if (side === 'top') {
                                            next.y = value;
                                            next.height =
                                                100 -
                                                value -
                                                (100 -
                                                    current.y -
                                                    current.height);
                                        } else if (side === 'bottom') {
                                            next.height =
                                                100 - current.y - value;
                                        } else if (side === 'left') {
                                            next.x = value;
                                            next.width =
                                                100 -
                                                value -
                                                (100 -
                                                    current.x -
                                                    current.width);
                                        } else if (side === 'right') {
                                            next.width =
                                                100 - current.x - value;
                                        }
                                        onUpdateCrop(next);
                                    };
                                    return (
                                        <div key={side} className="space-y-1.5">
                                            <label className="text-[10px] uppercase text-gray-500 font-semibold tracking-wider px-0.5">
                                                {side}
                                            </label>
                                            <input
                                                type="number"
                                                min="0"
                                                max="80"
                                                value={Math.round(getValue())}
                                                onChange={(e) =>
                                                    updateCrop(
                                                        parseInt(
                                                            e.target.value,
                                                        ) || 0,
                                                    )
                                                }
                                                className="w-full bg-[#1A1A1A] border border-white/5 focus:border-primary/50 text-xs text-white rounded-md py-1.5 px-2 outline-none transition-all font-mono"
                                            />
                                        </div>
                                    );
                                })}
                            </div>
                            <button
                                onClick={() =>
                                    onUpdateCrop({
                                        x: 0,
                                        y: 0,
                                        width: 100,
                                        height: 100,
                                    })
                                }
                                className="w-full py-1.5 text-[10px] font-medium text-gray-400 bg-white/5 hover:bg-white/10 border border-transparent hover:border-white/10 rounded-md transition-all flex items-center justify-center gap-1.5"
                            >
                                <RotateCcw size={10} /> Reset Crop
                            </button>
                        </div>
                    </AccordionItem>
                )}

            {/* Style */}
            {onUpdateAdjustments && (
                <AccordionItem
                    title="Style"
                    isOpen={openSections.includes('style')}
                    onToggle={() => toggleSection('style')}
                    icon={Palette} // Changed to Palette for "Style"
                >
                    <div className="space-y-5 pt-1">
                        <div className="space-y-2">
                            <div className="flex justify-between items-center text-xs">
                                <span className="text-gray-400 font-medium">
                                    Opacity
                                </span>
                                <span className="text-gray-500 font-mono text-[10px] bg-white/5 px-1.5 py-0.5 rounded">
                                    {Math.round(
                                        (selectedItem.adjustments?.opacity ??
                                            selectedItem.opacity ??
                                            1) * 100,
                                    )}
                                    %
                                </span>
                            </div>
                            <input
                                type="range"
                                min="0"
                                max="1"
                                step="0.01"
                                value={
                                    selectedItem.adjustments?.opacity ??
                                    selectedItem.opacity ??
                                    1
                                }
                                onChange={(e) =>
                                    onUpdateAdjustments({
                                        ...selectedItem.adjustments,
                                        opacity: parseFloat(e.target.value),
                                    })
                                }
                                className="w-full h-1.5 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-primary hover:accent-primary/90 transition-all"
                            />
                        </div>

                        <div className="h-px bg-white/5" />

                        <div className="space-y-2">
                            <span className="text-[10px] uppercase text-gray-500 font-semibold tracking-wider">
                                Filters
                            </span>
                            <div className="grid grid-cols-3 gap-2">
                                {(['cinematic', 'vintage', 'bw'] as const).map(
                                    (filter) => (
                                        <button
                                            key={filter}
                                            onClick={() =>
                                                onUpdateAdjustments({
                                                    ...selectedItem.adjustments,
                                                    ...VIDEO_FILTERS[filter],
                                                })
                                            }
                                            className="px-2 py-2 bg-[#1A1A1A] hover:bg-[#252525] border border-white/5 hover:border-primary/30 rounded-md text-[10px] uppercase text-gray-400 hover:text-white transition-all text-center"
                                        >
                                            {filter}
                                        </button>
                                    ),
                                )}
                            </div>
                        </div>

                        <div className="space-y-4">
                            {[
                                'Brightness',
                                'Contrast',
                                'Saturation',
                                'Blur',
                            ].map((key) => {
                                const lowerKey =
                                    key.toLowerCase() as keyof typeof selectedItem.adjustments;
                                const val =
                                    selectedItem.adjustments?.[lowerKey] ??
                                    (lowerKey === 'blur' ? 0 : 1);
                                const min =
                                    lowerKey === 'blur'
                                        ? 0
                                        : lowerKey === 'saturation'
                                          ? 0
                                          : 0.5;
                                const max =
                                    lowerKey === 'blur'
                                        ? 10
                                        : lowerKey === 'saturation'
                                          ? 2
                                          : 1.5;
                                const step = lowerKey === 'blur' ? 0.5 : 0.05;

                                return (
                                    <div key={key} className="space-y-2">
                                        <div className="flex justify-between items-center text-xs">
                                            <span className="text-gray-400">
                                                {key}
                                            </span>
                                            <span className="text-[10px] text-gray-500 font-mono">
                                                {lowerKey === 'blur'
                                                    ? `${val}px`
                                                    : `${Math.round(val * 100)}%`}
                                            </span>
                                        </div>
                                        <input
                                            type="range"
                                            min={min}
                                            max={max}
                                            step={step}
                                            value={val}
                                            onChange={(e) =>
                                                onUpdateAdjustments({
                                                    ...selectedItem.adjustments,
                                                    [lowerKey]: parseFloat(
                                                        e.target.value,
                                                    ),
                                                })
                                            }
                                            className="w-full h-1.5 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-primary"
                                        />
                                    </div>
                                );
                            })}
                            <button
                                onClick={() =>
                                    onUpdateAdjustments({
                                        brightness: 1,
                                        contrast: 1,
                                        saturation: 1,
                                        blur: 0,
                                        opacity: 1,
                                    })
                                }
                                className="w-full py-1.5 text-[10px] font-medium text-gray-400 bg-white/5 hover:bg-white/10 border border-transparent hover:border-white/10 rounded-md transition-all flex items-center justify-center gap-1.5"
                            >
                                <RotateCcw size={10} /> Reset Color
                            </button>
                        </div>
                    </div>
                </AccordionItem>
            )}

            {/* AI Video Tools */}
            {(selectedItem.type === 'video' ||
                (selectedItem as any).transcript) && (
                <AccordionItem
                    title="AI Assistant"
                    isOpen={openSections.includes('ai_tools')}
                    onToggle={() => toggleSection('ai_tools')}
                    icon={Sparkles}
                >
                    <div className="space-y-4 pt-1">
                        {(selectedItem as any).transcriptStatus ===
                        'processing' ? (
                            <div className="flex items-center gap-2 text-xs text-yellow-500 bg-yellow-500/10 p-2 rounded border border-yellow-500/20">
                                <div className="w-3 h-3 rounded-full border-2 border-yellow-500 border-t-transparent animate-spin" />
                                Extracting Transcript...
                            </div>
                        ) : (selectedItem as any).transcript ? (
                            <div className="space-y-3">
                                <div className="text-xs text-green-400 bg-green-400/10 p-2 rounded border border-green-400/20">
                                    Transcript extracted successfully!
                                </div>

                                {/* AI Analysis View */}
                                {(selectedItem as any).aiAnalysis ? (
                                    <div className="space-y-3 pt-2">
                                        <div className="p-3 bg-primary/10 border border-primary/30 rounded-lg text-xs leading-relaxed text-gray-300">
                                            <strong className="text-white block mb-1">
                                                AI Review:
                                            </strong>
                                            {
                                                (selectedItem as any).aiAnalysis
                                                    .feedback
                                            }
                                        </div>

                                        {(selectedItem as any).aiAnalysis
                                            .stumblesToCut?.length > 0 && (
                                            <div className="p-3 bg-red-500/10 border border-red-500/30 rounded-lg">
                                                <div className="flex items-center justify-between mb-2">
                                                    <h4 className="text-white text-xs font-bold">
                                                        Stumbles Found
                                                    </h4>
                                                    <span className="text-[10px] bg-red-500 text-white px-1.5 rounded-full">
                                                        {
                                                            (
                                                                selectedItem as any
                                                            ).aiAnalysis
                                                                .stumblesToCut
                                                                .length
                                                        }
                                                    </span>
                                                </div>
                                                <ul className="text-[10px] text-red-200 space-y-1 max-h-32 overflow-y-auto mb-3 custom-scrollbar pr-1">
                                                    {(
                                                        selectedItem as any
                                                    ).aiAnalysis.stumblesToCut.map(
                                                        (
                                                            st: any,
                                                            i: number,
                                                        ) => (
                                                            <li
                                                                key={i}
                                                                className="flex justify-between items-start gap-2 border-b border-red-500/20 pb-1"
                                                            >
                                                                <span className="line-clamp-2">
                                                                    "{st.text}"
                                                                </span>
                                                                <span className="font-mono text-red-400 whitespace-nowrap">
                                                                    {st.start.toFixed(
                                                                        1,
                                                                    )}
                                                                    s
                                                                </span>
                                                            </li>
                                                        ),
                                                    )}
                                                </ul>
                                                <button
                                                    onClick={() =>
                                                        onApplyAutoCut?.()
                                                    }
                                                    className="w-full py-1.5 flex items-center justify-center gap-2 bg-red-500 hover:bg-red-400 text-white text-xs font-bold rounded shadow shadow-red-500/20 transition-all active:scale-95"
                                                >
                                                    Auto-Cut All Stumbles
                                                </button>
                                            </div>
                                        )}
                                    </div>
                                ) : (
                                    <button
                                        onClick={() => onAnalyzeVideo?.()}
                                        className="w-full py-2.5 flex items-center justify-center gap-2 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white text-xs font-bold rounded-lg shadow-lg shadow-blue-500/20 transition-all active:scale-95"
                                    >
                                        <Sparkles size={14} /> Analyze & Detect
                                        Breaks
                                    </button>
                                )}
                            </div>
                        ) : (
                            <div className="text-xs text-gray-500 bg-white/5 p-2 rounded text-center">
                                No transcript available. Upload a new video to
                                extract text automatically.
                            </div>
                        )}
                    </div>
                </AccordionItem>
            )}

            {/* Timing */}
            <AccordionItem
                title="Timing"
                isOpen={openSections.includes('timing')}
                onToggle={() => toggleSection('timing')}
                icon={Clock}
            >
                <div className="space-y-5 pt-1">
                    {(selectedItem.type === 'video' ||
                        selectedItem.type === 'scene') && (
                        <div className="space-y-2">
                            <div className="flex justify-between items-center text-xs">
                                <span className="text-gray-400 font-medium">
                                    Speed
                                </span>
                                <span className="text-gray-500 font-mono text-[10px] bg-white/5 px-1.5 py-0.5 rounded">
                                    {selectedItem.playbackRate ??
                                        currentGlobalSpeed ??
                                        1}
                                    x
                                </span>
                            </div>
                            <div className="flex bg-[#1A1A1A] rounded-md p-1 border border-white/5">
                                {[0.5, 1, 1.5, 2].map((rate) => (
                                    <button
                                        key={rate}
                                        onClick={() => onUpdateSpeed(rate)}
                                        className={`flex-1 text-[10px] py-1.5 rounded-md transition-all font-medium ${
                                            selectedItem.playbackRate ===
                                                rate ||
                                            (!selectedItem.playbackRate &&
                                                rate === 1)
                                                ? 'bg-primary text-white shadow-sm'
                                                : 'text-gray-500 hover:text-white hover:bg-white/5'
                                        }`}
                                    >
                                        {rate}x
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}

                    {onUpdateVolume &&
                        typeof selectedItem.volume !== 'undefined' && (
                            <div className="space-y-2">
                                <div className="flex justify-between items-center text-xs">
                                    <span className="text-gray-400 font-medium">
                                        Volume
                                    </span>
                                    <span className="text-gray-500 font-mono text-[10px] bg-white/5 px-1.5 py-0.5 rounded">
                                        {Math.round(
                                            (selectedItem.volume ?? 1) * 100,
                                        )}
                                        %
                                    </span>
                                </div>
                                <input
                                    type="range"
                                    min="0"
                                    max="1"
                                    step="0.05"
                                    value={selectedItem.volume ?? 1}
                                    onChange={(e) =>
                                        onUpdateVolume(
                                            parseFloat(e.target.value),
                                        )
                                    }
                                    className="w-full h-1.5 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-primary"
                                />
                                {selectedItem.type === 'video' &&
                                    onDetachAudio && (
                                        <button
                                            onClick={onDetachAudio}
                                            className="w-full mt-4 flex items-center justify-center gap-2 py-2 bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-400 border border-indigo-500/20 rounded-lg text-xs font-medium transition-colors"
                                        >
                                            <Scissors className="w-3.5 h-3.5" />{' '}
                                            Detach Audio
                                        </button>
                                    )}
                            </div>
                        )}
                </div>
            </AccordionItem>
        </>
    );
}
