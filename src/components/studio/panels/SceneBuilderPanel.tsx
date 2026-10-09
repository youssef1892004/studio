import React, { useState } from 'react';
import { Layers, Palette, Camera, Layout } from 'lucide-react';

const SceneBuilderPanel: React.FC = () => {
    const [description, setDescription] = useState('');
    const [mood, setMood] = useState('cinematic');

    const inputBase = "w-full px-4 py-2.5 rounded-xl focus:outline-none focus:ring-1 focus:ring-studio-ui-border bg-studio-bg border border-studio-ui-border text-white placeholder-white/30";
    const labelBase = "flex items-center gap-2 text-sm font-semibold text-white mb-2";

    return (
        <div className="h-full flex flex-col p-6 space-y-6 overflow-y-auto custom-scrollbar bg-studio-panel text-white">

            {/* Header */}
            <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-xl bg-studio-bg border border-studio-ui-border">
                    <Layers className="w-6 h-6 text-white" />
                </div>
                <div>
                    <h2 className="text-xl font-bold text-white">Scene Builder</h2>
                    <p className="text-sm text-white/45">Design complete story scenes</p>
                </div>
            </div>

            {/* Scene Description */}
            <div className="space-y-2">
                <label className={labelBase}>Scene Description</label>
                <textarea
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Describe the scene in detail..."
                    className={`${inputBase} h-24 resize-none py-3`}
                />
            </div>

            {/* Mood */}
            <div className="space-y-2">
                <label className={labelBase}><Palette className="w-4 h-4" /> Mood</label>
                <div className="grid grid-cols-2 gap-2">
                    {['Cinematic', 'Cheerful', 'Dark', 'Fantasy'].map((m) => (
                        <button
                            key={m}
                            onClick={() => setMood(m.toLowerCase())}
                            className={[
                                'px-4 py-2.5 rounded-xl transition-all text-sm font-medium text-white border',
                                mood === m.toLowerCase()
                                    ? 'bg-studio-panel border-white/70'
                                    : 'bg-studio-bg border-studio-ui-border hover:border-white/50',
                            ].join(' ')}
                        >
                            {m}
                        </button>
                    ))}
                </div>
            </div>

            {/* Camera Angle */}
            <div className="space-y-2">
                <label className={labelBase}><Camera className="w-4 h-4" /> Camera Angle</label>
                <select className={`${inputBase} cursor-pointer`}>
                    <option>Wide Shot</option>
                    <option>Close Up</option>
                    <option>Aerial View</option>
                    <option>Low Angle</option>
                </select>
            </div>

            {/* Background Options */}
            <div className="space-y-2">
                <label className={labelBase}><Layout className="w-4 h-4" /> Background</label>
                <div className="grid grid-cols-3 gap-2">
                    {[1, 2, 3].map((i) => (
                        <div
                            key={i}
                            className="aspect-video rounded-lg cursor-pointer bg-studio-bg border border-studio-ui-border hover:border-white/50 transition-colors"
                        />
                    ))}
                </div>
            </div>

            {/* Create Button */}
            <button className="w-full flex items-center justify-center gap-2 px-6 py-4 font-bold rounded-xl transition-all duration-300 mt-auto text-white bg-studio-bg border border-studio-ui-border hover:border-white/70">
                <Layers className="w-5 h-5" />
                Create Scene
            </button>
        </div>
    );
};

export default SceneBuilderPanel;
