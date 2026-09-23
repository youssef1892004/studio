
import React from 'react';
import {
    Play, Pause, ZoomIn, ZoomOut,
    Scissors, Trash2, Maximize, Monitor,
    Link, LayoutGrid
} from 'lucide-react';

interface StudioToolbarProps {
    isPlaying: boolean;
    onPlayPause: () => void;
    onSeekStart: () => void;

    zoomLevel: number;
    onZoomIn: () => void;
    onZoomOut: () => void;
    onZoomChange: (level: number) => void;

    activeTool: 'select' | 'razor';
    onToolChange: (tool: 'select' | 'razor') => void;

    onUndo: () => void;
    onRedo: () => void;
    canUndo: boolean;
    canRedo: boolean;
    onDelete: () => void;
    onSplit: () => void;

    onAddLayer: () => void;

    currentTime: number;

    isCreatorMode?: boolean;
    onToggleCreatorMode?: () => void;
    creatorPlatform?: 'tiktok' | 'reels' | 'shorts';
    onPlatformChange?: (platform: 'tiktok' | 'reels' | 'shorts') => void;

    onToggleFullscreen?: () => void;
    activeVolume?: number;
    onVolumeChange?: (vol: number) => void;
}

const formatTime = (time: number) => {
    if (isNaN(time) || time < 0) return '00:00:00';
    const totalSeconds = Math.floor(time);
    const hours = Math.floor(totalSeconds / 3600).toString().padStart(2, '0');
    const minutes = Math.floor((totalSeconds % 3600) / 60).toString().padStart(2, '0');
    const seconds = (totalSeconds % 60).toString().padStart(2, '0');
    return `${hours}:${minutes}:${seconds}`;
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
    onSplit,
    onAddLayer,
    currentTime,
    isCreatorMode,
    onToggleCreatorMode,
    creatorPlatform,
    onPlatformChange,
    onToggleFullscreen,
    activeVolume = 1,
    onVolumeChange
}) => {
    return (
        <div className="h-12 bg-[#0d1520] border-t border-white/10 flex items-center justify-between px-5 z-30 select-none relative" dir="ltr">

            {/* LEFT: Trim marker + Delete */}
            <div className="flex items-center gap-4">
                <button
                    onClick={onSplit}
                    className="text-[#6b7a8f] hover:text-white transition-colors"
                    title="Split / Trim"
                >
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M8 3v18M16 3v18" />
                        <path d="M3 8h5M16 8h5M3 16h5M16 16h5" />
                    </svg>
                </button>
                <button
                    onClick={onDelete}
                    className="text-[#6b7a8f] hover:text-white transition-colors"
                    title="Delete"
                >
                    <Trash2 size={17} />
                </button>
            </div>

            {/* CENTER: Play + Timecode */}
            <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 flex items-center gap-3">
                <button
                    onClick={onPlayPause}
                    className="w-8 h-8 rounded-full bg-[#3a4a5c] flex items-center justify-center text-white hover:bg-[#4a5a6c] transition-all"
                >
                    {isPlaying
                        ? <Pause size={15} fill="currentColor" />
                        : <Play size={15} fill="currentColor" className="ml-0.5" />
                    }
                </button>

                <div className="font-mono text-xs tracking-wider text-[#6b7a8f] tabular-nums flex items-center gap-1.5">
                    <span className="text-white font-semibold">{formatTime(currentTime)}</span>
                    <span className="opacity-40">|</span>
                    <span>00:00:00</span>
                </div>
            </div>

            {/* RIGHT: Tools + Zoom */}
            <div className="flex items-center gap-4">
                {onToggleCreatorMode && (
                    <button
                        onClick={onToggleCreatorMode}
                        className={`transition-colors ${isCreatorMode ? 'text-white' : 'text-[#6b7a8f] hover:text-white'}`}
                        title="Creator Mode"
                    >
                        <LayoutGrid size={17} />
                    </button>
                )}

                <button className="text-[#6b7a8f] hover:text-white transition-colors" title="Link">
                    <Link size={17} />
                </button>

                <div className="flex items-center gap-2">
                    <button onClick={onZoomOut} className="text-[#6b7a8f] hover:text-white transition-colors">
                        <ZoomOut size={16} />
                    </button>
                    <input
                        type="range"
                        min="10"
                        max="200"
                        step="10"
                        value={zoomLevel}
                        onChange={(e) => onZoomChange(Number(e.target.value))}
                        className="w-24 h-0.5 bg-[#2a3a4c] rounded-full appearance-none cursor-pointer accent-white"
                    />
                    <button onClick={onZoomIn} className="text-[#6b7a8f] hover:text-white transition-colors">
                        <ZoomIn size={16} />
                    </button>
                </div>

                <div className="w-px h-4 bg-white/10" />

                {onToggleFullscreen && (
                    <button
                        onClick={onToggleFullscreen}
                        className="text-[#6b7a8f] hover:text-white transition-colors"
                        title="Fullscreen"
                    >
                        <Maximize size={17} />
                    </button>
                )}

                <button className="text-[#6b7a8f] hover:text-white transition-colors" title="Export">
                    <Monitor size={17} />
                </button>
            </div>
        </div>
    );
};

export default StudioToolbar;
