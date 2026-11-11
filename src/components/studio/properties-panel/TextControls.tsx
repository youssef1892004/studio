import React from 'react';
import {
    Type,
    Sparkles,
    AlignLeft,
    AlignCenter,
    AlignRight,
    Move,
    Clock,
    Crosshair,
    Bold,
    Italic,
    Underline,
    Palette,
} from 'lucide-react';
import { AVAILABLE_FONTS, TEXT_COLORS } from './constants';
import { AccordionItem } from './AccordionItem';
import { AITextAssistant } from './AITextAssistant';
import { DEFAULT_TRANSFORM, type PropertiesPanelProps, type SelectedItem } from './types';

interface TextControlsProps {
    selectedItem: SelectedItem;
    openSections: Record<string, boolean>;
    toggleSection: (section: string) => void;
    onUpdateText: PropertiesPanelProps['onUpdateText'];
    onUpdateTransform?: PropertiesPanelProps['onUpdateTransform'];
    onUpdateTiming?: PropertiesPanelProps['onUpdateTiming'];
    onApplyStyleToAllText?: PropertiesPanelProps['onApplyStyleToAllText'];
    projectId?: string;
    contextItems?: any[];
    onApplyCaptionDesignPlan?: (plan: any, selectedIds?: string[]) => void;
}

/** Text & Subtitle Inspector: Content + AI Text Assistant, Typography, Effects, Position/Transform, and Timing. */
export function TextControls({
    selectedItem,
    openSections,
    toggleSection,
    onUpdateText,
    onUpdateTransform,
    onUpdateTiming,
    onApplyStyleToAllText,
    projectId,
    contextItems,
    onApplyCaptionDesignPlan,
}: TextControlsProps) {
    const style = selectedItem.textStyle || {};
    const transform = {
        ...DEFAULT_TRANSFORM,
        ...(selectedItem.transform || {}),
    };
    const isTransformModified =
        Math.abs((transform.x ?? 50) - 50) > 0.1 ||
        Math.abs((transform.y ?? 50) - 50) > 0.1 ||
        Math.abs((transform.scale ?? 1) - 1) > 0.005 ||
        (transform.rotation ?? 0) !== 0;

    const currentAlign = style.textAlign || style.align || 'center';
    const currentDirection = style.direction || 'rtl';

    return (
        <>
            {/* 1. TEXT CONTENT & AI CAPTION ASSISTANT */}
            <AccordionItem
                title="Text Content"
                icon={Type}
                isOpen={openSections.text}
                onToggle={() => toggleSection('text')}
            >
                <div className="space-y-3">
                    <textarea
                        value={selectedItem.content || ''}
                        onChange={(e) => {
                            if (onUpdateText) {
                                onUpdateText(e.target.value, style, true);
                            }
                        }}
                        dir={currentDirection}
                        className="w-full h-24 bg-[#151b26] border border-[#252f42] rounded-lg p-2.5 text-xs text-slate-100 focus:border-blue-500 focus:outline-none resize-none leading-relaxed"
                        placeholder="Enter text or subtitle content..."
                    />

                    {onUpdateText && (
                        <AITextAssistant
                            projectId={projectId}
                            selectedItem={selectedItem}
                            onUpdateText={(newContent, newStyle) =>
                                onUpdateText(newContent, newStyle, true)
                            }
                            contextItems={contextItems}
                            onApplyCaptionDesignPlan={onApplyCaptionDesignPlan}
                        />
                    )}
                </div>
            </AccordionItem>

            {/* 2. TYPOGRAPHY SECTION */}
            <AccordionItem
                title="Typography"
                icon={Type}
                isOpen={openSections.typography}
                onToggle={() => toggleSection('typography')}
                badge={`${style.fontSize || 48}px`}
            >
                <div className="space-y-3.5">
                    {/* Font Family */}
                    <div className="space-y-1.5">
                        <span className="text-[11px] text-slate-400">
                            Font Family
                        </span>
                        <select
                            value={style.fontFamily || 'Cairo, sans-serif'}
                            onChange={(e) => {
                                if (onUpdateText) {
                                    onUpdateText(
                                        selectedItem.content || '',
                                        {
                                            ...style,
                                            fontFamily: e.target.value,
                                        },
                                        true
                                    );
                                }
                            }}
                            className="w-full bg-[#151b26] border border-[#252f42] rounded-md px-2.5 py-2 text-xs text-slate-100 focus:outline-none focus:border-blue-500"
                        >
                            {AVAILABLE_FONTS.map((font) => (
                                <option
                                    key={font.name}
                                    value={font.value}
                                    style={{ fontFamily: font.value }}
                                >
                                    {font.name}
                                </option>
                            ))}
                        </select>
                    </div>

                    {/* Font Size & Weight */}
                    <div className="grid grid-cols-2 gap-2">
                        <div className="space-y-1">
                            <span className="text-[10px] text-slate-400">
                                Size (px)
                            </span>
                            <div
                                dir="ltr"
                                className="bg-[#151b26] px-2.5 py-1.5 rounded border border-[#252f42] flex items-center justify-between"
                            >
                                <input
                                    type="number"
                                    min="12"
                                    max="240"
                                    value={style.fontSize || 48}
                                    onChange={(e) => {
                                        const val = parseInt(
                                            e.target.value,
                                            10
                                        );
                                        if (onUpdateText && !Number.isNaN(val)) {
                                            onUpdateText(
                                                selectedItem.content || '',
                                                {
                                                    ...style,
                                                    fontSize: Math.max(
                                                        10,
                                                        Math.min(300, val)
                                                    ),
                                                },
                                                true
                                            );
                                        }
                                    }}
                                    className="w-full bg-transparent text-xs text-slate-100 font-mono focus:outline-none"
                                />
                                <span className="text-[10px] text-slate-500 font-mono">
                                    px
                                </span>
                            </div>
                        </div>

                        <div className="space-y-1">
                            <span className="text-[10px] text-slate-400">
                                Weight
                            </span>
                            <select
                                value={style.fontWeight || 'bold'}
                                onChange={(e) => {
                                    if (onUpdateText) {
                                        onUpdateText(
                                            selectedItem.content || '',
                                            {
                                                ...style,
                                                fontWeight: e.target.value,
                                            },
                                            true
                                        );
                                    }
                                }}
                                className="w-full bg-[#151b26] border border-[#252f42] rounded px-2 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-blue-500"
                            >
                                <option value="normal">Regular</option>
                                <option value="300">Light</option>
                                <option value="500">Medium</option>
                                <option value="600">Semi Bold</option>
                                <option value="bold">Bold</option>
                                <option value="800">Extra Bold</option>
                                <option value="900">Black</option>
                            </select>
                        </div>
                    </div>

                    {/* Font Style (Bold / Italic / Underline) & Alignment & Direction */}
                    <div className="grid grid-cols-3 gap-1.5">
                        {/* Style toggles */}
                        <div className="flex bg-[#151b26] p-1 rounded border border-[#252f42]">
                            <button
                                type="button"
                                onClick={() =>
                                    onUpdateText?.(
                                        selectedItem.content || '',
                                        {
                                            ...style,
                                            fontWeight:
                                                style.fontWeight === 'bold'
                                                    ? 'normal'
                                                    : 'bold',
                                        },
                                        true
                                    )
                                }
                                className={`flex-1 py-1 rounded flex justify-center transition-colors ${
                                    style.fontWeight === 'bold' ||
                                    style.fontWeight === '800' ||
                                    style.fontWeight === '900'
                                        ? 'bg-blue-600 text-white'
                                        : 'text-slate-400 hover:text-white'
                                }`}
                                title="Bold"
                            >
                                <Bold size={12} />
                            </button>
                            <button
                                type="button"
                                onClick={() =>
                                    onUpdateText?.(
                                        selectedItem.content || '',
                                        {
                                            ...style,
                                            fontStyle:
                                                style.fontStyle === 'italic'
                                                    ? 'normal'
                                                    : 'italic',
                                        },
                                        true
                                    )
                                }
                                className={`flex-1 py-1 rounded flex justify-center transition-colors ${
                                    style.fontStyle === 'italic'
                                        ? 'bg-blue-600 text-white'
                                        : 'text-slate-400 hover:text-white'
                                }`}
                                title="Italic"
                            >
                                <Italic size={12} />
                            </button>
                            <button
                                type="button"
                                onClick={() =>
                                    onUpdateText?.(
                                        selectedItem.content || '',
                                        {
                                            ...style,
                                            textDecoration:
                                                style.textDecoration ===
                                                'underline'
                                                    ? 'none'
                                                    : 'underline',
                                        },
                                        true
                                    )
                                }
                                className={`flex-1 py-1 rounded flex justify-center transition-colors ${
                                    style.textDecoration === 'underline'
                                        ? 'bg-blue-600 text-white'
                                        : 'text-slate-400 hover:text-white'
                                }`}
                                title="Underline"
                            >
                                <Underline size={12} />
                            </button>
                        </div>

                        {/* Alignment (`textAlign`) */}
                        <div className="flex bg-[#151b26] p-1 rounded border border-[#252f42]">
                            {(['left', 'center', 'right'] as const).map(
                                (align) => (
                                    <button
                                        key={align}
                                        type="button"
                                        onClick={() => {
                                            if (onUpdateText) {
                                                onUpdateText(
                                                    selectedItem.content || '',
                                                    {
                                                        ...style,
                                                        textAlign: align,
                                                    },
                                                    true
                                                );
                                            }
                                        }}
                                        className={`flex-1 py-1 rounded flex justify-center transition-colors ${
                                            currentAlign === align
                                                ? 'bg-blue-600 text-white'
                                                : 'text-slate-400 hover:text-white'
                                        }`}
                                        title={`Align ${align}`}
                                    >
                                        {align === 'left' && (
                                            <AlignLeft size={12} />
                                        )}
                                        {align === 'center' && (
                                            <AlignCenter size={12} />
                                        )}
                                        {align === 'right' && (
                                            <AlignRight size={12} />
                                        )}
                                    </button>
                                )
                            )}
                        </div>

                        {/* Text Direction (`direction`) */}
                        <div className="flex bg-[#151b26] p-1 rounded border border-[#252f42]">
                            {(
                                [
                                    { id: 'ltr', label: 'LTR' },
                                    { id: 'rtl', label: 'RTL' },
                                ] as const
                            ).map((dir) => (
                                <button
                                    key={dir.id}
                                    type="button"
                                    onClick={() => {
                                        if (onUpdateText) {
                                            onUpdateText(
                                                selectedItem.content || '',
                                                {
                                                    ...style,
                                                    direction: dir.id,
                                                },
                                                true
                                            );
                                        }
                                    }}
                                    className={`flex-1 py-1 rounded text-[10px] font-mono font-semibold flex justify-center transition-colors ${
                                        currentDirection === dir.id
                                            ? 'bg-blue-600 text-white'
                                            : 'text-slate-400 hover:text-white'
                                    }`}
                                >
                                    {dir.label}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Text Case */}
                    <div className="space-y-1">
                        <span className="text-[10px] text-slate-400">
                            Casing
                        </span>
                        <div className="flex bg-[#151b26] p-1 rounded border border-[#252f42]">
                            {[
                                { id: 'none', label: 'Normal' },
                                { id: 'uppercase', label: 'AA' },
                                { id: 'lowercase', label: 'aa' },
                                { id: 'capitalize', label: 'Aa' },
                            ].map((casing) => (
                                <button
                                    key={casing.id}
                                    type="button"
                                    onClick={() => {
                                        if (onUpdateText) {
                                            onUpdateText(
                                                selectedItem.content || '',
                                                {
                                                    ...style,
                                                    textTransform: casing.id,
                                                },
                                                true
                                            );
                                        }
                                    }}
                                    className={`flex-1 py-1 rounded text-[10px] font-medium flex justify-center transition-colors ${
                                        (style.textTransform || 'none') ===
                                        casing.id
                                            ? 'bg-blue-600 text-white'
                                            : 'text-slate-400 hover:text-white'
                                    }`}
                                >
                                    {casing.label}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Line Height, Letter Spacing & Text Opacity */}
                    <div className="space-y-2.5 pt-2 border-t border-[#1e2636]">
                        <div className="space-y-1">
                            <div className="flex justify-between text-[11px]">
                                <span className="text-slate-400">
                                    Line Height
                                </span>
                                <span
                                    dir="ltr"
                                    className="text-slate-300 font-mono text-[10px]"
                                >
                                    {style.lineHeight ?? 1.2}
                                </span>
                            </div>
                            <input
                                dir="ltr"
                                type="range"
                                min="0.8"
                                max="2.5"
                                step="0.1"
                                value={style.lineHeight ?? 1.2}
                                onChange={(e) =>
                                    onUpdateText?.(
                                        selectedItem.content || '',
                                        {
                                            ...style,
                                            lineHeight: parseFloat(
                                                e.target.value
                                            ),
                                        },
                                        false
                                    )
                                }
                                onMouseUp={(e) =>
                                    onUpdateText?.(
                                        selectedItem.content || '',
                                        {
                                            ...style,
                                            lineHeight: parseFloat(
                                                (e.target as HTMLInputElement)
                                                    .value
                                            ),
                                        },
                                        true
                                    )
                                }
                                onTouchEnd={(e) =>
                                    onUpdateText?.(
                                        selectedItem.content || '',
                                        {
                                            ...style,
                                            lineHeight: parseFloat(
                                                (e.target as HTMLInputElement)
                                                    .value
                                            ),
                                        },
                                        true
                                    )
                                }
                                className="w-full h-1.5 bg-[#1e2636] rounded-lg appearance-none cursor-pointer accent-blue-500"
                            />
                        </div>

                        <div className="space-y-1">
                            <div className="flex justify-between text-[11px]">
                                <span className="text-slate-400">
                                    Letter Spacing
                                </span>
                                <span
                                    dir="ltr"
                                    className="text-slate-300 font-mono text-[10px]"
                                >
                                    {style.letterSpacing ?? 0}px
                                </span>
                            </div>
                            <input
                                dir="ltr"
                                type="range"
                                min="-5"
                                max="20"
                                step="0.5"
                                value={style.letterSpacing ?? 0}
                                onChange={(e) =>
                                    onUpdateText?.(
                                        selectedItem.content || '',
                                        {
                                            ...style,
                                            letterSpacing: parseFloat(
                                                e.target.value
                                            ),
                                        },
                                        false
                                    )
                                }
                                onMouseUp={(e) =>
                                    onUpdateText?.(
                                        selectedItem.content || '',
                                        {
                                            ...style,
                                            letterSpacing: parseFloat(
                                                (e.target as HTMLInputElement)
                                                    .value
                                            ),
                                        },
                                        true
                                    )
                                }
                                onTouchEnd={(e) =>
                                    onUpdateText?.(
                                        selectedItem.content || '',
                                        {
                                            ...style,
                                            letterSpacing: parseFloat(
                                                (e.target as HTMLInputElement)
                                                    .value
                                            ),
                                        },
                                        true
                                    )
                                }
                                className="w-full h-1.5 bg-[#1e2636] rounded-lg appearance-none cursor-pointer accent-blue-500"
                            />
                        </div>

                        <div className="space-y-1">
                            <div className="flex justify-between text-[11px]">
                                <span className="text-slate-400">Opacity</span>
                                <span
                                    dir="ltr"
                                    className="text-slate-300 font-mono text-[10px]"
                                >
                                    {Math.round((style.opacity ?? 1) * 100)}%
                                </span>
                            </div>
                            <input
                                dir="ltr"
                                type="range"
                                min="0"
                                max="1"
                                step="0.05"
                                value={style.opacity ?? 1}
                                onChange={(e) =>
                                    onUpdateText?.(
                                        selectedItem.content || '',
                                        {
                                            ...style,
                                            opacity: parseFloat(e.target.value),
                                        },
                                        false
                                    )
                                }
                                onMouseUp={(e) =>
                                    onUpdateText?.(
                                        selectedItem.content || '',
                                        {
                                            ...style,
                                            opacity: parseFloat(
                                                (e.target as HTMLInputElement)
                                                    .value
                                            ),
                                        },
                                        true
                                    )
                                }
                                onTouchEnd={(e) =>
                                    onUpdateText?.(
                                        selectedItem.content || '',
                                        {
                                            ...style,
                                            opacity: parseFloat(
                                                (e.target as HTMLInputElement)
                                                    .value
                                            ),
                                        },
                                        true
                                    )
                                }
                                className="w-full h-1.5 bg-[#1e2636] rounded-lg appearance-none cursor-pointer accent-blue-500"
                            />
                        </div>
                    </div>
                </div>
            </AccordionItem>

            {/* 3. COLORS, BACKGROUND, SHADOW & STROKE */}
            <AccordionItem
                title="Colors, Background & Effects"
                icon={Palette}
                isOpen={openSections.effects}
                onToggle={() => toggleSection('effects')}
            >
                <div className="space-y-4">
                    {/* Text Color */}
                    <div className="space-y-2">
                        <span className="text-[11px] font-medium text-slate-300">
                            Text Color
                        </span>
                        <div className="flex flex-wrap gap-1.5 items-center">
                            {TEXT_COLORS.map((c) => (
                                <button
                                    key={c}
                                    type="button"
                                    onClick={() =>
                                        onUpdateText?.(
                                            selectedItem.content || '',
                                            { ...style, color: c },
                                            true
                                        )
                                    }
                                    className={`w-6 h-6 rounded-full border transition-transform ${
                                        (style.color || '#FFFFFF').toUpperCase() ===
                                        c
                                            ? 'border-white scale-110 ring-2 ring-blue-500/50'
                                            : 'border-white/20 hover:scale-105'
                                    }`}
                                    style={{ backgroundColor: c }}
                                />
                            ))}
                            <input
                                type="color"
                                value={style.color || '#ffffff'}
                                onChange={(e) =>
                                    onUpdateText?.(
                                        selectedItem.content || '',
                                        { ...style, color: e.target.value },
                                        true
                                    )
                                }
                                className="w-6 h-6 rounded cursor-pointer bg-transparent border-0 p-0"
                            />
                        </div>
                    </div>

                    {/* Background Highlight (`backgroundColor` + `backgroundOpacity`) */}
                    <div className="space-y-2.5 pt-3 border-t border-[#1e2636]">
                        <div className="flex items-center justify-between">
                            <span className="text-[11px] font-medium text-slate-300">
                                Background Highlight
                            </span>
                            <div className="flex items-center gap-2">
                                <input
                                    type="color"
                                    value={style.backgroundColor || '#000000'}
                                    onChange={(e) =>
                                        onUpdateText?.(
                                            selectedItem.content || '',
                                            {
                                                ...style,
                                                backgroundColor: e.target.value,
                                                backgroundOpacity:
                                                    style.backgroundOpacity ??
                                                    0.6,
                                            },
                                            true
                                        )
                                    }
                                    className="w-5 h-5 rounded cursor-pointer bg-transparent border-none p-0"
                                />
                                <span
                                    dir="ltr"
                                    className="text-[10px] font-mono text-slate-400"
                                >
                                    {Math.round(
                                        (style.backgroundOpacity ?? 0) * 100
                                    )}
                                    %
                                </span>
                            </div>
                        </div>

                        <input
                            dir="ltr"
                            type="range"
                            min="0"
                            max="1"
                            step="0.05"
                            value={style.backgroundOpacity ?? 0}
                            onChange={(e) =>
                                onUpdateText?.(
                                    selectedItem.content || '',
                                    {
                                        ...style,
                                        backgroundColor:
                                            style.backgroundColor || '#000000',
                                        backgroundOpacity: parseFloat(
                                            e.target.value
                                        ),
                                    },
                                    false
                                )
                            }
                            onMouseUp={(e) =>
                                onUpdateText?.(
                                    selectedItem.content || '',
                                    {
                                        ...style,
                                        backgroundColor:
                                            style.backgroundColor || '#000000',
                                        backgroundOpacity: parseFloat(
                                            (e.target as HTMLInputElement).value
                                        ),
                                    },
                                    true
                                )
                            }
                            onTouchEnd={(e) =>
                                onUpdateText?.(
                                    selectedItem.content || '',
                                    {
                                        ...style,
                                        backgroundColor:
                                            style.backgroundColor || '#000000',
                                        backgroundOpacity: parseFloat(
                                            (e.target as HTMLInputElement).value
                                        ),
                                    },
                                    true
                                )
                            }
                            className="w-full h-1.5 bg-[#1e2636] rounded-lg appearance-none cursor-pointer accent-blue-500"
                        />
                    </div>

                    {/* Drop Shadow (`textShadow`: `{ enabled, color, blur, x, y }`) */}
                    <div className="space-y-2.5 pt-3 border-t border-[#1e2636]">
                        <div className="flex items-center justify-between">
                            <span className="text-[11px] font-medium text-slate-300">
                                Drop Shadow
                            </span>
                            <input
                                type="checkbox"
                                checked={style.textShadow?.enabled || false}
                                onChange={(e) =>
                                    onUpdateText?.(
                                        selectedItem.content || '',
                                        {
                                            ...style,
                                            textShadow: {
                                                enabled: e.target.checked,
                                                color:
                                                    style.textShadow?.color ||
                                                    '#000000',
                                                blur:
                                                    style.textShadow?.blur ?? 4,
                                                x: style.textShadow?.x ?? 2,
                                                y: style.textShadow?.y ?? 2,
                                            },
                                        },
                                        true
                                    )
                                }
                                className="rounded bg-[#151b26] border-[#252f42] text-blue-600 focus:ring-0"
                            />
                        </div>

                        {style.textShadow?.enabled && (
                            <div className="grid grid-cols-2 gap-2 pl-2 border-l border-[#252f42]">
                                <div className="flex items-center gap-2">
                                    <input
                                        type="color"
                                        value={
                                            style.textShadow?.color || '#000000'
                                        }
                                        onChange={(e) =>
                                            onUpdateText?.(
                                                selectedItem.content || '',
                                                {
                                                    ...style,
                                                    textShadow: {
                                                        ...style.textShadow,
                                                        color: e.target.value,
                                                    },
                                                },
                                                true
                                            )
                                        }
                                        className="w-5 h-5 rounded cursor-pointer bg-transparent border-0 p-0"
                                    />
                                    <span className="text-[10px] text-slate-400">
                                        Color
                                    </span>
                                </div>
                                <div className="space-y-1">
                                    <div className="flex justify-between text-[10px] text-slate-400">
                                        <span>Blur</span>
                                        <span dir="ltr" className="font-mono">
                                            {style.textShadow?.blur ?? 4}px
                                        </span>
                                    </div>
                                    <input
                                        dir="ltr"
                                        type="range"
                                        min="0"
                                        max="25"
                                        value={style.textShadow?.blur ?? 4}
                                        onChange={(e) =>
                                            onUpdateText?.(
                                                selectedItem.content || '',
                                                {
                                                    ...style,
                                                    textShadow: {
                                                        ...style.textShadow,
                                                        blur: parseInt(
                                                            e.target.value,
                                                            10
                                                        ),
                                                    },
                                                },
                                                false
                                            )
                                        }
                                        onMouseUp={(e) =>
                                            onUpdateText?.(
                                                selectedItem.content || '',
                                                {
                                                    ...style,
                                                    textShadow: {
                                                        ...style.textShadow,
                                                        blur: parseInt(
                                                            (
                                                                e.target as HTMLInputElement
                                                            ).value,
                                                            10
                                                        ),
                                                    },
                                                },
                                                true
                                            )
                                        }
                                        className="w-full h-1 bg-[#1e2636] rounded appearance-none accent-blue-500"
                                    />
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Text Stroke (`textStroke`: `{ enabled, color, width }`) */}
                    <div className="space-y-2.5 pt-3 border-t border-[#1e2636]">
                        <div className="flex items-center justify-between">
                            <span className="text-[11px] font-medium text-slate-300">
                                Text Outline (Stroke)
                            </span>
                            <input
                                type="checkbox"
                                checked={style.textStroke?.enabled || false}
                                onChange={(e) =>
                                    onUpdateText?.(
                                        selectedItem.content || '',
                                        {
                                            ...style,
                                            textStroke: {
                                                enabled: e.target.checked,
                                                color:
                                                    style.textStroke?.color ||
                                                    '#000000',
                                                width:
                                                    style.textStroke?.width ??
                                                    2,
                                            },
                                        },
                                        true
                                    )
                                }
                                className="rounded bg-[#151b26] border-[#252f42] text-blue-600 focus:ring-0"
                            />
                        </div>

                        {style.textStroke?.enabled && (
                            <div className="grid grid-cols-2 gap-2 pl-2 border-l border-[#252f42]">
                                <div className="flex items-center gap-2">
                                    <input
                                        type="color"
                                        value={
                                            style.textStroke?.color || '#000000'
                                        }
                                        onChange={(e) =>
                                            onUpdateText?.(
                                                selectedItem.content || '',
                                                {
                                                    ...style,
                                                    textStroke: {
                                                        ...style.textStroke,
                                                        color: e.target.value,
                                                    },
                                                },
                                                true
                                            )
                                        }
                                        className="w-5 h-5 rounded cursor-pointer bg-transparent border-0 p-0"
                                    />
                                    <span className="text-[10px] text-slate-400">
                                        Color
                                    </span>
                                </div>
                                <div className="space-y-1">
                                    <div className="flex justify-between text-[10px] text-slate-400">
                                        <span>Width</span>
                                        <span dir="ltr" className="font-mono">
                                            {style.textStroke?.width ?? 2}px
                                        </span>
                                    </div>
                                    <input
                                        dir="ltr"
                                        type="range"
                                        min="1"
                                        max="10"
                                        value={style.textStroke?.width ?? 2}
                                        onChange={(e) =>
                                            onUpdateText?.(
                                                selectedItem.content || '',
                                                {
                                                    ...style,
                                                    textStroke: {
                                                        ...style.textStroke,
                                                        width: parseInt(
                                                            e.target.value,
                                                            10
                                                        ),
                                                    },
                                                },
                                                false
                                            )
                                        }
                                        onMouseUp={(e) =>
                                            onUpdateText?.(
                                                selectedItem.content || '',
                                                {
                                                    ...style,
                                                    textStroke: {
                                                        ...style.textStroke,
                                                        width: parseInt(
                                                            (
                                                                e.target as HTMLInputElement
                                                            ).value,
                                                            10
                                                        ),
                                                    },
                                                },
                                                true
                                            )
                                        }
                                        className="w-full h-1 bg-[#1e2636] rounded appearance-none accent-blue-500"
                                    />
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Apply Style to All Text Tracks */}
                    {onApplyStyleToAllText && (
                        <div className="pt-3 border-t border-[#1e2636]">
                            <button
                                type="button"
                                onClick={onApplyStyleToAllText}
                                className="w-full py-2 px-3 bg-blue-600/15 hover:bg-blue-600/25 text-blue-400 border border-blue-500/30 rounded-md text-xs font-medium transition-colors flex items-center justify-center gap-2"
                                title="Apply current typography and effects to all text/subtitle clips"
                            >
                                <Sparkles size={13} />
                                <span>Apply Style to All Text Clips</span>
                            </button>
                        </div>
                    )}
                </div>
            </AccordionItem>

            {/* 4. POSITION & TRANSFORM SECTION (Canonical Center = 50%, 50%) */}
            {onUpdateTransform && (
                <AccordionItem
                    title="Position & Transform"
                    icon={Move}
                    isOpen={Boolean(openSections.transform)}
                    onToggle={() => toggleSection('transform')}
                    badge={
                        isTransformModified
                            ? `${Math.round((transform.scale ?? 1) * 100)}%`
                            : null
                    }
                    onReset={
                        isTransformModified
                            ? () => onUpdateTransform(DEFAULT_TRANSFORM, true)
                            : undefined
                    }
                    resetTitle="Reset Text Position & Scale"
                >
                    <div className="space-y-3">
                        <div className="grid grid-cols-2 gap-2">
                            <div className="bg-[#151b26] p-2 rounded border border-[#252f42] flex items-center justify-between">
                                <span className="text-[10px] text-slate-400 font-mono">
                                    X (%)
                                </span>
                                <div
                                    dir="ltr"
                                    className="flex items-center gap-1"
                                >
                                    <input
                                        type="number"
                                        value={Math.round(transform.x ?? 50)}
                                        onChange={(e) => {
                                            const val = parseFloat(
                                                e.target.value
                                            );
                                            onUpdateTransform(
                                                {
                                                    ...transform,
                                                    x: Number.isNaN(val)
                                                        ? 50
                                                        : val,
                                                },
                                                true
                                            );
                                        }}
                                        className="w-16 bg-transparent text-right text-xs font-mono text-slate-100 focus:outline-none"
                                    />
                                    <span className="text-[10px] text-slate-500 font-mono">
                                        %
                                    </span>
                                </div>
                            </div>

                            <div className="bg-[#151b26] p-2 rounded border border-[#252f42] flex items-center justify-between">
                                <span className="text-[10px] text-slate-400 font-mono">
                                    Y (%)
                                </span>
                                <div
                                    dir="ltr"
                                    className="flex items-center gap-1"
                                >
                                    <input
                                        type="number"
                                        value={Math.round(transform.y ?? 50)}
                                        onChange={(e) => {
                                            const val = parseFloat(
                                                e.target.value
                                            );
                                            onUpdateTransform(
                                                {
                                                    ...transform,
                                                    y: Number.isNaN(val)
                                                        ? 50
                                                        : val,
                                                },
                                                true
                                            );
                                        }}
                                        className="w-16 bg-transparent text-right text-xs font-mono text-slate-100 focus:outline-none"
                                    />
                                    <span className="text-[10px] text-slate-500 font-mono">
                                        %
                                    </span>
                                </div>
                            </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                            <div className="bg-[#151b26] p-2 rounded border border-[#252f42] flex items-center justify-between">
                                <span className="text-[10px] text-slate-400">
                                    Scale
                                </span>
                                <div
                                    dir="ltr"
                                    className="flex items-center gap-0.5"
                                >
                                    <input
                                        type="number"
                                        min="10"
                                        max="300"
                                        value={Math.round(
                                            (transform.scale ?? 1) * 100
                                        )}
                                        onChange={(e) => {
                                            const pct = parseFloat(
                                                e.target.value
                                            );
                                            if (!Number.isNaN(pct)) {
                                                onUpdateTransform(
                                                    {
                                                        ...transform,
                                                        scale: Math.max(
                                                            0.1,
                                                            Math.min(
                                                                3,
                                                                pct / 100
                                                            )
                                                        ),
                                                    },
                                                    true
                                                );
                                            }
                                        }}
                                        className="w-12 bg-transparent text-right text-xs font-mono text-slate-100 focus:outline-none"
                                    />
                                    <span className="text-[10px] text-slate-500 font-mono">
                                        %
                                    </span>
                                </div>
                            </div>

                            <div className="bg-[#151b26] p-2 rounded border border-[#252f42] flex items-center justify-between">
                                <span className="text-[10px] text-slate-400">
                                    Rotation
                                </span>
                                <div
                                    dir="ltr"
                                    className="flex items-center gap-0.5"
                                >
                                    <input
                                        type="number"
                                        min="-180"
                                        max="180"
                                        value={Math.round(
                                            transform.rotation ?? 0
                                        )}
                                        onChange={(e) => {
                                            const deg = parseFloat(
                                                e.target.value
                                            );
                                            if (!Number.isNaN(deg)) {
                                                onUpdateTransform(
                                                    {
                                                        ...transform,
                                                        rotation: Math.max(
                                                            -180,
                                                            Math.min(180, deg)
                                                        ),
                                                    },
                                                    true
                                                );
                                            }
                                        }}
                                        className="w-12 bg-transparent text-right text-xs font-mono text-slate-100 focus:outline-none"
                                    />
                                    <span className="text-[10px] text-slate-500 font-mono">
                                        °
                                    </span>
                                </div>
                            </div>
                        </div>

                        <button
                            type="button"
                            onClick={() =>
                                onUpdateTransform(
                                    {
                                        ...transform,
                                        x: 50,
                                        y: 50,
                                    },
                                    true
                                )
                            }
                            className="w-full py-1.5 px-2.5 bg-[#151b26] hover:bg-[#1c2433] border border-[#252f42] rounded text-[11px] font-medium text-slate-300 flex items-center justify-center gap-1.5 transition-colors"
                        >
                            <Crosshair size={12} className="text-blue-400" />
                            <span>Center on Canvas (50%, 50%)</span>
                        </button>
                    </div>
                </AccordionItem>
            )}

            {/* 5. TIMING SECTION */}
            {onUpdateTiming && (
                <AccordionItem
                    title="Timing"
                    icon={Clock}
                    isOpen={Boolean(openSections.timing)}
                    onToggle={() => toggleSection('timing')}
                    badge={`${Number(selectedItem.duration ?? 5).toFixed(1)}s`}
                >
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
                                        (selectedItem.start ?? 0).toFixed(2)
                                    )}
                                    onChange={(e) => {
                                        const val = parseFloat(e.target.value);
                                        if (!Number.isNaN(val)) {
                                            onUpdateTiming({
                                                start: Math.max(0, val),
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
                                        (selectedItem.duration ?? 5).toFixed(2)
                                    )}
                                    onChange={(e) => {
                                        const val = parseFloat(e.target.value);
                                        if (!Number.isNaN(val)) {
                                            onUpdateTiming({
                                                duration: Math.max(0.1, val),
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
                </AccordionItem>
            )}
        </>
    );
}
