import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
  Folder,
  Film,
  Image as ImageIcon,
  Music,
  Mic,
  Plus,
  ArrowLeft,
  Trash2,
  Search,
  Eye,
  UploadCloud,
  Loader2,
  Sparkles,
  RefreshCw,
} from "lucide-react";
import { executeGraphQL, DELETE_ASSET } from "../../../lib/graphql";
import { getS3BaseUrl } from "../../../lib/s3-url-action";
import { uploadFileDirectToWasabi } from "@/lib/direct-upload-client";
import toast from "react-hot-toast";
import { useVideoThumbnail } from "../hooks/useVideoThumbnail";
import {
  MediaPreviewModal,
  PreviewableMediaAsset,
  rememberUploadedAssetMeta,
  getRememberedAssetMeta,
  isUuidLikeFilename,
} from "./MediaPreviewModal";
import { resolvePlayableMediaUrl } from "@/components/studio/preview/VideoLayerRenderer";
import {
  listLocalMediaByProject,
  LOCAL_MEDIA_UPDATED_EVENT,
} from "@/lib/local-media-store";
import type { TimelineItem, StudioBlock } from "@/lib/types";
import { useProjectAssetIntelligence } from "@/lib/director/asset-intelligence-manager";

export interface GridAssetItem {
  id: string;
  name: string;
  type: "video" | "image" | "audio" | "voice";
  url?: string;
  localUrl?: string;
  rawKey?: string;
  size?: number;
  duration?: number;
  width?: number;
  height?: number;
  text?: string;
  voiceName?: string;
  generationId?: string;
  isLegacyBlock?: boolean;
  localMediaId?: string;
  storageMode?: "local" | "cloud";
}

interface GenericGridPanelProps {
  title: string;
  description: string;
  itemName: string;
  items?: GridAssetItem[];
  projectId?: string;
  project?: any;
  cards?: StudioBlock[];
  videoTrackItems?: TimelineItem[];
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
    localMediaId?: string;
    storageMode?: "local" | "cloud";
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

interface FolderItem {
  id: "videos" | "images" | "audio" | "legacy" | string;
  name: string;
  subtitle: string;
  type: "video" | "image" | "audio" | "voice";
}

const DEFAULT_FOLDERS: FolderItem[] = [
  { id: "videos", name: "Videos", subtitle: "الفيديوهات", type: "video" },
  { id: "images", name: "Images", subtitle: "الصور", type: "image" },
  { id: "audio", name: "Audio", subtitle: "الصوتيات", type: "audio" },
  { id: "legacy", name: "Legacy Voices", subtitle: "الأصوات المسجلة", type: "voice" },
];

const GridVideoThumbnail: React.FC<{ url: string; name: string }> = ({
  url,
  name,
}) => {
  const thumbUrl = useVideoThumbnail(url);
  if (thumbUrl) {
    return (
      <img
        src={thumbUrl}
        alt={name}
        className="w-full h-full object-cover"
      />
    );
  }
  return (
    <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 bg-gradient-to-br from-blue-500/10 to-slate-900">
      <Film className="w-8 h-8 text-blue-400/50" />
      <span className="text-[10px] text-white/40 font-mono">VIDEO</span>
    </div>
  );
};

const GenericGridPanel: React.FC<GenericGridPanelProps> = ({
  title,
  description,
  items: initialItems = [],
  projectId,
  project,
  cards = [],
  videoTrackItems = [],
  onAddAsset,
  onAddVoice,
  onPauseTimeline,
}) => {
  const [activeFolderId, setActiveFolderId] = useState<string | null>(null);
  const [dbItems, setDbItems] = useState<GridAssetItem[]>([]);
  const [localItems, setLocalItems] = useState<GridAssetItem[]>([]);
  const [isLoadingAssets, setIsLoadingAssets] = useState(false);
  const [s3Base, setS3Base] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState("");
  const [previewAsset, setPreviewAsset] = useState<GridAssetItem | null>(null);
  const [isQuickUploading, setIsQuickUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const effectiveProjectId = projectId || project?.id;

  const {
    analyses: assetVisionAnalyses,
    enqueueAsset,
    syncAndBackfillProjectAssets,
    retryAsset,
  } = useProjectAssetIntelligence(effectiveProjectId || "");

  useEffect(() => {
    getS3BaseUrl().then((url: string) => setS3Base(url));
  }, []);

  const resolveFullUrl = useCallback(
    (rawUrl?: string) => {
      if (!rawUrl || typeof rawUrl !== "string") return "";
      if (rawUrl.startsWith("http") || rawUrl.startsWith("blob:")) {
        return rawUrl;
      }
      if (!s3Base) return rawUrl;
      return `${s3Base}/${rawUrl.replace(/^\/+/, "")}`;
    },
    [s3Base],
  );

  const fetchLocalAssets = useCallback(async () => {
    const pid = effectiveProjectId || "temp";
    try {
      const items = await listLocalMediaByProject(pid);
      const mapped: GridAssetItem[] = items.map((item) => {
        const mime = (item.type || "").toLowerCase();
        const type: GridAssetItem["type"] = mime.startsWith("video")
          ? "video"
          : mime.startsWith("audio")
            ? "audio"
            : "image";
        return {
          id: item.id,
          name: item.name,
          type,
          url: item.localUrl,
          localUrl: item.localUrl,
          rawKey: item.localUrl,
          size: item.size,
          width: item.width,
          height: item.height,
          duration: item.duration,
          localMediaId: item.id,
          storageMode: "local",
        };
      });
      setLocalItems(mapped);
    } catch (e) {
      console.error("Failed to fetch local assets in GenericGridPanel", e);
    }
  }, [effectiveProjectId]);

  const fetchAssets = useCallback(async () => {
    if (!effectiveProjectId) return;
    setIsLoadingAssets(true);
    try {
      const { executeGraphQL: execGql, GET_ASSETS } = await import(
        "../../../lib/graphql"
      );
      const data = await execGql<any>({
        query: GET_ASSETS,
        variables: { project_id: effectiveProjectId },
      });
      if (data.data?.Voice_Studio_Asset) {
        const mapped: GridAssetItem[] = data.data.Voice_Studio_Asset.map(
          (a: any) => {
            const imageRaw =
              a.image_url && a.image_url.length > 0 ? a.image_url : null;
            const videoRaw =
              a.video_url && a.video_url.length > 0 ? a.video_url : null;
            const voiceRaw =
              a.voice_url && a.voice_url.length > 0 ? a.voice_url : null;
            let type: GridAssetItem["type"] = "image";
            let rawUrl: any = null;
            if (videoRaw) {
              type = "video";
              rawUrl = videoRaw;
            } else if (voiceRaw) {
              type = "audio";
              rawUrl = voiceRaw;
            } else {
              type = "image";
              rawUrl = imageRaw;
            }
            if (Array.isArray(rawUrl)) rawUrl = rawUrl[0];
            const rawStr = typeof rawUrl === "string" ? rawUrl : "";
            const resolved = resolveFullUrl(rawStr);
            const remembered =
              getRememberedAssetMeta({ id: a.id, url: resolved }) ||
              getRememberedAssetMeta({ id: a.id, url: rawStr });
            const decodedFileName = rawStr
              ? decodeURIComponent(rawStr.split("/").pop()?.split("?")[0] || "Asset")
              : "Asset";
            const resolvedName =
              (a.name && !isUuidLikeFilename(a.name) ? a.name : undefined) ||
              remembered?.name ||
              a.name ||
              decodedFileName;
            return {
              id: a.id,
              name: resolvedName,
              type,
              url: resolved,
              localUrl: remembered?.localUrl,
              rawKey: rawStr,
              size: remembered?.size,
              width: remembered?.width,
              height: remembered?.height,
              duration: remembered?.duration,
              storageMode: "cloud" as const,
            };
          },
        ).filter((item: GridAssetItem) => Boolean(item.url));
        setDbItems(mapped);
      }
    } catch (e) {
      console.error("Failed to fetch assets in GenericGridPanel", e);
    } finally {
      setIsLoadingAssets(false);
    }
  }, [effectiveProjectId, resolveFullUrl]);

  useEffect(() => {
    fetchAssets();
    fetchLocalAssets();
    const handleRefresh = () => {
      fetchAssets();
      fetchLocalAssets();
    };
    const handleLocalRefresh = () => fetchLocalAssets();
    window.addEventListener("project-assets-updated", handleRefresh);
    window.addEventListener(LOCAL_MEDIA_UPDATED_EVENT, handleLocalRefresh);
    return () => {
      window.removeEventListener("project-assets-updated", handleRefresh);
      window.removeEventListener(LOCAL_MEDIA_UPDATED_EVENT, handleLocalRefresh);
    };
  }, [fetchAssets, fetchLocalAssets]);

  // Also include fallback project.image_url items if not already in dbItems
  const fallbackProjectItems = useMemo<GridAssetItem[]>(() => {
    const rawList = Array.isArray(project?.image_url) ? project.image_url : [];
    return rawList
      .map((item: any, idx: number) => {
        const rawUrl = typeof item === "string" ? item : item?.url || "";
        if (!rawUrl) return null;
        const fullUrl = resolveFullUrl(rawUrl);
        const name =
          (typeof item === "object" && item?.name) ||
          decodeURIComponent(rawUrl.split("/").pop()?.split("?")[0] || `Asset ${idx + 1}`);
        const type: GridAssetItem["type"] =
          (typeof item === "object" && item?.type) ||
          (/\.(mp4|mov|webm|mkv)(\?|$)/i.test(rawUrl)
            ? "video"
            : /\.(mp3|wav|ogg|m4a|aac)(\?|$)/i.test(rawUrl)
              ? "audio"
              : "image");
        return {
          id: (typeof item === "object" && item?.id) || rawUrl,
          name,
          type,
          url: fullUrl,
          rawKey: rawUrl,
        } as GridAssetItem;
      })
      .filter(Boolean) as GridAssetItem[];
  }, [project?.image_url, resolveFullUrl]);

  // Extract Legacy Voices from project cards / blocks (StudioBlock[] with s3_url or audioUrl)
  const legacyVoiceItems = useMemo<GridAssetItem[]>(() => {
    const sourceBlocks: any[] =
      Array.isArray(cards) && cards.length > 0
        ? cards
        : Array.isArray(project?.blocks)
          ? project.blocks
          : [];

    const results: GridAssetItem[] = [];
    const seenUrls = new Set<string>();

    sourceBlocks.forEach((block: any, index: number) => {
      const rawAudioUrl = block?.s3_url || block?.audioUrl || block?.voice_url || "";
      if (!rawAudioUrl || typeof rawAudioUrl !== "string") return;
      const fullUrl = resolveFullUrl(rawAudioUrl);
      if (!fullUrl || seenUrls.has(fullUrl)) return;
      seenUrls.add(fullUrl);

      const textSnippet =
        typeof block.content === "string" && block.content.trim().length > 0
          ? block.content.trim()
          : typeof block.text === "string" && block.text.trim().length > 0
            ? block.text.trim()
            : `تسجيل صوتي #${index + 1}`;

      results.push({
        id: block.id || `legacy-voice-${index}`,
        name: textSnippet.slice(0, 48),
        type: "voice",
        url: fullUrl,
        rawKey: rawAudioUrl,
        duration: typeof block.duration === "number" && block.duration > 0 ? block.duration : undefined,
        text: textSnippet,
        voiceName: block.voice || block.provider || undefined,
        generationId: block.id,
        isLegacyBlock: true,
      });
    });

    return results;
  }, [cards, project?.blocks, resolveFullUrl]);

  // Merge deduplicated standard assets (local IndexedDB + DB + fallback + initial)
  const allStandardAssets = useMemo<GridAssetItem[]>(() => {
    const combined = [...localItems, ...initialItems, ...dbItems, ...fallbackProjectItems];
    const uniqueByUrl = new Map<string, GridAssetItem>();
    for (const item of combined) {
      const key = item.url || item.id;
      if (!key) continue;
      if (!uniqueByUrl.has(key)) {
        uniqueByUrl.set(key, item);
      }
    }
    return Array.from(uniqueByUrl.values());
  }, [localItems, initialItems, dbItems, fallbackProjectItems]);

  // Automatic Vision Intelligence Backfill for Project Images in Assets Library
  useEffect(() => {
    if (!effectiveProjectId || allStandardAssets.length === 0) return;
    const token = typeof window !== "undefined" ? localStorage.getItem("token") : null;
    const imageDescriptors = allStandardAssets
      .filter((item) => item.type === "image" && item.url && !item.url.startsWith("blob:"))
      .map((item) => ({
        assetId: item.id,
        assetUrl: item.url!,
        assetName: item.name,
      }));
    if (imageDescriptors.length > 0) {
      syncAndBackfillProjectAssets({
        projectId: effectiveProjectId,
        assets: imageDescriptors,
        token,
      });
    }
  }, [effectiveProjectId, allStandardAssets, syncAndBackfillProjectAssets]);

  const getFolderAssets = useCallback(
    (folderId: string): GridAssetItem[] => {
      if (folderId === "legacy") {
        // Combine legacy block voice recordings + any audio assets if needed
        return legacyVoiceItems;
      }
      const folder = DEFAULT_FOLDERS.find((f) => f.id === folderId);
      if (!folder) return [];
      return allStandardAssets.filter((item) => item.type === folder.type);
    },
    [allStandardAssets, legacyVoiceItems],
  );

  const activeFolder = DEFAULT_FOLDERS.find((f) => f.id === activeFolderId);

  const displayedAssets = useMemo(() => {
    const baseList = activeFolderId ? getFolderAssets(activeFolderId) : [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return baseList;
    return baseList.filter(
      (a) =>
        a.name.toLowerCase().includes(q) ||
        (a.text && a.text.toLowerCase().includes(q)) ||
        (a.voiceName && a.voiceName.toLowerCase().includes(q)),
    );
  }, [activeFolderId, getFolderAssets, searchQuery]);

  // Count how many Timeline clips currently reference this asset
  const getTimelineUsageCount = useCallback(
    (asset: GridAssetItem) => {
      if (!videoTrackItems || videoTrackItems.length === 0) return 0;
      return videoTrackItems.filter((clip) => {
        const clipUrl = clip.url || clip.audioUrl || clip.content || "";
        if (!clipUrl) return false;
        if (asset.url && clipUrl === asset.url) return true;
        if (asset.rawKey && (clipUrl === asset.rawKey || clipUrl.endsWith(asset.rawKey))) {
          return true;
        }
        return false;
      }).length;
    },
    [videoTrackItems],
  );

  const handleDelete = async (item: GridAssetItem) => {
    if (item.isLegacyBlock) {
      toast.error("الأصوات المسجلة مرتبطة ببطاقات النص ولا يتم حذفها من هنا.");
      return;
    }
    const usageCount = getTimelineUsageCount(item);
    const confirmMsg =
      usageCount > 0
        ? `تنبيه: هذا الأصل مستخدم حالياً في التايم لاين (${usageCount} مقطع).\nهل تريد حذفه من مكتبة الأصول؟`
        : "هل أنت متأكد من حذف هذا الأصل من المكتبة؟";

    if (!confirm(confirmMsg)) return;
    const toastId = toast.loading("جاري الحذف...");
    try {
      await executeGraphQL({ query: DELETE_ASSET, variables: { id: item.id } });
      setDbItems((prev) => prev.filter((i) => i.id !== item.id));
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("project-assets-updated"));
      }
      toast.success("تم حذف الأصل بنجاح", { id: toastId });
    } catch (e: any) {
      toast.error("فشل الحذف: " + (e.message || "خطأ غير معروف"), {
        id: toastId,
      });
    }
  };

  const handleAddItemToTimeline = useCallback(
    (item: GridAssetItem) => {
      if (!item.url) return;

      if (item.type === "voice" && onAddVoice) {
        onAddVoice({
          assetId: item.id,
          generationId: item.generationId || item.id,
          url: item.url,
          text: item.text || item.name,
          duration: item.duration && item.duration > 0 ? item.duration : 5,
          voiceName: item.voiceName,
        });
        return;
      }

      if (onAddAsset) {
        if (item.type === "image" && (!item.width || !item.height)) {
          const img = new Image();
          img.src = resolvePlayableMediaUrl(item.url, item.localUrl) || item.url;
          img.onload = () =>
            onAddAsset({
              url: item.url!,
              name: item.name,
              type: "image",
              width: img.naturalWidth,
              height: img.naturalHeight,
            });
          img.onerror = () =>
            onAddAsset({
              url: item.url!,
              name: item.name,
              type: "image",
            });
          return;
        }

        onAddAsset({
          url: item.url,
          name: item.name,
          text: item.text,
          type: item.type,
          width: item.width,
          height: item.height,
          duration: item.duration,
          assetId: item.id,
          generationId: item.generationId,
        });
      }
    },
    [onAddAsset, onAddVoice],
  );

  // Quick Upload from inside Assets tab header (+) button
  const handleQuickUploadFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    if (files.length === 0) return;

    setIsQuickUploading(true);
    const toastId = toast.loading(
      files.length === 1
        ? `جاري رفع "${files[0].name}"...`
        : `جاري رفع ${files.length} ملفات...`,
    );

    try {
      await Promise.all(
        files.map(async (file) => {
          const token = typeof window !== "undefined" ? localStorage.getItem("token") : null;
          const uploaded = await uploadFileDirectToWasabi({
            file,
            projectId: effectiveProjectId || "temp",
            token,
          });
          rememberUploadedAssetMeta(
            { id: uploaded?.id, url: uploaded?.url },
            { name: file.name, size: file.size },
          );
          if (
            effectiveProjectId &&
            uploaded?.url &&
            (file.type.startsWith("image/") || /\.(png|jpg|jpeg|webp|gif)$/i.test(file.name))
          ) {
            const token = typeof window !== "undefined" ? localStorage.getItem("token") : null;
            enqueueAsset({
              projectId: effectiveProjectId,
              asset: {
                assetId: uploaded.id || uploaded.url,
                assetUrl: resolveFullUrl(uploaded.url),
                assetName: file.name,
              },
              token,
            });
          }
          return uploaded;
        }),
      );

      toast.success("تم رفع الملفات وإضافتها للأصول", { id: toastId });
      await fetchAssets();
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("project-assets-updated"));
      }
    } catch (err: any) {
      toast.error(err?.message || "تعذر رفع الملف", { id: toastId });
    } finally {
      setIsQuickUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const folderIconClass = (type: string) => {
    if (type === "video") return "text-blue-400";
    if (type === "image") return "text-emerald-400";
    if (type === "audio") return "text-amber-400";
    return "text-sky-400";
  };

  const acceptByActiveFolder =
    activeFolder?.type === "video"
      ? "video/*"
      : activeFolder?.type === "image"
        ? "image/*"
        : activeFolder?.type === "audio"
          ? "audio/*"
          : "image/*,video/*,audio/*";

  return (
    <div className="h-full flex flex-col p-5 space-y-5 overflow-y-auto custom-scrollbar bg-studio-panel text-white">
      {/* Hidden Quick File Input */}
      <input
        ref={fileInputRef}
        type="file"
        accept={acceptByActiveFolder}
        multiple
        onChange={handleQuickUploadFiles}
        className="hidden"
      />

      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-3 min-w-0">
          {activeFolder && (
            <button
              type="button"
              onClick={() => {
                setActiveFolderId(null);
                setSearchQuery("");
              }}
              className="p-2 rounded-lg border border-studio-ui-border bg-studio-bg hover:bg-white/5 transition-colors shrink-0"
              title="العودة إلى المجلدات"
            >
              <ArrowLeft className="w-4 h-4 text-white" />
            </button>
          )}
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-white truncate">
              {activeFolder ? `${activeFolder.name} • ${activeFolder.subtitle}` : title}
            </h2>
            <p className="text-xs text-white/50 truncate">
              {activeFolder
                ? `${displayedAssets.length} عنصر (${displayedAssets.length} items)`
                : description}
            </p>
          </div>
        </div>

        {activeFolderId !== "legacy" && (
          <button
            type="button"
            disabled={isQuickUploading}
            onClick={() => fileInputRef.current?.click()}
            className="px-3 py-2 rounded-xl bg-blue-600/15 hover:bg-blue-600/25 border border-blue-500/30 text-blue-300 text-xs font-semibold flex items-center gap-1.5 transition-colors shrink-0"
            title="رفع ملف جديد إلى الأصول"
          >
            {isQuickUploading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <UploadCloud className="w-4 h-4" />
            )}
            <span>رفع أصل</span>
          </button>
        )}
      </div>

      {/* Folders View */}
      {!activeFolderId && (
        <div className="grid grid-cols-2 gap-3.5">
          {DEFAULT_FOLDERS.map((folder) => {
            const count = getFolderAssets(folder.id).length;
            return (
              <div
                key={folder.id}
                onClick={() => setActiveFolderId(folder.id)}
                className="group p-4 rounded-xl transition-all cursor-pointer flex flex-col items-center justify-center gap-2.5 aspect-square bg-studio-bg border border-studio-ui-border hover:border-blue-500/50 hover:bg-white/[0.02]"
              >
                <div className="w-12 h-12 rounded-2xl bg-white/[0.03] border border-white/[0.06] flex items-center justify-center group-hover:scale-105 transition-transform">
                  {folder.type === "video" && (
                    <Film
                      className={`w-7 h-7 ${folderIconClass("video")}`}
                      strokeWidth={1.6}
                    />
                  )}
                  {folder.type === "image" && (
                    <ImageIcon
                      className={`w-7 h-7 ${folderIconClass("image")}`}
                      strokeWidth={1.6}
                    />
                  )}
                  {folder.type === "audio" && (
                    <Music
                      className={`w-7 h-7 ${folderIconClass("audio")}`}
                      strokeWidth={1.6}
                    />
                  )}
                  {folder.type === "voice" && (
                    <Mic
                      className={`w-7 h-7 ${folderIconClass("voice")}`}
                      strokeWidth={1.6}
                    />
                  )}
                </div>
                <div className="text-center">
                  <span className="block font-semibold text-white text-sm tracking-wide">
                    {folder.name}
                  </span>
                  <span className="block text-[11px] text-white/50">
                    {folder.subtitle}
                  </span>
                </div>
                <span className="px-2.5 py-0.5 rounded-full bg-white/[0.04] border border-white/[0.06] text-[11px] text-white/60 font-mono">
                  {count} items
                </span>
              </div>
            );
          })}
        </div>
      )}

      {/* Assets Inside Selected Folder */}
      {activeFolderId && (
        <div className="space-y-4">
          {/* Search Input */}
          <div className="relative">
            <Search className="w-4 h-4 text-white/40 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ابحث بالاسم أو النص..."
              className="w-full bg-studio-bg border border-studio-ui-border rounded-xl pr-9 pl-3 py-2 text-xs text-white placeholder:text-white/35 focus:outline-none focus:border-blue-500/50"
            />
          </div>

          {displayedAssets.length === 0 ? (
            isLoadingAssets ? (
              <div className="flex flex-col items-center justify-center py-14 text-white/55 text-center border border-white/[0.06] rounded-2xl p-6">
                <Loader2 className="w-7 h-7 mb-2.5 animate-spin text-[#00B4D8]" />
                <p className="text-xs font-medium text-white/70">
                  جاري تحميل الأصول...
                </p>
              </div>
            ) : (
            <div className="flex flex-col items-center justify-center py-14 text-white/35 text-center border border-dashed border-white/[0.07] rounded-2xl p-6">
              <Folder className="w-11 h-11 mb-3 opacity-25" />
              <p className="text-sm font-medium text-white/60">
                {searchQuery
                  ? "لا توجد نتائج مطابقة للبحث"
                  : "لا توجد أصول في هذا المجلد حالياً"}
              </p>
              {!searchQuery && activeFolderId !== "legacy" && (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="mt-3 px-3.5 py-1.5 rounded-lg bg-blue-600/20 hover:bg-blue-600/30 text-blue-300 text-xs font-medium transition-colors"
                >
                  + رفع ملف الآن
                </button>
              )}
            </div>
            )
          ) : (
            <div className="grid grid-cols-2 gap-3.5 pb-16">
              {displayedAssets.map((item, i) => {
                const dragKind =
                  item.type === "video"
                    ? "video"
                    : item.type === "image"
                      ? "image"
                      : "audio";
                return (
                  <div
                    key={item.id || i}
                    draggable={!!item.url}
                    onDragStart={(e) => {
                      if (!item.url) {
                        e.preventDefault();
                        return;
                      }
                      const payload = JSON.stringify({
                        action: "add",
                        id: item.id,
                        name: item.name,
                        type: item.type === "voice" ? "audio" : item.type,
                        url: item.url,
                        duration: item.duration,
                        width: item.width,
                        height: item.height,
                      });
                      e.dataTransfer.setData("application/json", payload);
                      e.dataTransfer.setData("text/plain", payload);
                      e.dataTransfer.setData(
                        `application/x-muejam-media-${dragKind}`,
                        dragKind,
                      );
                      e.dataTransfer.effectAllowed = "copy";
                    }}
                    onClick={() => {
                      // Click opens rich preview modal (never auto-inserts into Timeline)
                      if (!item.url) return;
                      setPreviewAsset(item);
                    }}
                    className="group relative aspect-square rounded-xl overflow-hidden transition-all cursor-pointer bg-studio-bg border border-studio-ui-border hover:border-blue-500/60 shadow-sm"
                    title="انقر للمعاينة • اسحب أو اضغط + للإضافة إلى التايم لاين"
                  >
                    {item.type === "image" && item.url ? (
                      <img
                        src={
                          resolvePlayableMediaUrl(item.url, item.localUrl) ||
                          `/api/asset-proxy?url=${encodeURIComponent(item.url)}`
                        }
                        alt={item.name}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                        onError={(e) => {
                          e.currentTarget.style.display = "none";
                        }}
                      />
                    ) : item.type === "video" && item.url ? (
                      <GridVideoThumbnail url={item.url} name={item.name} />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center p-3 text-center gap-2 bg-gradient-to-br from-sky-500/10 via-studio-bg to-blue-500/10">
                        {item.type === "voice" ? (
                          <Mic className="w-8 h-8 text-sky-400/80" />
                        ) : (
                          <Music className="w-8 h-8 text-amber-400/80" />
                        )}
                        <span className="text-[11px] text-white/75 line-clamp-2 leading-snug px-1">
                          {item.text || item.name}
                        </span>
                        {item.duration && item.duration > 0 && (
                          <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-black/40 text-sky-300">
                            {Math.round(item.duration * 10) / 10}s
                          </span>
                        )}
                      </div>
                    )}

                    {/* Top-left Vision Analysis Status Badge for Images */}
                    {item.type === "image" && (() => {
                      const vision = assetVisionAnalyses[item.id];
                      if (!vision) return null;
                      if (vision.status === "pending") {
                        return (
                          <div className="absolute top-2 left-2 z-10 px-2 py-0.5 rounded-md bg-black/75 border border-amber-500/30 text-[10px] text-amber-300 backdrop-blur-sm">
                            بانتظار التحليل
                          </div>
                        );
                      }
                      if (vision.status === "analyzing") {
                        return (
                          <div className="absolute top-2 left-2 z-10 px-2 py-0.5 rounded-md bg-black/75 border border-blue-500/40 text-[10px] text-blue-300 backdrop-blur-sm flex items-center gap-1">
                            <Loader2 className="w-2.5 h-2.5 animate-spin" />
                            <span>جارٍ التحليل</span>
                          </div>
                        );
                      }
                      if (vision.status === "completed") {
                        const roleAr =
                          vision.detectedRole === "logo"
                            ? "شعار"
                            : vision.detectedRole === "product" || vision.detectedRole === "product_image"
                              ? "منتج"
                              : vision.detectedRole === "screenshot" || vision.detectedRole === "ui_screenshot"
                                ? "لقطة شاشة"
                                : "صورة محللة";
                        return (
                          <div
                            className="absolute top-2 left-2 z-10 px-2 py-0.5 rounded-md bg-black/75 border border-emerald-500/40 text-[10px] text-emerald-300 backdrop-blur-sm flex items-center gap-1 max-w-[60%] truncate"
                            title={vision.description}
                          >
                            <Sparkles className="w-2.5 h-2.5 shrink-0" />
                            <span className="truncate">
                              {roleAr}
                              {vision.brandName ? ` (${vision.brandName})` : ""}
                            </span>
                          </div>
                        );
                      }
                      if (vision.status === "failed") {
                        return (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (!item.url) return;
                              const token = typeof window !== "undefined" ? localStorage.getItem("token") : null;
                              retryAsset(
                                {
                                  assetId: item.id,
                                  assetUrl: item.url,
                                  assetName: item.name,
                                },
                                token
                              );
                            }}
                            className="absolute top-2 left-2 z-10 px-2 py-0.5 rounded-md bg-black/80 hover:bg-red-950/90 border border-red-500/40 text-[10px] text-red-300 backdrop-blur-sm flex items-center gap-1"
                            title={vision.errorMessage || "فشل التحليل - اضغط لإعادة المحاولة"}
                          >
                            <RefreshCw className="w-2.5 h-2.5" />
                            <span>إعادة التحليل</span>
                          </button>
                        );
                      }
                      return null;
                    })()}

                    {/* Top-right Quick Actions: Preview & Add to Timeline */}
                    <div className="absolute top-2 right-2 flex items-center gap-1.5 opacity-95 group-hover:opacity-100 transition-opacity z-10">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleAddItemToTimeline(item);
                        }}
                        className="w-7 h-7 rounded-lg bg-blue-600 hover:bg-blue-500 text-white flex items-center justify-center shadow-md transition-colors"
                        title="إضافة إلى التايم لاين"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setPreviewAsset(item);
                        }}
                        className="w-7 h-7 rounded-lg bg-black/65 hover:bg-black/85 text-white/90 flex items-center justify-center backdrop-blur-sm border border-white/10 transition-colors"
                        title="معاينة الأصل"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {/* Bottom Info & Delete Bar */}
                    <div className="absolute inset-x-0 bottom-0 p-2 bg-gradient-to-t from-black/90 via-black/75 to-transparent flex items-center justify-between gap-1.5">
                      <p
                        className="text-[11px] font-medium text-white truncate flex-1"
                        title={item.name}
                      >
                        {item.name}
                      </p>
                      {!item.isLegacyBlock && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDelete(item);
                          }}
                          className="p-1 rounded-md text-red-400 hover:text-red-300 hover:bg-red-500/20 transition-colors shrink-0"
                          title="حذف من المكتبة"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Rich Media Preview Modal */}
      <MediaPreviewModal
        asset={
          previewAsset && previewAsset.url
            ? {
                id: previewAsset.id,
                url: previewAsset.url,
                localUrl: previewAsset.localUrl,
                name: previewAsset.name,
                type: previewAsset.type,
                size: previewAsset.size,
                duration: previewAsset.duration,
                width: previewAsset.width,
                height: previewAsset.height,
                text: previewAsset.text,
                voiceName: previewAsset.voiceName,
                generationId: previewAsset.generationId,
              }
            : null
        }
        onClose={() => setPreviewAsset(null)}
        onPauseTimeline={onPauseTimeline}
        onAddToTimeline={(resolved: PreviewableMediaAsset) => {
          handleAddItemToTimeline({
            id: resolved.id,
            name: resolved.name,
            type: resolved.type,
            url: resolved.url,
            duration: resolved.duration,
            width: resolved.width,
            height: resolved.height,
            text: resolved.text,
            voiceName: resolved.voiceName,
            generationId: resolved.generationId,
          });
        }}
      />
    </div>
  );
};

export default GenericGridPanel;
