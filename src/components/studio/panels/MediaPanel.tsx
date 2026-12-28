import React, { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import UploadsPanel from "./UploadsPanel";
import GenericGridPanel from "./GenericGridPanel";
import {
  LayoutTemplate,
  ArrowUpRight,
  Layers,
  Clock,
  Loader2,
  Eye,
  X,
  Sparkles,
  Search,
  Video,
  Image as ImageIcon,
  Plus,
} from "lucide-react";
import { PersonalTemplateSummary } from "@/lib/templates/types";
import {
  fetchPersonalTemplates,
  createProjectFromTemplate,
} from "@/lib/templates/templates-client";
import toast from "react-hot-toast";
import { useRouter } from "next/navigation";
import type { TimelineItem, StudioBlock } from "@/lib/types";

interface MediaPanelProps {
  project?: any;
  cards?: StudioBlock[];
  videoTrackItems?: TimelineItem[];
  onAssetsUpdated?: (newAssets: any[]) => void;
  onAddAsset?: (file: {
    url: string;
    name?: string;
    text?: string;
    width?: number;
    height?: number;
    duration?: number;
    type: string;
    assetId?: string;
    generationId?: string;
  }) => void;
  onAddVoice?: (assetData: {
    assetId: string;
    generationId: string;
    url: string;
    text: string;
    duration: number;
    voiceName?: string;
  }) => void;
  onPauseTimeline?: () => void;
}

const TABS = ["uploads", "stock", "assets", "templates"] as const;
type Tab = (typeof TABS)[number];

const TAB_LABELS: Record<Tab, { en: string; ar: string }> = {
  uploads: { en: "Uploads", ar: "الرفوعات" },
  stock: { en: "Stock", ar: "مكتبة الستوك" },
  assets: { en: "Assets", ar: "الأصول" },
  templates: { en: "Templates", ar: "القوالب" },
};

const MediaPanel: React.FC<MediaPanelProps> = ({
  project,
  cards = [],
  videoTrackItems = [],
  onAssetsUpdated,
  onAddAsset,
  onAddVoice,
  onPauseTimeline,
}) => {
  const [activeTab, setActiveTab] = useState<Tab>("uploads");
  const router = useRouter();

  // Personal templates inside Studio
  const [personalTemplates, setPersonalTemplates] = useState<
    PersonalTemplateSummary[]
  >([]);
  const [isLoadingTemplates, setIsLoadingTemplates] = useState(false);
  const [isUsingTemplateId, setIsUsingTemplateId] = useState<string | null>(
    null,
  );
  const [previewTemplate, setPreviewTemplate] =
    useState<PersonalTemplateSummary | null>(null);

  // Stock Media browser state (Pixabay video & images via /api/ai/editing/search-assets)
  const [stockQuery, setStockQuery] = useState("");
  const [stockMediaType, setStockMediaType] = useState<"video" | "image">("video");
  const [stockResults, setStockResults] = useState<any[]>([]);
  const [isSearchingStock, setIsSearchingStock] = useState(false);
  const [importingCandidateId, setImportingCandidateId] = useState<string | null>(null);

  const handleSearchStock = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const q = stockQuery.trim();
    if (!q || isSearchingStock) return;
    setIsSearchingStock(true);
    try {
      const token =
        typeof window !== "undefined" ? localStorage.getItem("token") : null;
      const res = await fetch("/api/ai/editing/search-assets", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          suggestionId: `media_panel_${Date.now()}`,
          projectId: project?.id,
          query: {
            queries: [q],
            mediaType: stockMediaType,
            orientation: "horizontal",
          },
          maxCandidates: 8,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "فشل البحث في مكتبة الستوك");
      }
      setStockResults(Array.isArray(data.rankedAssets) ? data.rankedAssets : []);
    } catch (err: any) {
      toast.error(err?.message || "تعذر البحث في مكتبة الستوك");
    } finally {
      setIsSearchingStock(false);
    }
  };

  const handleImportStock = async (candidate: any) => {
    if (!project?.id || importingCandidateId) return;
    const candId = candidate?.item?.id || candidate?.item?.downloadUrl || "cand";
    setImportingCandidateId(candId);
    try {
      const token =
        typeof window !== "undefined" ? localStorage.getItem("token") : null;
      const res = await fetch("/api/ai/editing/import-stock-asset", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          projectId: project.id,
          candidate,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success || !data.url) {
        throw new Error(data.error || "تعذر استيراد العنصر إلى المشروع");
      }
      onAddAsset?.({
        url: data.url,
        name: candidate?.item?.title || stockQuery || `Stock ${data.mediaType}`,
        type: data.mediaType === "video" ? "video" : "image",
        duration: candidate?.item?.duration || 5,
        assetId: data.assetId || undefined,
      });
      if (onAssetsUpdated && project) {
        onAssetsUpdated([
          ...(project.assets || []),
          {
            id: data.assetId,
            url: data.url,
            type: data.mediaType === "video" ? "video" : "image",
            name: candidate?.item?.title || stockQuery,
          },
        ]);
      }
      toast.success("تمت إضافة عنصر الستوك إلى التايم لاين والمشروع");
    } catch (err: any) {
      toast.error(err?.message || "فشل استيراد عنصر الستوك");
    } finally {
      setImportingCandidateId(null);
    }
  };

  useEffect(() => {
    if (activeTab === "templates") {
      setIsLoadingTemplates(true);
      fetchPersonalTemplates()
        .then((data) => setPersonalTemplates(data))
        .catch((err) =>
          console.warn("Failed to load personal templates in MediaPanel:", err),
        )
        .finally(() => setIsLoadingTemplates(false));
    }
  }, [activeTab]);

  const handleUseTemplate = async (template: PersonalTemplateSummary) => {
    setIsUsingTemplateId(template.id);
    const toastId = toast.loading(
      `جاري إنشاء مشروع جديد من "${template.name}"...`,
    );
    try {
      const res = await createProjectFromTemplate(template.id);
      toast.success(`تم إنشاء المشروع بنجاح!`, { id: toastId });
      setPreviewTemplate(null);
      router.push(`/studio/${res.id}`);
    } catch (err: any) {
      console.error("Failed to use template:", err);
      toast.error(err?.message || "فشل إنشاء المشروع من القالب.", {
        id: toastId,
      });
      setIsUsingTemplateId(null);
    }
  };

  return (
    <div className="h-full flex flex-col bg-studio-panel text-white">
      {/* ── Tab Bar (Uploads • Assets • Templates) ── */}
      <div className="px-4 pt-4 pb-3 border-b border-studio-ui-border/30">
        <div className="flex gap-1 p-1 rounded-xl bg-studio-bg/60 border border-white/[0.04]">
          {TABS.map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setActiveTab(tab)}
              className={[
                "flex-1 py-1.5 px-2 text-xs font-semibold rounded-lg transition-all flex items-center justify-center gap-1.5",
                activeTab === tab
                  ? "bg-studio-panel text-white shadow-sm border border-white/10"
                  : "bg-transparent border border-transparent text-white/45 hover:text-white/75",
              ].join(" ")}
            >
              {tab === "templates" && (
                <LayoutTemplate className="w-3.5 h-3.5 text-[#00A6FB]" />
              )}
              <span>{TAB_LABELS[tab].en}</span>
            </button>
          ))}
        </div>
      </div>

      {/* ── Content ── */}
      <div className="flex-1 min-h-0 overflow-hidden relative">
        {activeTab === "uploads" && (
          <div className="h-full min-h-0 flex flex-col p-4">
            <UploadsPanel
              isHeadless={true}
              project={project}
              onAssetsUpdated={onAssetsUpdated}
              onAddAsset={onAddAsset}
              videoTrackItems={videoTrackItems}
              onPauseTimeline={onPauseTimeline}
            />
          </div>
        )}

        {activeTab === "stock" && (
          <div className="h-full flex flex-col p-4 gap-3 overflow-hidden" dir="rtl">
            <form onSubmit={handleSearchStock} className="space-y-2 shrink-0">
              <div className="flex gap-1.5">
                <div className="relative flex-1">
                  <Search className="w-3.5 h-3.5 text-white/40 absolute right-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={stockQuery}
                    onChange={(e) => setStockQuery(e.target.value)}
                    placeholder="ابحث عن فيديو أو صور ستوك (مثلاً: workspace, tech, neon)..."
                    className="w-full pr-8 pl-2.5 py-2 rounded-lg bg-studio-bg border border-white/10 text-xs text-white placeholder:text-white/40 focus:outline-none focus:border-[#00B4D8]/60"
                  />
                </div>
                <button
                  type="submit"
                  disabled={isSearchingStock || !stockQuery.trim()}
                  className="px-3 py-2 rounded-lg bg-[#00B4D8] hover:bg-[#0096c7] disabled:opacity-45 text-xs font-semibold text-white shrink-0"
                >
                  {isSearchingStock ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : "بحث"}
                </button>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setStockMediaType("video")}
                  className={`flex-1 py-1.5 rounded-lg text-[11px] font-medium flex items-center justify-center gap-1 border ${
                    stockMediaType === "video"
                      ? "bg-[#00B4D8]/20 border-[#00B4D8]/50 text-[#38bdf8]"
                      : "bg-studio-bg border-white/10 text-white/60"
                  }`}
                >
                  <Video className="w-3.5 h-3.5" />
                  <span>فيديو ستوك</span>
                </button>
                <button
                  type="button"
                  onClick={() => setStockMediaType("image")}
                  className={`flex-1 py-1.5 rounded-lg text-[11px] font-medium flex items-center justify-center gap-1 border ${
                    stockMediaType === "image"
                      ? "bg-[#00B4D8]/20 border-[#00B4D8]/50 text-[#38bdf8]"
                      : "bg-studio-bg border-white/10 text-white/60"
                  }`}
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>صور ستوك</span>
                </button>
              </div>
            </form>

            <div className="flex-1 overflow-y-auto custom-scrollbar space-y-2">
              {stockResults.length === 0 ? (
                <div className="p-6 text-center rounded-xl bg-studio-bg border border-white/10 space-y-2 text-xs text-white/55">
                  <Video className="w-7 h-7 mx-auto text-[#00B4D8]/70" />
                  <p>ابحث باللغة الإنجليزية أو العربية للعثور على فيديوهات وصور مرخصة وإضافتها مباشرة إلى التايم لاين.</p>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2.5 pb-4">
                  {stockResults.map((cand: any, i: number) => {
                    const item = cand?.item || {};
                    const rawThumb = item.thumbnailUrl || item.previewUrl || "";
                    const thumb = rawThumb
                      ? rawThumb.startsWith("blob:") ||
                        rawThumb.startsWith("data:") ||
                        rawThumb.startsWith("/api/")
                        ? rawThumb
                        : `/api/asset-proxy?url=${encodeURIComponent(rawThumb)}`
                      : "";
                    const cid = item.id || item.downloadUrl || String(i);
                    const isBusy = importingCandidateId === cid;
                    return (
                      <div
                        key={cid}
                        className="rounded-xl bg-studio-bg border border-white/10 overflow-hidden flex flex-col"
                      >
                        <div className="aspect-video bg-black/50 relative overflow-hidden">
                          {thumb ? (
                            <img
                              src={thumb}
                              alt={item.title || "Stock"}
                              className="w-full h-full object-cover"
                              loading="lazy"
                              onError={(e) => {
                                e.currentTarget.style.display = "none";
                              }}
                            />
                          ) : null}
                          {item.duration ? (
                            <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-black/75 text-[10px] font-mono text-white">
                              {Math.round(item.duration)}s
                            </span>
                          ) : null}
                        </div>
                        <div className="p-2 flex items-center justify-between gap-1.5">
                          <span className="text-[10px] text-white/75 truncate">{item.title || "Stock Media"}</span>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleImportStock(cand)}
                            className="px-2 py-1 rounded bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-500/40 text-emerald-300 text-[10px] font-semibold flex items-center gap-1 shrink-0 disabled:opacity-50"
                          >
                            {isBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Plus className="w-3 h-3" />}
                            <span>إضافة</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === "assets" && (
          <div className="h-full min-h-0 flex flex-col">
            <GenericGridPanel
              title="Assets"
              description="أصول المشروع مصنفة حسب النوع"
              itemName="asset"
              projectId={project?.id}
              project={project}
              cards={cards}
              videoTrackItems={videoTrackItems}
              onAddAsset={onAddAsset}
              onAddVoice={onAddVoice}
              onPauseTimeline={onPauseTimeline}
            />
          </div>
        )}

        {activeTab === "templates" && (
          <div
            className="p-4 h-full overflow-y-auto custom-scrollbar space-y-4"
            dir="rtl"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <LayoutTemplate className="w-4 h-4 text-[#00A6FB]" />
                  <span>قوالبي الشخصية</span>
                </h3>
                <p className="text-[11px] text-white/50">
                  عاين أي قالب أو طبّقه لإنشاء مشروع جديد مع الحفاظ على التوقيتات والمشاهد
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
                <p className="text-xs text-white/60 leading-relaxed">
                  لم تقم بحفظ أي قوالب بعد. يمكنك حفظ أي مشروع كقالب من قائمة إعدادات المشروع في الشريط العلوي.
                </p>
              </div>
            ) : (
              <div className="space-y-3 pb-12">
                {personalTemplates.map((tpl) => (
                  <div
                    key={tpl.id}
                    onClick={() => setPreviewTemplate(tpl)}
                    className="p-3 rounded-xl bg-studio-bg border border-studio-ui-border/30 hover:border-[#00A6FB]/50 transition-all space-y-2.5 cursor-pointer group"
                    title="انقر لمعاينة تفاصيل القالب"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-16 h-12 rounded-lg bg-black/60 border border-slate-700 overflow-hidden shrink-0 relative">
                        {tpl.thumbnailUrl ? (
                          <img
                            src={tpl.thumbnailUrl}
                            alt={tpl.name}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center">
                            <Layers className="w-4 h-4 text-slate-500" />
                          </div>
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold text-white truncate">
                          {tpl.name}
                        </div>
                        <div className="text-[10px] text-white/45 flex flex-wrap items-center gap-1.5 mt-0.5">
                          <span className="font-mono px-1.5 py-0.2 rounded bg-white/5">
                            {tpl.aspectRatio}
                          </span>
                          <span>•</span>
                          <span className="font-mono">{tpl.duration}ث</span>
                          {tpl.slotsCount > 0 && (
                            <>
                              <span>•</span>
                              <span className="text-sky-400">
                                {tpl.slotsCount} خانات قابلة للاستبدال
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setPreviewTemplate(tpl);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-white/80 hover:text-white text-xs font-medium transition-colors flex items-center justify-center gap-1.5"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>معاينة</span>
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleUseTemplate(tpl);
                        }}
                        disabled={isUsingTemplateId === tpl.id}
                        className="flex-1 py-1.5 rounded-lg bg-[#00A6FB]/20 hover:bg-[#00A6FB] text-[#00A6FB] hover:text-white text-xs font-bold transition-all flex items-center justify-center gap-1.5 disabled:opacity-50"
                      >
                        {isUsingTemplateId === tpl.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        )}
                        <span>تطبيق القالب</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* ── Template Preview Modal (Separates Previewing vs Applying a Template) ── */}
      {previewTemplate &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[10000] bg-black/80 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-150"
            onClick={() => setPreviewTemplate(null)}
            dir="rtl"
          >
            <div
              className="w-full max-w-lg bg-[#11131a] border border-white/10 rounded-2xl shadow-2xl overflow-hidden flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/[0.08] bg-[#161922]">
                <div className="flex items-center gap-2 min-w-0">
                  <LayoutTemplate className="w-4 h-4 text-[#00A6FB] shrink-0" />
                  <h3 className="text-sm font-bold text-white truncate">
                    معاينة القالب: {previewTemplate.name}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setPreviewTemplate(null)}
                  className="w-8 h-8 rounded-lg bg-white/5 hover:bg-white/10 text-gray-400 hover:text-white flex items-center justify-center transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 space-y-4">
                <div className="w-full aspect-video rounded-xl bg-[#0a0c10] border border-white/[0.07] overflow-hidden flex items-center justify-center">
                  {previewTemplate.thumbnailUrl ? (
                    <img
                      src={previewTemplate.thumbnailUrl}
                      alt={previewTemplate.name}
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <div className="flex flex-col items-center gap-2 text-white/30">
                      <Layers className="w-10 h-10" />
                      <span className="text-xs">معاينة هيكل القالب</span>
                    </div>
                  )}
                </div>

                {previewTemplate.description && (
                  <p className="text-xs text-gray-300 leading-relaxed bg-white/[0.03] border border-white/[0.06] rounded-xl p-3">
                    {previewTemplate.description}
                  </p>
                )}

                <div className="grid grid-cols-3 gap-2.5 text-center">
                  <div className="p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                    <span className="block text-[10px] text-gray-400">
                      أبعاد العرض
                    </span>
                    <span className="text-xs font-mono font-bold text-white mt-0.5 block">
                      {previewTemplate.aspectRatio}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                    <span className="block text-[10px] text-gray-400">
                      المدة الزمنية
                    </span>
                    <span className="text-xs font-mono font-bold text-white mt-0.5 block">
                      {previewTemplate.duration} ثانية
                    </span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                    <span className="block text-[10px] text-gray-400">
                      خانات الاستبدال
                    </span>
                    <span className="text-xs font-mono font-bold text-sky-300 mt-0.5 block">
                      {previewTemplate.slotsCount || 0} خانات
                    </span>
                  </div>
                </div>
              </div>

              <div className="px-5 py-3.5 bg-[#161922] border-t border-white/[0.08] flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPreviewTemplate(null)}
                  className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-gray-300 text-xs font-medium transition-colors"
                >
                  إغلاق
                </button>
                <button
                  type="button"
                  disabled={isUsingTemplateId === previewTemplate.id}
                  onClick={() => handleUseTemplate(previewTemplate)}
                  className="px-4 py-2 rounded-xl bg-[#00A6FB] hover:bg-[#00A6FB]/90 text-white text-xs font-bold flex items-center gap-1.5 shadow-lg shadow-[#00A6FB]/25 transition-all disabled:opacity-50"
                >
                  {isUsingTemplateId === previewTemplate.id ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Sparkles className="w-4 h-4" />
                  )}
                  <span>إنشاء مشروع جديد من هذا القالب</span>
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
};

export default MediaPanel;
