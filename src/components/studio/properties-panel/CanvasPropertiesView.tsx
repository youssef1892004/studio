import { Palette } from 'lucide-react';
import {
    FaBan,
    FaGlobe,
    FaTiktok,
    FaYoutube,
    FaInstagram,
    FaLinkedinIn,
    FaXTwitter,
} from 'react-icons/fa6';
import type { PropertiesPanelProps } from './types';
import { AccordionItem } from './AccordionItem';

interface CanvasPropertiesViewProps {
    onUpdatePreset: PropertiesPanelProps['onUpdatePreset'];
    activePresetId: PropertiesPanelProps['activePresetId'];
    canvasSettings: PropertiesPanelProps['canvasSettings'];
    onUpdateCanvasSettings: PropertiesPanelProps['onUpdateCanvasSettings'];
    openSections: string[];
    toggleSection: (section: string) => void;
}

/** Shown when nothing is selected: composition, background, safe zones and padding. */
export function CanvasPropertiesView({
    onUpdatePreset,
    activePresetId,
    canvasSettings,
    onUpdateCanvasSettings,
    openSections,
    toggleSection,
}: CanvasPropertiesViewProps) {
    return (
        <div className="h-full w-full bg-[#121212] flex flex-col text-gray-300 select-none border-l border-[#333]/30">
            <div className="h-14 flex items-center justify-between px-4 border-b border-[#333]/50 bg-[#121212]">
                <div className="flex flex-col justify-center">
                    <h2 className="text-sm font-semibold text-white tracking-wide">
                        Canvas Properties
                    </h2>
                    <span className="text-[10px] text-gray-500 uppercase tracking-wider font-medium">
                        Composition & Global Settings
                    </span>
                </div>
            </div>
            <div className="flex-1 overflow-y-auto custom-scrollbar pb-8">
                {/* Composition & Aspect Ratio */}
                <AccordionItem
                    title="Composition & Format"
                    isOpen={openSections.includes('composition')}
                    onToggle={() => toggleSection('composition')}
                >
                    <div className="space-y-3 pt-2">
                        <div>
                            <label className="text-[11px] text-gray-400 font-medium mb-2 block">
                                Aspect Ratio Preset
                            </label>
                            <div className="grid grid-cols-2 gap-2">
                                {[
                                    {
                                        id: 'tiktok',
                                        name: '9:16 Vertical',
                                        desc: 'TikTok / Reels (720×1280)',
                                    },
                                    {
                                        id: 'youtube',
                                        name: '16:9 Widescreen',
                                        desc: 'YouTube (1280×720)',
                                    },
                                    {
                                        id: 'instagram_square',
                                        name: '1:1 Square',
                                        desc: 'Instagram (1080×1080)',
                                    },
                                    {
                                        id: 'portrait_4_5',
                                        name: '4:5 Portrait',
                                        desc: 'Feed (1080×1350)',
                                    },
                                ].map((preset) => (
                                    <button
                                        key={preset.id}
                                        onClick={() =>
                                            onUpdatePreset?.(preset.id)
                                        }
                                        className={`p-2 rounded-md text-left transition-all border ${
                                            activePresetId === preset.id
                                                ? 'bg-[#00B4D8]/15 border-[#00B4D8] text-white shadow-sm'
                                                : 'bg-[#1A1A1A] border-white/10 text-gray-400 hover:text-gray-200 hover:bg-white/5'
                                        }`}
                                    >
                                        <div className="text-xs font-medium">
                                            {preset.name}
                                        </div>
                                        <div className="text-[10px] opacity-60 truncate">
                                            {preset.desc}
                                        </div>
                                    </button>
                                ))}
                            </div>
                        </div>
                    </div>
                </AccordionItem>
                {/* Background */}
                <AccordionItem
                    title="Background"
                    isOpen={openSections.includes('background') || true}
                    onToggle={() => toggleSection('background')}
                >
                    <div className="space-y-4 pt-2">
                        {/* Color Picker Box */}
                        <div className="flex gap-2 items-center">
                            <div className="relative flex-1 bg-[#1A1A1A] border border-white/10 rounded-md p-1.5 flex items-center gap-3 overflow-hidden group">
                                <input
                                    type="color"
                                    value={canvasSettings?.bgColor || '#000000'}
                                    onChange={(e) =>
                                        onUpdateCanvasSettings?.({
                                            ...canvasSettings,
                                            bgColor: e.target.value,
                                        })
                                    }
                                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                                />
                                <div
                                    className="w-6 h-6 rounded border border-white/20"
                                    style={{
                                        backgroundColor:
                                            canvasSettings?.bgColor ||
                                            '#000000',
                                    }}
                                />
                                <span className="text-xs font-mono text-gray-300 pointer-events-none group-hover:text-white transition-colors">
                                    {canvasSettings?.bgColor?.toUpperCase() ||
                                        '#000000'}
                                </span>
                            </div>
                            <button className="p-2 bg-[#1A1A1A] hover:bg-white/10 border border-white/10 rounded-md text-gray-400 hover:text-white transition-colors">
                                <Palette size={16} />
                            </button>
                            <button
                                onClick={() =>
                                    onUpdateCanvasSettings?.({
                                        ...canvasSettings,
                                        bgColor: 'transparent',
                                    })
                                }
                                className="p-2 border border-white/10 rounded-md hover:bg-white/10 transition-colors"
                                title="Transparent"
                            >
                                <div
                                    className="w-4 h-4"
                                    style={{
                                        backgroundImage:
                                            'conic-gradient(#808080 25%, transparent 25%, transparent 50%, #808080 50%, #808080 75%, transparent 75%)',
                                        backgroundSize: '8px 8px',
                                    }}
                                />
                            </button>
                        </div>

                        {/* Color Swatches */}
                        <div className="flex gap-2 justify-between">
                            {[
                                '#000000',
                                '#FFFFFF',
                                '#EF4444',
                                '#F59E0B',
                                '#10B981',
                                '#3B82F6',
                                '#8B5CF6',
                            ].map((color) => (
                                <button
                                    key={color}
                                    onClick={() =>
                                        onUpdateCanvasSettings?.({
                                            ...canvasSettings,
                                            bgColor: color,
                                        })
                                    }
                                    className={`w-6 h-6 rounded-sm border ${canvasSettings?.bgColor === color ? 'border-primary shadow-[0_0_0_1px_rgba(var(--primary),0.5)]' : 'border-white/20'}`}
                                    style={{ backgroundColor: color }}
                                />
                            ))}
                        </div>

                        {/* Canvas Blur */}
                        <div className="pt-2">
                            <label className="flex items-center gap-1 text-[11px] text-gray-400 font-medium mb-2">
                                Canvas Blur
                                <div
                                    className="w-3 h-3 rounded-full border border-gray-500 flex items-center justify-center text-[8px] cursor-help"
                                    title="Fills background with a blurred version of your video"
                                >
                                    ?
                                </div>
                            </label>
                            <div className="flex gap-2">
                                <button
                                    onClick={() =>
                                        onUpdateCanvasSettings?.({
                                            ...canvasSettings,
                                            blur: true,
                                        })
                                    }
                                    className={`px-4 py-1.5 rounded-md text-xs font-medium transition-colors ${canvasSettings?.blur ? 'bg-[#333] text-white' : 'hover:bg-[#222] text-gray-400'}`}
                                >
                                    On
                                </button>
                                <button
                                    onClick={() =>
                                        onUpdateCanvasSettings?.({
                                            ...canvasSettings,
                                            blur: false,
                                        })
                                    }
                                    className={`px-4 py-1.5 rounded-md text-xs font-medium transition-colors ${!canvasSettings?.blur ? 'bg-[#333] text-white' : 'hover:bg-[#222] text-gray-400'}`}
                                >
                                    Off
                                </button>
                            </div>
                        </div>
                    </div>
                </AccordionItem>

                {/* Safe Zones */}
                <AccordionItem
                    title="Safe Zones"
                    isOpen={openSections.includes('safeZones') || true}
                    onToggle={() => toggleSection('safeZones')}
                >
                    <div className="flex flex-wrap gap-2 pt-1">
                        {[
                            {
                                id: 'none',
                                icon: <FaBan size={16} title="None" />,
                            },
                            {
                                id: 'all',
                                icon: (
                                    <FaGlobe size={16} title="All Platforms" />
                                ),
                            },
                            {
                                id: 'tiktok',
                                icon: <FaTiktok size={16} title="TikTok" />,
                            },
                            {
                                id: 'youtube',
                                icon: (
                                    <FaYoutube
                                        size={16}
                                        title="YouTube Shorts"
                                    />
                                ),
                            },
                            {
                                id: 'instagram',
                                icon: (
                                    <FaInstagram
                                        size={16}
                                        title="Instagram Reels"
                                    />
                                ),
                            },
                            {
                                id: 'linkedin',
                                icon: (
                                    <FaLinkedinIn size={16} title="LinkedIn" />
                                ),
                            },
                            {
                                id: 'x',
                                icon: (
                                    <FaXTwitter size={16} title="X (Twitter)" />
                                ),
                            },
                        ].map((opt) => (
                            <button
                                key={opt.id}
                                onClick={() =>
                                    onUpdateCanvasSettings?.({
                                        ...canvasSettings,
                                        safeZone: opt.id,
                                    })
                                }
                                className={`flex items-center justify-center h-8 w-10 rounded-md transition-colors ${canvasSettings?.safeZone === opt.id ? 'bg-[#333] text-white shadow-sm' : 'hover:bg-white/5 text-gray-400 hover:text-gray-200'}`}
                            >
                                {opt.icon}
                            </button>
                        ))}
                    </div>
                </AccordionItem>

                {/* Expand Padding */}
                <AccordionItem
                    title="Expand Padding"
                    isOpen={openSections.includes('padding') || true}
                    onToggle={() => toggleSection('padding')}
                >
                    <div className="flex gap-3 justify-between pt-1 opacity-70 hover:opacity-100 transition-opacity">
                        {['top', 'bottom', 'left', 'right', 'center'].map(
                            (p) => (
                                <button
                                    key={p}
                                    title={`Padding: ${p}`}
                                    onClick={() =>
                                        onUpdateCanvasSettings?.({
                                            ...canvasSettings,
                                            padding:
                                                canvasSettings?.padding === p
                                                    ? 'none'
                                                    : p,
                                        })
                                    }
                                    className={`w-8 h-8 rounded flex items-center justify-center transition-colors ${canvasSettings?.padding === p ? 'bg-[#333] shadow-sm' : 'hover:bg-white/5'}`}
                                >
                                    <div className="w-5 h-5 border border-gray-400 relative flex flex-col justify-between overflow-hidden">
                                        {p === 'top' && (
                                            <div className="w-full h-2 bg-gray-300" />
                                        )}
                                        {p === 'bottom' && (
                                            <div className="w-full h-2 bg-gray-300 absolute bottom-0" />
                                        )}
                                        {p === 'left' && (
                                            <div className="w-2 h-full bg-gray-300 absolute left-0" />
                                        )}
                                        {p === 'right' && (
                                            <div className="w-2 h-full bg-gray-300 absolute right-0" />
                                        )}
                                        {p === 'center' && (
                                            <div className="w-2.5 h-2.5 bg-gray-300 m-auto absolute inset-0 rounded-[1px]" />
                                        )}
                                    </div>
                                </button>
                            ),
                        )}
                    </div>
                </AccordionItem>
            </div>
        </div>
    );
}
