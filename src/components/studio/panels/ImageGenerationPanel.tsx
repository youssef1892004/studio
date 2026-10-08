import React, { useState } from 'react';
import { Image, Wand2, Sparkles } from 'lucide-react';

interface ImageGenerationPanelProps {
    onGenerate?: (prompt: string, model: string, aspectRatio: string, count: number) => void;
}

const ImageGenerationPanel: React.FC<ImageGenerationPanelProps> = ({ onGenerate }) => {
    const [prompt, setPrompt] = useState('');
    const [model, setModel] = useState('stable-diffusion');
    const [aspectRatio, setAspectRatio] = useState('16:9');
    const [imageCount, setImageCount] = useState(1);
    const [isGenerating, setIsGenerating] = useState(false);

    const models = [
        { id: 'stable-diffusion', name: 'Stable Diffusion XL' },
        { id: 'midjourney',       name: 'Midjourney Style' },
        { id: 'dall-e',           name: 'DALL-E 3' },
    ];

    const aspectRatios = [
        { value: '1:1',  label: 'Square (1:1)' },
        { value: '16:9', label: 'Landscape (16:9)' },
        { value: '9:16', label: 'Portrait (9:16)' },
        { value: '4:3',  label: 'Standard (4:3)' },
    ];

    const inputBase = "w-full px-4 py-3 rounded-xl focus:outline-none focus:ring-1 focus:ring-studio-ui-border bg-studio-bg border border-studio-ui-border text-white placeholder-white/30";
    const labelBase = "block text-sm font-semibold text-white mb-2";

    return (
        <div className="h-full flex flex-col p-6 space-y-6 overflow-y-auto custom-scrollbar bg-studio-panel text-white">

            {/* Header */}
            <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-xl bg-studio-bg border border-studio-ui-border">
                    <Image className="w-6 h-6 text-white" />
                </div>
                <div>
                    <h2 className="text-xl font-bold text-white">Image Generation</h2>
                    <p className="text-sm text-white/45">Create professional images from a description</p>
                </div>
            </div>

            {/* Prompt */}
            <div className="space-y-2">
                <label className={labelBase}>Prompt</label>
                <textarea
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    placeholder="e.g. A stunning snowy mountain landscape at sunset..."
                    className={`${inputBase} h-32 resize-none`}
                />
                <div className="flex items-center gap-2 text-xs text-white/45">
                    <Wand2 className="w-3.5 h-3.5" />
                    <span>The more detailed the description, the better the result</span>
                </div>
            </div>

            {/* Model */}
            <div className="space-y-2">
                <label className={labelBase}>AI Model</label>
                <select
                    value={model}
                    onChange={(e) => setModel(e.target.value)}
                    className={`${inputBase} cursor-pointer`}
                >
                    {models.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
            </div>

            {/* Aspect Ratio */}
            <div className="space-y-2">
                <label className={labelBase}>Aspect Ratio</label>
                <div className="grid grid-cols-2 gap-2">
                    {aspectRatios.map((ratio) => (
                        <button
                            key={ratio.value}
                            onClick={() => setAspectRatio(ratio.value)}
                            className={[
                                'px-4 py-2.5 rounded-xl transition-all font-medium text-sm text-white border',
                                aspectRatio === ratio.value
                                    ? 'bg-studio-panel border-white/70'
                                    : 'bg-studio-bg border-studio-ui-border hover:border-white/50',
                            ].join(' ')}
                        >
                            {ratio.label}
                        </button>
                    ))}
                </div>
            </div>

            {/* Image Count */}
            <div className="space-y-2">
                <label className={labelBase}>Number of Images ({imageCount})</label>
                <input
                    type="range" min="1" max="4" value={imageCount}
                    onChange={(e) => setImageCount(Number(e.target.value))}
                    className="w-full h-2 rounded-lg appearance-none cursor-pointer accent-white bg-white/20"
                />
                <div className="flex justify-between text-xs text-white/45">
                    <span>1</span><span>4</span>
                </div>
            </div>

            {/* Reference Image */}
            <div className="space-y-2">
                <label className={labelBase}>Reference Image (optional)</label>
                <div className="border-2 border-dashed border-studio-ui-border rounded-xl p-6 flex flex-col items-center justify-center text-center cursor-pointer bg-studio-bg hover:border-white/50 transition-colors">
                    <p className="text-xs text-white/45">Click to upload an image</p>
                </div>
            </div>

            {/* Generate Button */}
            <button
                onClick={() => alert('Coming Soon: Image Generation is currently under development.')}
                disabled={!prompt.trim() || isGenerating}
                className="w-full flex items-center justify-center gap-2 px-6 py-4 font-bold rounded-xl transition-all duration-300 mt-auto text-white bg-studio-bg border border-studio-ui-border hover:border-white/70 disabled:opacity-40 disabled:cursor-not-allowed"
            >
                {isGenerating ? (
                    <><svg className="animate-spin h-5 w-5" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" /><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" /></svg> Generating...</>
                ) : (
                    <><Sparkles className="w-5 h-5" /> Generate Images</>
                )}
            </button>
        </div>
    );
};

export default ImageGenerationPanel;
