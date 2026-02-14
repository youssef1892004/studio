import React, { useState } from 'react';
import UploadsPanel from './UploadsPanel';
import GenericGridPanel from './GenericGridPanel';
import { Image as ImageIcon, Music, FileText, Video } from 'lucide-react';

interface MediaPanelProps {
    project?: any;
    onAssetsUpdated?: (newAssets: any[]) => void;
    onAddAsset?: (file: { url: string; width?: number; height?: number; type: string }) => void;
}

const MediaPanel: React.FC<MediaPanelProps> = ({ project, onAssetsUpdated, onAddAsset }) => {
    const [activeTab, setActiveTab] = useState<'uploads' | 'assets' | 'templates'>('uploads');

    return (
        <div className="h-full flex flex-col bg-[#03131F] text-[#E4EBF0]">
            {/* Header / Tabs */}
            <div className="p-4 pb-2">
                <h2 className="text-center font-medium mb-4">Media</h2>

                {/* Segmented Control */}
                <div className="flex p-1 bg-[#03131F] rounded-lg border border-[#0A2D47]/30">
                    {['uploads', 'assets', 'templates'].map((tab) => (
                        <button
                            key={tab}
                            onClick={() => setActiveTab(tab as any)}
                            className={`
                                flex-1 py-1.5 text-[11px] font-medium rounded-md transition-all capitalize
                                ${activeTab === tab
                                    ? 'bg-[#0A2D47] text-[#E4EBF0] shadow-sm'
                                    : 'text-[#94A3B8] hover:text-[#E4EBF0] hover:bg-[#0A2D47]/30'
                                }
                            `}
                        >
                            {tab}
                        </button>
                    ))}
                </div>
            </div>

            {/* Content Area */}
            <div className="flex-1 overflow-hidden relative">
                {activeTab === 'uploads' && (
                    <div className="h-full flex flex-col p-4">
                        <UploadsPanel isHeadless={true} project={project} onAssetsUpdated={onAssetsUpdated} onAddAsset={onAddAsset} />
                    </div>
                )}

                {activeTab === 'assets' && (
                    <div className="h-full flex flex-col -m-4">
                        <GenericGridPanel
                            title="Assets"
                            description="Project assets organized by type"
                            itemName="asset"
                            projectId={project?.id}
                        />
                    </div>
                )}

                {activeTab === 'templates' && (
                    <div className="h-full overflow-y-auto p-4 custom-scrollbar">
                        <div className="grid grid-cols-2 gap-3 mb-6">
                            <CategoryCard icon={Video} label="Videos" />
                            <CategoryCard icon={ImageIcon} label="Images" />
                            <CategoryCard icon={FileText} label="Legacy voices" />
                            <CategoryCard icon={Music} label="Audio" />
                        </div>

                        <div className="text-center text-[#6F777B] text-xs mt-8 opacity-50">
                            Select a category to view templates
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
};

// Sub-component for Asset Categories
const CategoryCard = ({ icon: Icon, label }: { icon: any, label: string }) => (
    <button className="aspect-[4/3] bg-[#0A1C29] border border-[#0A2D47] rounded-xl flex flex-col items-center justify-center gap-3 hover:bg-[#0A2D47] transition-all group shadow-sm">
        <Icon className="w-10 h-10 text-[#94A3B8] group-hover:text-white group-hover:scale-110 transition-all opacity-100" strokeWidth={1.5} />
        <span className="text-sm font-semibold text-[#E4EBF0] group-hover:text-white tracking-wide">{label}</span>
    </button>
);

export default MediaPanel;
