import React from 'react';
import {
    Cloud, Type, SlidersHorizontal, Filter,
    Image as ImageIcon, Wand2, Music, Mic,
    Undo2, Redo2, LogOut, Save, Download
} from 'lucide-react';

interface SidebarItem {
    id: string;
    label: string;
    icon: React.ElementType;
}

const sidebarItems: SidebarItem[] = [
    { id: 'media', label: 'Media', icon: Cloud },
    { id: 'text', label: 'Text', icon: Type },
    { id: 'properties', label: 'Properties', icon: SlidersHorizontal },
    { id: 'filter', label: 'Filter', icon: Filter },
    { id: 'edit_photo', label: 'Edit photo', icon: Wand2 },
    { id: 'ai_photo', label: 'AI Photo', icon: ImageIcon },
    { id: 'audio', label: 'Audio', icon: Music },
    { id: 'ai_voice', label: 'AI voice', icon: Mic },
];

interface StudioSidebarProps {
    activeItem?: string;
    onItemClick?: (itemId: string) => void;
    // Actions
    onUndo?: () => void;
    onRedo?: () => void;
    canUndo?: boolean;
    canRedo?: boolean;
    onExportVideo?: () => void;
    onBack?: () => void;
    onSave?: () => void;
}

const StudioSidebar: React.FC<StudioSidebarProps> = ({
    activeItem = 'media',
    onItemClick,
    onUndo,
    onRedo,
    canUndo,
    canRedo,
    onExportVideo,
    onBack,
    onSave
}) => {
    return (
        <div className="w-[84px] bg-studio-bg border-r border-studio-panel flex flex-col items-center py-4 gap-3 z-20 shadow-xl shrink-0 overflow-y-auto custom-scrollbar">
            {sidebarItems.map((item) => {
                const Icon = item.icon;
                const isActive = activeItem === item.id;

                const handleClick = () => {
                    onItemClick?.(item.id);
                };

                return (
                    <button
                        key={item.id}
                        onClick={handleClick}
                        className={`
              group relative w-[68px] h-[72px] rounded-xl flex flex-col items-center justify-center gap-1.5
              transition-all duration-200 ease-out
              ${isActive
                                ? 'text-studio-text bg-studio-accent/50'
                                : 'text-studio-text-muted hover:text-studio-text hover:bg-studio-accent/30'
                            }
            `}
                        title={item.label}
                    >
                        <div className={`p-1.5 rounded-lg transition-all duration-200 ${isActive ? 'bg-studio-accent shadow-lg shadow-black/20' : ''}`}>
                            <Icon className="w-6 h-6" strokeWidth={2} />
                        </div>
                        <span className="text-[11px] font-semibold tracking-wide text-center leading-tight">{item.label}</span>
                    </button>
                );
            })}

            {/* Bottom Actions */}
            <div className="mt-auto flex flex-col gap-2">
                <div className="w-10 h-px bg-studio-panel mx-auto my-1" />

                {onUndo && (
                    <button
                        onClick={onUndo}
                        disabled={!canUndo}
                        className="w-10 h-10 flex items-center justify-center text-studio-text-muted hover:text-studio-text hover:bg-studio-panel rounded-lg transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                        title="Undo"
                    >
                        <Undo2 className="w-5 h-5" />
                    </button>
                )}

                {onRedo && (
                    <button
                        onClick={onRedo}
                        disabled={!canRedo}
                        className="w-10 h-10 flex items-center justify-center text-studio-text-muted hover:text-studio-text hover:bg-studio-panel rounded-lg transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                        title="Redo"
                    >
                        <Redo2 className="w-5 h-5" />
                    </button>
                )}

                {onSave && (
                    <button
                        onClick={onSave}
                        className="w-10 h-10 flex items-center justify-center text-studio-text-muted hover:text-studio-text hover:bg-studio-panel rounded-lg transition-colors"
                        title="Save Project"
                    >
                        <Save className="w-5 h-5" />
                    </button>
                )}

                {onExportVideo && (
                    <button
                        onClick={onExportVideo}
                        className="w-10 h-10 flex items-center justify-center text-studio-accent hover:bg-studio-accent/20 rounded-lg transition-colors mt-1"
                        title="Export Video"
                    >
                        <Download className="w-5 h-5" />
                    </button>
                )}

                {onBack && (
                    <button
                        onClick={onBack}
                        className="w-10 h-10 flex items-center justify-center text-red-400 hover:bg-red-400/10 rounded-lg transition-colors mt-2"
                        title="Exit / Back"
                    >
                        <LogOut className="w-5 h-5" />
                    </button>
                )}
            </div>
        </div>
    );
};

export default StudioSidebar;
