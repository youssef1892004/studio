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
        <div className="h-full flex flex-col bg-[#0d1520] text-white">
            <div className="px-4 pt-4 pb-0">
                <h2 className="text-center font-semibold text-white mb-3 text-base tracking-wide">Media</h2>
                <div className="h-px bg-white/10 -mx-4 mb-3" />
                <div className="flex gap-1 mb-3">
                    {(['uploads', 'assets', 'templates'] as const).map((tab) => (
                        <button
                            key={tab}
                            type="button"
                            onClick={() => setActiveTab(tab)}
                            className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-all ${
                                activeTab === tab
                                    ? 'bg-[#1a2d45] text-white'
                                    : 'text-[#6b7a8f] hover:text-white'
                            }`}
                        >
                            {tab.charAt(0).toUpperCase() + tab.slice(1)}
                        </button>
                    ))}
                </div>
            </div>

            <div className="flex-1 overflow-hidden relative">
                {activeTab === 'uploads' && (
                    <div className="h-full flex flex-col px-4">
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
                        <div className="text-center text-[#6b7a8f] text-xs mt-8 opacity-50">
                            Select a category to view templates
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
};

const CategoryCard = ({ icon: Icon, label }: { icon: any, label: string }) => (
    <button className="aspect-[4/3] bg-[#1a2d45] border border-white/10 rounded-xl flex flex-col items-center justify-center gap-3 hover:bg-[#1e3450] transition-all group">
        <Icon className="w-10 h-10 text-[#6b7a8f] group-hover:text-white transition-all" strokeWidth={1.5} />
        <span className="text-sm font-medium text-[#6b7a8f] group-hover:text-white tracking-wide">{label}</span>
    </button>
);

export default MediaPanel;
