import React from "react";
import Image from "next/image";
import {
  Cloud,
  Type,
  SlidersHorizontal,
  Filter,
  Wand2,
  Music,
  Mic,
  Undo2,
  Redo2,
  LogOut,
  Save,
  Download,
  FileText,
  Layers,
  Stethoscope,
  Image as ImageIcon,
  Shuffle,
  LayoutTemplate,
} from "lucide-react";
import toast from "react-hot-toast";

interface SidebarItem {
  id: string;
  label: string;
  icon: React.ElementType;
}

const sidebarItems: SidebarItem[] = [
  { id: "ai_director", label: "AI Director", icon: Wand2 },
  { id: "motion", label: "Motion", icon: LayoutTemplate },
  { id: "media", label: "Media", icon: Cloud },
  { id: "image", label: "AI Image", icon: ImageIcon },
  { id: "text", label: "Text", icon: Type },
  { id: "transitions", label: "Transitions", icon: Shuffle },
  { id: "voice", label: "Voice", icon: Mic },
  { id: "properties", label: "Properties", icon: SlidersHorizontal },
  { id: "filter", label: "Filter", icon: Filter },
  { id: "audio", label: "Audio", icon: Music },
  { id: "transcript", label: "Transcript", icon: FileText },
  { id: "ai_audit", label: "AI Audit", icon: Stethoscope },
  { id: "layers", label: "Layers", icon: Layers },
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
  hasActiveAiJob?: boolean;
}

const StudioSidebar: React.FC<StudioSidebarProps> = ({
  activeItem = "media",
  onItemClick,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
  onExportVideo,
  onBack,
  onSave,
  hasActiveAiJob = false,
}) => {
  return (
    <div className="w-[60px] h-screen bg-[#0A1C29] flex flex-col items-center py-3 gap-0.5 z-20 shadow-xl shrink-0 overflow-y-auto custom-scrollbar">
      <Image
        src="/logo-icon.jpg"
        alt="Logo"
        width={40}
        height={40}
        className="mb-4 mt-3 mix-blend-screen w-10 h-auto rounded-xl"
      />
      {sidebarItems.map((item) => {
        const Icon = item.icon;
        const isActive = activeItem === item.id;
        const isUnderConstruction = item.id === "ai_voice";

        return (
          <button
            key={item.id}
            onClick={() =>
              isUnderConstruction
                ? toast("تم إيقاف هذه الميزة مؤقتاً للتطوير، قريباً!", {
                  icon: "🚧",
                })
                : onItemClick?.(item.id)
            }
            className={`
                            group w-[58px] h-[64px] rounded-xl flex flex-col items-center justify-center gap-1
                            transition-all duration-150 ease-out
                            ${isActive
                ? "bg-[#1e2d42] text-white"
                : "text-[#6b7a8f] hover:text-[#a8b5c5] hover:bg-[#161f2c]"
              }
                        `}
            title={item.label}
          >
            <div className="relative flex items-center justify-center">
              <Icon
                className={`w-[22px] h-[22px] transition-all duration-150 ${isActive ? "text-white" : ""}`}
                strokeWidth={isActive ? 2.2 : 1.8}
              />
              {item.id === "ai_director" && hasActiveAiJob && (
                <span className="absolute -top-1 -right-1 flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#00B4D8] opacity-75" />
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-[#00B4D8]" />
                </span>
              )}
            </div>
            <span
              className={`text-[10px] font-medium leading-tight text-center ${isActive ? "text-white" : "text-[#6b7a8f] group-hover:text-[#a8b5c5]"}`}
            >
              {item.label}
            </span>
          </button>
        );
      })}

      {/* Bottom Actions */}
      <div className="mt-auto flex flex-col items-center gap-1 pt-2">
        <div className="w-8 h-px bg-[#1a2332] mx-auto my-1" />

        {onUndo && (
          <button
            onClick={onUndo}
            disabled={!canUndo}
            className="w-9 h-9 flex items-center justify-center text-[#6b7a8f] hover:text-white hover:bg-[#161f2c] rounded-lg transition-colors disabled:opacity-25 disabled:cursor-not-allowed"
            title="Undo"
          >
            <Undo2 className="w-4 h-4" />
          </button>
        )}

        {onRedo && (
          <button
            onClick={onRedo}
            disabled={!canRedo}
            className="w-9 h-9 flex items-center justify-center text-[#6b7a8f] hover:text-white hover:bg-[#161f2c] rounded-lg transition-colors disabled:opacity-25 disabled:cursor-not-allowed"
            title="Redo"
          >
            <Redo2 className="w-4 h-4" />
          </button>
        )}

        {onSave && (
          <button
            onClick={onSave}
            className="w-9 h-9 flex items-center justify-center text-[#6b7a8f] hover:text-white hover:bg-[#161f2c] rounded-lg transition-colors"
            title="Save Project"
          >
            <Save className="w-4 h-4" />
          </button>
        )}

        {onExportVideo && (
          <button
            onClick={onExportVideo}
            className="w-9 h-9 flex items-center justify-center text-[#00A6FB] hover:bg-[#00A6FB]/10 rounded-lg transition-colors mt-1"
            title="Export Video"
          >
            <Download className="w-4 h-4" />
          </button>
        )}

        {onBack && (
          <button
            onClick={onBack}
            className="w-9 h-9 flex items-center justify-center text-red-400 hover:bg-red-400/10 rounded-lg transition-colors mt-2"
            title="Exit / Back"
          >
            <LogOut className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
};

export default StudioSidebar;
