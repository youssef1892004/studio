import React, { useState } from "react";
import UploadsPanel from "./UploadsPanel";
import GenericGridPanel from "./GenericGridPanel";
import { Image as ImageIcon, Music, FileText, Video } from "lucide-react";

interface MediaPanelProps {
  project?: any;
  onAssetsUpdated?: (newAssets: any[]) => void;
  onAddAsset?: (file: {
    url: string;
    width?: number;
    height?: number;
    type: string;
  }) => void;
}

const TABS = ["uploads", "assets", "templates"] as const;
type Tab = (typeof TABS)[number];

const MediaPanel: React.FC<MediaPanelProps> = ({
  project,
  onAssetsUpdated,
  onAddAsset,
}) => {
  const [activeTab, setActiveTab] = useState<Tab>("uploads");

  return (
    <div className="h-full flex flex-col bg-studio-panel text-white">
      {/* ── Tab Bar ── */}
      <div className="px-4 pt-4 pb-3 border-b border-studio-ui-border/30">
        <div className="flex gap-1 p-1 rounded-lg">
          {TABS.map((tab) => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={[
                "flex-1 py-1.5 text-[16px] font-semibold rounded-lg transition-all",
                activeTab === tab
                  ? "bg-studio-bg  text-white"
                  : "bg-transparent border border-transparent text-white/40 hover:text-white/70",
              ].join(" ")}
            >
              {tab.charAt(0).toUpperCase() + tab.slice(1)}
            </button>
          ))}
        </div>
      </div>

      {/* ── Content ── */}
      <div className="flex-1 overflow-hidden relative">
        {activeTab === "uploads" && (
          <div className="h-full flex flex-col p-4">
            <UploadsPanel
              isHeadless={true}
              project={project}
              onAssetsUpdated={onAssetsUpdated}
              onAddAsset={onAddAsset}
            />
          </div>
        )}

        {activeTab === "assets" && (
          <div className="h-full flex flex-col -m-4">
            <GenericGridPanel
              title="Assets"
              description="Project assets organized by type"
              itemName="asset"
              projectId={project?.id}
            />
          </div>
        )}

        {activeTab === "templates" && (
          <div className="p-4 h-full overflow-y-auto custom-scrollbar">
            <div className="grid grid-cols-2 gap-3 mb-6">
              <CategoryCard icon={Video} label="Videos" />
              <CategoryCard icon={ImageIcon} label="Images" />
              <CategoryCard icon={FileText} label="Legacy voices" />
              <CategoryCard icon={Music} label="Audio" />
            </div>
            <p className="text-center text-xs mt-8 text-white/35">
              Select a category to view templates
            </p>
          </div>
        )}
      </div>
    </div>
  );
};

// ── Sub-component ─────────────────────────────────────────────────
const CategoryCard = ({ icon: Icon, label }: { icon: any; label: string }) => (
  <button className="aspect-[4/3] flex flex-col items-center justify-center gap-3 rounded-xl transition-all group bg-studio-bg border border-studio-ui-border/30 hover:border-white/70">
    <Icon
      className="w-10 h-10 text-white/55 group-hover:scale-110 transition-all"
      strokeWidth={1.5}
    />
    <span className="text-sm font-semibold tracking-wide text-white">
      {label}
    </span>
  </button>
);

export default MediaPanel;
