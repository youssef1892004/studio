import React, { useState } from 'react';
import { Plus, Check } from 'lucide-react';

interface FiltersPanelProps {
    activeFilter: string;
    onUpdateFilter: (filter: string) => void;
}

// ─── Design tokens ───────────────────────────────────────────────
const BG_MAIN   = '#0A1C29';
const BG_SECOND = '#03131F';
const BORDER    = 'rgba(228,235,240,0.7)';
// ─────────────────────────────────────────────────────────────────

const PRESET_FILTERS = [
    { name: 'None',          value: 'none',                                              preview: 'linear-gradient(45deg, #0A1C29, #03131F)' },
    { name: 'Grayscale',     value: 'grayscale(100%)',                                   preview: 'linear-gradient(45deg, #333, #999)' },
    { name: 'Sepia',         value: 'sepia(100%)',                                       preview: 'linear-gradient(45deg, #704214, #C0C080)' },
    { name: 'Vintage',       value: 'sepia(0.5) contrast(1.2) brightness(0.9)',          preview: 'linear-gradient(45deg, #503020, #A08060)' },
    { name: 'Soft',          value: 'contrast(0.9) brightness(1.1) saturate(0.8)',       preview: 'linear-gradient(45deg, #888, #BBB)' },
    { name: 'High Contrast', value: 'contrast(1.5)',                                     preview: 'linear-gradient(45deg, #000, #FFF)' },
];

const FiltersPanel: React.FC<FiltersPanelProps> = ({ activeFilter, onUpdateFilter }) => {
    const [isAdding, setIsAdding] = useState(false);

    const [brightness, setBrightness] = useState(100);
    const [contrast, setContrast] = useState(100);
    const [saturate, setSaturate] = useState(100);
    const [sepia, setSepia] = useState(0);
    const [blur, setBlur] = useState(0);

    const applyCustomFilter = () => {
        const filterString = `brightness(${brightness}%) contrast(${contrast}%) saturate(${saturate}%) sepia(${sepia}%) blur(${blur}px)`;
        onUpdateFilter(filterString);
    };

    const resetCustom = () => {
        setBrightness(100); setContrast(100); setSaturate(100); setSepia(0); setBlur(0);
        onUpdateFilter('none');
    };

    const sliders = [
        { label: 'Brightness', value: brightness, setter: setBrightness, min: 0, max: 200, step: 1 },
        { label: 'Contrast',   value: contrast,   setter: setContrast,   min: 0, max: 200, step: 1 },
        { label: 'Saturation', value: saturate,   setter: setSaturate,   min: 0, max: 200, step: 1 },
        { label: 'Sepia',      value: sepia,      setter: setSepia,      min: 0, max: 100, step: 1 },
        { label: 'Blur',       value: blur,       setter: setBlur,       min: 0, max: 10,  step: 0.5, unit: 'px' },
    ];

    return (
        <div className="h-full flex flex-col overflow-hidden" style={{ backgroundColor: BG_MAIN, color: '#FFFFFF' }}>

            {/* Header */}
            <div className="px-4 pt-4 pb-3" style={{ borderBottom: `1px solid ${BORDER}` }}>
                <p className="text-sm" style={{ color: 'rgba(255,255,255,0.55)' }}>Apply global timeline effects</p>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-4 custom-scrollbar space-y-6">
                {!isAdding ? (
                    <>
                        {/* Preset Grid */}
                        <div className="grid grid-cols-2 gap-3">
                            {PRESET_FILTERS.map((preset) => (
                                <button
                                    key={preset.name}
                                    onClick={() => onUpdateFilter(preset.value)}
                                    className="relative aspect-video rounded-lg overflow-hidden transition-all group"
                                    style={{
                                        border: activeFilter === preset.value
                                            ? `2px solid rgba(228,235,240,1)`
                                            : `2px solid ${BORDER}`,
                                        backgroundColor: BG_SECOND,
                                    }}
                                >
                                    <div
                                        className="absolute inset-0 z-0 bg-cover bg-center opacity-80 group-hover:opacity-100 transition-opacity"
                                        style={{ background: preset.preview, filter: preset.value !== 'none' ? preset.value : undefined }}
                                    />
                                    <div className="absolute inset-x-0 bottom-0 p-2 bg-gradient-to-t from-black/80 to-transparent z-10">
                                        <span className="text-xs font-medium text-white">{preset.name}</span>
                                    </div>
                                    {activeFilter === preset.value && (
                                        <div className="absolute top-2 right-2 p-1 rounded-full z-20" style={{ backgroundColor: '#0A1C29', border: `1px solid ${BORDER}` }}>
                                            <Check className="w-3 h-3 text-white" />
                                        </div>
                                    )}
                                </button>
                            ))}
                        </div>

                        <button
                            onClick={() => setIsAdding(true)}
                            className="w-full py-3 mt-2 flex items-center justify-center gap-2 rounded-lg text-sm font-medium transition-colors"
                            style={{ backgroundColor: BG_SECOND, border: `1px dashed ${BORDER}`, color: 'rgba(255,255,255,0.7)' }}
                        >
                            <Plus className="w-4 h-4" />
                            Create Custom Filter
                        </button>
                    </>
                ) : (
                    <div className="space-y-6 animate-in slide-in-from-right duration-300">
                        <div className="flex items-center justify-between">
                            <h3 className="text-sm font-medium text-white">Custom Adjustments</h3>
                            <button
                                onClick={() => setIsAdding(false)}
                                className="text-xs underline"
                                style={{ color: 'rgba(255,255,255,0.55)' }}
                            >
                                Back to Presets
                            </button>
                        </div>

                        <div className="space-y-4">
                            {sliders.map(({ label, value, setter, min, max, step, unit }) => (
                                <div key={label} className="space-y-2">
                                    <div className="flex justify-between text-xs" style={{ color: 'rgba(255,255,255,0.55)' }}>
                                        <span>{label}</span>
                                        <span>{value}{unit ?? '%'}</span>
                                    </div>
                                    <input
                                        type="range" min={min} max={max} step={step} value={value}
                                        onChange={(e) => { setter(Number(e.target.value)); applyCustomFilter(); }}
                                        onMouseUp={applyCustomFilter}
                                        className="w-full h-1 rounded-lg appearance-none cursor-pointer"
                                        style={{ background: `rgba(228,235,240,0.3)`, accentColor: '#FFFFFF' }}
                                    />
                                </div>
                            ))}
                        </div>

                        <button
                            onClick={resetCustom}
                            className="w-full py-2 text-xs font-medium rounded-lg transition-colors"
                            style={{ backgroundColor: BG_SECOND, border: `1px solid ${BORDER}`, color: '#FFFFFF' }}
                        >
                            Reset
                        </button>
                    </div>
                )}
            </div>
        </div>
    );
};

export default FiltersPanel;
