import { useState, useRef, useEffect } from "react";
import {
  Project,
  Voice,
  StudioBlock,
  TimelineItem,
  TimelineLayer,
  VideoSceneDefinition,
  AssetSlot,
  SharedStyleTokens,
  ProjectAIMetadata,
} from "@/lib/types";
import { TimelineHandle } from "@/components/Timeline";
import { useAuth } from "@/contexts/AuthContext";
import { useRouter, useParams } from "next/navigation";

/**
 * Owns every piece of local state, ref and context value the studio page needs.
 * Contains no behaviour: feature hooks receive this object and act on it.
 */
export function useStudioState() {
  const [project, setProject] = useState<Project | null>(null);
  const [projectTitle, setProjectTitle] = useState("");
  const [projectDescription, setProjectDescription] = useState("");
  const [voices, setVoices] = useState<(Voice & { isPro?: boolean })[]>([]);
  const [cards, setCards] = useState<StudioBlock[]>([]);
  const [isExporting, setIsExporting] = useState(false);
  const [videoTrackItems, setVideoTrackItems] = useState<TimelineItem[]>([]);
  const [showExportModal, setShowExportModal] = useState(false);
  const [showThumbnailStudio, setShowThumbnailStudio] = useState(false);
  const [showSaveTemplateModal, setShowSaveTemplateModal] = useState(false);
  const [showAssetReplacementModal, setShowAssetReplacementModal] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null); // Quick Upload Ref
  const [activePresetId, setActivePresetId] = useState("tiktok");
  const [nativeDimensions, setNativeDimensions] = useState<
    { width: number; height: number } | undefined
  >(undefined);

  const [activeLeftTool, setActiveLeftTool] = useState<string>("media");
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const requestedTool = new URLSearchParams(window.location.search).get("tool");
    if (requestedTool === "ai_director") {
      setActiveLeftTool("ai_director");
      setIsSidebarOpen(true);
    }
  }, []);

  const [canvasSettings, setCanvasSettings] = useState<{
    bgColor: string;
    blur: boolean;
    safeZone: string;
    padding: string;
  }>({
    bgColor: "#000000",
    blur: false,
    safeZone: "none",
    padding: "none",
  });
  const [hasDismissedEmptyOverlay, setHasDismissedEmptyOverlay] =
    useState(false);

  // Resize Panel State
  const [leftPanelWidth, setLeftPanelWidth] = useState(320);
  const [isResizing, setIsResizing] = useState(false);

  const [timelineHeight, setTimelineHeight] = useState(210);
  const [isResizingTimeline, setIsResizingTimeline] = useState(false);

  // [Stability] Refs for stale closures in Undo/Redo
  const cardsRef = useRef<StudioBlock[]>([]);
  const videoRef = useRef<TimelineItem[]>([]);

  // Lifted State for Middle Toolbar (Zoom & Layers)
  const [zoomLevel, setZoomLevel] = useState(50);
  const [manualLayerCount, setManualLayerCount] = useState(1);
  const [masterVolume, setMasterVolume] = useState(1);

  // Preview viewport controls (lifted so header + renderer stay in sync)
  const [previewZoomMode, setPreviewZoomMode] = useState<import('@/lib/composition').ZoomPreset>('fit');
  const previewContainerRef = useRef<HTMLElement | null>(null);

  const [layersState, setLayersState] = useState<TimelineLayer[]>([]); // V2 Layer Metadata Tracker

  // V2.1 AI Video Creator & Smart Template State
  const [scenes, setScenes] = useState<VideoSceneDefinition[]>([]);
  const scenesRef = useRef<VideoSceneDefinition[]>([]);
  const [assetSlots, setAssetSlots] = useState<Record<string, AssetSlot>>({});
  const assetSlotsRef = useRef<Record<string, AssetSlot>>({});
  const [styleTokens, setStyleTokens] = useState<SharedStyleTokens | undefined>(undefined);
  const styleTokensRef = useRef<SharedStyleTokens | undefined>(undefined);
  const [aiMetadata, setAiMetadata] = useState<ProjectAIMetadata | undefined>(undefined);
  const aiMetadataRef = useRef<ProjectAIMetadata | undefined>(undefined);
  const [schemaRevision, setSchemaRevision] = useState<string>("2.0");
  const schemaRevisionRef = useRef<string>("2.0");
  const timelineRevisionRef = useRef<number>(0);
  const baselineAiMetadataRef = useRef<ProjectAIMetadata | undefined>(undefined);

  // [CREATOR MODE] Lifted State
  const [isCreatorMode, setIsCreatorMode] = useState(false);
  const [creatorPlatform, setCreatorPlatform] = useState<
    "tiktok" | "reels" | "shorts"
  >("tiktok");

  const [isGenerating, setIsGenerating] = useState(false);
  const [isCriticalLoading, setIsCriticalLoading] = useState(true);
  const pendingDeletionsRef = useRef<Set<string>>(new Set());
  const [subTool, setSubTool] = useState("voice"); // For Add Tab
  const [librarySubTool, setLibrarySubTool] = useState("uploads"); // For Library Tab

  const [activeCardId, setActiveCardId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [activeTool, setActiveTool] = useState<"select" | "razor">("select");

  const isInitialLoad = useRef(true);

  const [enableTashkeel, setEnableTashkeel] = useState(false);

  const [loadingMessage, setLoadingMessage] = useState("يتم تحميل المشروع...");
  const [loadingProgress, setLoadingProgress] = useState(0);
  const [activeMedia, setActiveMedia] = useState<{
    id?: string;
    url: string;
    type: string;
    start: number;
    volume?: number;
    mediaStartOffset?: number;
  } | null>(null);

  // Playback State
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [isBuffering, setIsBuffering] = useState(false);
  const isBufferingRef = useRef(false);
  const timelineRef = useRef<TimelineHandle>(null);

  const {
    user,
    subscription,
    isLoading: isAuthLoading,
    refreshSubscription,
    token,
  } = useAuth();
  const router = useRouter();
  const params = useParams();
  const projectId = params.id as string;

  const [timelineLoaded, setTimelineLoaded] = useState(false);
  const dynamicPanelRef = useRef<HTMLDivElement>(null);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [globalFilter, setGlobalFilter] = useState("none");

  const [selectedItemIds, setSelectedItemIds] = useState<string[]>([]);
  const activeVideoId = selectedItemIds.length > 0 ? selectedItemIds[0] : null; // Computed for compatibility

  // Phase 7D.5: Element-level and Group-level selection inside Motion Graphics
  const [selectedMotionElementId, setSelectedMotionElementId] = useState<string | null>(null);
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);

  // Context Menu State
  const [contextMenu, setContextMenu] = useState({
    visible: false,
    x: 0,
    y: 0,
    type: "general" as "general" | "item" | "block",
  });
  const [studioClipboard, setStudioClipboard] = useState<{
    type: string;
    data: any;
  } | null>(null);

  // Keep track of active card ID in a ref to use inside subscription callback
  const activeCardIdRef = useRef<string | null>(null);

  // Keep track of layers in a ref to avoid circular dependencies in saveTimeline
  const layersStateRef = useRef<TimelineLayer[]>([]);

  const manualLayerCountRef = useRef<number>(1);

  const lastSavedCardsState = useRef<string>("");
  const lastSavedTimelineState = useRef<string>("");

  // Tracks the timeline start time of the most recently added transcript video
  // so subtitles can be offset to match the video's position
  const transcriptVideoStartRef = useRef<number>(0);

  return {
    project,
    setProject,
    projectTitle,
    setProjectTitle,
    projectDescription,
    setProjectDescription,
    voices,
    setVoices,
    cards,
    setCards,
    isExporting,
    setIsExporting,
    videoTrackItems,
    setVideoTrackItems,
    showExportModal,
    setShowExportModal,
    showThumbnailStudio,
    setShowThumbnailStudio,
    showSaveTemplateModal,
    setShowSaveTemplateModal,
    showAssetReplacementModal,
    setShowAssetReplacementModal,
    fileInputRef,
    activePresetId,
    setActivePresetId,
    nativeDimensions,
    setNativeDimensions,
    activeLeftTool,
    setActiveLeftTool,
    isSidebarOpen,
    setIsSidebarOpen,
    canvasSettings,
    setCanvasSettings,
    hasDismissedEmptyOverlay,
    setHasDismissedEmptyOverlay,
    leftPanelWidth,
    setLeftPanelWidth,
    isResizing,
    setIsResizing,
    timelineHeight,
    setTimelineHeight,
    isResizingTimeline,
    setIsResizingTimeline,
    cardsRef,
    videoRef,
    zoomLevel,
    setZoomLevel,
    manualLayerCount,
    setManualLayerCount,
    masterVolume,
    setMasterVolume,
    previewZoomMode,
    setPreviewZoomMode,
    previewContainerRef,
    layersState,
    setLayersState,
    isCreatorMode,
    setIsCreatorMode,
    creatorPlatform,
    setCreatorPlatform,
    isGenerating,
    setIsGenerating,
    isCriticalLoading,
    setIsCriticalLoading,
    pendingDeletionsRef,
    subTool,
    setSubTool,
    librarySubTool,
    setLibrarySubTool,
    activeCardId,
    setActiveCardId,
    error,
    setError,
    activeTool,
    setActiveTool,
    isInitialLoad,
    enableTashkeel,
    setEnableTashkeel,
    loadingMessage,
    setLoadingMessage,
    loadingProgress,
    setLoadingProgress,
    activeMedia,
    setActiveMedia,
    isPlaying,
    setIsPlaying,
    currentTime,
    setCurrentTime,
    isBuffering,
    setIsBuffering,
    isBufferingRef,
    timelineRef,
    user,
    subscription,
    isAuthLoading,
    refreshSubscription,
    token,
    router,
    params,
    projectId,
    timelineLoaded,
    setTimelineLoaded,
    dynamicPanelRef,
    playbackRate,
    setPlaybackRate,
    globalFilter,
    setGlobalFilter,
    selectedItemIds,
    setSelectedItemIds,
    activeVideoId,
    selectedMotionElementId,
    setSelectedMotionElementId,
    selectedGroupId,
    setSelectedGroupId,
    contextMenu,
    setContextMenu,
    studioClipboard,
    setStudioClipboard,
    activeCardIdRef,
    layersStateRef,
    manualLayerCountRef,
    lastSavedCardsState,
    lastSavedTimelineState,
    transcriptVideoStartRef,
    scenes,
    setScenes,
    scenesRef,
    assetSlots,
    setAssetSlots,
    assetSlotsRef,
    styleTokens,
    setStyleTokens,
    styleTokensRef,
    aiMetadata,
    setAiMetadata,
    aiMetadataRef,
    schemaRevision,
    setSchemaRevision,
    schemaRevisionRef,
    timelineRevisionRef,
    baselineAiMetadataRef,
  };
}

export type StudioState = ReturnType<typeof useStudioState>;
