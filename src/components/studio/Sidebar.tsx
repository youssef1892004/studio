"use client";

import React from "react";
import Image from "next/image";
import { useParams } from "next/navigation";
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

interface SidebarItem {
  id: string;
  labelEn: string;
  labelAr: string;
  group: "ai" | "media" | "audio" | "edit";
  icon: React.ElementType;
}

const sidebarItems: SidebarItem[] = [
  // Group 1: AI Studio
  { id: "ai_director", labelEn: "AI Director", labelAr: "المخرج", group: "ai", icon: Wand2 },
  { id: "image", labelEn: "AI Image", labelAr: "توليد صور", group: "ai", icon: ImageIcon },
  { id: "ai_audit", labelEn: "AI Audit", labelAr: "فحص ذكي", group: "ai", icon: Stethoscope },

  // Group 2: Media & Motion
  { id: "media", labelEn: "Media", labelAr: "الوسائط", group: "media", icon: Cloud },
  { id: "motion", labelEn: "Motion", labelAr: "موشن", group: "media", icon: LayoutTemplate },

  // Group 3: Audio, Voice & Captions
  { id: "voice", labelEn: "Voice", labelAr: "تعليق", group: "audio", icon: Mic },
  { id: "transcript", labelEn: "STT / Subs", labelAr: "تفريغ", group: "audio", icon: FileText },
  { id: "audio", labelEn: "SFX & Music", labelAr: "صوتيات", group: "audio", icon: Music },

  // Group 4: Text, FX & Edit
  { id: "text", labelEn: "Text", labelAr: "نصوص", group: "edit", icon: Type },
  { id: "transitions", labelEn: "Transitions", labelAr: "انتقالات", group: "edit", icon: Shuffle },
  { id: "filter", labelEn: "Visual FX", labelAr: "فلاتر", group: "edit", icon: Filter },
  { id: "layers", labelEn: "Layers", labelAr: "طبقات", group: "edit", icon: Layers },
  { id: "properties", labelEn: "Properties", labelAr: "الخصائص", group: "edit", icon: SlidersHorizontal },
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
  const params = useParams();
  const isAr = params?.locale === "ar";

  return (
    <aside
      aria-label={isAr ? "أدوات الاستوديو" : "Studio Tools"}
      className="w-[62px] h-screen bg-[#0e1015] border-r border-[#1f242d] flex flex-col items-center py-2 px-1 gap-0.5 z-20 shrink-0 overflow-y-auto custom-scrollbar"
    >
      <Image
        src="/logo-icon.jpg"
        alt="Muejam"
        width={34}
        height={34}
        className="mb-1.5 mt-1 mix-blend-screen w-8 h-8 rounded-lg shrink-0"
      />

      {sidebarItems.map((item, idx) => {
        const Icon = item.icon;
        const isActive = activeItem === item.id;
        const prevGroup = idx > 0 ? sidebarItems[idx - 1].group : item.group;
        const showDivider = idx > 0 && prevGroup !== item.group;
        const label = isAr ? item.labelAr : item.labelEn;

        return (
          <React.Fragment key={item.id}>
            {showDivider && (
              <div className="w-8 h-px bg-white/10 my-1 shrink-0" aria-hidden="true" />
            )}
            <button
              type="button"
              onClick={() => onItemClick?.(item.id)}
              className={`group w-[54px] h-[44px] shrink-0 rounded-lg flex flex-col items-center justify-center gap-0.5 transition-all duration-150 ${
                isActive
                  ? "bg-[#1b202b] text-white ring-1 ring-[#2563eb]/60 shadow-sm"
                  : "text-[#8b95a5] hover:text-[#e2e8f0] hover:bg-[#181c26]"
              }`}
              title={label}
            >
              <div className="relative flex items-center justify-center">
                <Icon
                  className={`w-[17px] h-[17px] transition-transform duration-150 ${
                    isActive ? "text-[#3b82f6] scale-105" : ""
                  }`}
                  strokeWidth={isActive ? 2.2 : 1.8}
                />
                {item.id === "ai_director" && hasActiveAiJob && (
                  <span className="absolute -top-1 -right-1 flex h-2 w-2">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#3b82f6] opacity-75" />
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-[#3b82f6]" />
                  </span>
                )}
              </div>
              <span
                dir={isAr ? "rtl" : "ltr"}
                className={`text-[9.5px] font-medium leading-none tracking-tight text-center max-w-[52px] overflow-hidden text-ellipsis whitespace-nowrap ${
                  isActive ? "text-white" : "text-[#7c8ba1] group-hover:text-[#cbd5e1]"
                }`}
              >
                {label}
              </span>
            </button>
          </React.Fragment>
        );
      })}

      {/* Compact Sticky Bottom Utility Cluster */}
      <div className="mt-auto flex flex-col items-center gap-1 pt-1.5 pb-1 shrink-0">
        <div className="w-8 h-px bg-white/10 mx-auto mb-0.5" />

        {(onUndo || onRedo) && (
          <div className="flex items-center gap-0.5">
            {onUndo && (
              <button
                type="button"
                onClick={onUndo}
                disabled={!canUndo}
                className="w-6 h-7 flex items-center justify-center text-[#7c8ba1] hover:text-white hover:bg-[#161f2c] rounded transition-colors disabled:opacity-25 disabled:cursor-not-allowed"
                title={isAr ? "تراجع" : "Undo"}
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
            )}
            {onRedo && (
              <button
                type="button"
                onClick={onRedo}
                disabled={!canRedo}
                className="w-6 h-7 flex items-center justify-center text-[#7c8ba1] hover:text-white hover:bg-[#161f2c] rounded transition-colors disabled:opacity-25 disabled:cursor-not-allowed"
                title={isAr ? "إعادة" : "Redo"}
              >
                <Redo2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        <div className="flex items-center gap-0.5">
          {onSave && (
            <button
              type="button"
              onClick={onSave}
              className="w-6 h-7 flex items-center justify-center text-[#7c8ba1] hover:text-white hover:bg-[#161f2c] rounded transition-colors"
              title={isAr ? "حفظ المشروع" : "Save Project"}
            >
              <Save className="w-3.5 h-3.5" />
            </button>
          )}
          {onExportVideo && (
            <button
              type="button"
              onClick={onExportVideo}
              className="w-6 h-7 flex items-center justify-center text-[#00A6FB] hover:bg-[#00A6FB]/15 rounded transition-colors"
              title={isAr ? "تصدير الفيديو" : "Export Video"}
            >
              <Download className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="w-11 h-6 flex items-center justify-center text-rose-400/80 hover:text-rose-300 hover:bg-rose-400/10 rounded transition-colors"
            title={isAr ? "العودة للمشاريع" : "Back to Projects"}
          >
            <LogOut className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </aside>
  );
};

export default StudioSidebar;
