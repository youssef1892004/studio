import React from 'react';
import {
    Volume2,
    VolumeX,
    Clock,
    Scissors,
    Wand2,
    Unlink,
    FileAudio,
} from 'lucide-react';
import { AccordionItem } from './AccordionItem';
import type { PropertiesPanelProps, SelectedItem } from './types';

interface AudioControlsProps {
    selectedItem: SelectedItem;
    openSections: Record<string, boolean>;
    toggleSection: (section: string) => void;
    currentGlobalSpeed: number;
    onUpdateVolume: PropertiesPanelProps['onUpdateVolume'];
    onApplyVolumeToTrack?: PropertiesPanelProps['onApplyVolumeToTrack'];
    onUpdateSpeed: PropertiesPanelProps['onUpdateSpeed'];
    onUpdateMute?: PropertiesPanelProps['onUpdateMute'];
    onUpdateFade?: PropertiesPanelProps['onUpdateFade'];
    onUpdateTrimStart?: PropertiesPanelProps['onUpdateTrimStart'];
    onUpdateTiming?: PropertiesPanelProps['onUpdateTiming'];
    onDetachAudio?: PropertiesPanelProps['onDetachAudio'];
    onSplitAtPlayhead?: PropertiesPanelProps['onSplitAtPlayhead'];
    onAutoRemoveSilence?: PropertiesPanelProps['onAutoRemoveSilence'];
}

/** Audio Inspector for standalone audio clips (voice, music, audio, sfx) and embedded video audio. */
export function AudioControls({
    selectedItem,
    openSections,
    toggleSection,
    currentGlobalSpeed,
    onUpdateVolume,
    onApplyVolumeToTrack,
    onUpdateSpeed,
    onUpdateMute,
    onUpdateFade,
    onUpdateTrimStart,
    onUpdateTiming,
    onDetachAudio,
    onSplitAtPlayhead,
    onAutoRemoveSilence,
}: AudioControlsProps) {
    const isStandaloneAudio =
        selectedItem.type === 'voice' ||
        selectedItem.type === 'music' ||
        selectedItem.type === 'audio' ||
        selectedItem.type === 'sfx';

    const volumePct = Math.round((selectedItem.volume ?? 1) * 100);
    const isMuted = Boolean(selectedItem.isMuted) || volumePct === 0;
    const speedValue = Number(
        (selectedItem.playbackRate ?? currentGlobalSpeed ?? 1).toFixed(2)
    );
    const fadeIn = Number((selectedItem.fadeIn ?? 0).toFixed(1));
    const fadeOut = Number((selectedItem.fadeOut ?? 0).toFixed(1));
    const trimIn = Number(
        (selectedItem.mediaStartOffset ?? selectedItem.trimStart ?? 0).toFixed(2)
    );

    return (
        <>
            {/* 1. AUDIO LEVEL & ENVELOPE SECTION */}
            <AccordionItem
                title={isStandaloneAudio ? 'Audio & Envelope' : 'Audio Track'}
                icon={isMuted ? VolumeX : Volume2}
                isOpen={openSections.audio}
                onToggle={() => toggleSection('audio')}
                badge={isMuted ? 'Muted' : `${volumePct}%`}
                onReset={
                    volumePct !== 100 || isMuted || fadeIn > 0 || fadeOut > 0
                        ? () => {
                              onUpdateVolume(1);
                              onUpdateMute?.(false);
                              onUpdateFade?.(0, 0);
                          }
                        : undefined
                }
                resetTitle="Reset Audio Level & Fades"
            >
                <div className="space-y-4">
                    {/* Source / Voice Script Preview for standalone audio */}
                    {isStandaloneAudio &&
                        (selectedItem.content || selectedItem.name) && (
                            <div className="p-2.5 rounded-lg bg-[#151b26] border border-[#252f42] flex items-start gap-2">
                                <FileAudio
                                    size={14}
                                    className="text-cyan-400 shrink-0 mt-0.5"
                                />
                                <div className="min-w-0 flex-1">
                                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                        {selectedItem.type === 'voice'
                                            ? 'Voiceover Script / Clip'
                                            : 'Audio Source'}
                                    </div>
                                    <p className="text-xs text-slate-200 line-clamp-2 mt-0.5 break-words">
                                        {selectedItem.content || selectedItem.name}
                                    </p>
                                </div>
                            </div>
                        )}

                    {/* Volume & Mute Row */}
                    <div className="space-y-2">
                        <div className="flex items-center justify-between">
                            <span className="text-[11px] text-slate-400">
                                Volume Level
                            </span>
                            <div className="flex items-center gap-1.5">
                                <button
                                    type="button"
                                    onClick={() => {
                                        if (onUpdateMute) {
                                            onUpdateMute(!selectedItem.isMuted);
                                        } else {
                                            onUpdateVolume(isMuted ? 1 : 0);
                                        }
                                    }}
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold border transition-colors ${
                                        isMuted
                                            ? 'bg-red-500/15 border-red-500/35 text-red-400'
                                            : 'bg-[#151b26] border-[#252f42] text-slate-300 hover:text-white'
                                    }`}
                                    title={isMuted ? 'Unmute Audio' : 'Mute Audio'}
                                >
                                    {isMuted ? (
                                        <>
                                            <VolumeX size={11} />
                                            <span>Muted</span>
                                        </>
                                    ) : (
                                        <>
                                            <Volume2 size={11} />
                                            <span>Active</span>
                                        </>
                                    )}
                                </button>

                                <div
                                    dir="ltr"
                                    className="flex items-center gap-0.5 bg-[#151b26] px-2 py-0.5 rounded border border-[#252f42]"
                                >
                                    <input
                                        type="number"
                                        min="0"
                                        max="300"
                                        value={isMuted ? 0 : volumePct}
                                        onChange={(e) => {
                                            const pct = parseFloat(e.target.value);
                                            if (!Number.isNaN(pct)) {
                                                const clamped = Math.max(
                                                    0,
                                                    Math.min(300, pct)
                                                );
                                                onUpdateVolume(clamped / 100);
                                                if (clamped > 0 && selectedItem.isMuted) {
                                                    onUpdateMute?.(false);
                                                }
                                            }
                                        }}
                                        className="w-10 bg-transparent text-right text-[11px] font-mono text-slate-200 focus:outline-none"
                                    />
                                    <span className="text-[10px] text-slate-500 font-mono">
                                        %
                                    </span>
                                </div>
                            </div>
                        </div>

                        <input
                            dir="ltr"
                            type="range"
                            min="0"
                            max="3"
                            step="0.05"
                            value={selectedItem.isMuted ? 0 : (selectedItem.volume ?? 1)}
                            onChange={(e) => {
                                const val = parseFloat(e.target.value);
                                onUpdateVolume(val, false);
                                if (val > 0 && selectedItem.isMuted) {
                                    onUpdateMute?.(false);
                                }
                            }}
                            onMouseUp={(e) => {
                                const val = parseFloat(
                                    (e.target as HTMLInputElement).value
                                );
                                onUpdateVolume(val, true);
                            }}
                            onTouchEnd={(e) => {
                                const val = parseFloat(
                                    (e.target as HTMLInputElement).value
                                );
                                onUpdateVolume(val, true);
                            }}
                            className="w-full h-1.5 bg-[#1e2636] rounded-lg appearance-none cursor-pointer accent-blue-500"
                        />

                        {/* Quick Gain Boost Presets (up to 300% for quiet recordings) */}
                        <div className="flex items-center gap-1" dir="ltr">
                            {[0.25, 0.5, 1, 1.5, 2, 3].map((preset) => {
                                const pct = Math.round(preset * 100);
                                const isActive = !isMuted && Math.abs((selectedItem.volume ?? 1) - preset) < 0.03;
                                return (
                                    <button
                                        key={preset}
                                        type="button"
                                        onClick={() => {
                                            onUpdateVolume(preset, true);
                                            if (selectedItem.isMuted) onUpdateMute?.(false);
                                        }}
                                        className={`flex-1 py-1 rounded text-[10px] font-mono border transition-colors ${
                                            isActive
                                                ? 'bg-[#2563eb] border-[#3b82f6] text-white font-bold'
                                                : 'bg-[#151b26] border-[#252f42] text-slate-400 hover:text-white hover:border-[#3b82f6]/50'
                                        }`}
                                    >
                                        {pct}%
                                    </button>
                                );
                            })}
                        </div>

                        {onApplyVolumeToTrack && (
                            <button
                                type="button"
                                onClick={() => onApplyVolumeToTrack(isMuted ? 0 : (selectedItem.volume ?? 1))}
                                className="w-full py-1.5 px-2.5 rounded-lg bg-[#00B4D8]/12 hover:bg-[#00B4D8]/22 border border-[#00B4D8]/30 text-[#38bdf8] text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors"
                                title="تطبيق مستوى الصوت الحالي على جميع المقاطع في نفس المسار"
                            >
                                <Volume2 size={12} />
                                <span>تطبيق على كامل المسار ({isMuted ? 0 : volumePct}%)</span>
                            </button>
                        )}
                    </div>

                    {/* Fade In / Fade Out */}
                    <div className="grid grid-cols-2 gap-3 pt-2 border-t border-[#1e2636]">
                        <div className="space-y-1.5">
                            <div className="flex justify-between text-[11px]">
                                <span className="text-slate-400">Fade In</span>
                                <span
                                    dir="ltr"
                                    className="text-slate-300 font-mono text-[10px]"
                                >
                                    {fadeIn}s
                                </span>
                            </div>
                            <input
                                dir="ltr"
                                type="range"
                                min="0"
                                max="5"
                                step="0.1"
                                value={fadeIn}
                                onChange={(e) =>
                                    onUpdateFade?.(
                                        parseFloat(e.target.value),
                                        selectedItem.fadeOut ?? 0,
                                        false
                                    )
                                }
                                onMouseUp={(e) =>
                                    onUpdateFade?.(
                                        parseFloat(
                                            (e.target as HTMLInputElement).value
                                        ),
                                        selectedItem.fadeOut ?? 0,
                                        true
                                    )
                                }
                                onTouchEnd={(e) =>
                                    onUpdateFade?.(
                                        parseFloat(
                                            (e.target as HTMLInputElement).value
                                        ),
                                        selectedItem.fadeOut ?? 0,
                                        true
                                    )
                                }
                                className="w-full h-1.5 bg-[#1e2636] rounded-lg appearance-none cursor-pointer accent-blue-500"
                            />
                        </div>

                        <div className="space-y-1.5">
                            <div className="flex justify-between text-[11px]">
                                <span className="text-slate-400">Fade Out</span>
                                <span
                                    dir="ltr"
                                    className="text-slate-300 font-mono text-[10px]"
                                >
                                    {fadeOut}s
                                </span>
                            </div>
                            <input
                                dir="ltr"
                                type="range"
                                min="0"
                                max="5"
                                step="0.1"
                                value={fadeOut}
                                onChange={(e) =>
                                    onUpdateFade?.(
                                        selectedItem.fadeIn ?? 0,
                                        parseFloat(e.target.value),
                                        false
                                    )
                                }
                                onMouseUp={(e) =>
                                    onUpdateFade?.(
                                        selectedItem.fadeIn ?? 0,
                                        parseFloat(
                                            (e.target as HTMLInputElement).value
                                        ),
                                        true
                                    )
                                }
                                onTouchEnd={(e) =>
                                    onUpdateFade?.(
                                        selectedItem.fadeIn ?? 0,
                                        parseFloat(
                                            (e.target as HTMLInputElement).value
                                        ),
                                        true
                                    )
                                }
                                className="w-full h-1.5 bg-[#1e2636] rounded-lg appearance-none cursor-pointer accent-blue-500"
                            />
                        </div>
                    </div>

                    {/* Detach Audio (Video Clips) */}
                    {selectedItem.type === 'video' && onDetachAudio && (
                        <div className="pt-2 border-t border-[#1e2636]">
                            <button
                                type="button"
                                onClick={onDetachAudio}
                                className="w-full py-2 px-3 bg-[#151b26] hover:bg-[#1c2433] border border-[#252f42] hover:border-cyan-500/40 rounded-md flex items-center justify-center gap-2 text-xs font-medium text-cyan-400 transition-colors"
                            >
                                <Unlink size={13} />
                                <span>Detach Audio to Separate Track</span>
                            </button>
                        </div>
                    )}

                    {/* Quick Audio Actions */}
                    {(onSplitAtPlayhead || onAutoRemoveSilence) && (
                        <div className="pt-2 border-t border-[#1e2636] space-y-2">
                            <span className="text-[10px] text-slate-500 font-semibold uppercase tracking-wider">
                                Quick Audio Tools
                            </span>
                            <div className="grid grid-cols-2 gap-2">
                                {onSplitAtPlayhead && (
                                    <button
                                        type="button"
                                        onClick={onSplitAtPlayhead}
                                        className="flex items-center justify-center gap-1.5 py-2 px-2.5 bg-[#151b26] hover:bg-[#1c2433] border border-[#252f42] rounded text-[11px] font-medium text-slate-300 transition-colors"
                                    >
                                        <Scissors
                                            size={12}
                                            className="text-blue-400"
                                        />
                                        <span>Cut at Playhead</span>
                                    </button>
                                )}
                                {onAutoRemoveSilence && (
                                    <button
                                        type="button"
                                        onClick={onAutoRemoveSilence}
                                        className="flex items-center justify-center gap-1.5 py-2 px-2.5 bg-indigo-500/10 hover:bg-indigo-500/20 border border-indigo-500/30 rounded text-[11px] font-medium text-indigo-300 transition-colors"
                                    >
                                        <Wand2
                                            size={12}
                                            className="text-indigo-400"
                                        />
                                        <span>Strip Silence</span>
                                    </button>
                                )}
                            </div>
                        </div>
                    )}
                </div>
            </AccordionItem>

            {/* 2. TIMING & SPEED SECTION (Standalone Audio Only — Video already has Timing in MediaControls) */}
            {isStandaloneAudio && (
                <AccordionItem
                    title="Timing & Playback"
                    icon={Clock}
                    isOpen={Boolean(openSections.timing)}
                    onToggle={() => toggleSection('timing')}
                    badge={
                        speedValue !== 1
                            ? `${speedValue}x`
                            : selectedItem.duration
                              ? `${Number(selectedItem.duration).toFixed(1)}s`
                              : null
                    }
                >
                    <div className="space-y-3">
                        {/* Start Time & Duration */}
                        {onUpdateTiming &&
                            typeof selectedItem.start === 'number' && (
                                <div className="grid grid-cols-2 gap-2">
                                    <div className="bg-[#151b26] p-2 rounded border border-[#252f42] flex flex-col gap-1">
                                        <span className="text-[10px] text-slate-400">
                                            Start Time
                                        </span>
                                        <div
                                            dir="ltr"
                                            className="flex items-center justify-between"
                                        >
                                            <input
                                                type="number"
                                                min="0"
                                                step="0.1"
                                                value={Number(
                                                    (
                                                        selectedItem.start ?? 0
                                                    ).toFixed(2)
                                                )}
                                                onChange={(e) => {
                                                    const val = parseFloat(
                                                        e.target.value
                                                    );
                                                    if (!Number.isNaN(val)) {
                                                        onUpdateTiming({
                                                            start: Math.max(
                                                                0,
                                                                val
                                                            ),
                                                        });
                                                    }
                                                }}
                                                className="w-16 bg-transparent text-xs font-mono text-slate-100 focus:outline-none"
                                            />
                                            <span className="text-[10px] text-slate-500 font-mono">
                                                sec
                                            </span>
                                        </div>
                                    </div>

                                    <div className="bg-[#151b26] p-2 rounded border border-[#252f42] flex flex-col gap-1">
                                        <span className="text-[10px] text-slate-400">
                                            Duration
                                        </span>
                                        <div
                                            dir="ltr"
                                            className="flex items-center justify-between"
                                        >
                                            <input
                                                type="number"
                                                min="0.1"
                                                step="0.1"
                                                value={Number(
                                                    (
                                                        selectedItem.duration ??
                                                        5
                                                    ).toFixed(2)
                                                )}
                                                onChange={(e) => {
                                                    const val = parseFloat(
                                                        e.target.value
                                                    );
                                                    if (!Number.isNaN(val)) {
                                                        onUpdateTiming({
                                                            duration: Math.max(
                                                                0.1,
                                                                val
                                                            ),
                                                        });
                                                    }
                                                }}
                                                className="w-16 bg-transparent text-xs font-mono text-slate-100 focus:outline-none"
                                            />
                                            <span className="text-[10px] text-slate-500 font-mono">
                                                sec
                                            </span>
                                        </div>
                                    </div>
                                </div>
                            )}

                        {/* Trim In / Source Offset */}
                        {onUpdateTrimStart && (
                            <div className="bg-[#151b26] p-2 rounded border border-[#252f42] flex items-center justify-between">
                                <span className="text-[11px] text-slate-400">
                                    Trim In (Source Offset)
                                </span>
                                <div
                                    dir="ltr"
                                    className="flex items-center gap-1"
                                >
                                    <input
                                        type="number"
                                        min="0"
                                        step="0.1"
                                        value={trimIn}
                                        onChange={(e) => {
                                            const val = parseFloat(
                                                e.target.value
                                            );
                                            if (!Number.isNaN(val)) {
                                                onUpdateTrimStart(
                                                    Math.max(0, val)
                                                );
                                            }
                                        }}
                                        className="w-14 bg-transparent text-right text-xs font-mono text-slate-100 focus:outline-none"
                                    />
                                    <span className="text-[10px] text-slate-500 font-mono">
                                        s
                                    </span>
                                </div>
                            </div>
                        )}

                        {/* Playback Speed */}
                        <div className="space-y-2 pt-2 border-t border-[#1e2636]">
                            <div className="flex items-center justify-between">
                                <span className="text-[11px] text-slate-400">
                                    Playback Speed
                                </span>
                                <span
                                    dir="ltr"
                                    className="text-[11px] font-mono text-blue-400 font-semibold"
                                >
                                    {speedValue}x
                                </span>
                            </div>
                            <div
                                dir="ltr"
                                className="grid grid-cols-6 gap-1 bg-[#151b26] p-1 rounded border border-[#252f42]"
                            >
                                {[0.5, 0.75, 1, 1.25, 1.5, 2].map((rate) => (
                                    <button
                                        key={rate}
                                        type="button"
                                        onClick={() => onUpdateSpeed(rate)}
                                        className={`py-1 text-[10px] font-mono font-medium rounded transition-colors ${
                                            Math.abs(speedValue - rate) < 0.03
                                                ? 'bg-blue-600 text-white shadow-sm'
                                                : 'text-slate-400 hover:text-white hover:bg-white/5'
                                        }`}
                                    >
                                        {rate}x
                                    </button>
                                ))}
                            </div>
                        </div>
                    </div>
                </AccordionItem>
            )}
        </>
    );
}
