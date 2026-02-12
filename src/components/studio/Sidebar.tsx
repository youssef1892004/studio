import React from 'react';
import { Plus, Library, SlidersHorizontal, Image, Mic, Upload, FolderOpen, Type, Undo2, Redo2, Download, LogOut, Save } from 'lucide-react';

interface SidebarItem {
    id: string;
    label: string;
    icon: React.ElementType;
}

const sidebarItems: SidebarItem[] = [
    { id: 'add', label: 'إضافة', icon: Plus },
    { id: 'library', label: 'المكتبة', icon: Library },
    { id: 'properties', label: 'الخصائص', icon: SlidersHorizontal },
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
    activeItem = 'add',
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
        <div className="w-20 bg-card border-r border-border flex flex-col items-center py-6 gap-4 z-20 shadow-xl shrink-0">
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
              group relative w-12 h-12 rounded-xl flex flex-col items-center justify-center gap-1
              transition-all duration-300 ease-out
              hover:scale-105 active:scale-95
              ${isActive
                                ? 'bg-primary text-white shadow-[0_4px_20px_rgba(0,166,251,0.5)] scale-105 ring-2 ring-primary/20'
                                : 'text-gray-500 dark:text-gray-400 hover:bg-secondary dark:hover:bg-secondary hover:text-primary hover:shadow-[0_4px_12px_rgba(0,0,0,0.1)]'
                            }
            `}
                        title={item.label}
                    >
                        <Icon className="w-6 h-6" strokeWidth={1.5} />

                        {/* Tooltip */}
                        <div className={`
              absolute left-full ml-4 px-3 py-2 bg-studio-panel-light dark:bg-studio-panel 
              text-studio-text-light dark:text-studio-text text-sm rounded-lg shadow-lg
              border border-studio-border-light dark:border-studio-border
              whitespace-nowrap opacity-0 group-hover:opacity-100 pointer-events-none
              transition-opacity duration-200 z-50
            `}>
                            {item.label}
                        </div>
                    </button>
                );
            })}

            {/* Bottom Actions */}
            <div className="mt-auto flex flex-col gap-2">
                <div className="w-10 h-px bg-border mx-auto my-1" />

                {onUndo && (
                    <button
                        onClick={onUndo}
                        disabled={!canUndo}
                        className="w-10 h-10 flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted rounded-lg transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                        title="Undo"
                    >
                        <Undo2 className="w-5 h-5" />
                    </button>
                )}

                {onRedo && (
                    <button
                        onClick={onRedo}
                        disabled={!canRedo}
                        className="w-10 h-10 flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted rounded-lg transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                        title="Redo"
                    >
                        <Redo2 className="w-5 h-5" />
                    </button>
                )}

                {onSave && (
                    <button
                        onClick={onSave}
                        className="w-10 h-10 flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted rounded-lg transition-colors"
                        title="Save Project"
                    >
                        <Save className="w-5 h-5" />
                    </button>
                )}

                {onExportVideo && (
                    <button
                        onClick={onExportVideo}
                        className="w-10 h-10 flex items-center justify-center text-primary hover:bg-primary/10 rounded-lg transition-colors mt-1"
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
