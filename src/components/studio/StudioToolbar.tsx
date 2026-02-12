
import React from 'react';
import {
    Play, Pause, ZoomIn, ZoomOut,
    Scissors, MousePointer2, Trash2,
    Undo2, Redo2, Layers, Plus,
    SkipBack, Settings, LayoutTemplate
} from 'lucide-react';
import Button from '@/components/ui/Button';

interface StudioToolbarProps {
    isPlaying: boolean;
    onPlayPause: () => void;
    onSeekStart: () => void;

    // Zoom
    zoomLevel: number;
    onZoomIn: () => void;
    onZoomOut: () => void;
    onZoomChange: (level: number) => void;

    // Tools
    activeTool: 'select' | 'razor';
    onToolChange: (tool: 'select' | 'razor') => void;

    // Edit Actions
    onUndo: () => void;
    onRedo: () => void;
    canUndo: boolean;
    canRedo: boolean;
    onDelete: () => void;
    onSplit: () => void; // Trigger split action (if cursor is set)

    // Layers
    onAddLayer: () => void;

    // Time Display
    currentTime: number;

    // [CREATOR MODE]
    isCreatorMode?: boolean;
    onToggleCreatorMode?: () => void;
    creatorPlatform?: 'tiktok' | 'reels' | 'shorts';
    onPlatformChange?: (platform: 'tiktok' | 'reels' | 'shorts') => void;
}

const formatTimeFull = (time: number) => {
    if (isNaN(time) || time < 0) return '00:00:00:00';
    const totalMilliseconds = Math.floor(time * 1000);
    const frames = Math.floor((totalMilliseconds % 1000) / 33);
    const totalSeconds = Math.floor(totalMilliseconds / 1000);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = (totalSeconds % 60).toString().padStart(2, '0');
    const hours = Math.floor(minutes / 60).toString().padStart(2, '0');
    return `${hours}:${(minutes % 60).toString().padStart(2, '0')}:${seconds}:${frames.toString().padStart(2, '0')}`;
};

const StudioToolbar: React.FC<StudioToolbarProps> = ({
    isPlaying,
    onPlayPause,
    onSeekStart,
    zoomLevel,
    onZoomIn,
    onZoomOut,
    onZoomChange,
    activeTool,
    onToolChange,
    onUndo,
    onRedo,
    canUndo,
    canRedo,
    onDelete,
    onSplit, // Added onSplit here
    onAddLayer,
    currentTime,

    // Creator Mode
    isCreatorMode,
    onToggleCreatorMode,
    creatorPlatform,
    onPlatformChange
}) => {
    return (
        <div className="h-12 bg-studio-bg dark:bg-[#0A0A0A] border-t border-b border-studio-border flex items-center justify-between px-4 z-30 select-none relative" dir="ltr">

            {/* LEFT: History & Creation Tools */}
            <div className="flex items-center gap-2">
                <div className="flex items-center bg-[#151515] rounded-lg p-0.5 border border-white/5">
                    <button onClick={onUndo} disabled={!canUndo} className="p-1.5 text-gray-400 hover:text-white hover:bg-white/10 rounded-md disabled:opacity-30 transition-colors" title="Undo">
                        <Undo2 size={15} />
                    </button>
                    <button onClick={onRedo} disabled={!canRedo} className="p-1.5 text-gray-400 hover:text-white hover:bg-white/10 rounded-md disabled:opacity-30 transition-colors" title="Redo">
                        <Redo2 size={15} />
                    </button>
                </div>

                <div className="w-px h-4 bg-white/10 mx-1" />

                <div className="flex items-center bg-[#151515] rounded-lg p-0.5 border border-white/5">
                    <button
                        onClick={onSplit}
                        className="p-1.5 text-gray-400 hover:text-white hover:bg-white/10 rounded-md transition-colors"
                        title="Split (S)"
                    >
                        <Scissors size={15} />
                    </button>
                    <button
                        onClick={onDelete}
                        className="p-1.5 text-gray-400 hover:text-red-400 hover:bg-red-500/10 rounded-md transition-colors"
                        title="Delete (Del)"
                    >
                        <Trash2 size={15} />
                    </button>
                </div>

                <div className="w-px h-4 bg-white/10 mx-1" />

                {/* Add Layer Button */}
                <button
                    onClick={onAddLayer}
                    className="flex items-center gap-1.5 px-2 py-1 bg-primary/10 hover:bg-primary/20 text-primary rounded-md text-xs font-medium transition-colors border border-primary/20"
                    title="Add Track"
                >
                    <Plus size={14} />
                    <span className="hidden sm:inline">Track</span>
                </button>
            </div>

            {/* CENTER: Floating Play Controls & Timecode */}
            <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 flex items-center gap-3">

                {/* Play Button */}
                <button
                    onClick={onPlayPause}
                    className="w-10 h-10 rounded-full bg-primary flex items-center justify-center text-white shadow-lg hover:bg-primary/90 transition-all hover:scale-105 active:scale-95"
                >
                    {isPlaying ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" className="ml-0.5" />}
                </button>

                {/* Timecode */}
                <div className="flex items-center gap-3 bg-[#151515] border border-white/10 px-4 py-1.5 rounded-full shadow-lg">
                    <div className="font-mono text-xl font-medium tracking-wider text-primary tabular-nums">
                        {formatTimeFull(currentTime)}
                    </div>
                </div>
            </div>

            {/* RIGHT: Zoom Slider & Settings */}
            <div className="flex items-center gap-4">
                {/* Zoom Slider */}
                <div className="flex items-center gap-2 bg-[#151515] px-3 py-1.5 rounded-full border border-white/5 w-40">
                    <ZoomOut size={14} className="text-gray-500" />
                    <input
                        type="range"
                        min="10"
                        max="200"
                        step="10"
                        value={zoomLevel}
                        onChange={(e) => onZoomChange(Number(e.target.value))}
                        className="w-full h-1 bg-gray-700 rounded-lg appearance-none cursor-pointer accent-primary"
                    />
                    <ZoomIn size={14} className="text-gray-500" />
                </div>

                <div className="w-px h-4 bg-white/10" />

                {/* [CREATOR MODE] Toggle */}
                {onToggleCreatorMode && (
                    <div className="flex items-center gap-2">
                        <button
                            onClick={onToggleCreatorMode}
                            className={`p-1.5 rounded-md transition-colors flex items-center justify-center ${isCreatorMode ? 'bg-orange-500/20 text-orange-500' : 'text-gray-400 hover:text-white hover:bg-white/10'}`}
                            title="Creator Mode"
                        >
                            <LayoutTemplate size={16} />
                        </button>

                        {isCreatorMode && (
                            <select
                                className="bg-black/40 text-[10px] text-white border border-white/10 rounded px-1 py-1 outline-none appearance-none cursor-pointer hover:bg-white/5"
                                value={creatorPlatform}
                                onChange={(e) => onPlatformChange?.(e.target.value as any)}
                            >
                                <option value="tiktok">TikTok</option>
                                <option value="reels">Reels</option>
                                <option value="shorts">Shorts</option>
                            </select>
                        )}
                    </div>
                )}

                <button className="p-1.5 text-gray-400 hover:text-white hover:bg-white/10 rounded-md transition-colors">
                    <Settings size={18} />
                </button>
            </div>
        </div>
    );
};

export default StudioToolbar;
