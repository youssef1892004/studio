import React from 'react';
import { Type, Palette, LayoutTemplate } from 'lucide-react';

interface TextPanelProps {
    onAddText?: (type: string, customStyle?: any, customContent?: string) => void;
}

const TextPanel: React.FC<TextPanelProps> = ({ onAddText }) => {

    const basicPresets = [
        {
            type: 'heading',
            label: 'Add Heading',
            content: 'Heading',
            style: { fontSize: 60, fontWeight: '900', color: '#ffffff' },
            previewStyle: { fontSize: '24px', fontWeight: '900', color: '#ffffff' }
        },
        {
            type: 'subheading',
            label: 'Add Subheading',
            content: 'Subheading',
            style: { fontSize: 40, fontWeight: '700', color: '#E4EBF0' },
            previewStyle: { fontSize: '18px', fontWeight: '700', color: '#E4EBF0' }
        },
        {
            type: 'body',
            label: 'Add Body Text',
            content: 'Body text goes here',
            style: { fontSize: 24, fontWeight: '400', color: '#94A3B8' },
            previewStyle: { fontSize: '14px', fontWeight: '400', color: '#94A3B8' }
        }
    ];

    const creativePresets = [
        {
            label: 'Neon',
            content: 'NEON',
            style: {
                fontSize: 60,
                fontWeight: '900',
                color: '#ffffff',
                textShadow: { enabled: true, color: '#00ffcc', blur: 15, x: 0, y: 0 }
            },
            previewStyle: {
                fontSize: '20px',
                fontWeight: '900',
                color: '#ffffff',
                textShadow: '0 0 10px #00ffcc'
            }
        },
        {
            label: 'Gradient',
            content: 'Gradient',
            style: {
                fontSize: 60,
                fontWeight: '900',
                color: '#ec4899', // Fallback for gradient (we don't have exact gradient text yet, so we use a solid color here or user can customize)
                textTransform: 'uppercase'
            },
            previewStyle: {
                fontSize: '20px',
                fontWeight: '900',
                color: 'transparent',
                backgroundClip: 'text',
                backgroundImage: 'linear-gradient(to right, #ec4899, #8b5cf6)',
                WebkitBackgroundClip: 'text'
            }
        },
        {
            label: 'Retro',
            content: 'RETRO',
            style: {
                fontSize: 60,
                fontWeight: 'bold',
                color: '#fca311',
                fontFamily: 'Courier New',
                letterSpacing: 10,
                textStroke: { enabled: true, color: '#000000', width: 2 }
            },
            previewStyle: {
                fontSize: '18px',
                fontWeight: 'bold',
                color: '#fca311',
                fontFamily: 'Courier New',
                letterSpacing: '2px',
                WebkitTextStroke: '1px black'
            }
        },
        {
            label: 'Glitch',
            content: 'GLITCH',
            style: {
                fontSize: 60,
                fontWeight: '900',
                color: '#ffffff',
                textShadow: { enabled: true, color: '#ff0000', blur: 0, x: 4, y: 4 }
            },
            previewStyle: {
                fontSize: '20px',
                fontWeight: '900',
                color: '#ffffff',
                textShadow: '2px 2px #ff0000'
            }
        }
    ];

    const socialPresets = [
        {
            label: 'Subscribe',
            content: 'SUBSCRIBE',
            style: {
                fontSize: 48,
                fontWeight: 'bold',
                color: '#ffffff',
                backgroundColor: '#ef4444',
                backgroundOpacity: 1,
            },
            previewStyle: {
                fontSize: '14px',
                fontWeight: 'bold',
                color: '#ffffff',
                backgroundColor: '#ef4444',
                padding: '4px 8px',
                borderRadius: '4px'
            }
        },
        {
            label: 'Follow',
            content: '@Handle',
            style: {
                fontSize: 40,
                fontWeight: '600',
                color: '#000000',
                backgroundColor: '#ffffff',
                backgroundOpacity: 1,
                textShadow: { enabled: true, color: '#000000', blur: 10, x: 0, y: 4 }
            },
            previewStyle: {
                fontSize: '14px',
                fontWeight: '600',
                color: '#000000',
                backgroundColor: '#ffffff',
                padding: '4px 8px',
                borderRadius: '8px',
                boxShadow: '0 4px 6px rgba(0,0,0,0.1)'
            }
        }
    ]

    return (
        <div className="h-full flex flex-col p-4 gap-6 overflow-y-auto custom-scrollbar">
            <div>
                <h2 className="text-sm font-semibold text-studio-text-muted uppercase tracking-wider mb-4 flex items-center gap-2">
                    <Type className="w-4 h-4" /> Basics
                </h2>
                <div className="grid gap-3">
                    {basicPresets.map((preset, idx) => (
                        <button
                            key={idx}
                            onClick={() => onAddText?.(preset.type, preset.style, preset.content)}
                            className="w-full h-24 bg-[studio-panel] hover:bg-[studio-border] border border-[studio-border] hover:border-[#38BDF8]/50 rounded-xl transition-all flex flex-col items-center justify-center gap-2 group"
                        >
                            <span style={preset.previewStyle as any}>{preset.label}</span>
                        </button>
                    ))}
                </div>
            </div>

            <div>
                <h2 className="text-sm font-semibold text-studio-text-muted uppercase tracking-wider mb-4 flex items-center gap-2">
                    <Palette className="w-4 h-4" /> Creative
                </h2>
                <div className="grid grid-cols-2 gap-3">
                    {creativePresets.map((preset, idx) => (
                        <button
                            key={idx}
                            onClick={() => onAddText?.('custom', preset.style, preset.content)}
                            className="w-full aspect-square bg-[studio-panel] hover:bg-[studio-border] border border-[studio-border] hover:border-[#38BDF8]/50 rounded-xl transition-all flex items-center justify-center overflow-hidden"
                        >
                            <span style={preset.previewStyle as any}>{preset.content}</span>
                        </button>
                    ))}
                </div>
            </div>

            <div>
                <h2 className="text-sm font-semibold text-studio-text-muted uppercase tracking-wider mb-4 flex items-center gap-2">
                    <LayoutTemplate className="w-4 h-4" /> Social
                </h2>
                <div className="grid grid-cols-2 gap-3">
                    {socialPresets.map((preset, idx) => (
                        <button
                            key={idx}
                            onClick={() => onAddText?.('custom', preset.style, preset.content)}
                            className="w-full h-16 bg-[studio-panel] hover:bg-[studio-border] border border-[studio-border] hover:border-[#38BDF8]/50 rounded-xl transition-all flex items-center justify-center overflow-hidden"
                        >
                            <span style={preset.previewStyle as any}>{preset.content}</span>
                        </button>
                    ))}
                </div>
            </div>

            <div className="mt-auto pt-4 border-t border-[studio-border]">
                <p className="text-[10px] text-studio-text-muted text-center">
                    More text styles available in the styles tab after selection.
                </p>
            </div>
        </div>
    );
};

export default TextPanel;
