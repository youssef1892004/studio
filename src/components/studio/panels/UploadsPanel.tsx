import React, {
  useRef,
  useState,
  useEffect,
  useCallback,
  useMemo,
} from "react";
import { getS3BaseUrl } from "../../../lib/s3-url-action";
import { uploadFileDirectToWasabi } from "@/lib/direct-upload-client";
import {
  saveLocalMedia,
  listLocalMediaByProject,
  getLocalMediaRecord,
  deleteLocalMedia,
  updateLocalMediaMeta,
  emitLocalMediaCloudSynced,
  LOCAL_MEDIA_UPDATED_EVENT,
} from "@/lib/local-media-store";
import { createPortal } from "react-dom";
import {
  UploadCloud,
  Cloud,
  HardDrive,
  File,
  MoreVertical,
  Loader2,
  Image as ImageIcon,
  Music,
  Video,
  Trash2,
  Edit2,
  X,
  Check,
  Plus,
  Sparkles,
  RefreshCw,
} from "lucide-react";
import toast from "react-hot-toast";
import GenericGridPanel from "./GenericGridPanel";
import { executeGraphQL, DELETE_ASSET } from "../../../lib/graphql";
import {
  MediaPreviewModal,
  PreviewableMediaAsset,
  rememberUploadedAssetMeta,
  getRememberedAssetMeta,
  isUuidLikeFilename,
} from "./MediaPreviewModal";
import { resolvePlayableMediaUrl } from "@/components/studio/preview/VideoLayerRenderer";
import type { TimelineItem } from "@/lib/types";
import { useProjectAssetIntelligence } from "@/lib/director/asset-intelligence-manager";

interface UploadsPanelProps {
  project?: any;
  onAssetsUpdated?: (newAssets: any[]) => void;
  onAddAsset?: (file: {
    url: string;
    name?: string;
    width?: number;
    height?: number;
    duration?: number;
    type: string;
    localMediaId?: string;
    storageMode?: "local" | "cloud";
  }) => void;
  videoTrackItems?: TimelineItem[];
  onPauseTimeline?: () => void;
  isHeadless?: boolean;
}

interface Asset {
  clientId: string; // Stable client-side ID for React keys
  id?: string; // Server ID
  localMediaId?: string; // IndexedDB local media ID when stored locally
  storageMode?: "local" | "cloud";
  url: string; // Server URL/Key or Local Blob URL
  name: string;
  type: string;
  size?: number;
  duration?: number;
  width?: number;
  height?: number;
  created_at?: string;
  status: "uploading" | "pending" | "ready" | "error";
  errorMessage?: string;
  localUrl?: string; // For cleanup
  uploadLoadedBytes?: number; // Progress tracking
}

const UploadsPanel: React.FC<UploadsPanelProps> = ({
  project,
  onAssetsUpdated,
  onAddAsset,
  videoTrackItems = [],
  onPauseTimeline,
  isHeadless = false,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [isDragOverDropzone, setIsDragOverDropzone] = useState(false);
  const [activeMenuId, setActiveMenuId] = useState<string | null>(null);
  const [renamingAssetId, setRenamingAssetId] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [activeTab, setActiveTab] = useState<"uploads" | "assets">("uploads");

  const [assets, setAssets] = useState<Asset[]>([]);
  const [s3Base, setS3Base] = useState<string>("");
  const [refreshKey, setRefreshKey] = useState(0); // Trigger for DB refetch

  const {
    analyses: assetVisionAnalyses,
    enqueueAsset,
    syncAndBackfillProjectAssets,
    retryAsset,
  } = useProjectAssetIntelligence(project?.id || "");

  // --- Blob Management (V3 Fix) ---
  const blobUrlsRef = useRef<Set<string>>(new Set());

  const trackBlob = (url?: string) => {
    if (url?.startsWith("blob:")) blobUrlsRef.current.add(url);
  };

  const revokeBlob = (url?: string) => {
    if (!url?.startsWith("blob:")) return;
    if (blobUrlsRef.current.has(url)) {
      // [V5 FIX]: Do NOT revoke object URLs here.
      // If the user drags a local blob into the Timeline, the Timeline permanently references it.
      // Revoking it here (on upload finish or component unmount) will cause NetworkErrors during Export.
      // URL.revokeObjectURL(url);
      blobUrlsRef.current.delete(url);
    }
  };

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      // [V5 FIX]: Disabled revoke to protect Timeline assets referencing these blobs
      // for (const url of blobUrlsRef.current) URL.revokeObjectURL(url);
      blobUrlsRef.current.clear();
    };
  }, []);

  // Load S3 Base URL
  useEffect(() => {
    getS3BaseUrl().then((url: string) => setS3Base(url));
  }, []);

  // --- HELPER: Resolve Durable Remote URL (with Local Blob Fallback) ---
  const resolveAssetUrl = useCallback(
    (asset?: Asset | null) => {
      if (!asset) return "";

      const rawUrl = typeof asset.url === "string" ? asset.url : "";

      // 1. Prefer durable remote HTTP(S) URL once uploaded so Timeline persistence survives reloads
      if (rawUrl.startsWith("http")) {
        return rawUrl;
      }

      // 2. Relative S3 Key -> Full Durable S3 URL when s3Base is loaded
      if (rawUrl && !rawUrl.startsWith("blob:") && s3Base) {
        return `${s3Base}/${rawUrl.replace(/^\/+/, "")}`;
      }

      // 3. Optimistic/Fallback Local Blob URL while upload or S3 base resolution is pending
      if (asset.localUrl && typeof asset.localUrl === "string") {
        return asset.localUrl;
      }

      if (rawUrl.startsWith("blob:")) {
        return rawUrl;
      }

      return "";
    },
    [s3Base],
  );

  // --- DB Source (V5 Unification) ---
  const GET_PROJECT_ASSETS = `
      query GetProjectAssets($project_id: uuid!) {
        Voice_Studio_Asset(
          where: { project_id: { _eq: $project_id } }
          order_by: { created_at: desc }
        ) {
          id
          image_url
          video_url
          voice_url
          created_at
        }
      }
    `;

  // Helper: Map DB/Server shape to Asset Model
  const mapServerToAsset = (item: any): Asset => {
    // GenericGridPanel Logic Copy
    const imageRaw =
      item.image_url && item.image_url.length > 0 ? item.image_url : null;
    const videoRaw =
      item.video_url && item.video_url.length > 0 ? item.video_url : null;
    const voiceRaw =
      item.voice_url && item.voice_url.length > 0 ? item.voice_url : null;

    let type = "image";
    let rawUrl = null;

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
    const url = typeof rawUrl === "string" ? rawUrl : "";

    const remembered = getRememberedAssetMeta({ id: item.id, url });
    const fallbackBasename = url
      ? decodeURIComponent(url.split("/").pop()?.split("?")[0] || "Asset")
      : item.id;
    const name =
      (item.name && !isUuidLikeFilename(item.name) ? item.name : undefined) ||
      remembered?.name ||
      item.name ||
      fallbackBasename;

    return {
      clientId: item.id || url, // Stable ID preference
      id: item.id,
      storageMode: "cloud" as const,
      url: url,
      name: name,
      type: type,
      size: item.size || remembered?.size,
      width: item.width || remembered?.width,
      height: item.height || remembered?.height,
      duration: item.duration || remembered?.duration,
      localUrl: remembered?.localUrl,
      created_at: item.created_at,
      status: "ready" as const,
    };
  };

  // Helper: Merge Strategy (Optimistic + DB)
  const mergeAssets = (prev: Asset[], serverItems: Asset[]) => {
    const serverByUrl = new Map(serverItems.map((s) => [s.url, s]));
    const serverById = new Map(
      serverItems.filter((s) => s.id).map((s) => [s.id as string, s]),
    );

    // 1. Promote/Update Local Items
    const promoted = prev.map((p) => {
      const hit =
        serverByUrl.get(p.url) || (p.id ? serverById.get(p.id) : undefined);

      if (!hit) {
        // Keep pending/uploading/error locally even if not on server yet
        if (
          p.status === "uploading" ||
          p.status === "pending" ||
          p.status === "error"
        ) {
          return p;
        }
        return p;
      }

      // Preserve user-friendly original filename and probed local metadata over raw S3 UUID basenames
      const preservedName =
        p.name && !isUuidLikeFilename(p.name)
          ? p.name
          : hit.name && !isUuidLikeFilename(hit.name)
            ? hit.name
            : p.name || hit.name;

      return {
        ...p,
        ...hit,
        name: preservedName,
        size: p.size || hit.size,
        width: p.width || hit.width,
        height: p.height || hit.height,
        duration: p.duration || hit.duration,
        localUrl: p.localUrl || hit.localUrl,
        clientId: p.clientId,
        status: "ready" as const,
      };
    });

    // Refined Merge:
    const currentIds = new Set(promoted.map((a) => a.id).filter(Boolean));
    const currentUrls = new Set(promoted.map((a) => a.url));

    const newItems = serverItems.filter((s) => {
      if (s.id && currentIds.has(s.id)) return false;
      if (currentUrls.has(s.url)) return false;
      return true;
    });

    const finalPromoted = promoted.filter((p) => {
      if (p.storageMode === "local") return true; // Keep local-only IndexedDB items
      if (p.status !== "ready") return true; // Keep pending stuff

      const inServerById = p.id && serverById.has(p.id);
      const inServerByUrl = serverByUrl.has(p.url);

      return inServerById || inServerByUrl;
    });

    return [...finalPromoted, ...newItems];
  };

  // Hydrate local-only IndexedDB assets so they stay available across reloads on this browser
  const loadLocalAssets = useCallback(async () => {
    const projectId = project?.id || "temp";
    try {
      const localItems = await listLocalMediaByProject(projectId);
      const mapped: Asset[] = localItems.map((item) => ({
        clientId: item.id,
        localMediaId: item.id,
        storageMode: "local" as const,
        url: item.localUrl,
        localUrl: item.localUrl,
        name: item.name,
        type: item.type,
        size: item.size,
        width: item.width,
        height: item.height,
        duration: item.duration,
        created_at: item.created_at,
        status: "ready" as const,
      }));
      setAssets((prev) => {
        const cloudAndOther = prev.filter((a) => a.storageMode !== "local");
        const prevLocalById = new Map(
          prev.filter((a) => a.localMediaId).map((a) => [a.localMediaId!, a]),
        );
        const mergedLocal = mapped.map((m) => {
          const existing = prevLocalById.get(m.localMediaId!);
          // Preserve active cloud-upload state if user clicked Upload to Cloud
          if (existing && (existing.status === "uploading" || existing.status === "pending")) {
            return existing;
          }
          return m;
        });
        return [...mergedLocal, ...cloudAndOther];
      });
    } catch (e) {
      console.error("Failed to load local IndexedDB assets:", e);
    }
  }, [project?.id]);

  useEffect(() => {
    loadLocalAssets();
    const onLocalUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent<{ projectId?: string }>).detail;
      if (!detail?.projectId || detail.projectId === (project?.id || "temp")) {
        loadLocalAssets();
      }
    };
    window.addEventListener(LOCAL_MEDIA_UPDATED_EVENT, onLocalUpdated);
    return () => window.removeEventListener(LOCAL_MEDIA_UPDATED_EVENT, onLocalUpdated);
  }, [loadLocalAssets, project?.id]);

  // 1. DB Fetch Effect (Primary Source) + Cross-Panel Sync Listener
  useEffect(() => {
    if (!project?.id) return;

    const fetchDBAssets = async () => {
      try {
        const res = await executeGraphQL<any>({
          query: GET_PROJECT_ASSETS,
          variables: { project_id: project.id },
        });

        if (res.data?.Voice_Studio_Asset) {
          const dbAssets = res.data.Voice_Studio_Asset.map(mapServerToAsset);
          setAssets((prev) => mergeAssets(prev, dbAssets));
        }
      } catch (e) {
        console.error("Failed to fetch DB assets for UploadsPanel", e);
      }
    };

    fetchDBAssets();

    const handleExternalSync = () => {
      fetchDBAssets();
    };
    window.addEventListener("project-assets-updated", handleExternalSync);
    return () =>
      window.removeEventListener("project-assets-updated", handleExternalSync);
  }, [project?.id, refreshKey, s3Base]);

  // 2. Fallback Sync: project.image_url
  const serverSig = useMemo(() => {
    const arr = Array.isArray(project?.image_url) ? project.image_url : [];
    return arr.map((x: any) => (typeof x === "string" ? x : (x?.id || x?.url || ""))).join("|");
  }, [project?.image_url]);

  useEffect(() => {
    if (!project?.image_url) return;
    const rawList = Array.isArray(project.image_url) ? (project.image_url as any[]) : [];

    const fallbackAssets: Asset[] = rawList.map((item) => {
      const url = typeof item === "string" ? item : (item?.url || "");
      const name = (typeof item === "object" && item?.name) || (url ? url.split("/").pop() || "Asset" : "Asset");
      const type = (typeof item === "object" && item?.type) || (url.match(/\.(mp4|mov|webm)$/i) ? "video" : url.match(/\.(mp3|wav|ogg)$/i) ? "audio" : "image");
      return {
        clientId: (typeof item === "object" && item?.id) || url || String(Math.random()),
        id: typeof item === "object" ? item?.id : undefined,
        url: url,
        name: name,
        type: type,
        size: typeof item === "object" ? item?.size : undefined,
        created_at: typeof item === "object" ? item?.created_at : undefined,
        status: "ready" as const,
      };
    }).filter((a) => Boolean(a.url));

    setAssets((prev) => mergeAssets(prev, fallbackAssets));
  }, [serverSig, s3Base, project?.id]);

  // 3. Automatic Vision Intelligence Backfill for Project Images
  useEffect(() => {
    if (!project?.id || assets.length === 0) return;
    const token = typeof window !== "undefined" ? localStorage.getItem("token") : null;
    const imageDescriptors = assets
      .filter((a) => {
        if (a.status === "uploading" || a.status === "error") return false;
        const kind = getNormalizedMediaKind(a.type, a.url || a.name);
        if (kind !== "image") return false;
        const fullUrl = resolveAssetUrl(a);
        return Boolean(fullUrl && !fullUrl.startsWith("blob:"));
      })
      .map((a) => ({
        assetId: a.id || a.clientId,
        assetUrl: resolveAssetUrl(a),
        assetName: a.name,
      }));

    if (imageDescriptors.length > 0) {
      syncAndBackfillProjectAssets({
        projectId: project.id,
        assets: imageDescriptors,
        token,
      });
    }
  }, [assets, project?.id, resolveAssetUrl, syncAndBackfillProjectAssets]);

  const [previewAsset, setPreviewAsset] = useState<Asset | null>(null);

  // Helpers
  const getNormalizedMediaKind = (mimeOrType?: string, url?: string): "video" | "image" | "audio" => {
    const raw = (mimeOrType || "").toLowerCase();
    if (raw === "video" || raw.startsWith("video/") || (url && /\.(mp4|mov|webm|mkv)(\?|$)/i.test(url))) {
      return "video";
    }
    if (raw === "audio" || raw === "voice" || raw.startsWith("audio/") || (url && /\.(mp3|wav|ogg|m4a|aac)(\?|$)/i.test(url))) {
      return "audio";
    }
    return "image";
  };

  const getFileIcon = (mimeType?: string, url?: string) => {
    const kind = getNormalizedMediaKind(mimeType, url);
    if (kind === "image") return <ImageIcon className="w-5 h-5 text-emerald-400" />;
    if (kind === "video") return <Video className="w-5 h-5 text-blue-400" />;
    if (kind === "audio") return <Music className="w-5 h-5 text-amber-400" />;
    return <File className="w-5 h-5 text-gray-400" />;
  };

  const formatSize = (bytes?: number) => {
    if (!bytes) return "";
    const sizes = ["Bytes", "KB", "MB", "GB", "TB"];
    if (bytes === 0) return "0 Byte";
    const i = parseInt(Math.floor(Math.log(bytes) / Math.log(1024)).toString());
    return Math.round(bytes / Math.pow(1024, i)) + " " + sizes[i];
  };

  // Count how many Timeline clips currently reference a given asset
  const getTimelineUsageCount = useCallback(
    (assetItem?: Asset | null) => {
      if (!assetItem || !videoTrackItems || videoTrackItems.length === 0) return 0;
      const resolvedFull = resolveAssetUrl(assetItem);
      const rawKey = assetItem.url;
      return videoTrackItems.filter((clip) => {
        const clipUrl = clip.url || clip.audioUrl || clip.content || "";
        if (!clipUrl) return false;
        if (resolvedFull && clipUrl === resolvedFull) return true;
        if (rawKey && (clipUrl === rawKey || clipUrl.endsWith(rawKey))) return true;
        return false;
      }).length;
    },
    [videoTrackItems, resolveAssetUrl],
  );

  const handleManageAsset = async (
    clientId: string,
    action: "delete" | "rename",
    newNameValue?: string,
  ) => {
    if (action === "delete") {
      const item = assets.find((a) => a.clientId === clientId);
      const usageCount = getTimelineUsageCount(item);
      const confirmMsg =
        item?.storageMode === "local"
          ? usageCount > 0
            ? `تنبيه: هذا الملف المحلي مستخدم حالياً في التايم لاين (${usageCount} مقطع).\nحذفه من المتصفح سيمنع تشغيله بعد إعادة التحميل. هل تريد المتابعة؟`
            : "هل أنت متأكد من حذف هذا الملف المحلي من المتصفح؟"
          : usageCount > 0
            ? `تنبيه: هذا الملف مستخدم حالياً في التايم لاين (${usageCount} مقطع).\nحذفه من المكتبة لن يحذف المقاطع الحالية من التايم لاين، لكن لن تتمكن من إضافته مرة أخرى. هل تريد المتابعة؟`
            : "هل أنت متأكد من حذف هذا الملف من المكتبة؟";

      if (!confirm(confirmMsg)) return;
      const toastId = toast.loading("جاري حذف الملف...");
      try {
        if (item) revokeBlob(item.localUrl);

        if (item?.storageMode === "local" && item.localMediaId) {
          await deleteLocalMedia(item.localMediaId, {
            projectId: project?.id || "temp",
            emitEvent: false,
          });
        } else if (item?.id) {
          // Server-side Delete (DB)
          await executeGraphQL({
            query: DELETE_ASSET,
            variables: { id: item.id },
          });
        }

        const newAssets = assets.filter((a) => a.clientId !== clientId);
        setAssets(newAssets);

        const serverSchemaList = newAssets
          .filter((a) => a.status === "ready" || a.status === "pending")
          .map(({ localUrl, clientId, status, ...rest }) => rest);

        onAssetsUpdated?.(serverSchemaList);
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent("project-assets-updated"));
        }

        toast.success("تم حذف الملف بنجاح", { id: toastId });
      } catch (e: any) {
        console.error("Delete failed:", e);
        toast.error("فشل حذف الملف: " + (e.message || "خطأ غير معروف"), {
          id: toastId,
        });
      }
    } else if (action === "rename" && newNameValue) {
      const trimmed = newNameValue.trim();
      if (!trimmed) return;
      const target = assets.find((a) => a.clientId === clientId);
      if (target) {
        if (target.storageMode === "local" && target.localMediaId) {
          updateLocalMediaMeta(target.localMediaId, { name: trimmed }).catch(() => {});
        }
        rememberUploadedAssetMeta(
          { id: target.id, url: target.url },
          { name: trimmed },
        );
      }
      const newAssets = assets.map((a) =>
        a.clientId === clientId ? { ...a, name: trimmed } : a,
      );
      setAssets(newAssets);

      const serverSchemaList = newAssets
        .filter((a) => a.status === "ready" || a.status === "pending")
        .map(({ localUrl, clientId, status, ...rest }) => rest);

      onAssetsUpdated?.(serverSchemaList);
      setRenamingAssetId(null);
      toast.success("تم تحديث اسم الملف");
    }
    setActiveMenuId(null);
  };

  // Extract local file metadata (dimensions / duration) before/during upload so preview & timeline insertion are immediate
  const probeLocalFileMetadata = (
    file: File,
    localUrl: string,
  ): Promise<{ width?: number; height?: number; duration?: number }> => {
    return new Promise((resolve) => {
      if (typeof window === "undefined") {
        resolve({});
        return;
      }
      if (file.type.startsWith("image/")) {
        const img = new Image();
        img.onload = () =>
          resolve({ width: img.naturalWidth, height: img.naturalHeight });
        img.onerror = () => resolve({});
        img.src = localUrl;
        return;
      }
      if (file.type.startsWith("video/")) {
        const video = document.createElement("video");
        video.preload = "metadata";
        video.onloadedmetadata = () =>
          resolve({
            width: video.videoWidth || undefined,
            height: video.videoHeight || undefined,
            duration: Number.isFinite(video.duration) ? video.duration : undefined,
          });
        video.onerror = () => resolve({});
        video.src = localUrl;
        return;
      }
      if (file.type.startsWith("audio/")) {
        const audio = new Audio();
        audio.preload = "metadata";
        audio.onloadedmetadata = () =>
          resolve({
            duration: Number.isFinite(audio.duration) ? audio.duration : undefined,
          });
        audio.onerror = () => resolve({});
        audio.src = localUrl;
        return;
      }
      resolve({});
    });
  };

  const processFilesUpload = async (rawFiles: File[]) => {
    if (!rawFiles || rawFiles.length === 0) return;

    // Validate supported media types (image/*, video/*, audio/*)
    const validFiles = rawFiles.filter((file) => {
      const isSupported =
        file.type.startsWith("image/") ||
        file.type.startsWith("video/") ||
        file.type.startsWith("audio/") ||
        /\.(mp4|mov|webm|mkv|mp3|wav|ogg|m4a|aac|png|jpg|jpeg|webp|gif|svg)$/i.test(
          file.name,
        );
      if (!isSupported) {
        toast.error(`صيغة الملف غير مدعومة: ${file.name}`);
      }
      return isSupported;
    });

    if (validFiles.length === 0) return;

    // Filter out duplicate files that are already actively uploading with same name & size
    const deduplicatedFiles = validFiles.filter((file) => {
      const isDuplicateUploading = assets.some(
        (a) =>
          a.status === "uploading" &&
          a.name === file.name &&
          a.size === file.size,
      );
      if (isDuplicateUploading) {
        toast(`جاري رفع "${file.name}" بالفعل`, { icon: "⏳" });
      }
      return !isDuplicateUploading;
    });

    if (deduplicatedFiles.length === 0) return;

    setIsUploading(true);
    const toastId = toast.loading(
      deduplicatedFiles.length === 1
        ? `جاري حفظ "${deduplicatedFiles[0].name}" محلياً...`
        : `جاري حفظ ${deduplicatedFiles.length} ملفات محلياً...`,
    );

    const projectId = project?.id || "temp";

    // 1. Create Local-First Assets (saved in browser IndexedDB, NOT uploaded to Wasabi S3 automatically)
    const newAssets: Asset[] = deduplicatedFiles.map((file) => {
      const clientId = crypto.randomUUID();
      const localUrl = URL.createObjectURL(file);
      trackBlob(localUrl);
      const kind = getNormalizedMediaKind(file.type, file.name);
      return {
        clientId,
        localMediaId: clientId,
        storageMode: "local" as const,
        id: undefined,
        url: localUrl,
        name: file.name,
        type: file.type || kind,
        size: file.size,
        created_at: new Date().toISOString(),
        status: "ready" as const,
        localUrl: localUrl,
      };
    });

    // Add all to UI immediately
    setAssets((prev) => [...newAssets, ...prev]);

    try {
      await Promise.all(
        newAssets.map(async (asset, idx) => {
          const file = deduplicatedFiles[idx];
          const meta = asset.localUrl
            ? await probeLocalFileMetadata(file, asset.localUrl)
            : {};

          if (meta.width || meta.height || meta.duration) {
            setAssets((prev) =>
              prev.map((a) =>
                a.clientId === asset.clientId ? { ...a, ...meta } : a,
              ),
            );
          }

          await saveLocalMedia(
            {
              id: asset.localMediaId!,
              projectId,
              name: file.name,
              type: asset.type,
              size: file.size,
              width: meta.width,
              height: meta.height,
              duration: meta.duration,
              created_at: asset.created_at || new Date().toISOString(),
              blob: file,
            },
            { preferredUrl: asset.localUrl, emitEvent: false },
          );
        }),
      );

      toast.success(
        deduplicatedFiles.length === 1
          ? `تم حفظ "${deduplicatedFiles[0].name}" محلياً — يمكنك رفعه للسحابة في أي وقت`
          : `تم حفظ ${deduplicatedFiles.length} ملفات محلياً — يمكنك رفعها للسحابة في أي وقت`,
        { id: toastId },
      );
    } catch (error: any) {
      toast.error(error?.message || "تعذر حفظ الملفات محلياً في المتصفح", {
        id: toastId,
      });
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  // Explicit Cloud Upload (Wasabi S3) triggered only when the user clicks "Upload to Cloud"
  const handleUploadAssetToCloud = async (asset: Asset) => {
    if (!asset.localMediaId || asset.status === "uploading") return;

    const record = await getLocalMediaRecord(asset.localMediaId);
    if (!record?.blob) {
      toast.error("لم يتم العثور على الملف المحلي في ذاكرة المتصفح");
      return;
    }

    const file =
      record.blob instanceof globalThis.File
        ? record.blob
        : new globalThis.File([record.blob], asset.name || record.name, {
            type: asset.type || record.type || "application/octet-stream",
          });

    const token =
      typeof window !== "undefined" ? localStorage.getItem("token") : null;
    const toastId = toast.loading(`جاري رفع "${file.name}" إلى السحابة...`);

    setAssets((prev) =>
      prev.map((a) =>
        a.clientId === asset.clientId
          ? {
              ...a,
              status: "uploading" as const,
              errorMessage: undefined,
              uploadLoadedBytes: 0,
            }
          : a,
      ),
    );

    try {
      const data = await uploadFileDirectToWasabi({
        file,
        projectId: project?.id || "temp",
        token,
        onProgress: (loaded) => {
          setAssets((prev) =>
            prev.map((a) =>
              a.clientId === asset.clientId
                ? { ...a, uploadLoadedBytes: loaded }
                : a,
            ),
          );
        },
      });

      if (data.warning || data.dbError) {
        console.warn(
          `[${file.name}] Upload Warning:`,
          data.warning,
          data.dbError,
        );
      }

      rememberUploadedAssetMeta(
        { id: data.id || asset.id, url: data.url },
        {
          name: asset.name || file.name,
          size: asset.size || file.size,
          width: asset.width,
          height: asset.height,
          duration: asset.duration,
          localUrl: asset.localUrl,
        },
      );

      // Upgrade any matching timeline items from local blob: URL to durable Wasabi S3 URL
      emitLocalMediaCloudSynced({
        projectId: project?.id || "temp",
        localMediaId: asset.localMediaId,
        localUrl: asset.localUrl || asset.url,
        cloudUrl: data.url,
        assetId: data.id,
      });

      // Remove local IndexedDB copy after confirmed cloud upload to free browser storage
      await deleteLocalMedia(asset.localMediaId, {
        projectId: project?.id || "temp",
        emitEvent: false,
      });

      setAssets((prev) =>
        prev.map((a) =>
          a.clientId === asset.clientId
            ? {
                ...a,
                id: data.id || a.id,
                localMediaId: undefined,
                storageMode: "cloud" as const,
                url: data.url,
                created_at: data.created_at || a.created_at,
                status: "pending" as const,
                uploadLoadedBytes: undefined,
              }
            : a,
        ),
      );

      // Automatically queue newly uploaded raster images for AI Vision analysis
      const uploadedKind = getNormalizedMediaKind(
        file.type,
        data.url || file.name,
      );
      if (project?.id && uploadedKind === "image" && data.url) {
        const resolvedRemote = data.url.startsWith("http")
          ? data.url
          : s3Base
            ? `${s3Base}/${String(data.url).replace(/^\/+/, "")}`
            : data.url;
        enqueueAsset({
          projectId: project.id,
          asset: {
            assetId: data.id || asset.clientId,
            assetUrl: resolvedRemote,
            assetName: file.name,
          },
          token,
        });
      }

      toast.success(`تم رفع "${file.name}" إلى السحابة بنجاح`, { id: toastId });

      // Trigger DB Sync & notify Assets tab (GenericGridPanel)
      setRefreshKey((k) => k + 1);
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("project-assets-updated"));
      }
    } catch (err: any) {
      const errorMessage = err?.message || "فشل الرفع للسحابة";
      console.error(`[${file.name}] Cloud upload failed:`, errorMessage);
      setAssets((prev) =>
        prev.map((a) =>
          a.clientId === asset.clientId
            ? {
                ...a,
                status: "ready" as const,
                storageMode: "local" as const,
                errorMessage,
                uploadLoadedBytes: undefined,
              }
            : a,
        ),
      );
      toast.error(errorMessage, { id: toastId });
    }
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0) return;
    await processFilesUpload(Array.from(e.target.files));
  };

  const handleDropzoneDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOverDropzone(false);
    if (isUploading) return;
    const droppedFiles = e.dataTransfer?.files
      ? Array.from(e.dataTransfer.files)
      : [];
    if (droppedFiles.length > 0) {
      await processFilesUpload(droppedFiles);
    }
  };

  const handleExplicitAddToTimeline = useCallback(
    (file: Asset, resolvedUrl: string) => {
      if (!onAddAsset || !resolvedUrl) return;
      const kind = getNormalizedMediaKind(file.type, resolvedUrl);

      if (kind === "image" && (!file.width || !file.height)) {
        const img = new Image();
        const src = resolvePlayableMediaUrl(resolvedUrl, file.localUrl) || resolvedUrl;
        img.src = src;
        img.onload = () =>
          onAddAsset({
            url: resolvedUrl,
            name: file.name,
            type: "image",
            width: img.naturalWidth,
            height: img.naturalHeight,
            localMediaId: file.localMediaId,
            storageMode: file.storageMode,
          });
        img.onerror = () =>
          onAddAsset({
            url: resolvedUrl,
            name: file.name,
            type: "image",
            localMediaId: file.localMediaId,
            storageMode: file.storageMode,
          });
        return;
      }

      onAddAsset({
        url: resolvedUrl,
        name: file.name,
        type: kind,
        width: file.width,
        height: file.height,
        duration: file.duration,
        localMediaId: file.localMediaId,
        storageMode: file.storageMode,
      });
    },
    [onAddAsset],
  );

  return (
    <div
      className={`h-full flex flex-col bg-transparent space-y-4 overflow-y-auto custom-scrollbar relative ${isHeadless ? "p-0" : "p-6"}`}
    >
      {/* Header - Hidden in Headless */}
      {!isHeadless && (
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-xl font-bold text-foreground">المكتبة</h2>
            <p className="text-sm text-muted-foreground">
              إدارة الملفات والأصول
            </p>
          </div>
        </div>
      )}

      {/* Tabs - Hidden in Headless */}
      {!isHeadless && (
        <div className="px-4 pt-4 pb-3 border-b border-studio-ui-border/30">
          <div className="flex gap-1 p-1 rounded-lg">
            {(["uploads", "assets"] as const).map((tab) => (
              <button
                key={tab}
                onClick={() => setActiveTab(tab)}
                className={[
                  "flex-1 py-1.5 text-[16px] font-semibold rounded-lg transition-all",
                  activeTab === tab
                    ? "bg-studio-bg text-white"
                    : "bg-transparent border border-transparent text-white/40 hover:text-white/70",
                ].join(" ")}
              >
                {tab === "uploads" ? "الرفوعات" : "الأصول"}
              </button>
            ))}
          </div>
        </div>
      )}

      {activeTab === "assets" ? (
        <div className="flex-1 -m-6 mt-0">
          <GenericGridPanel
            title="الأصول"
            description="أصول المشروع الجاهزة"
            itemName="asset"
            projectId={project?.id}
            project={project}
            onAddAsset={onAddAsset}
            videoTrackItems={videoTrackItems}
            onPauseTimeline={onPauseTimeline}
          />
        </div>
      ) : (
        <>
          {/* Upload Dropzone Area (Supports Click & Drag-and-Drop) */}
          <div
            onClick={() => !isUploading && fileInputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (!isUploading) setIsDragOverDropzone(true);
            }}
            onDragLeave={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setIsDragOverDropzone(false);
            }}
            onDrop={handleDropzoneDrop}
            className={`rounded-xl p-5 flex flex-col items-center justify-center text-center transition-all cursor-pointer border-2 border-dashed ${
              isUploading
                ? "bg-[#0b0e14]/60 border-blue-500/30 opacity-70 cursor-wait"
                : isDragOverDropzone
                  ? "bg-blue-600/15 border-blue-400 scale-[1.01] shadow-lg shadow-blue-500/10"
                  : "bg-[#0b0e14] border-[#252c3b] hover:bg-[#181c26] hover:border-[#3b82f6]/50"
            }`}
          >
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleFileSelect}
              className="hidden"
              accept="image/*,audio/*,video/*"
              multiple
            />
            <div
              className={`p-3 rounded-full mb-1.5 transition-colors ${
                isDragOverDropzone
                  ? "bg-blue-500/20 text-blue-300"
                  : "bg-[studio-border]/50 text-studio-text"
              }`}
            >
              {isUploading ? (
                <Loader2 className="w-6 h-6 text-blue-400 animate-spin" />
              ) : (
                <UploadCloud className="w-6 h-6" />
              )}
            </div>
            <div className="space-y-1">
              <p className="text-sm font-medium text-studio-text">
                {isUploading
                  ? "جاري حفظ الملفات محلياً..."
                  : isDragOverDropzone
                    ? "أفلت الملفات هنا للإضافة المحلية"
                    : "اضغط لإضافة أو اسحب الملفات إلى هنا"}
              </p>
              <p className="text-[11px] text-studio-text-muted">
                يتم الحفظ محلياً في المتصفح • التعديلات تُحفظ تلقائياً • زر &quot;رفع للسحابة&quot; متاح لكل ملف
              </p>
              <p className="text-[10px] text-studio-text-muted/80">
                فيديو (MP4, WebM, MOV) • صور (PNG, JPG, WebP) • صوت (MP3, WAV, M4A)
              </p>
            </div>
          </div>

          {/* File List */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-studio-text-light dark:text-studio-text">
                الملفات المرفوعة ({assets.length})
              </h3>
            </div>
            <div className="space-y-2 pb-20">
              {assets.length === 0 ? (
                <div className="text-center py-8 px-4 rounded-xl border border-dashed border-white/[0.06] bg-white/[0.01]">
                  <p className="text-xs text-studio-text-light/50 dark:text-studio-text/50">
                    لا توجد ملفات مرفوعة بعد. ارفع ملفاتك أو اسحبها إلى المنطقة أعلاه.
                  </p>
                </div>
              ) : (
                assets.map((file) => {
                  const fullUrl = resolveAssetUrl(file);
                  const isResolved = !!fullUrl;
                  const isReady =
                    isResolved &&
                    file.status !== "uploading" &&
                    file.status !== "error";
                  const mediaKind = getNormalizedMediaKind(file.type, fullUrl || file.name);
                  const progressPct =
                    file.status === "uploading" &&
                    file.size &&
                    file.uploadLoadedBytes !== undefined
                      ? Math.min(100, Math.round((file.uploadLoadedBytes / file.size) * 100))
                      : null;

                  return (
                    <div
                      key={file.clientId}
                      draggable={isReady}
                      onDragStart={(e) => {
                        if (!isReady) {
                          e.preventDefault();
                          return;
                        }
                        const payload = JSON.stringify({
                          action: "add",
                          id: file.id || file.clientId,
                          url: fullUrl,
                          name: file.name,
                          type: mediaKind,
                          duration: file.duration,
                          width: file.width,
                          height: file.height,
                          localMediaId: file.localMediaId,
                          storageMode: file.storageMode,
                        });
                        e.dataTransfer.setData("application/json", payload);
                        e.dataTransfer.setData("text/plain", payload);
                        // Custom MIME token so Timeline dragover can detect track compatibility before drop
                        e.dataTransfer.setData(
                          `application/x-muejam-media-${mediaKind}`,
                          mediaKind,
                        );
                        e.dataTransfer.effectAllowed = "copy";
                      }}
                      onClick={() => {
                        // Clicking opens Preview Modal (never auto-inserts into timeline)
                        if (!isReady) return;
                        setPreviewAsset(file);
                      }}
                      className={`flex flex-col gap-1.5 p-2.5 bg-[studio-panel] rounded-xl border border-[studio-border]/30 group hover:border-blue-500/40 transition-all relative ${
                        isReady
                          ? "cursor-pointer active:scale-[0.99]"
                          : file.status === "error"
                            ? "border-red-500/40 bg-red-500/5"
                            : "opacity-75 cursor-wait"
                      }`}
                      style={{
                        zIndex: activeMenuId === file.clientId ? 50 : 1,
                      }}
                      title={isReady ? "انقر للمعاينة • اسحب إلى التايم لاين للإضافة" : undefined}
                    >
                      <div className="flex items-center gap-3">
                        <div className="p-2 bg-[studio-bg] rounded-lg relative shrink-0 border border-white/[0.05]">
                          {file.status === "uploading" && (
                            <div className="absolute inset-0 bg-black/60 flex items-center justify-center rounded-lg">
                              <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-400" />
                            </div>
                          )}
                          {file.status === "error" && (
                            <div className="absolute inset-0 bg-red-500/20 flex items-center justify-center rounded-lg">
                              <X className="w-3.5 h-3.5 text-red-400" />
                            </div>
                          )}
                          {getFileIcon(file.type, fullUrl || file.name)}
                        </div>

                        {renamingAssetId === file.clientId ? (
                          <div
                            className="flex-1 flex items-center gap-1.5"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <input
                              type="text"
                              value={newName}
                              onChange={(e) => setNewName(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  handleManageAsset(
                                    file.clientId,
                                    "rename",
                                    newName,
                                  );
                                } else if (e.key === "Escape") {
                                  setRenamingAssetId(null);
                                }
                              }}
                              className="flex-1 bg-muted border border-border rounded px-2 py-1 text-xs text-foreground focus:outline-none focus:border-primary"
                              autoFocus
                            />
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                handleManageAsset(
                                  file.clientId,
                                  "rename",
                                  newName,
                                );
                              }}
                              className="p-1 text-green-500 hover:bg-green-500/10 rounded"
                              title="حفظ"
                            >
                              <Check className="w-4 h-4" />
                            </button>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setRenamingAssetId(null);
                              }}
                              className="p-1 text-red-500 hover:bg-red-500/10 rounded"
                              title="إلغاء"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>
                        ) : (
                          <div className="flex-1 min-w-0">
                            <p
                              className="text-[13px] font-medium text-studio-text truncate"
                              title={file.name}
                            >
                              {file.name}
                            </p>
                            <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                              <span className="text-[10px] px-1.5 py-0.2 rounded bg-white/[0.05] text-gray-400 uppercase font-mono">
                                {mediaKind === "video"
                                  ? "فيديو"
                                  : mediaKind === "audio"
                                    ? "صوت"
                                    : "صورة"}
                              </span>
                              {file.storageMode === "local" ? (
                                <span
                                  className="text-[10px] px-1.5 py-0.2 rounded bg-amber-500/15 text-amber-300 border border-amber-500/25 inline-flex items-center gap-1"
                                  title="محفوظ على هذا المتصفح فقط — التعديلات تُحفظ في قاعدة البيانات"
                                >
                                  <HardDrive className="w-2.5 h-2.5" />
                                  محلي
                                </span>
                              ) : (
                                <span
                                  className="text-[10px] px-1.5 py-0.2 rounded bg-cyan-500/10 text-cyan-300 border border-cyan-500/20 inline-flex items-center gap-1"
                                  title="مرفوع على السحابة"
                                >
                                  <Cloud className="w-2.5 h-2.5" />
                                  سحابي
                                </span>
                              )}
                              {file.status === "uploading" &&
                              file.uploadLoadedBytes !== undefined ? (
                                <p className="text-[10px] text-blue-400 font-mono whitespace-nowrap">
                                  {formatSize(file.uploadLoadedBytes)} /{" "}
                                  {formatSize(file.size || 0)}
                                  {progressPct !== null ? ` (${progressPct}%)` : ""}
                                </p>
                              ) : file.size ? (
                                <p className="text-[10px] text-studio-text-muted font-mono">
                                  {formatSize(file.size)}
                                </p>
                              ) : null}
                              {file.duration && file.duration > 0 ? (
                                <span className="text-[10px] text-gray-400 font-mono">
                                  • {Math.round(file.duration * 10) / 10}s
                                </span>
                              ) : null}
                              {file.width && file.height ? (
                                <span className="text-[10px] text-gray-500 font-mono">
                                  • {file.width}×{file.height}
                                </span>
                              ) : null}
                              {file.status === "pending" && (
                                <span className="text-[10px] text-yellow-500/80">
                                  • مزامنة...
                                </span>
                              )}
                              {file.status === "error" && (
                                <span className="text-[10px] text-red-400 font-medium">
                                  • {file.errorMessage || "فشل الرفع"}
                                </span>
                              )}
                              {mediaKind === "image" && isReady && (() => {
                                const canonicalId = file.id || file.clientId;
                                const vision = assetVisionAnalyses[canonicalId];
                                if (!vision) return null;
                                if (vision.status === "pending") {
                                  return (
                                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-300 border border-amber-500/20 flex items-center gap-1">
                                      بانتظار التحليل
                                    </span>
                                  );
                                }
                                if (vision.status === "analyzing") {
                                  return (
                                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-300 border border-blue-500/25 flex items-center gap-1">
                                      <Loader2 className="w-2.5 h-2.5 animate-spin" />
                                      جارٍ التحليل...
                                    </span>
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
                                    <span
                                      className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/25 flex items-center gap-1"
                                      title={vision.description}
                                    >
                                      <Sparkles className="w-2.5 h-2.5" />
                                      {roleAr}
                                      {vision.brandName ? ` (${vision.brandName})` : ""}
                                    </span>
                                  );
                                }
                                if (vision.status === "failed") {
                                  return (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        const token = typeof window !== "undefined" ? localStorage.getItem("token") : null;
                                        retryAsset(
                                          {
                                            assetId: canonicalId,
                                            assetUrl: fullUrl,
                                            assetName: file.name,
                                          },
                                          token
                                        );
                                      }}
                                      className="text-[10px] px-1.5 py-0.5 rounded bg-red-500/15 text-red-300 border border-red-500/25 hover:bg-red-500/25 flex items-center gap-1"
                                      title={vision.errorMessage || "فشل التحليل - اضغط لإعادة المحاولة"}
                                    >
                                      <RefreshCw className="w-2.5 h-2.5" />
                                      فشل التحليل • إعادة
                                    </button>
                                  );
                                }
                                return null;
                              })()}
                            </div>
                          </div>
                        )}

                        {file.status === "error" && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setAssets((prev) =>
                                prev.filter((a) => a.clientId !== file.clientId),
                              );
                            }}
                            className="p-1.5 text-red-400 hover:bg-red-500/10 rounded-lg text-xs"
                            title="إزالة الملف الفاشل"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}

                        {isReady && (
                          <div className="relative flex items-center gap-1 shrink-0">
                            {/* Explicit Upload to Cloud Button (for local-only files) */}
                            {file.storageMode === "local" && file.localMediaId && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleUploadAssetToCloud(file);
                                }}
                                className="px-2 py-1 text-[11px] font-medium bg-cyan-500/15 text-cyan-300 hover:bg-cyan-500/25 border border-cyan-500/30 rounded-lg transition-colors inline-flex items-center gap-1 whitespace-nowrap"
                                title="رفع هذا الملف إلى السحابة (Wasabi S3)"
                              >
                                <UploadCloud className="w-3.5 h-3.5" />
                                رفع للسحابة
                              </button>
                            )}

                            {/* Explicit Add to Timeline Button */}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleExplicitAddToTimeline(file, fullUrl);
                              }}
                              className="p-2 bg-primary/15 text-primary hover:bg-primary hover:text-white rounded-full transition-colors mr-0.5"
                              title="إضافة إلى التايم لاين"
                            >
                              <Plus className="w-4 h-4" />
                            </button>

                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setActiveMenuId(
                                  activeMenuId === file.clientId
                                    ? null
                                    : file.clientId,
                                );
                              }}
                              className="p-2 text-studio-text-light/70 dark:text-studio-text/70 hover:text-studio-text-light dark:hover:text-studio-text hover:bg-black/5 dark:hover:bg-white/5 rounded-full transition-colors"
                              title="خيارات الملف"
                            >
                              <MoreVertical className="w-4 h-4" />
                            </button>

                            {activeMenuId === file.clientId && (
                              <>
                                <div
                                  className="fixed inset-0 z-40"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setActiveMenuId(null);
                                  }}
                                />
                                <div className="absolute end-0 top-full mt-1 w-36 bg-studio-panel-light dark:bg-studio-panel border border-studio-border-light dark:border-studio-border rounded-lg shadow-lg z-50 overflow-hidden">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setRenamingAssetId(file.clientId);
                                      setNewName(file.name);
                                      setActiveMenuId(null);
                                    }}
                                    className="w-full text-start px-3 py-2 text-xs text-studio-text-light dark:text-studio-text hover:bg-black/5 dark:hover:bg-white/5 flex items-center gap-2"
                                  >
                                    <Edit2 className="w-3.5 h-3.5" /> إعادة تسمية
                                  </button>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setActiveMenuId(null);
                                      handleManageAsset(
                                        file.clientId,
                                        "delete",
                                      );
                                    }}
                                    className="w-full text-start px-3 py-2 text-xs text-red-500 hover:bg-red-500/10 flex items-center gap-2"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" /> حذف
                                  </button>
                                </div>
                              </>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Upload Progress Bar */}
                      {file.status === "uploading" && (
                        <div className="w-full h-1 bg-white/10 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-blue-500 transition-all duration-150"
                            style={{
                              width: `${progressPct !== null ? progressPct : 35}%`,
                            }}
                          />
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </>
      )}

      {/* Rich Media Preview Modal */}
      <MediaPreviewModal
        asset={
          previewAsset
            ? {
                id: previewAsset.id || previewAsset.clientId,
                url: resolveAssetUrl(previewAsset),
                localUrl: previewAsset.localUrl,
                name: previewAsset.name,
                type: getNormalizedMediaKind(
                  previewAsset.type,
                  resolveAssetUrl(previewAsset) || previewAsset.name,
                ),
                size: previewAsset.size,
                duration: previewAsset.duration,
                width: previewAsset.width,
                height: previewAsset.height,
              }
            : null
        }
        onClose={() => setPreviewAsset(null)}
        onPauseTimeline={onPauseTimeline}
        onAddToTimeline={(resolvedPreviewAsset: PreviewableMediaAsset) => {
          if (!onAddAsset) return;
          onAddAsset({
            url: resolvedPreviewAsset.url,
            name: resolvedPreviewAsset.name,
            type: resolvedPreviewAsset.type,
            width: resolvedPreviewAsset.width,
            height: resolvedPreviewAsset.height,
            duration: resolvedPreviewAsset.duration,
          });
        }}
      />
    </div>
  );
};

export default UploadsPanel;
