import {
    Type,
    Heading1,
    AlignLeft,
    AlignCenter,
    AlignRight,
    Italic,
    Underline,
    Sparkles,
    Palette,
} from 'lucide-react';
import { TEXT_COLORS } from '@/lib/constants';
import type { PropertiesPanelProps, SelectedItem } from './types';
import { AccordionItem } from './AccordionItem';
import { AITextAssistant } from './AITextAssistant';

interface TextControlsProps {
    selectedItem: SelectedItem;
    onUpdateText: NonNullable<PropertiesPanelProps['onUpdateText']>;
    onApplyStyleToAllText: PropertiesPanelProps['onApplyStyleToAllText'];
    openSections: string[];
    toggleSection: (section: string) => void;
    projectId?: string;
    contextItems?: any[];
    onApplyCaptionDesignPlan?: (plan: any, selectedIds?: string[]) => void;
}

/** Content, typography and effects of a text clip. */
export function TextControls({
    selectedItem,
    onUpdateText,
    onApplyStyleToAllText,
    openSections,
    toggleSection,
    projectId,
    contextItems,
    onApplyCaptionDesignPlan,
}: TextControlsProps) {
    const ts = selectedItem.textStyle || {};
    const upd = (patch: any) =>
        onUpdateText(selectedItem.content!, { ...ts, ...patch });
    return (
        <>
            {/* CONTENT */}
            <AccordionItem
                title="Content"
                isOpen={openSections.includes('content')}
                onToggle={() => toggleSection('content')}
                icon={Type}
            >
                <textarea
                    id="properties-text-editor"
                    value={selectedItem.content || ''}
                    onChange={(e) => onUpdateText(e.target.value, ts)}
                    className="w-full bg-[#1A1A1A] border border-white/10 rounded-lg p-3 text-sm text-gray-100 focus:outline-none focus:border-primary/50 resize-none placeholder-gray-600 transition-all"
                    rows={3}
                    placeholder="Edit text content..."
                    dir={ts.direction || 'rtl'}
                />

                <AITextAssistant
                    projectId={projectId}
                    selectedItem={selectedItem}
                    onUpdateText={onUpdateText}
                    contextItems={contextItems}
                    onApplyCaptionDesignPlan={onApplyCaptionDesignPlan}
                />
            </AccordionItem>

            {/* TYPOGRAPHY */}
            <AccordionItem
                title="Typography"
                isOpen={openSections.includes('typography')}
                onToggle={() => toggleSection('typography')}
                icon={Heading1}
            >
                <div className="space-y-4 pt-1">
                    {/* Font Family */}
                    <div className="space-y-1.5">
                        <label className="text-[10px] uppercase text-gray-500 font-semibold tracking-wider">
                            Font
                        </label>
                        <select
                            value={ts.fontFamily || 'Cairo'}
                            onChange={(e) =>
                                upd({ fontFamily: e.target.value })
                            }
                            className="w-full bg-[#1A1A1A] border border-white/5 focus:border-primary/50 text-sm text-gray-200 rounded-md p-2 outline-none transition-all cursor-pointer"
                            style={{ fontFamily: ts.fontFamily || 'Cairo' }}
                        >
                            <optgroup label="── Arabic ──">
                                {[
                                    ['Cairo', 'Cairo'],
                                    ['Tajawal', 'Tajawal'],
                                    ['Amiri', 'Amiri'],
                                    ['Noto Kufi Arabic', 'Noto Kufi Arabic'],
                                    ['Reem Kufi', 'Reem Kufi'],
                                ].map(([label, val]) => (
                                    <option
                                        key={val}
                                        value={val}
                                        style={{ fontFamily: val }}
                                    >
                                        {label}
                                    </option>
                                ))}
                            </optgroup>
                            <optgroup label="── English ──">
                                {[
                                    ['Inter', 'Inter'],
                                    ['Poppins', 'Poppins'],
                                    ['Roboto', 'Roboto'],
                                    ['Oswald', 'Oswald'],
                                    ['Bebas Neue', 'Bebas Neue'],
                                ].map(([label, val]) => (
                                    <option
                                        key={val}
                                        value={val}
                                        style={{ fontFamily: val }}
                                    >
                                        {label}
                                    </option>
                                ))}
                            </optgroup>
                        </select>
                    </div>

                    {/* Font Size */}
                    <div className="space-y-2">
                        <div className="flex justify-between items-center text-xs">
                            <span className="text-gray-400 font-medium">
                                Size
                            </span>
                            <span className="text-gray-500 font-mono text-[10px] bg-white/5 px-1.5 py-0.5 rounded">
                                {ts.fontSize || 24}px
                            </span>
                        </div>
                        <input
                            type="range"
                            min="12"
                            max="200"
                            value={ts.fontSize || 24}
                            onChange={(e) =>
                                upd({ fontSize: parseInt(e.target.value) })
                            }
                            className="w-full h-1.5 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-primary"
                        />
                    </div>

                    {/* Weight + Align */}
                    <div className="grid grid-cols-2 gap-2">
                        <div className="flex bg-[#1A1A1A] rounded-md p-1 border border-white/5">
                            {['normal', 'bold'].map((w) => (
                                <button
                                    key={w}
                                    onClick={() => upd({ fontWeight: w })}
                                    className={`flex-1 py-1.5 text-[10px] uppercase rounded transition-all ${ts.fontWeight === w ? 'bg-primary text-white font-bold shadow-sm' : 'text-gray-500 hover:text-white'}`}
                                >
                                    {w === 'normal' ? 'Reg' : 'Bold'}
                                </button>
                            ))}
                        </div>
                        <div className="flex bg-[#1A1A1A] rounded-md p-1 border border-white/5">
                            {[
                                { val: 'left', icon: <AlignLeft size={14} /> },
                                {
                                    val: 'center',
                                    icon: <AlignCenter size={14} />,
                                },
                                {
                                    val: 'right',
                                    icon: <AlignRight size={14} />,
                                },
                            ].map((opt) => (
                                <button
                                    key={opt.val}
                                    onClick={() => upd({ textAlign: opt.val })}
                                    className={`flex-1 flex justify-center items-center rounded transition-all ${ts.textAlign === opt.val ? 'bg-primary text-white shadow-sm' : 'text-gray-500 hover:text-white'}`}
                                >
                                    {opt.icon}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Italic + Underline */}
                    <div className="flex gap-2">
                        <button
                            onClick={() =>
                                upd({
                                    fontStyle:
                                        ts.fontStyle === 'italic'
                                            ? 'normal'
                                            : 'italic',
                                })
                            }
                            className={`flex-1 py-1.5 rounded-md border text-xs transition-all flex justify-center items-center ${ts.fontStyle === 'italic' ? 'bg-primary/20 border-primary text-primary' : 'bg-[#1A1A1A] border-white/5 text-gray-500 hover:border-white/10'}`}
                        >
                            <Italic size={14} />
                        </button>
                        <button
                            onClick={() =>
                                upd({
                                    textDecoration:
                                        ts.textDecoration === 'underline'
                                            ? 'none'
                                            : 'underline',
                                })
                            }
                            className={`flex-1 py-1.5 rounded-md border text-xs transition-all flex justify-center items-center ${ts.textDecoration === 'underline' ? 'bg-primary/20 border-primary text-primary' : 'bg-[#1A1A1A] border-white/5 text-gray-500 hover:border-white/10'}`}
                        >
                            <Underline size={14} />
                        </button>
                    </div>

                    {/* Line Height + Letter Spacing */}
                    <div className="space-y-3 pt-2 border-t border-white/5">
                        <div className="space-y-2">
                            <div className="flex justify-between items-center text-xs">
                                <span className="text-gray-400 font-medium">
                                    Line Height
                                </span>
                                <span className="text-gray-500 font-mono text-[10px] bg-white/5 px-1.5 py-0.5 rounded">
                                    {(ts.lineHeight || 1.4).toFixed(1)}
                                </span>
                            </div>
                            <input
                                type="range"
                                min="0.8"
                                max="3"
                                step="0.1"
                                value={ts.lineHeight || 1.4}
                                onChange={(e) =>
                                    upd({
                                        lineHeight: parseFloat(e.target.value),
                                    })
                                }
                                className="w-full h-1.5 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-primary"
                            />
                        </div>
                        <div className="space-y-2">
                            <div className="flex justify-between items-center text-xs">
                                <span className="text-gray-400 font-medium">
                                    Letter Spacing
                                </span>
                                <span className="text-gray-500 font-mono text-[10px] bg-white/5 px-1.5 py-0.5 rounded">
                                    {ts.letterSpacing || 0}px
                                </span>
                            </div>
                            <input
                                type="range"
                                min="-5"
                                max="20"
                                step="0.5"
                                value={ts.letterSpacing || 0}
                                onChange={(e) =>
                                    upd({
                                        letterSpacing: parseFloat(
                                            e.target.value,
                                        ),
                                    })
                                }
                                className="w-full h-1.5 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-primary"
                            />
                        </div>
                    </div>

                    {/* Text Transform + Direction */}
                    <div className="grid grid-cols-2 gap-2 pt-2 border-t border-white/5">
                        <div className="space-y-1.5">
                            <label className="text-[10px] uppercase text-gray-500 font-semibold tracking-wider">
                                Transform
                            </label>
                            <div className="flex bg-[#1A1A1A] rounded-md p-1 border border-white/5">
                                {[
                                    { val: 'none', label: '—' },
                                    { val: 'uppercase', label: 'AA' },
                                    { val: 'lowercase', label: 'aa' },
                                    { val: 'capitalize', label: 'Aa' },
                                ].map((opt) => (
                                    <button
                                        key={opt.val}
                                        onClick={() =>
                                            upd({ textTransform: opt.val })
                                        }
                                        className={`flex-1 text-[9px] py-1.5 rounded transition-all font-mono ${ts.textTransform === opt.val || (!ts.textTransform && opt.val === 'none') ? 'bg-primary text-white' : 'text-gray-500 hover:text-white'}`}
                                    >
                                        {opt.label}
                                    </button>
                                ))}
                            </div>
                        </div>
                        <div className="space-y-1.5">
                            <label className="text-[10px] uppercase text-gray-500 font-semibold tracking-wider">
                                Direction
                            </label>
                            <div className="flex bg-[#1A1A1A] rounded-md p-1 border border-white/5">
                                {[
                                    { val: 'ltr', label: 'LTR' },
                                    { val: 'rtl', label: 'RTL' },
                                ].map((opt) => (
                                    <button
                                        key={opt.val}
                                        onClick={() =>
                                            upd({ direction: opt.val })
                                        }
                                        className={`flex-1 text-[10px] py-1.5 rounded transition-all font-medium ${ts.direction === opt.val || (!ts.direction && opt.val === 'rtl') ? 'bg-primary text-white' : 'text-gray-500 hover:text-white'}`}
                                    >
                                        {opt.label}
                                    </button>
                                ))}
                            </div>
                        </div>
                    </div>

                    {/* Opacity */}
                    <div className="space-y-2 pt-2 border-t border-white/5">
                        <div className="flex justify-between items-center text-xs">
                            <span className="text-gray-400 font-medium">
                                Opacity
                            </span>
                            <span className="text-gray-500 font-mono text-[10px] bg-white/5 px-1.5 py-0.5 rounded">
                                {Math.round((ts.opacity ?? 1) * 100)}%
                            </span>
                        </div>
                        <input
                            type="range"
                            min="0"
                            max="1"
                            step="0.01"
                            value={ts.opacity ?? 1}
                            onChange={(e) =>
                                upd({ opacity: parseFloat(e.target.value) })
                            }
                            className="w-full h-1.5 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-primary"
                        />
                    </div>

                    {/* Color */}
                    <div className="space-y-2 pt-2 border-t border-white/5">
                        <span className="text-[10px] uppercase text-gray-500 font-semibold tracking-wider">
                            Color
                        </span>
                        <div className="flex flex-wrap gap-2">
                            {TEXT_COLORS.map((color) => (
                                <button
                                    key={color}
                                    onClick={() => upd({ color })}
                                    className={`w-6 h-6 rounded-md border border-white/10 transition-all ${ts.color === color ? 'ring-2 ring-primary ring-offset-2 ring-offset-[#121212] scale-110' : 'hover:scale-105'}`}
                                    style={{ backgroundColor: color }}
                                />
                            ))}
                            <div className="relative w-6 h-6 rounded-md overflow-hidden border border-white/10 cursor-pointer hover:scale-105 transition-all">
                                <div className="absolute inset-0 bg-gradient-to-br from-red-500 to-blue-500 pointer-events-none" />
                                <input
                                    type="color"
                                    value={ts.color || '#ffffff'}
                                    onChange={(e) =>
                                        upd({ color: e.target.value })
                                    }
                                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                                />
                            </div>
                        </div>
                    </div>

                    {/* Apply to All Text */}
                    {onApplyStyleToAllText && (
                        <div className="pt-4 border-t border-white/5 mt-4">
                            <button
                                onClick={onApplyStyleToAllText}
                                className="w-full py-2 bg-[#1A1A1A] hover:bg-[#222] border border-white/10 hover:border-primary/50 text-xs font-medium text-gray-300 hover:text-white rounded-lg transition-all flex items-center justify-center gap-2 group"
                            >
                                <Sparkles className="w-3.5 h-3.5 text-primary group-hover:scale-110 transition-transform" />
                                Apply to All Text Tracks
                            </button>
                            <p className="text-[9px] text-gray-500 text-center mt-1.5">
                                Copies current Typography & Effects to all text
                                items on timeline
                            </p>
                        </div>
                    )}
                </div>
            </AccordionItem>

            {/* TEXT EFFECTS */}
            <AccordionItem
                title="Text Effects"
                isOpen={openSections.includes('textfx')}
                onToggle={() => toggleSection('textfx')}
                icon={Palette}
            >
                <div className="space-y-5 pt-1">
                    {/* Background */}
                    <div className="space-y-2">
                        <span className="text-[10px] uppercase text-gray-500 font-semibold tracking-wider">
                            Background
                        </span>
                        <div className="flex items-center gap-3">
                            <div className="relative w-8 h-8 rounded-md overflow-hidden border border-white/10 cursor-pointer flex-shrink-0">
                                <input
                                    type="color"
                                    value={ts.backgroundColor || '#000000'}
                                    onChange={(e) =>
                                        upd({ backgroundColor: e.target.value })
                                    }
                                    className="absolute inset-0 w-[150%] h-[150%] -top-1/4 -left-1/4 opacity-0 cursor-pointer"
                                />
                                <div
                                    className="absolute inset-0 rounded"
                                    style={{
                                        backgroundColor:
                                            ts.backgroundColor || '#000000',
                                    }}
                                />
                            </div>
                            <input
                                type="range"
                                min="0"
                                max="1"
                                step="0.01"
                                value={ts.backgroundOpacity ?? 0}
                                onChange={(e) =>
                                    upd({
                                        backgroundOpacity: parseFloat(
                                            e.target.value,
                                        ),
                                    })
                                }
                                className="flex-1 h-1.5 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-primary"
                            />
                            <span className="text-[10px] text-gray-500 font-mono w-8 text-right">
                                {Math.round((ts.backgroundOpacity ?? 0) * 100)}%
                            </span>
                        </div>
                    </div>

                    {/* Shadow */}
                    <div className="space-y-2 border-t border-white/5 pt-3">
                        <div className="flex items-center justify-between">
                            <span className="text-[10px] uppercase text-gray-500 font-semibold tracking-wider">
                                Shadow
                            </span>
                            <button
                                onClick={() =>
                                    upd({
                                        textShadow: {
                                            ...(ts.textShadow || {
                                                color: '#000000',
                                                blur: 4,
                                                x: 2,
                                                y: 2,
                                            }),
                                            enabled: !ts.textShadow?.enabled,
                                        },
                                    })
                                }
                                className={`h-5 w-9 rounded-full transition-colors relative ${ts.textShadow?.enabled ? 'bg-primary' : 'bg-[#333]'}`}
                            >
                                <div
                                    className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform shadow-sm ${ts.textShadow?.enabled ? 'translate-x-4' : 'translate-x-0.5'}`}
                                />
                            </button>
                        </div>
                        {ts.textShadow?.enabled && (
                            <div className="space-y-3 pl-1 animate-in fade-in slide-in-from-top-1 duration-200">
                                <div className="flex items-center gap-2">
                                    <div className="relative w-7 h-7 rounded overflow-hidden border border-white/10 flex-shrink-0 cursor-pointer">
                                        <input
                                            type="color"
                                            value={
                                                ts.textShadow?.color ||
                                                '#000000'
                                            }
                                            onChange={(e) =>
                                                upd({
                                                    textShadow: {
                                                        ...ts.textShadow!,
                                                        color: e.target.value,
                                                    },
                                                })
                                            }
                                            className="absolute inset-0 w-[150%] h-[150%] -top-1/4 -left-1/4 opacity-0 cursor-pointer"
                                        />
                                        <div
                                            className="absolute inset-0"
                                            style={{
                                                backgroundColor:
                                                    ts.textShadow?.color ||
                                                    '#000000',
                                            }}
                                        />
                                    </div>
                                    <span className="text-[10px] text-gray-500">
                                        Color
                                    </span>
                                </div>
                                {[
                                    {
                                        key: 'blur',
                                        label: 'Blur',
                                        min: 0,
                                        max: 20,
                                    },
                                    { key: 'x', label: 'X', min: -20, max: 20 },
                                    { key: 'y', label: 'Y', min: -20, max: 20 },
                                ].map(({ key, label, min, max }) => (
                                    <div key={key} className="space-y-1">
                                        <div className="flex justify-between text-[10px] text-gray-500">
                                            <span>{label}</span>
                                            <span>
                                                {(ts.textShadow as any)?.[
                                                    key
                                                ] ?? 0}
                                                px
                                            </span>
                                        </div>
                                        <input
                                            type="range"
                                            min={min}
                                            max={max}
                                            step="0.5"
                                            value={
                                                (ts.textShadow as any)?.[key] ??
                                                0
                                            }
                                            onChange={(e) =>
                                                upd({
                                                    textShadow: {
                                                        ...ts.textShadow!,
                                                        [key]: parseFloat(
                                                            e.target.value,
                                                        ),
                                                    },
                                                })
                                            }
                                            className="w-full h-1.5 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-primary"
                                        />
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>

                    {/* Stroke */}
                    <div className="space-y-2 border-t border-white/5 pt-3">
                        <div className="flex items-center justify-between">
                            <span className="text-[10px] uppercase text-gray-500 font-semibold tracking-wider">
                                Stroke
                            </span>
                            <button
                                onClick={() =>
                                    upd({
                                        textStroke: {
                                            ...(ts.textStroke || {
                                                color: '#000000',
                                                width: 1,
                                            }),
                                            enabled: !ts.textStroke?.enabled,
                                        },
                                    })
                                }
                                className={`h-5 w-9 rounded-full transition-colors relative ${ts.textStroke?.enabled ? 'bg-primary' : 'bg-[#333]'}`}
                            >
                                <div
                                    className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform shadow-sm ${ts.textStroke?.enabled ? 'translate-x-4' : 'translate-x-0.5'}`}
                                />
                            </button>
                        </div>
                        {ts.textStroke?.enabled && (
                            <div className="space-y-3 pl-1 animate-in fade-in slide-in-from-top-1 duration-200">
                                <div className="flex items-center gap-2">
                                    <div className="relative w-7 h-7 rounded overflow-hidden border border-white/10 flex-shrink-0 cursor-pointer">
                                        <input
                                            type="color"
                                            value={
                                                ts.textStroke?.color ||
                                                '#000000'
                                            }
                                            onChange={(e) =>
                                                upd({
                                                    textStroke: {
                                                        ...ts.textStroke!,
                                                        color: e.target.value,
                                                    },
                                                })
                                            }
                                            className="absolute inset-0 w-[150%] h-[150%] -top-1/4 -left-1/4 opacity-0 cursor-pointer"
                                        />
                                        <div
                                            className="absolute inset-0"
                                            style={{
                                                backgroundColor:
                                                    ts.textStroke?.color ||
                                                    '#000000',
                                            }}
                                        />
                                    </div>
                                    <span className="text-[10px] text-gray-500">
                                        Color
                                    </span>
                                </div>
                                <div className="space-y-1">
                                    <div className="flex justify-between text-[10px] text-gray-500">
                                        <span>Width</span>
                                        <span>
                                            {ts.textStroke?.width ?? 1}px
                                        </span>
                                    </div>
                                    <input
                                        type="range"
                                        min="0.5"
                                        max="10"
                                        step="0.5"
                                        value={ts.textStroke?.width ?? 1}
                                        onChange={(e) =>
                                            upd({
                                                textStroke: {
                                                    ...ts.textStroke!,
                                                    width: parseFloat(
                                                        e.target.value,
                                                    ),
                                                },
                                            })
                                        }
                                        className="w-full h-1.5 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-primary"
                                    />
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            </AccordionItem>
        </>
    );
}
