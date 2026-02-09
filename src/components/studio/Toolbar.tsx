import React, { useRef } from 'react';
import { Undo, Redo, Scissors, ZoomIn, Filter, Sliders, Volume2, Download, ArrowRight, Image as ImageIcon, Save, Upload, FileDown, FolderUp } from 'lucide-react';
import { toast } from 'react-hot-toast';

interface ToolbarProps {
    onExport?: () => void;
    onExportVideo?: () => void;
    onUndo?: () => void;
    onRedo?: () => void;
    canUndo?: boolean;
    canRedo?: boolean;
    enableTashkeel?: boolean;
    onToggleTashkeel?: () => void;
    activeTool?: 'select' | 'razor';
    onToolChange?: (tool: 'select' | 'razor') => void;
    onBack?: () => void;
    activePresetId?: string;
    onPresetChange?: (presetId: string) => void;
    handleSave?: () => void;
    onImportProject?: (file: File) => void;
    onExportProject?: () => void;
    onExportHover?: () => void;
    projectTitle?: string;
}

import { ASPECT_RATIO_PRESETS } from '@/lib/types';

const Toolbar: React.FC<ToolbarProps> = ({
    onExport,
    onExportVideo,
    onUndo,
    onRedo,
    canUndo = false,
    canRedo = false,
    enableTashkeel = true,
    onToggleTashkeel,
    activeTool = 'select',
    onToolChange,
    onBack,
    activePresetId = 'youtube',
    onPresetChange,
    handleSave,
    onImportProject,
    onExportProject,
    onExportHover,
    projectTitle
}) => {
    const fileInputRef = useRef<HTMLInputElement>(null);

    const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (file && onImportProject) {
            onImportProject(file);
        }
        // Reset
        if (e.target) e.target.value = '';
    };

    const showComingSoon = (feature: string) => {
        toast((t) => (
            <div className="flex flex-col gap-1 min-w-[200px]">
                <span className="font-bold text-base flex items-center gap-2">
                    🚧 قريباً جداً
                </span>
                <span className="text-sm opacity-90">
                    ميزة {feature} قيد التطوير حالياً وستكون متاحة في التحديث القادم!
                </span>
            </div>
        ), {
            style: {
                background: '#1E1E1E',
                color: '#fff',
                border: '1px solid #F48969',
                padding: '16px',
            },
            iconTheme: {
                primary: '#F48969',
                secondary: '#FFFAEE',
            },
        });
    };

    return (
        <div className="h-14 bg-card border-b border-border flex items-center justify-between px-4 shadow-sm z-10">
            {/* Left Tools */}
            <div className="flex items-center gap-4">
                {/* Project Title */}
                <div className="flex flex-col">
                    <h1 className="text-sm font-bold text-foreground max-w-[200px] truncate" title={projectTitle}>
                        {projectTitle || "Untitled Project"}
                    </h1>
                </div>

                <div className="w-px h-6 bg-studio-border-light dark:bg-studio-border mx-2"></div>

                <div className="flex items-center gap-1">
                    <button
                        onClick={onBack}
                        className="p-2 mr-2 rounded-md text-studio-text-light dark:text-studio-text hover:bg-studio-panel-light dark:hover:bg-studio-panel hover:text-studio-accent transition-all"
                        title="العودة للمشاريع"
                    >
                        <ArrowRight className="w-5 h-5" />
                    </button>
                    <div className="w-px h-6 bg-studio-border-light dark:bg-studio-border mx-2"></div>

                    {onImportProject && (
                        <>
                            <input
                                type="file"
                                accept=".muejam"
                                ref={fileInputRef}
                                className="hidden"
                                onChange={handleFileChange}
                            />
                            <button
                                onClick={() => fileInputRef.current?.click()}
                                className="p-2 rounded-md text-studio-text-light dark:text-studio-text hover:bg-studio-panel-light dark:hover:bg-studio-panel hover:text-studio-accent transition-all"
                                title="استيراد مشروع (.muejam)"
                            >
                                <FolderUp className="w-5 h-5" />
                            </button>
                        </>
                    )}

                    {onExportProject && (
                        <button
                            onClick={onExportProject}
                            className="p-2 rounded-md text-studio-text-light dark:text-studio-text hover:bg-studio-panel-light dark:hover:bg-studio-panel hover:text-studio-accent transition-all"
                            title="تصدير مشروع (.muejam)"
                        >
                            <FileDown className="w-5 h-5" />
                        </button>
                    )}

                    <div className="w-px h-6 bg-studio-border-light dark:bg-studio-border mx-2"></div>

                    <div className="flex items-center bg-studio-panel-light dark:bg-studio-panel/50 rounded-lg p-1">
                        <button
                            onClick={onUndo}
                            disabled={!canUndo}
                            className="p-2 rounded-md text-studio-text-light dark:text-studio-text hover:bg-studio-panel-light dark:hover:bg-studio-panel disabled:opacity-30 disabled:cursor-not-allowed transition-all"
                            title="تراجع (Undo)"
                        >
                            <Undo className="w-4 h-4" />
                        </button>

                        <button
                            onClick={onRedo}
                            disabled={!canRedo}
                            className="p-2 rounded-md text-studio-text-light dark:text-studio-text hover:bg-studio-panel-light dark:hover:bg-studio-panel disabled:opacity-30 disabled:cursor-not-allowed transition-all"
                            title="إعادة (Redo)"
                        >
                            <Redo className="w-4 h-4" />
                        </button>
                    </div>

                    <div className="w-px h-6 bg-studio-border-light dark:bg-studio-border mx-2"></div>

                    <div className="flex items-center gap-1">
                        <button
                            onClick={() => onToolChange?.(activeTool === 'razor' ? 'select' : 'razor')}
                            className={`p-2 rounded-md transition-all ${activeTool === 'razor'
                                ? 'bg-studio-accent text-white shadow-inner'
                                : 'text-studio-text-light dark:text-studio-text hover:bg-studio-panel-light dark:hover:bg-studio-panel hover:text-studio-accent'
                                }`}
                            title="قص / تقسيم (Split/Cut) [C]"
                        >
                            <Scissors className="w-4 h-4" />
                        </button>

                        <button
                            className="p-2 rounded-md text-studio-text-light dark:text-studio-text hover:bg-studio-panel-light dark:hover:bg-studio-panel hover:text-studio-accent transition-all"
                            title="تكبير الجدول الزمني (Zoom Timeline)"
                        >
                            <ZoomIn className="w-4 h-4" />
                        </button>
                    </div>

                    <div className="w-px h-6 bg-studio-border-light dark:bg-studio-border mx-2"></div>

                    <div className="flex items-center gap-1">
                        {/* Tashkeel Toggle */}
                        <button
                            onClick={onToggleTashkeel}
                            className={`flex items-center gap-2 px-3 py-1.5 rounded-md text-sm font-medium transition-all ${enableTashkeel
                                ? 'bg-studio-accent/10 text-studio-accent border border-studio-accent/20'
                                : 'text-studio-text-light dark:text-studio-text hover:bg-studio-panel-light dark:hover:bg-studio-panel'
                                }`}
                            title="تشكيل تلقائي (Auto Tashkeel)"
                        >
                            <span className="text-lg leading-none">ً</span>
                            <span className="hidden xl:inline">تشكيل</span>
                        </button>

                        <button
                            onClick={() => showComingSoon("توليد الصور")}
                            className="flex items-center gap-2 px-3 py-1.5 rounded-md text-sm font-medium text-studio-text-light dark:text-studio-text hover:bg-studio-panel-light dark:hover:bg-studio-panel hover:text-studio-accent transition-all"
                            title="توليد صور (AI Image Gen)"
                        >
                            <ImageIcon className="w-4 h-4" />
                            <span className="hidden xl:inline">صور AI</span>
                        </button>

                        <button
                            className="flex items-center gap-2 px-3 py-1.5 rounded-md text-sm font-medium text-studio-text-light dark:text-studio-text hover:bg-studio-panel-light dark:hover:bg-studio-panel hover:text-studio-accent transition-all"
                            title="تعديلات الصورة (Image Adjustments)"
                        >
                            <Sliders className="w-4 h-4" />
                            <span className="hidden xl:inline">صورة</span>
                        </button>

                        <button
                            className="flex items-center gap-2 px-3 py-1.5 rounded-md text-sm font-medium text-studio-text-light dark:text-studio-text hover:bg-studio-panel-light dark:hover:bg-studio-panel hover:text-studio-accent transition-all"
                            title="تعديلات الصوت (Audio Adjustments)"
                        >
                            <Volume2 className="w-4 h-4" />
                            <span className="hidden xl:inline">صوت</span>
                        </button>

                        <button
                            className="flex items-center gap-2 px-3 py-1.5 rounded-md text-sm font-medium text-studio-text-light dark:text-studio-text hover:bg-studio-panel-light dark:hover:bg-studio-panel hover:text-studio-accent transition-all"
                            title="فلاتر (Filters)"
                        >
                            <Filter className="w-4 h-4" />
                            <span className="hidden xl:inline">فلاتر</span>
                        </button>
                    </div>
                </div>
            </div>

            {/* Right - Export Buttons */}
            <div className="flex items-center gap-2">
                {/* Aspect Ratio Selector */}
                <select
                    value={activePresetId}
                    onChange={(e) => onPresetChange?.(e.target.value)}
                    className="h-9 px-3 text-sm bg-studio-panel-light dark:bg-studio-panel border border-studio-border-light dark:border-studio-border rounded-md text-studio-text-light dark:text-studio-text focus:outline-none focus:ring-1 focus:ring-studio-accent cursor-pointer"
                    title="Change Canvas Size"
                >
                    {ASPECT_RATIO_PRESETS.map(preset => (
                        <option key={preset.id} value={preset.id}>
                            {preset.name}
                        </option>
                    ))}
                </select>
                <div className="w-px h-6 bg-studio-border-light dark:bg-studio-border mx-2"></div>

                {handleSave && (
                    <button
                        onClick={handleSave}
                        className="flex items-center gap-2 px-3 py-2 bg-studio-panel-light dark:bg-studio-panel hover:bg-studio-accent/10 border border-studio-border-light dark:border-studio-border hover:border-studio-accent text-studio-text-light dark:text-studio-text hover:text-studio-accent rounded-full transition-all duration-300 shadow-sm mr-2"
                        title="حفظ المشروع (Save Project)"
                    >
                        <Save className="w-4 h-4" />
                        <span className="hidden md:inline font-medium">حفظ</span>
                    </button>
                )}

                <button
                    onClick={onExport}
                    className="flex items-center gap-2 px-4 py-2 bg-gray-600 hover:bg-gray-500 text-white text-sm font-bold rounded-full transition-all duration-300 shadow-lg hover:shadow-xl hover:scale-105"
                    title="تصدير صوت (Export Audio)"
                >
                    <Download className="w-4 h-4" />
                    <span className="hidden md:inline">صوت</span>
                </button>
                <button
                    onClick={onExportVideo}
                    onMouseEnter={onExportHover}
                    className="flex items-center gap-2 px-5 py-2 bg-studio-accent hover:bg-studio-accent/90 text-white text-sm font-bold rounded-full transition-all duration-300 shadow-lg hover:shadow-xl hover:scale-105"
                    title="تصدير فيديو (Export Video)"
                >
                    <Download className="w-4 h-4" />
                    فيديو
                </button>
            </div>
        </div>
    );
};

export default Toolbar;
