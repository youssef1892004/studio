import {
    Mic2,
    Music2,
    VolumeX,
    Volume2,
    Scissors,
    Sparkles,
} from 'lucide-react';
import type { PropertiesPanelProps, SelectedItem } from './types';
import { AccordionItem } from './AccordionItem';
import { num } from './utils';

interface AudioControlsProps {
    selectedItem: SelectedItem;
    onUpdateMute: PropertiesPanelProps['onUpdateMute'];
    onUpdateVolume: PropertiesPanelProps['onUpdateVolume'];
    onUpdateSpeed: PropertiesPanelProps['onUpdateSpeed'];
    onSplitAtPlayhead: PropertiesPanelProps['onSplitAtPlayhead'];
    onAutoRemoveSilence: PropertiesPanelProps['onAutoRemoveSilence'];
    onUpdateFade: PropertiesPanelProps['onUpdateFade'];
    openSections: string[];
    toggleSection: (section: string) => void;
}

/** Volume, fades, trim, speed and mute for voice / music items. */
export function AudioControls({
    selectedItem,
    onUpdateMute,
    onUpdateVolume,
    onUpdateSpeed,
    onSplitAtPlayhead,
    onAutoRemoveSilence,
    onUpdateFade,
    openSections,
    toggleSection,
}: AudioControlsProps) {
    return (
        <AccordionItem
            title="Audio Settings"
            isOpen={openSections.includes('audio')}
            onToggle={() => toggleSection('audio')}
            icon={selectedItem.type === 'voice' ? Mic2 : Music2}
        >
            <div className="space-y-5 pt-1">
                <div className="flex items-center justify-between">
                    <span className="text-xs text-gray-400 flex items-center gap-2">
                        {selectedItem.isMuted ? (
                            <VolumeX size={14} />
                        ) : (
                            <Volume2 size={14} />
                        )}
                        Mute Track
                    </span>
                    <button
                        onClick={() => onUpdateMute?.(!selectedItem.isMuted)}
                        className={`h-5 w-9 rounded-full transition-colors relative ${selectedItem.isMuted ? 'bg-red-500/80' : 'bg-[#333]'}`}
                    >
                        <div
                            className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform shadow-sm ${selectedItem.isMuted ? 'translate-x-4' : 'translate-x-0.5'}`}
                        />
                    </button>
                </div>

                <div className="space-y-2">
                    <div className="flex justify-between items-center text-xs">
                        <span className="text-gray-400 font-medium">
                            Volume
                        </span>
                        <span className="text-gray-500 font-mono text-[10px] bg-white/5 px-1.5 py-0.5 rounded">
                            {Math.round((selectedItem.volume ?? 1) * 100)}%
                        </span>
                    </div>
                    <input
                        type="range"
                        min="0"
                        max="1"
                        step="0.05"
                        value={selectedItem.volume ?? 1}
                        onChange={(e) =>
                            onUpdateVolume(parseFloat(e.target.value))
                        }
                        className="w-full h-1.5 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-primary"
                    />
                </div>

                {selectedItem.type === 'voice' && (
                    <div className="space-y-2">
                        <div className="flex justify-between items-center text-xs">
                            <span className="text-gray-400 font-medium">
                                Speed
                            </span>
                            <span className="text-gray-500 font-mono text-[10px] bg-white/5 px-1.5 py-0.5 rounded">
                                {(selectedItem.playbackRate ?? 1).toFixed(1)}x
                            </span>
                        </div>
                        <input
                            type="range"
                            min="0.5"
                            max="2"
                            step="0.1"
                            value={selectedItem.playbackRate ?? 1}
                            onChange={(e) =>
                                onUpdateSpeed(parseFloat(e.target.value))
                            }
                            className="w-full h-1.5 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-primary"
                        />
                    </div>
                )}

                {/* Quick Actions */}
                <div className="space-y-3 pt-2 border-t border-white/5">
                    <span className="text-[10px] uppercase text-gray-500 font-semibold tracking-wider">
                        Quick Actions
                    </span>

                    <button
                        onClick={() => onSplitAtPlayhead?.()}
                        className="w-full flex items-center justify-center gap-2 py-2 bg-[#1A1A1A] hover:bg-white/5 border border-white/5 rounded-lg text-xs font-medium text-gray-300 hover:text-white transition-colors"
                    >
                        <Scissors className="w-3.5 h-3.5 text-primary" /> Cut at
                        Playhead (Remove Noise)
                    </button>

                    <button
                        onClick={() => onAutoRemoveSilence?.()}
                        className="w-full flex items-center justify-center gap-2 py-2 bg-indigo-500/10 hover:bg-indigo-500/20 border border-indigo-500/20 rounded-lg text-xs font-medium text-indigo-400 transition-colors"
                    >
                        <Sparkles className="w-3.5 h-3.5" /> Auto-Remove Silence
                        (AI)
                    </button>
                </div>

                {/* Fade In/Out */}
                <div className="space-y-3 pt-2 border-t border-white/5">
                    <span className="text-[10px] uppercase text-gray-500 font-semibold tracking-wider">
                        Fades
                    </span>
                    <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1.5">
                            <label className="text-[10px] text-gray-400">
                                In (sec)
                            </label>
                            <input
                                type="number"
                                min="0"
                                max={Math.max(
                                    0,
                                    (selectedItem.duration ?? 30) - 0.05,
                                )}
                                step="0.1"
                                value={selectedItem.fadeIn ?? 0}
                                onChange={(e) =>
                                    onUpdateFade?.(
                                        num(e.target.value) || 0,
                                        selectedItem.fadeOut ?? 0,
                                    )
                                }
                                className="w-full bg-[#1A1A1A] border border-white/5 text-xs text-white rounded-md py-1.5 px-2 outline-none"
                            />
                        </div>
                        <div className="space-y-1.5">
                            <label className="text-[10px] text-gray-400">
                                Out (sec)
                            </label>
                            <input
                                type="number"
                                min="0"
                                max={Math.max(
                                    0,
                                    (selectedItem.duration ?? 30) - 0.05,
                                )}
                                step="0.1"
                                value={selectedItem.fadeOut ?? 0}
                                onChange={(e) =>
                                    onUpdateFade?.(
                                        selectedItem.fadeIn ?? 0,
                                        num(e.target.value) || 0,
                                    )
                                }
                                className="w-full bg-[#1A1A1A] border border-white/5 text-xs text-white rounded-md py-1.5 px-2 outline-none"
                            />
                        </div>
                    </div>
                </div>
            </div>
        </AccordionItem>
    );
}
