import React, { useState, useEffect } from "react";
import UploadsPanel from "./UploadsPanel";
import GenericGridPanel from "./GenericGridPanel";
import {
  Image as ImageIcon,
  Music,
  FileText,
  Video,
  LayoutTemplate,
  Play,
  ArrowUpRight,
  Layers,
  Clock,
  Loader2,
  Plus,
} from "lucide-react";
import { PersonalTemplateSummary } from "@/lib/templates/types";
import { fetchPersonalTemplates, createProjectFromTemplate } from "@/lib/templates/templates-client";
import toast from "react-hot-toast";
import { useRouter } from "next/navigation";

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
  const router = useRouter();

  // Personal templates inside Studio
  const [personalTemplates, setPersonalTemplates] = useState<PersonalTemplateSummary[]>([]);
  const [isLoadingTemplates, setIsLoadingTemplates] = useState(false);
  const [isUsingTemplateId, setIsUsingTemplateId] = useState<string | null>(null);

  useEffect(() => {
    if (activeTab === "templates") {
      setIsLoadingTemplates(true);
      fetchPersonalTemplates()
        .then((data) => setPersonalTemplates(data))
        .catch((err) => console.warn("Failed to load personal templates in MediaPanel:", err))
        .finally(() => setIsLoadingTemplates(false));
    }
  }, [activeTab]);

  const handleUseTemplate = async (template: PersonalTemplateSummary) => {
    setIsUsingTemplateId(template.id);
    const toastId = toast.loading(`جاري إنشاء مشروع جديد من "${template.name}"...`);
    try {
      const res = await createProjectFromTemplate(template.id);
      toast.success(`تم إنشاء المشروع بنجاح!`, { id: toastId });
      router.push(`/studio/${res.id}`);
    } catch (err: any) {
      console.error("Failed to use template:", err);
      toast.error(err?.message || "فشل إنشاء المشروع من القالب.", { id: toastId });
      setIsUsingTemplateId(null);
    }
  };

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
                "flex-1 py-1.5 text-[15px] font-semibold rounded-lg transition-all flex items-center justify-center gap-1.5",
                activeTab === tab
                  ? "bg-studio-bg text-white shadow-sm"
                  : "bg-transparent border border-transparent text-white/40 hover:text-white/70",
              ].join(" ")}
            >
              {tab === "templates" && <LayoutTemplate className="w-4 h-4 text-[#00A6FB]" />}
              <span>{tab === "templates" ? "القوالب" : tab.charAt(0).toUpperCase() + tab.slice(1)}</span>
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
          <div className="p-4 h-full overflow-y-auto custom-scrollbar space-y-4" dir="rtl">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <LayoutTemplate className="w-4 h-4 text-[#00A6FB]" />
                  <span>قوالبي الشخصية</span>
                </h3>
                <p className="text-[11px] text-white/50">
                  استخدم أي قالب لإنشاء مشروع جديد مع الحفاظ على التوقيتات والمشاهد
                </p>
              </div>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[#00A6FB]/20 text-[#00A6FB]">
                {personalTemplates.length} قوالب
              </span>
            </div>

            {isLoadingTemplates ? (
              <div className="py-12 flex flex-col items-center justify-center space-y-2 text-white/50">
                <Loader2 className="w-6 h-6 animate-spin text-[#00A6FB]" />
                <span className="text-xs">جاري تحميل القوالب...</span>
              </div>
            ) : personalTemplates.length === 0 ? (
              <div className="p-6 text-center rounded-xl bg-studio-bg border border-studio-ui-border/30 space-y-3">
                <LayoutTemplate className="w-8 h-8 text-white/30 mx-auto" />
                <p className="text-xs text-white/60">
                  لم تقم بحفظ أي قوالب بعد. اضغط على زر &quot;حفظ كقالب&quot; في أعلى الشاشة لحفظ هذا المشروع كقالب.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {personalTemplates.map((tpl) => (
                  <div
                    key={tpl.id}
                    className="p-3 rounded-xl bg-studio-bg border border-studio-ui-border/30 hover:border-[#00A6FB]/50 transition-all space-y-2"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-16 h-12 rounded-lg bg-black/60 border border-slate-700 overflow-hidden shrink-0">
                        {tpl.thumbnailUrl ? (
                          <img src={tpl.thumbnailUrl} alt="" className="w-full h-full object-cover" />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center">
                            <Layers className="w-4 h-4 text-slate-500" />
                          </div>
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold text-white truncate">{tpl.name}</div>
                        <div className="text-[10px] text-white/40 flex items-center gap-2 mt-0.5">
                          <span className="font-mono">{tpl.aspectRatio}</span>
                          <span>•</span>
                          <span>{tpl.duration}ث</span>
                          {tpl.slotsCount > 0 && (
                            <>
                              <span>•</span>
                              <span className="text-purple-400">{tpl.slotsCount} خانات</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <button
                      onClick={() => handleUseTemplate(tpl)}
                      disabled={isUsingTemplateId === tpl.id}
                      className="w-full py-1.5 rounded-lg bg-[#00A6FB]/20 hover:bg-[#00A6FB] text-[#00A6FB] hover:text-white text-xs font-bold transition-all flex items-center justify-center gap-1.5 disabled:opacity-50"
                    >
                      {isUsingTemplateId === tpl.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      )}
                      <span>إنشاء مشروع جديد</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default MediaPanel;
