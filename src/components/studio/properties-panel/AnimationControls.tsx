import React, { useState } from 'react';
import { Sparkles } from 'lucide-react';
import { AccordionItem } from './AccordionItem';
import type { PropertiesPanelProps, SelectedItem } from './types';

interface AnimationControlsProps {
    selectedItem: SelectedItem;
    openSections: Record<string, boolean>;
    toggleSection: (section: string) => void;
    animationTab?: 'in' | 'out';
    setAnimationTab?: (tab: 'in' | 'out') => void;
    onUpdateAnimation: PropertiesPanelProps['onUpdateAnimation'];
}

/** Entrance & Exit animation controls for text, subtitle, video, and image clips (backed by animation-evaluator.ts). */
export function AnimationControls({
    selectedItem,
    openSections,
    toggleSection,
    animationTab: controlledTab,
    setAnimationTab: setControlledTab,
    onUpdateAnimation,
}: AnimationControlsProps) {
    const [internalTab, setInternalTab] = useState<'in' | 'out'>('in');
    const animationTab = controlledTab ?? internalTab;
    const setAnimationTab = setControlledTab ?? setInternalTab;

    const animIn = selectedItem.animation?.in;
    const animOut = selectedItem.animation?.out;
    const hasIn = Boolean(animIn?.type && animIn.type !== 'none');
    const hasOut = Boolean(animOut?.type && animOut.type !== 'none');
    const activeAnim = animationTab === 'in' ? animIn : animOut;
    const currentType = activeAnim?.type || 'none';

    const badgeLabel =
        hasIn && hasOut
            ? 'In + Out'
            : hasIn
              ? `In: ${animIn?.type}`
              : hasOut
                ? `Out: ${animOut?.type}`
                : null;

    return (
        <AccordionItem
            title="Entrance & Exit Animation"
            icon={Sparkles}
            isOpen={openSections.animation}
            onToggle={() => toggleSection('animation')}
            badge={badgeLabel}
            onReset={
                (hasIn || hasOut) && onUpdateAnimation
                    ? () =>
                          onUpdateAnimation(
                              {
                                  in: { type: 'none', duration: 0.5 },
                                  out: { type: 'none', duration: 0.5 },
                              },
                              true
                          )
                    : undefined
            }
            resetTitle="Clear Entrance & Exit Animations"
        >
            <div className="space-y-3.5">
                {/* In / Out Tabs */}
                <div className="grid grid-cols-2 gap-1 bg-[#151b26] p-1 rounded-md border border-[#252f42]">
                    <button
                        type="button"
                        onClick={() => setAnimationTab('in')}
                        className={`py-1.5 px-2 text-xs font-medium rounded flex items-center justify-center gap-1.5 transition-all ${
                            animationTab === 'in'
                                ? 'bg-blue-600 text-white shadow-sm'
                                : 'text-slate-400 hover:text-white'
                        }`}
                    >
                        <span>In (Entrance)</span>
                        {hasIn && (
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                        )}
                    </button>
                    <button
                        type="button"
                        onClick={() => setAnimationTab('out')}
                        className={`py-1.5 px-2 text-xs font-medium rounded flex items-center justify-center gap-1.5 transition-all ${
                            animationTab === 'out'
                                ? 'bg-blue-600 text-white shadow-sm'
                                : 'text-slate-400 hover:text-white'
                        }`}
                    >
                        <span>Out (Exit)</span>
                        {hasOut && (
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                        )}
                    </button>
                </div>

                {/* Preset Grid — Canonical types supported by animation-evaluator.ts */}
                <div className="grid grid-cols-5 gap-1">
                    {[
                        { id: 'none', label: 'None' },
                        { id: 'fade', label: 'Fade' },
                        { id: 'slide', label: 'Slide' },
                        { id: 'scale', label: 'Scale' },
                        { id: 'pop', label: 'Pop' },
                    ].map((preset) => {
                        const isSelected = currentType === preset.id;
                        return (
                            <button
                                key={preset.id}
                                type="button"
                                onClick={() => {
                                    if (!onUpdateAnimation) return;
                                    const currentAnim =
                                        selectedItem.animation || {};
                                    const currentPhase = currentAnim[
                                        animationTab
                                    ] || {
                                        duration: 0.5,
                                    };

                                    onUpdateAnimation(
                                        {
                                            ...currentAnim,
                                            [animationTab]: {
                                                ...currentPhase,
                                                type: preset.id as any,
                                                direction:
                                                    preset.id === 'slide'
                                                        ? currentPhase.direction ||
                                                          'up'
                                                        : undefined,
                                            },
                                        },
                                        true
                                    );
                                }}
                                className={`py-2 px-1.5 rounded border text-[10px] font-medium transition-all flex items-center justify-center ${
                                    isSelected
                                        ? 'bg-blue-600/20 border-blue-500 text-blue-300 shadow-sm'
                                        : 'bg-[#151b26] border-[#252f42] text-slate-400 hover:border-slate-500 hover:text-slate-200'
                                }`}
                            >
                                {preset.label}
                            </button>
                        );
                    })}
                </div>

                {/* Slide Direction */}
                {currentType === 'slide' && (
                    <div className="space-y-1.5 pt-2 border-t border-[#1e2636]">
                        <span className="text-[10px] text-slate-400 uppercase font-semibold tracking-wider">
                            Slide Direction
                        </span>
                        <div className="grid grid-cols-4 gap-1 bg-[#151b26] p-1 rounded border border-[#252f42]">
                            {(['up', 'down', 'left', 'right'] as const).map(
                                (dir) => {
                                    const currentDir =
                                        activeAnim?.direction || 'up';
                                    return (
                                        <button
                                            key={dir}
                                            type="button"
                                            onClick={() => {
                                                if (!onUpdateAnimation) return;
                                                const currentAnim =
                                                    selectedItem.animation ||
                                                    {};
                                                onUpdateAnimation(
                                                    {
                                                        ...currentAnim,
                                                        [animationTab]: {
                                                            ...currentAnim[
                                                                animationTab
                                                            ],
                                                            direction: dir,
                                                        },
                                                    },
                                                    true
                                                );
                                            }}
                                            className={`py-1 rounded text-[10px] uppercase font-medium transition-colors ${
                                                currentDir === dir
                                                    ? 'bg-blue-600 text-white'
                                                    : 'text-slate-400 hover:text-white'
                                            }`}
                                        >
                                            {dir}
                                        </button>
                                    );
                                }
                            )}
                        </div>
                    </div>
                )}

                {/* Duration Slider */}
                {currentType !== 'none' && (
                    <div className="space-y-1.5 pt-2 border-t border-[#1e2636]">
                        <div className="flex justify-between text-[11px]">
                            <span className="text-slate-400">
                                Transition Duration
                            </span>
                            <span
                                dir="ltr"
                                className="text-slate-200 font-mono text-[11px]"
                            >
                                {activeAnim?.duration || 0.5}s
                            </span>
                        </div>
                        <input
                            dir="ltr"
                            type="range"
                            min="0.1"
                            max="3.0"
                            step="0.1"
                            value={activeAnim?.duration || 0.5}
                            onChange={(e) => {
                                if (!onUpdateAnimation) return;
                                const currentAnim =
                                    selectedItem.animation || {};
                                onUpdateAnimation(
                                    {
                                        ...currentAnim,
                                        [animationTab]: {
                                            ...currentAnim[animationTab],
                                            duration: parseFloat(
                                                e.target.value
                                            ),
                                        },
                                    },
                                    false
                                );
                            }}
                            onMouseUp={(e) => {
                                if (!onUpdateAnimation) return;
                                const currentAnim =
                                    selectedItem.animation || {};
                                onUpdateAnimation(
                                    {
                                        ...currentAnim,
                                        [animationTab]: {
                                            ...currentAnim[animationTab],
                                            duration: parseFloat(
                                                (e.target as HTMLInputElement)
                                                    .value
                                            ),
                                        },
                                    },
                                    true
                                );
                            }}
                            onTouchEnd={(e) => {
                                if (!onUpdateAnimation) return;
                                const currentAnim =
                                    selectedItem.animation || {};
                                onUpdateAnimation(
                                    {
                                        ...currentAnim,
                                        [animationTab]: {
                                            ...currentAnim[animationTab],
                                            duration: parseFloat(
                                                (e.target as HTMLInputElement)
                                                    .value
                                            ),
                                        },
                                    },
                                    true
                                );
                            }}
                            className="w-full h-1.5 bg-[#1e2636] rounded-lg appearance-none cursor-pointer accent-blue-500"
                        />
                    </div>
                )}
            </div>
        </AccordionItem>
    );
}
