import React, { useState } from 'react';
import { Sliders, Plus, X, Check } from 'lucide-react';
import toast from 'react-hot-toast';

interface FiltersPanelProps {
    activeFilter: string;
    onUpdateFilter: (filter: string) => void;
}

const PRESET_FILTERS = [
    { name: 'None', value: 'none', preview: 'linear-gradient(45deg, studio-border, studio-bg)' },
    { name: 'Grayscale', value: 'grayscale(100%)', preview: 'linear-gradient(45deg, #333, #999)' },
    { name: 'Sepia', value: 'sepia(100%)', preview: 'linear-gradient(45deg, #704214, #C0C080)' },
    { name: 'Vintage', value: 'sepia(0.5) contrast(1.2) brightness(0.9)', preview: 'linear-gradient(45deg, #503020, #A08060)' },
    { name: 'Soft', value: 'contrast(0.9) brightness(1.1) saturate(0.8)', preview: 'linear-gradient(45deg, #888, #BBB)' },
    { name: 'High Contrast', value: 'contrast(1.5)', preview: 'linear-gradient(45deg, #000, #FFF)' },
];

const FiltersPanel: React.FC<FiltersPanelProps> = ({ activeFilter, onUpdateFilter }) => {
    const [isAdding, setIsAdding] = useState(false);

    // Custom Filter State
    const [brightness, setBrightness] = useState(100);
    const [contrast, setContrast] = useState(100);
    const [saturate, setSaturate] = useState(100);
    const [sepia, setSepia] = useState(0);
    const [blur, setBlur] = useState(0);

    const applyCustomFilter = () => {
        const filterString = `
            brightness(${brightness}%) 
            contrast(${contrast}%) 
            saturate(${saturate}%) 
            sepia(${sepia}%) 
            blur(${blur}px)
        `.replace(/\s+/g, ' ').trim();

        onUpdateFilter(filterString);
    };

    const resetCustom = () => {
        setBrightness(100);
        setContrast(100);
        setSaturate(100);
        setSepia(0);
        setBlur(0);
        onUpdateFilter('none');
    };

    return (
        <div className="h-full flex flex-col bg-card overflow-hidden">
            {/* Header */}
            <div className="p-4 border-b border-border space-y-4">
                <div className="flex items-center justify-between">
                    <div>
                        {/* <h2 className="text-xl font-bold text-foreground">Filters</h2> */}
                        <p className="text-sm text-muted-foreground">Apply global timeline effects</p>
                    </div>
                </div>
            </div>

            {/* List */}
            <div className="flex-1 overflow-y-auto p-4 custom-scrollbar space-y-6">

                {/* Mode Toggle/Add */}
                {!isAdding ? (
                    <>
                        <div className="grid grid-cols-2 gap-3">
                            {PRESET_FILTERS.map((preset) => (
                                <button
                                    key={preset.name}
                                    onClick={() => onUpdateFilter(preset.value)}
                                    className={`
                                        relative aspect-video rounded-lg overflow-hidden border-2 transition-all group
                                        ${activeFilter === preset.value ? 'border-primary shadow-lg shadow-primary/20' : 'border-transparent hover:border-border'}
                                    `}
                                >
                                    <div
                                        className="absolute inset-0 z-0 bg-cover bg-center opacity-80 group-hover:opacity-100 transition-opacity"
                                        style={{
                                            background: preset.preview,
                                            filter: preset.value !== 'none' ? preset.value : undefined
                                        }}
                                    />
                                    <div className="absolute inset-x-0 bottom-0 p-2 bg-gradient-to-t from-black/80 to-transparent z-10">
                                        <span className="text-xs font-medium text-white">{preset.name}</span>
                                    </div>
                                    {activeFilter === preset.value && (
                                        <div className="absolute top-2 right-2 p-1 bg-primary rounded-full z-20">
                                            <Check className="w-3 h-3 text-white" />
                                        </div>
                                    )}
                                </button>
                            ))}
                        </div>

                        <button
                            onClick={() => setIsAdding(true)}
                            className="w-full py-3 mt-4 flex items-center justify-center gap-2 bg-muted hover:bg-muted/80 border border-dashed border-border rounded-lg text-sm font-medium text-muted-foreground transition-colors"
                        >
                            <Plus className="w-4 h-4" />
                            Create Custom Filter
                        </button>
                    </>
                ) : (
                    <div className="space-y-6 animate-in slide-in-from-right duration-300">
                        <div className="flex items-center justify-between">
                            <h3 className="text-sm font-medium text-foreground">Custom Adjustments</h3>
                            <button
                                onClick={() => setIsAdding(false)}
                                className="text-xs text-muted-foreground hover:text-foreground underline"
                            >
                                Back to Presets
                            </button>
                        </div>

                        {/* Sliders */}
                        <div className="space-y-4">
                            <div className="space-y-2">
                                <div className="flex justify-between text-xs text-muted-foreground">
                                    <span>Brightness</span>
                                    <span>{brightness}%</span>
                                </div>
                                <input
                                    type="range" min="0" max="200" value={brightness}
                                    onChange={(e) => { setBrightness(Number(e.target.value)); applyCustomFilter(); }}
                                    onMouseUp={applyCustomFilter}
                                    className="w-full h-1 bg-muted rounded-lg appearance-none cursor-pointer accent-primary"
                                />
                            </div>

                            <div className="space-y-2">
                                <div className="flex justify-between text-xs text-muted-foreground">
                                    <span>Contrast</span>
                                    <span>{contrast}%</span>
                                </div>
                                <input
                                    type="range" min="0" max="200" value={contrast}
                                    onChange={(e) => { setContrast(Number(e.target.value)); applyCustomFilter(); }}
                                    onMouseUp={applyCustomFilter}
                                    className="w-full h-1 bg-muted rounded-lg appearance-none cursor-pointer accent-primary"
                                />
                            </div>

                            <div className="space-y-2">
                                <div className="flex justify-between text-xs text-muted-foreground">
                                    <span>Saturation</span>
                                    <span>{saturate}%</span>
                                </div>
                                <input
                                    type="range" min="0" max="200" value={saturate}
                                    onChange={(e) => { setSaturate(Number(e.target.value)); applyCustomFilter(); }}
                                    onMouseUp={applyCustomFilter}
                                    className="w-full h-1 bg-muted rounded-lg appearance-none cursor-pointer accent-primary"
                                />
                            </div>

                            <div className="space-y-2">
                                <div className="flex justify-between text-xs text-muted-foreground">
                                    <span>Sepia</span>
                                    <span>{sepia}%</span>
                                </div>
                                <input
                                    type="range" min="0" max="100" value={sepia}
                                    onChange={(e) => { setSepia(Number(e.target.value)); applyCustomFilter(); }}
                                    onMouseUp={applyCustomFilter}
                                    className="w-full h-1 bg-muted rounded-lg appearance-none cursor-pointer accent-primary"
                                />
                            </div>

                            <div className="space-y-2">
                                <div className="flex justify-between text-xs text-muted-foreground">
                                    <span>Blur</span>
                                    <span>{blur}px</span>
                                </div>
                                <input
                                    type="range" min="0" max="10" step="0.5" value={blur}
                                    onChange={(e) => { setBlur(Number(e.target.value)); applyCustomFilter(); }}
                                    onMouseUp={applyCustomFilter}
                                    className="w-full h-1 bg-muted rounded-lg appearance-none cursor-pointer accent-primary"
                                />
                            </div>
                        </div>

                        <div className="flex gap-2">
                            <button
                                onClick={resetCustom}
                                className="flex-1 py-2 text-xs font-medium bg-muted hover:bg-muted/80 rounded-lg transition-colors border border-border"
                            >
                                Reset
                            </button>
                            {/* <button 
                                onClick={() => { setIsAdding(false); toast.success('Custom filter applied'); }}
                                className="flex-1 py-2 text-xs font-medium bg-primary text-primary-foreground hover:bg-primary/90 rounded-lg transition-colors"
                            >
                                Done
                            </button> */}
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
};

export default FiltersPanel;
