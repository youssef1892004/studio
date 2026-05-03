
import React from 'react';
import {
    Play, Pause, ZoomIn, ZoomOut,
    Scissors, MousePointer2, Trash2,
    Undo2, Redo2, Layers, Plus,
    SkipBack, Settings, LayoutTemplate, Maximize, Volume2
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

    // Media Controls
    onToggleFullscreen?: () => void;
    activeVolume?: number;
    onVolumeChange?: (vol: number) => void;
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
    onPlatformChange,
    
    // Media
    onToggleFullscreen,
    activeVolume = 1,
    onVolumeChange
}) => {
    return (
        <div className="h-14 bg-studio-panel border-t border-b border-studio-border flex items-center justify-between px-6 z-30 select-none relative shadow-sm" dir="ltr">

            {/* LEFT: History & Creation Tools */}
            <div className="flex items-center gap-3">
                <div className="flex items-center bg-studio-bg rounded-xl p-1 border border-studio-border shadow-sm">
                    <button onClick={onUndo} disabled={!canUndo} className="p-2 text-studio-text hover:text-studio-accent hover:bg-studio-accent/10 rounded-lg disabled:opacity-30 disabled:hover:bg-transparent transition-all" title="Undo">
                        <Undo2 size={18} />
                    </button>
                    <button onClick={onRedo} disabled={!canRedo} className="p-2 text-studio-text hover:text-studio-accent hover:bg-studio-accent/10 rounded-lg disabled:opacity-30 disabled:hover:bg-transparent transition-all" title="Redo">
                        <Redo2 size={18} />
                    </button>
                </div>

                <div className="w-px h-6 bg-studio-border mx-1" />

                <div className="flex items-center bg-studio-bg rounded-xl p-1 border border-studio-border shadow-sm">
                    <button
                        onClick={onSplit}
                        className="p-2 text-studio-text hover:text-studio-accent hover:bg-studio-accent/10 rounded-lg transition-all"
                        title="Split (S)"
                    >
                        <Scissors size={18} />
                    </button>
                    <button
                        onClick={onDelete}
                        className="p-2 text-studio-text hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-all"
                        title="Delete (Del)"
                    >
                        <Trash2 size={18} />
                    </button>
                </div>

                <div className="w-px h-6 bg-studio-border mx-1" />

                {/* Add Layer Button */}
                <button
                    onClick={onAddLayer}
                    className="flex items-center gap-2 px-4 py-2 bg-primary hover:bg-primary/90 text-white rounded-xl text-sm font-bold transition-all hover:scale-105 active:scale-95 shadow-md shadow-primary/20"
                    title="Add Track"
                >
                    <Plus size={18} />
                    <span className="hidden sm:inline">Add Track</span>
                </button>
            </div>

            {/* CENTER: Floating Play Controls & Timecode */}
            <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 flex items-center gap-4">

                {/* Play Button */}
                <button
                    onClick={onPlayPause}
                    className="w-12 h-12 rounded-full bg-studio-accent flex items-center justify-center text-white shadow-xl shadow-studio-accent/30 hover:bg-studio-accent/90 transition-all hover:scale-110 active:scale-95 border border-studio-border"
                >
                    {isPlaying ? <Pause size={24} fill="currentColor" /> : <Play size={24} fill="currentColor" className="ml-1" />}
                </button>

                {/* Timecode */}
                <div className="flex items-center gap-3 bg-studio-bg border border-studio-border px-6 py-2.5 rounded-full shadow-lg">
                    <div className="font-mono text-xl font-bold tracking-wider text-studio-text tabular-nums min-w-[110px] text-center">
                        {formatTimeFull(currentTime)}
                    </div>
                </div>
            </div>

            {/* RIGHT: Zoom Slider & Settings */}
            <div className="flex items-center gap-4">
                {/* Zoom Slider */}
                <div className="flex items-center gap-2 bg-studio-bg px-4 py-2 rounded-full border border-studio-border w-48 shadow-sm">
                    <ZoomOut size={16} className="text-studio-text-muted" />
                    <input
                        type="range"
                        min="10"
                        max="200"
                        step="10"
                        value={zoomLevel}
                        onChange={(e) => onZoomChange(Number(e.target.value))}
                        className="w-full h-1.5 bg-studio-panel rounded-lg appearance-none cursor-pointer accent-studio-accent hover:accent-studio-accent/80 transition-all"
                    />
                    <ZoomIn size={16} className="text-studio-text-muted" />
                </div>

                {/* Volume Slider */}
                {onVolumeChange && (
                    <div className="flex items-center gap-2 bg-studio-bg px-4 py-2 rounded-full border border-studio-border w-32 shadow-sm group">
                        <Volume2 size={16} className="text-studio-text-muted group-hover:text-studio-text transition-colors" />
                        <input
                            type="range"
                            min="0"
                            max="1"
                            step="0.1"
                            value={activeVolume}
                            onChange={(e) => onVolumeChange(parseFloat(e.target.value))}
                            className="w-full h-1.5 bg-studio-panel rounded-lg appearance-none cursor-pointer accent-studio-accent hover:accent-studio-accent/80 transition-all"
                        />
                    </div>
                )}

                {/* Fullscreen Toggle */}
                {onToggleFullscreen && (
                    <button
                        onClick={onToggleFullscreen}
                        className="p-2 bg-studio-bg border border-studio-border text-studio-text-muted hover:text-studio-text hover:bg-studio-panel rounded-xl shadow-sm transition-all"
                        title="Fullscreen Preview"
                    >
                        <Maximize size={18} />
                    </button>
                )}

                <div className="w-px h-6 bg-studio-border" />

                {/* [CREATOR MODE] Toggle */}
                {onToggleCreatorMode && (
                    <div className="flex items-center gap-2 bg-studio-bg p-1 rounded-xl border border-studio-border">
                        <button
                            onClick={onToggleCreatorMode}
                            className={`p-2 rounded-lg transition-all flex items-center justify-center ${isCreatorMode ? 'bg-orange-500 text-white shadow-sm' : 'text-studio-text-muted hover:text-studio-text hover:bg-studio-panel'}`}
                            title="Creator Mode"
                        >
                            <LayoutTemplate size={18} />
                        </button>

                        {isCreatorMode && (
                            <select
                                className="bg-transparent text-xs font-bold text-white border-none px-2 py-1 outline-none cursor-pointer hover:text-primary transition-colors"
                                value={creatorPlatform}
                                onChange={(e) => onPlatformChange?.(e.target.value as any)}
                            >
                                <option value="tiktok" className="text-black">TikTok</option>
                                <option value="reels" className="text-black">Reels</option>
                                <option value="shorts" className="text-black">Shorts</option>
                            </select>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
};

export default StudioToolbar;
