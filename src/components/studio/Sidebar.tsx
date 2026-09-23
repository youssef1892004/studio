import React from 'react';
import {
    Cloud, Type, SlidersHorizontal, Filter,
    Wand2, Music, Mic,
    Undo2, Redo2, LogOut, Save, Download, FileText, Layers, ImagePlus
} from 'lucide-react';
import toast from 'react-hot-toast';


interface SidebarItem {
    id: string;
    label: string;
    icon: React.ElementType;
}

const sidebarItems: SidebarItem[] = [
    { id: 'media',        label: 'Media',      icon: Cloud },
    { id: 'text',         label: 'Text',       icon: Type },
    { id: 'properties',   label: 'Properties', icon: SlidersHorizontal },
    { id: 'filter',       label: 'Filter',     icon: Filter },
    { id: 'edit_photo',   label: 'Edit photo', icon: Wand2 },
    { id: 'ai_photo',     label: 'AI Photo',   icon: ImagePlus },
    { id: 'audio',        label: 'Audio',      icon: Music },
    { id: 'ai_voice',     label: 'AI voice',   icon: Mic },
    { id: 'transcript',   label: 'Transcript', icon: FileText },
    { id: 'layers',       label: 'Layers',     icon: Layers },
];

interface StudioSidebarProps {
    activeItem?: string;
    onItemClick?: (itemId: string) => void;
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
        <div className="w-[54px] h-full bg-[#0d1520] flex flex-col items-center py-3 gap-1 z-20 shrink-0 overflow-y-auto">
            {sidebarItems.map((item) => {
                const Icon = item.icon;
                const isActive = activeItem === item.id;
                const isDisabled = item.id === 'edit_photo' || item.id === 'ai_photo';

                return (
                    <button
                        key={item.id}
                        type="button"
                        onClick={() => isDisabled ? toast("Coming soon!", { icon: "🚧" }) : onItemClick?.(item.id)}
                        className={`w-[46px] flex flex-col items-center justify-center gap-1 py-2.5 rounded-xl transition-all duration-200 ${
                            isActive
                                ? 'bg-[#1a2d45] text-white'
                                : 'text-[#6b7a8f] hover:text-white hover:bg-white/5'
                        }`}
                        title={item.label}
                    >
                        <Icon
                            className="w-5 h-5"
                            strokeWidth={isActive ? 2 : 1.5}
                        />
                        <span className="text-[9px] font-medium leading-tight text-center truncate w-full px-0.5">
                            {item.label}
                        </span>
                    </button>
                );
            })}

            <div className="mt-auto flex flex-col items-center gap-1 pt-3 w-full">
                <div className="w-8 h-px bg-white/10 mx-auto mb-1" />

                {onUndo && (
                    <button
                        type="button"
                        onClick={onUndo}
                        disabled={!canUndo}
                        className="w-9 h-9 flex items-center justify-center text-[#6b7a8f] hover:text-white hover:bg-white/5 rounded-xl transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                        title="Undo"
                    >
                        <Undo2 className="w-4 h-4" strokeWidth={2} />
                    </button>
                )}

                {onRedo && (
                    <button
                        type="button"
                        onClick={onRedo}
                        disabled={!canRedo}
                        className="w-9 h-9 flex items-center justify-center text-[#6b7a8f] hover:text-white hover:bg-white/5 rounded-xl transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                        title="Redo"
                    >
                        <Redo2 className="w-4 h-4" strokeWidth={2} />
                    </button>
                )}

                {onSave && (
                    <button
                        type="button"
                        onClick={onSave}
                        className="w-9 h-9 flex items-center justify-center text-[#6b7a8f] hover:text-white hover:bg-white/5 rounded-xl transition-colors"
                        title="Save Project"
                    >
                        <Save className="w-4 h-4" strokeWidth={2} />
                    </button>
                )}

                {onExportVideo && (
                    <button
                        type="button"
                        onClick={onExportVideo}
                        className="w-9 h-9 flex items-center justify-center text-[#00A6FB] hover:bg-[#00A6FB]/10 rounded-xl transition-colors"
                        title="Export Video"
                    >
                        <Download className="w-4 h-4" strokeWidth={2} />
                    </button>
                )}

                {onBack && (
                    <button
                        type="button"
                        onClick={onBack}
                        className="w-9 h-9 flex items-center justify-center text-red-400 hover:bg-red-500/10 rounded-xl transition-colors mb-1"
                        title="Exit / Back"
                    >
                        <LogOut className="w-4 h-4" strokeWidth={2} />
                    </button>
                )}
            </div>
        </div>
    );
};

export default StudioSidebar;
