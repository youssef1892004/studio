"use client";

import { useEffect, useState, useRef, useCallback, useMemo } from "react";
import { useRouter, useParams } from "next/navigation";
import { v4 as uuidv4 } from "uuid";
import { MAX_TIMELINE_DURATION } from "@/lib/constants";
import { fetchVoices } from "@/lib/tts";
import {
  Voice,
  StudioBlock,
  Project,
  ASPECT_RATIO_PRESETS,
  TimelineItem,
  TimelineLayer,
  ProjectDataV2,
} from "@/lib/types";
import { TEXT_PRESETS } from "@/lib/constants";
import { LoaderCircle, List, X, Sparkles } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
// Uncomment this after testing {BATOL}
import {
  getProjectById,
  updateProject,
  subscribeToBlocks,
  deleteBlock,
  deleteBlockByIndex,
  executeGraphQL,
  UPDATE_PROJECT_BLOCKS,
} from "@/lib/graphql";
import {
  structureTimelineData,
  flattenTimelineData,
} from "@/lib/timeline-adapters";

import { uploadAudioSegment } from "@/lib/tts";
import toast from "react-hot-toast";
import posthog from "posthog-js";
import ProjectHeader from "@/components/studio/ProjectHeader";
import StudioSidebar from "@/components/studio/Sidebar";
import StudioToolbar from "./StudioToolbar";
import Timeline, {
  TimelineHandle,
  resolveMediaDimensions,
} from "@/components/Timeline";
// [CREATOR MODE] Icons
<<<<<<< HEAD
import { LayoutTemplate, Upload, SlidersHorizontal, LayoutGrid, Plus, Type, Mic, Music, Filter, Wand2, FileText } from 'lucide-react';
import Button from '@/components/ui/Button';
import CenteredLoader from '@/components/CenteredLoader';
import PreviewPlayer from '@/components/studio/PreviewPlayer';
import DynamicPanel from '@/components/studio/DynamicPanel';
import StudioContextMenu from '@/components/studio/StudioContextMenu';
import PropertiesPanel from '@/components/studio/PropertiesPanel';
import { useStudioHistory } from '@/hooks/useStudioHistory';
import ScriptAssistant from './ai-assistant/ScriptAssistant';
=======
import {
  LayoutTemplate,
  Upload,
  SlidersHorizontal,
  LayoutGrid,
  Plus,
  Type,
  Mic,
  Music,
  Filter,
  Wand2,
  FileText,
} from "lucide-react";
import Button from "@/components/ui/Button";
import CenteredLoader from "@/components/CenteredLoader";
import PreviewPlayer from "@/components/studio/PreviewPlayer";
import DynamicPanel from "@/components/studio/DynamicPanel";
import StudioContextMenu from "@/components/studio/StudioContextMenu";
import PropertiesPanel from "@/components/studio/PropertiesPanel";
import { useStudioHistory } from "@/hooks/useStudioHistory";
>>>>>>> 5dddf02967b6e38ff806688cf72b0d98e600470c

import { getApiUrl } from "@/lib/tts";
import { notFound } from "next/navigation";
import { PerformanceProvider } from "@/contexts/PerformanceContext";
import ExportModal, { ExportSettings } from "./ExportModal";
import { EXPORT_PRESETS, RES_MAP } from "@/lib/export-presets";

const PRO_VOICES_IDS = ["0", "1", "2", "3"];
const MAINTENANCE_VOICES = ["0", "1", "2", "3"];

// View Modes merged into types.ts ASPECT_RATIO_PRESETS

// Helper to normalize transform (Fix Legacy 0,0 -> 50,50)
const DEFAULT_TRANSFORM = { scale: 1, x: 50, y: 50, rotation: 0 };

const normalizeTransform = (t?: any) => {
  if (!t) {
    return DEFAULT_TRANSFORM;
  }
  return {
    scale: t.scale ?? 1,
    rotation: t.rotation ?? 0,
    x: t.x == null ? 50 : t.x,
    y: t.y == null ? 50 : t.y,
    ...(t.width ? { width: t.width } : {}),
    ...(t.height ? { height: t.height } : {}),
  };
};

// TEMPORARY - Delete this after testing {BATOL}
// export const mockProjects: Project[] = [
//   {
//     id: "550e8400-e29b-41d4-a716-446655440000",
//     name: "Podcast Intro",
//     description: "Intro voice for podcast episode",
//     created_at: "2026-05-01T10:00:00Z",
//     user_id: "111e8400-e29b-41d4-a716-446655440000",
//     image_url: "https://via.placeholder.com/300x200",
//     blocks_json: [
//       {
//         id: "block-1",
//         type: "text",
//         content: "Welcome to my podcast",
//         start: 0,
//         end: 5
//       }
//     ]
//   },
//   {
//     id: "660e8400-e29b-41d4-a716-446655440001",
//     name: "YouTube Voiceover",
//     description: "Voiceover for tutorial video",
//     created_at: "2026-05-02T12:30:00Z",
//     user_id: "111e8400-e29b-41d4-a716-446655440000",
//     image_url: "https://via.placeholder.com/300x200",
//     blocks_json: [
//       {
//         id: "block-2",
//         type: "text",
//         content: "In this video, we will learn React",
//         start: 0,
//         end: 8
//       }
//     ]
//   },
//   {
//     id: "770e8400-e29b-41d4-a716-446655440002",
//     name: "Ad Campaign",
//     description: "Short ad voice clip",
//     created_at: "2026-05-03T09:15:00Z",
//     user_id: "111e8400-e29b-41d4-a716-446655440000",
//     image_url: "https://via.placeholder.com/300x200",
//     blocks_json: []
//   }
// ];

export default function StudioPageClient() {
  // const [project, setProject] = useState<Project | null>(mockProjects[0]); //TEMPORARY - Delete this after testing {BATOL}
  const [project, setProject] = useState<Project | null>(null); // Uncomment this after testing {BATOL}
  const [projectTitle, setProjectTitle] = useState("");
  const [projectDescription, setProjectDescription] = useState("");
  const [voices, setVoices] = useState<(Voice & { isPro?: boolean })[]>([]);
  const [cards, setCards] = useState<StudioBlock[]>([]);
  const [isExporting, setIsExporting] = useState(false);
  const [videoTrackItems, setVideoTrackItems] = useState<TimelineItem[]>([]);
  const [showExportModal, setShowExportModal] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null); // Quick Upload Ref
  const [activePresetId, setActivePresetId] = useState("tiktok");
  const [nativeDimensions, setNativeDimensions] = useState<
    { width: number; height: number } | undefined
  >(undefined);

  const [activeLeftTool, setActiveLeftTool] = useState<string>("media");
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);

<<<<<<< HEAD
    const [canvasSettings, setCanvasSettings] = useState<{ bgColor: string; blur: boolean; safeZone: string; padding: string }>({
        bgColor: '#000000',
        blur: false,
        safeZone: 'none',
        padding: 'none'
    });
    
    // --- Global Audio ---
    const [masterVolume, setMasterVolume] = useState(1);
    
    const [hasDismissedEmptyOverlay, setHasDismissedEmptyOverlay] = useState(false);
=======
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
>>>>>>> 5dddf02967b6e38ff806688cf72b0d98e600470c

  // Resize Panel State
  const [leftPanelWidth, setLeftPanelWidth] = useState(320);
  const [isResizing, setIsResizing] = useState(false);
  const minLeftPanelWidth = 260;
  const maxLeftPanelWidth =
    typeof window !== "undefined" ? window.innerWidth * 0.5 : 600; // Max 50% screen width

  const [timelineHeight, setTimelineHeight] = useState(210);
  const [isResizingTimeline, setIsResizingTimeline] = useState(false);
  const minTimelineHeight = 150;
  const maxTimelineHeight =
    typeof window !== "undefined" ? window.innerHeight * 0.7 : 800;

<<<<<<< HEAD
    const previewContainerRef = useRef<HTMLDivElement>(null);

    const handleToggleFullscreen = useCallback(() => {
        if (!previewContainerRef.current) return;
        if (!document.fullscreenElement) {
            previewContainerRef.current.requestFullscreen().catch(err => {
                console.error(`Error attempting to enable fullscreen: ${err.message}`);
            });
        } else {
            document.exitFullscreen();
        }
    }, []);

    // [Stability] Refs for stale closures in Undo/Redo
    const cardsRef = useRef<StudioBlock[]>([]);
    const videoRef = useRef<TimelineItem[]>([]);
    useEffect(() => { cardsRef.current = cards; }, [cards]);
    useEffect(() => { videoRef.current = videoTrackItems; }, [videoTrackItems]);
    // const [exportSettings, setExportSettings] = useState({ resolution: '720p', fps: 30 }); // Moved to Modal logic
=======
  // [Stability] Refs for stale closures in Undo/Redo
  const cardsRef = useRef<StudioBlock[]>([]);
  const videoRef = useRef<TimelineItem[]>([]);
  useEffect(() => {
    cardsRef.current = cards;
  }, [cards]);
  useEffect(() => {
    videoRef.current = videoTrackItems;
  }, [videoTrackItems]);
  const [exportSettings, setExportSettings] = useState({
    resolution: "720p",
    fps: 30,
  }); // Moved to Modal logic
>>>>>>> 5dddf02967b6e38ff806688cf72b0d98e600470c

  // Lifted State for Middle Toolbar (Zoom & Layers)
  const [zoomLevel, setZoomLevel] = useState(50);
  const [manualLayerCount, setManualLayerCount] = useState(2);

  const [layersState, setLayersState] = useState<TimelineLayer[]>([]); // V2 Layer Metadata Tracker

  // [CREATOR MODE] Lifted State
  const [isCreatorMode, setIsCreatorMode] = useState(false);
  const [creatorPlatform, setCreatorPlatform] = useState<
    "tiktok" | "reels" | "shorts"
  >("tiktok");

  // View Mode State replaced by activePresetId

  // --- Toolbar Actions ---
  const handleZoomIn = () => setZoomLevel((prev) => Math.min(prev + 10, 200));
  const handleZoomOut = () => setZoomLevel((prev) => Math.max(prev - 10, 10));
  const handleAddLayer = () => {
    const newLayerId = uuidv4();
    setLayersState((prev) => {
      const newOrder =
        prev.length > 0
          ? Math.max(...prev.map((l) => l.order)) + 1
          : manualLayerCount;
      return [
        ...prev,
        {
          id: newLayerId,
          name: `Layer ${newOrder + 1}`,
          order: newOrder,
          isVisible: true,
          isLocked: false,
          type: "visual",
          clips: [],
        },
      ];
    });
    setManualLayerCount((prev) => prev + 1);
  };

  // Undo/Redo History
  const {
    undo: undoHistory,
    redo: redoHistory,
    pushState,
    canUndo,
    canRedo,
    resetHistory,
  } = useStudioHistory<{
    cards: StudioBlock[];
    videoTrackItems: TimelineItem[];
  }>({ cards: [], videoTrackItems: [] });

  // Canvas Selection Helper
  useEffect(() => {
    const handleDeselect = () => setSelectedItemIds([]);
    window.addEventListener("studio:deselect", handleDeselect);
    return () => window.removeEventListener("studio:deselect", handleDeselect);
  }, []);

  // History Helper (Ref-Safe)
  const recordHistory = useCallback(
    (newCards?: StudioBlock[], newItems?: TimelineItem[]) => {
      // [Ref-Safe] Use provided value OR fall back to current ref
      // This handles cases where one state is closure-stale (passed as undefined)
      pushState({
        cards: newCards ?? cardsRef.current,
        videoTrackItems: newItems ?? videoRef.current,
      });
    },
    [pushState],
  );

  const handleUndo = () => {
    const state = undoHistory();
    if (state) {
      setCards(state.cards);
      setVideoTrackItems(state.videoTrackItems);
    }
  };

  const handleRedo = () => {
    const state = redoHistory();
    if (state) {
      setCards(state.cards);
      setVideoTrackItems(state.videoTrackItems);
    }
  };

  // Wrapper for Timeline updates
  const handleVideoTrackUpdate = useCallback(
    (
      newItems: TimelineItem[] | ((prev: TimelineItem[]) => TimelineItem[]),
      commit = true,
    ) => {
      setVideoTrackItems((prev) => {
        const next = typeof newItems === "function" ? newItems(prev) : newItems;
        if (commit) {
          console.log(
            `[UndoRedo] TrackUpdate: ${prev.length} -> ${next.length} items`,
          );
          // Use cardsRef.current for latest cards state
          pushState({ cards: cardsRef.current, videoTrackItems: next });
        }
        return next;
      });
    },
    [pushState],
  );

  // [Undo/Redo] Wrapper for Cards updates (Voice blocks) + history
  const handleCardsUpdate = useCallback(
    (
      nextOrUpdater: StudioBlock[] | ((prev: StudioBlock[]) => StudioBlock[]),
      commit = true,
    ) => {
      setCards((prev) => {
        const next =
          typeof nextOrUpdater === "function"
            ? nextOrUpdater(prev)
            : nextOrUpdater;
        if (commit) {
          console.log(
            `[UndoRedo] CardsUpdate: ${prev.length} -> ${next.length} cards`,
          );
          // Use videoRef.current for latest timeline state
          pushState({ cards: next, videoTrackItems: videoRef.current });
        }
        return next;
      });
    },
    [pushState],
  );

  const handleExportClick = () => {
    setNativeDimensions(undefined);
    setShowExportModal(true);

    // Detect Native Resolution from Primary Asset
    // Strategy: First visual item (Video/Image) by start time
    const visualItems = videoTrackItems
      .filter((i) => ["video", "image", "scene"].includes(i.type))
      .sort((a, b) => a.start - b.start);

    if (visualItems.length > 0) {
      const primary = visualItems[0];
      const url = (primary as any).url || (primary as any).src; // content or audioUrl? visual usually has url
      // For TimelineItem, video/image usually have 'url' in data or we need to find where it is stored.
      // TimelineItem definition:
      // export interface TimelineItem { ... url?: string ... }
      // Let's assume standard property 'url' or 'file' exists.
      // Based on Timeline.tsx usage: data.url
      if (url) {
        resolveMediaDimensions(
          url,
          primary.type === "video" ? "video" : "image",
        )
          .then((dims) => {
            console.log("[Export] Resolved Native Dims:", dims);
            setNativeDimensions(dims);
          })
          .catch(console.error);
      }
    }
  };

  // [Optim] Warmup FFmpeg on hover
  const hasWarmedUp = useRef(false);

  const warmupExportEngine = useCallback(() => {
    if (hasWarmedUp.current) return;
    hasWarmedUp.current = true;

    // Preload FFmpeg WASM on mount to avoid first-export delay
    import("@/lib/ffmpeg")
      .then((m) => {
        console.log("[Studio] Warming up FFmpeg engine...");
        return m.getFFmpeg();
      })
      .catch((err) => {
        console.error("[Studio] FFmpeg warmup failed:", err);
        // If chunk load error (version mismatch), we should probably reload
        if (
          err.name === "ChunkLoadError" ||
          err.message?.includes("Loading chunk")
        ) {
          console.warn(
            "[Studio] Chunk load error during warmup. Reloading to sync version...",
          );
          window.location.reload();
        } else {
          // Reset on failure so export can retry
          import("@/lib/ffmpeg").then((m) => m.resetFFmpeg()).catch(() => {});
          hasWarmedUp.current = false; // Allow retry
        }
      });
  }, []);

  const confirmExport = async (settings: ExportSettings) => {
    console.log("[Export] confirmExport called with settings:", settings);

<<<<<<< HEAD
    const handleBlockClick = (blockId: string) => {
        setActiveCardId(blockId);
        setSelectedItemIds([]); // Deselect video
        setActiveLeftTool('add');
        setSubTool('voice');
        setIsSidebarOpen(true);
    };

    const handleCanvasClick = (e: React.MouseEvent) => {
        // If clicked on canvas background (not on an item)
        // We rely on bubbling being stopped by items.
        // But if we click on "EditorCanvas" wrapper...
        // For now, if this triggers, we deselect.
        setSelectedItemIds([]); // Deselect video
        setActiveCardId(null);
    };

    // Selection Logic for Properties Panel (New)
    const selectedItem = useMemo(() => {
        if (activeVideoId) {
            const item = videoTrackItems.find(i => i.id === activeVideoId);
            // Ensure we return the item with its transform property
            return item || null;
        }
        if (activeCardId) {
            const c = cards.find(ca => ca.id === activeCardId);
            if (c) return {
                id: c.id,
                type: 'voice' as const,
                volume: c.volume,
                playbackRate: c.playbackRate ?? 1, // [Fix] Use playbackRate for playback, speed for generation
                content: c.content?.blocks?.[0]?.data?.text,
                // [Audio Inspector] Add audio properties
                isMuted: c.isMuted,
                fadeIn: c.fadeIn,
                fadeOut: c.fadeOut,
                trimStart: c.trimStart,
                duration: c.duration
            };
        }
        return null;
    }, [activeVideoId, activeCardId, videoTrackItems, cards]);



    const handleDetachAudio = useCallback(() => {
        const targetId = activeVideoId || activeMedia?.id;
        if (!targetId) return;

        const videoItem = videoTrackItems.find(i => i.id === targetId);
        if (!videoItem || videoItem.type !== 'video' || !videoItem.url) {
            toast.error("Can only detach audio from videos.");
            return;
        }

        // 1. Mute the original video
        handleVideoTrackUpdate(prev =>
            prev.map(item => (item.id === targetId ? { ...item, isMuted: true, volume: 0 } : item))
        );

        // 2. Create a new audio block on the audio track
        const newAudioId = `audio-${Date.now()}`;
        const newAudioItem: TimelineItem = {
            id: newAudioId,
            type: 'music', 
            url: videoItem.url || videoItem.audioUrl,
            audioUrl: videoItem.url || videoItem.audioUrl,
            content: "Detached Audio",
            start: videoItem.start,
            duration: videoItem.duration,
            volume: 1,
            playbackRate: 1
        };

        handleVideoTrackUpdate(prev => [...prev, newAudioItem]);
        
        toast.success("تم فصل الصوت بنجاح! (Detached Audio)");
    }, [activeVideoId, activeMedia?.id, videoTrackItems, handleVideoTrackUpdate]);

    const handleUpdateVolume = useCallback((vol: number) => {
        // Voice block
        if (activeCardId) {
            handleCardsUpdate((prev: StudioBlock[]) =>
                prev.map(c => (c.id === activeCardId ? { ...c, volume: vol } : c))
            );
            return;
        }

        // Visual item (selected or activeMedia fallback)
        const targetId = activeVideoId || activeMedia?.id;
        if (!targetId) return;

        handleVideoTrackUpdate(prev =>
            prev.map(item => (item.id === targetId ? { ...item, volume: vol } : item))
        );
    }, [activeCardId, activeVideoId, activeMedia?.id, handleCardsUpdate, handleVideoTrackUpdate]);

    const handleTrackVolumeChange = useCallback((trackId: string, vol: number) => {
        if (trackId === 't-music') {
            handleVideoTrackUpdate(prev => prev.map(i => i.type === 'music' ? { ...i, volume: vol } : i));
        } else if (trackId.startsWith('t-music-')) {
            const layerIndex = parseInt(trackId.replace('t-music-', ''), 10);
            handleVideoTrackUpdate(prev => prev.map(i => (i.type === 'music' && (i.layerIndex || 0) === layerIndex) ? { ...i, volume: vol } : i));
        } else if (trackId === 't-voice') {
            handleCardsUpdate(prev => prev.map(c => ({ ...c, volume: vol })));
        } else if (trackId.startsWith('t-video-')) {
            const layerIndex = parseInt(trackId.replace('t-video-', ''), 10);
            handleVideoTrackUpdate(prev => prev.map(i => (i.type !== 'music' && (i.layerIndex || 0) === layerIndex) ? { ...i, volume: vol } : i));
        }
    }, [handleVideoTrackUpdate, handleCardsUpdate]);

    const handleDeleteSelection = () => {
        handleContextAction('delete');
    };

    const handleContextAction = (action: string, value?: any) => {
        switch (action) {
            case 'volume':
                if (typeof value === 'number') {
                    if (activeVideoId) {
                        setVideoTrackItems(prev => prev.map(item =>
                            item.id === activeVideoId ? { ...item, volume: value } : item
                        ));
                    } else if (activeCardId) {
                        setCards(prev => prev.map(c =>
                            c.id === activeCardId ? { ...c, volume: value } : c
                        ));
                    }
                }
                break;
            case 'delete':
                if (activeCardId) {
                    const idToDelete = activeCardId;

                    // Optimistic UI Update
                    setCards(prev => {
                        const next = prev.filter(c => c.id !== idToDelete);
                        recordHistory(next, videoTrackItems);
                        return next;
                    });

                    // Prevent reappearance from subscription
                    pendingDeletionsRef.current.add(idToDelete);
                    setActiveCardId(null);

                    // API Call
                    deleteBlock(idToDelete).then(() => {
                        pendingDeletionsRef.current.delete(idToDelete);
                        toast.success('تم الحذف');
                    }).catch(err => {
                        console.error("Failed to delete block", err);
                        pendingDeletionsRef.current.delete(idToDelete);
                        toast.error("فشل الحذف");
                        // Ideally revert UI here, but complex with history
                    });
                } else if (selectedItemIds.length > 0) {
                    setVideoTrackItems(prev => {
                        const next = prev.filter(i => !selectedItemIds.includes(i.id));
                        recordHistory(cards, next);
                        return next;
                    });
                    setSelectedItemIds([]);
                    toast.success(`Deleted ${selectedItemIds.length} items`);
                }
                break;
            case 'copy':
                if (activeCardId) {
                    const card = cards.find(c => c.id === activeCardId);
                    if (card) {
                        setStudioClipboard({ type: 'block', data: card });
                        toast.success('تم النسخ');
                    }
                } else if (activeVideoId) {
                    const item = videoTrackItems.find(i => i.id === activeVideoId);
                    if (item) {
                        setStudioClipboard({ type: 'video', data: item });
                        toast.success('تم نسخ العنصر');
                    }
                } else {
                    toast("لم يتم تحديد عنصر");
                }
                break;
            case 'cut':
                if (activeCardId) {
                    const card = cards.find(c => c.id === activeCardId);
                    if (card) {
                        setStudioClipboard({ type: 'block', data: card });
                        setCards(prev => {
                            const next = prev.filter(c => c.id !== activeCardId);
                            recordHistory(next, videoTrackItems);
                            return next;
                        });
                        setActiveCardId(null);
                        toast.success('تم القص');
                    }
                } else if (activeVideoId) {
                    const item = videoTrackItems.find(i => i.id === activeVideoId);
                    if (item) {
                        setStudioClipboard({ type: 'video', data: item });
                        setVideoTrackItems(prev => {
                            const next = prev.filter(i => i.id !== activeVideoId);
                            recordHistory(cards, next);
                            return next;
                        });
                        setSelectedItemIds([]);
                        toast.success('تم قص العنصر');
                    }
                }
                break;
            case 'paste':
                if (studioClipboard) {
                    if (studioClipboard.type === 'block') {
                        const newId = uuidv4();
                        const newBlock = { ...studioClipboard.data, id: newId };
                        setCards(prev => {
                            const next = [...prev, newBlock];
                            recordHistory(next, videoTrackItems);
                            return next;
                        });
                        toast.success('تم اللصق');
                    } else if (studioClipboard.type === 'video') {
                        const newId = uuidv4();
                        const newItem = {
                            ...studioClipboard.data,
                            id: newId,
                            start: currentTime // Paste at Playhead
                        };
                        setVideoTrackItems(prev => {
                            const next = [...prev, newItem];
                            recordHistory(cards, next);
                            return next;
                        });
                        toast.success('تم لصق العنصر');
                    }
                } else {
                    toast("الحافظة فارغة");
                }
                break;
            case 'duplicate':
                if (activeCardId) {
                    const card = cards.find(c => c.id === activeCardId);
                    if (card) {
                        const newId = uuidv4();
                        const newBlock = { ...card, id: newId };
                        // Insert after current
                        const index = cards.findIndex(c => c.id === activeCardId);
                        setCards(prev => {
                            const newCards = [...prev];
                            newCards.splice(index + 1, 0, newBlock);
                            recordHistory(newCards, videoTrackItems);
                            return newCards;
                        });
                        toast.success('تم التكرار');
                    }
                } else if (activeVideoId) {
                    const item = videoTrackItems.find(i => i.id === activeVideoId);
                    if (item) {
                        const newId = uuidv4();
                        const newItem = { ...item, id: newId, start: item.start + item.duration };
                        setVideoTrackItems(prev => {
                            const next = [...prev, newItem];
                            recordHistory(cards, next);
                            return next;
                        });
                        toast.success('تم تكرار العنصر');
                    }
                }
                break;
            case 'info':
                if (activeCardId) {
                    const card = cards.find(c => c.id === activeCardId);
                    toast(`Block ID: ${card?.id}\nVoice: ${card?.voice}`);
                } else if (activeVideoId) {
                    const item = videoTrackItems.find(i => i.id === activeVideoId);
                    toast(`Type: ${item?.type}\nContent: ${item?.content}\nDuration: ${item?.duration}s`);
                } else {
                    toast(`Project: ${projectTitle}\nBlocks: ${cards.length}\nDuration: ${videoTrackItems.length > 0 ? '...' : '0s'}`);
                }
                break;
        }
    };

    useEffect(() => {
        if (!token) return;

        const fetchData = async () => {
            setIsCriticalLoading(true);
            setLoadingProgress(10);
            setLoadingMessage("يتم تحميل المشروع...");

            try {
                // 1. Fetch Project
                const projectData = await getProjectById(projectId);
                setLoadingProgress(40);

                if (!projectData) {
                    notFound();
                    return;
                }

                // 2. Fetch Voices
                setLoadingMessage("يتم تحضير الاصوات...");
                const voicesData = await fetchVoices().catch(e => { console.error("Voice fetch failed:", e); return []; });
                setLoadingProgress(70);

                // 3. Fetch Records/Assets
                setLoadingMessage("يتم تحضير assets...");
                const blocksData = await fetch(getApiUrl(`/api/project/get-records?projectId=${projectId}`), {
                    cache: 'no-store',
                    headers: { Authorization: `Bearer ${token}` }
                }).then(res => res.ok ? res.json() : []);
                setLoadingProgress(90);

                if (!projectData) {
                    notFound();
                    return;
                }

                const allVoices = voicesData.map((v: Voice) => ({
                    ...v,
                    isPro: v.provider === 'ghaymah' && PRO_VOICES_IDS.includes(v.name)
                }));

                setProject(projectData);

                let loadedItems: any[] = [];
                let loadedLayers: TimelineLayer[] = [];
                let settings: any = {};
                let layerCount = 2;

                if (projectData.blocks_json) {

                    // V2: Layer-Based Architecture
                    if (!Array.isArray(projectData.blocks_json) && projectData.blocks_json.kind === "projectData") {
                        console.log("[Persistence] Loading V2 Project Data");
                        const projectDataV2 = projectData.blocks_json as ProjectDataV2;
                        const flattened = flattenTimelineData(projectDataV2);

                        // Normalize transforms during V2 load
                        loadedItems = flattened.items.map(item => ({
                            ...item,
                            transform: normalizeTransform(item.transform)
                        }));
                        layerCount = flattened.layerCount;
                        loadedLayers = flattened.layers;
                        if (flattened.settings?.activePresetId) {
                            setActivePresetId(flattened.settings.activePresetId);
                        }
                    }
                    // V1: Legacy Flat Array
                    else if (Array.isArray(projectData.blocks_json)) {
                        console.log("[Persistence] Loading V1 Legacy Data");
                        loadedItems = projectData.blocks_json;

                        // Extract Settings (Legacy Piggyback)
                        const settingsItemIndex = loadedItems.findIndex((i: any) => i.type === 'settings');
                        if (settingsItemIndex !== -1) {
                            try {
                                const s = JSON.parse(loadedItems[settingsItemIndex].content);
                                if (s.activePresetId) setActivePresetId(s.activePresetId);
                            } catch (e) {
                                console.error('[Persistence] Failed to parse settings', e);
                            }
                            loadedItems.splice(settingsItemIndex, 1);
                        }

                        // Sanitize Items logic (same as before)
                        loadedItems = loadedItems.map((item: any) => ({
                            ...item,
                            transform: normalizeTransform(item.transform),
                            start: Number(item.start) || 0,
                            duration: Number(item.duration) || 5,
                            layerIndex: (item.layerIndex !== undefined && item.layerIndex !== null) ? Number(item.layerIndex) : 0,

                        }));

                        // Calculate Max Layer
                        loadedItems.forEach((item: any) => {
                            if (item.layerIndex !== undefined) {
                                layerCount = Math.max(layerCount, item.layerIndex + 1);
                            }
                        });
                    }

                    setVideoTrackItems(loadedItems);
                    setManualLayerCount(layerCount);
                    setLayersState(loadedLayers); // Sync V2 layers
                }

                setTimelineLoaded(true);
                setProjectTitle(projectData.name || "Untitled Project");
                setProjectDescription(projectData.description || "");
                setVoices(allVoices);

                const processedCards = blocksData
                    .filter((b: any) => {
                        if (b.id === 'merge' || b.block_index === 'merge' || b.block_index === 'record' || b.block_index === 'merged_blocks') return false;
                        if (b.s3_url && (typeof b.s3_url === 'string') && (b.s3_url.includes('_block') || b.s3_url.includes('_final'))) return false;
                        return true;
                    })
                    .map((card: StudioBlock) => {
                        let parsedContent = card.content;
                        if (typeof parsedContent === 'string') {
                            try {
                                parsedContent = JSON.parse(parsedContent);
                            } catch (e) {
                                console.error("Failed to parse card content:", e);
                                parsedContent = { blocks: [] };
                            }
                        }
                        if (!parsedContent || !parsedContent.blocks) {
                            parsedContent = { blocks: [], time: Date.now(), version: "2.28.2" };
                        }

                        return {
                            ...card,
                            content: parsedContent,
                            audioUrl: card.s3_url || card.audioUrl,
                            duration: card.duration ? (card.duration > 100 ? card.duration / 1000 : card.duration) : card.duration,
                            isGenerating: false
                        };
                    });

                setCards(processedCards);

                if (blocksData.length > 0) {
                    setActiveCardId(blocksData[0].id);
                }

                // Initialize History with loaded data
                resetHistory({
                    cards: processedCards,
                    videoTrackItems: loadedItems
                });

            } catch (err) {
                console.error("Failed to fetch project data:", err);
                setError("Failed to load project data.");
            } finally {
                setIsCriticalLoading(false);
            }
        };

        fetchData();
    }, [projectId, token]);




    // Keep track of active card ID in a ref to use inside subscription callback
    const activeCardIdRef = useRef<string | null>(null);
    useEffect(() => {
        activeCardIdRef.current = activeCardId;
    }, [activeCardId]);

    // Keep track of layers in a ref to avoid circular dependencies in saveTimeline
    const layersStateRef = useRef<TimelineLayer[]>([]);
    useEffect(() => {
        layersStateRef.current = layersState;
    }, [layersState]);

    // Subscription Effect
    useEffect(() => {
        if (!projectId) return;

        const unsubscribe = subscribeToBlocks(projectId, (serverBlocks) => {
            console.groupCollapsed("🔔 Subscription Update");
            console.log("Server Blocks:", serverBlocks);
            console.log("Server IDs:", serverBlocks.map(b => b.id));

            setCards(currentCards => {
                const rawServerIds = new Set(serverBlocks.map(b => b.id));

                const validServerBlocks = Array.from(new Map(serverBlocks.map(b => [b.id, b])).values())
                    .filter(b => {
                        if (pendingDeletionsRef.current.has(b.id)) return false; // Ignore if pending delete
                        if (b.id === 'merge' || b.block_index === 'merge' || b.block_index === 'record' || b.block_index === 'merged_blocks') return false;
                        if (!b.content || !Array.isArray(b.content.blocks)) return false;
                        if (b.s3_url && (b.s3_url.includes('_block') || b.s3_url.includes('_final'))) {
                            return false;
                        }
                        return true;
                    });

                const serverCards = validServerBlocks.map(serverBlock => {
                    const existingCard = currentCards.find(c => c.id === serverBlock.id);
                    const isGenerated = !!serverBlock.s3_url;

                    // CRITICAL FIX: If this is the active card, prefer local state for content/voice to avoid flickering/overwriting user input from stale server echoes
                    const isActive = existingCard && existingCard.id === activeCardIdRef.current;

                    const localAudioUrl = existingCard?.audioUrl;
                    const localIsGenerating = existingCard?.isGenerating;

                    let newIsGenerating = false;

                    if (localIsGenerating) {
                        // If we are locally generating, only stop if:
                        // 1. Error occurred
                        // 2. We got a NEW s3_url (different from previous)
                        if (serverBlock.error) {
                            newIsGenerating = false;
                        } else if (serverBlock.s3_url && serverBlock.s3_url !== localAudioUrl) {
                            newIsGenerating = false;
                        } else {
                            // Still waiting for update (s3_url is same as old one, or empty)
                            newIsGenerating = true;
                        }
                    } else {
                        // Not generating locally? Then we aren't generating.
                        newIsGenerating = false;
                    }

                    return {
                        ...serverBlock,
                        content: isActive ? existingCard!.content : serverBlock.content, // Trust local content if active
                        // [Audio Inspector] Preserve local audio props if server missed them
                        volume: serverBlock.volume ?? existingCard?.volume ?? 1,
                        isMuted: serverBlock.isMuted ?? existingCard?.isMuted ?? false,
                        fadeIn: serverBlock.fadeIn ?? existingCard?.fadeIn ?? 0,
                        fadeOut: serverBlock.fadeOut ?? existingCard?.fadeOut ?? 0,
                        trimStart: serverBlock.trimStart ?? existingCard?.trimStart ?? 0,
                        playbackRate: serverBlock.playbackRate ?? existingCard?.playbackRate ?? 1,

                        audioUrl: serverBlock.s3_url || existingCard?.audioUrl,
                        duration: serverBlock.duration ? (serverBlock.duration > 100 ? serverBlock.duration / 1000 : serverBlock.duration) : (existingCard?.duration || 0),
                        isGenerating: newIsGenerating,
                        // Use server voice if available, otherwise fallback to existing or default. Trust local if active.
                        voice: isActive ? existingCard!.voice : (serverBlock.voice || existingCard?.voice || "ar-EG-ShakirNeural"),
                        // Provide provider if available
                        provider: isActive ? existingCard?.provider : (serverBlock.provider || existingCard?.provider),
                        voiceSelected: existingCard?.voiceSelected ?? true,
                        isArabic: existingCard?.isArabic ?? true,
                        job_id: newIsGenerating ? existingCard?.job_id : undefined,
                        error: serverBlock.error
                    } as StudioBlock;
                });

                const localOnlyCards = currentCards.filter(localCard =>
                    !rawServerIds.has(localCard.id)
                );

                const mergedCards = [...serverCards, ...localOnlyCards].sort((a, b) => {
                    const idxA = parseInt(a.block_index);
                    const idxB = parseInt(b.block_index);
                    const indexA = Number.isFinite(idxA) ? idxA : 1e9;
                    const indexB = Number.isFinite(idxB) ? idxB : 1e9;
                    if (indexA !== indexB) {
                        return indexA - indexB;
                    }
                    // Secondary sort by creation time to prevent jitter
                    const timeA = new Date(a.created_at || 0).getTime();
                    const timeB = new Date(b.created_at || 0).getTime();
                    if (timeA !== timeB) return timeA - timeB;
                    return a.id.localeCompare(b.id);
                });

                console.log("Current Local Cards:", currentCards.map(c => c.id));
                console.log("Merged Cards Result:", mergedCards.map(c => c.id));
                console.groupEnd();

                setTimeout(() => {
                    serverCards.forEach(newCard => {
                        const oldCard = currentCards.find(c => c.id === newCard.id);
                        if (oldCard && !oldCard.audioUrl && newCard.audioUrl) {
                            toast.success("تم توليد الصوت بنجاح", { id: newCard.id, position: 'top-right' });
                        }
                        if (oldCard && !oldCard.error && newCard.error) {
                            toast.error(`فشل توليد الصوت: ${newCard.error}`, { id: newCard.id, position: 'top-right' });
                        }
                    });
                }, 0);

                return mergedCards;
            });
        }, (err) => {
            console.error("Subscription Error:", err);
            toast.error("Service disconnected. You may need to refresh if issues persist.", { id: 'conn-err' });
        });

        return () => {
            if (unsubscribe && typeof unsubscribe.unsubscribe === 'function') {
                unsubscribe.unsubscribe();
            }
        };
    }, [projectId]);

    const activeCard = cards.find(c => c.id === activeCardId);

    const toggleSidebar = () => {
        setIsSidebarOpen(!isSidebarOpen);
    };

    // Auto-save for project name and description
    useEffect(() => {
        if (isInitialLoad.current) return;
        if (!token) return;
        if (!project) return; // Guard: Project not loaded
        if (!projectTitle || projectTitle.trim() === "") return; // Guard: Empty title overwrite prevents

        console.log("[AutoSave] Queueing metadata save:", { projectTitle, projectDescription });

        const handler = setTimeout(() => {
            console.log("[AutoSave] Executing metadata save...", { projectTitle });
            updateProject(projectId, projectTitle, projectDescription, token)
                .then(res => console.log("[AutoSave] Metadata saved details:", res))
                .catch(err => {
                    console.error("Auto-save for metadata failed:", err);
                });
        }, 2000);
        return () => clearTimeout(handler);
    }, [projectTitle, projectDescription, projectId, token, project]);

    // --- Persistence Logic ---

    // 1. Voice Blocks Persistence (cards -> blocks table)
    const saveVoiceBlocks = useCallback(async (blocksToSave: StudioBlock[]) => {
        // console.log("Saving voice blocks...", blocksToSave.length);
        try {
            const payload = JSON.stringify({
                projectId: projectId,
                blocksJson: blocksToSave,
            });
            console.log(`[Persistence] Saving blocks. Payload size: ${payload.length} chars`);

            await fetch(`/api/project/save-editor-blocks`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: payload,
            });
        } catch (err) {
            console.error("Voice blocks save failed:", err);
        }
    }, [projectId]);

    const handleRequestAddLayer = useCallback(() => {
        const newLayerId = uuidv4();
        setLayersState(prev => {
            const newOrder = prev.length > 0 ? Math.max(...prev.map(l => l.order)) + 1 : manualLayerCount;
            return [...prev, {
                id: newLayerId,
                name: `Layer ${newOrder + 1}`,
                order: newOrder,
                isVisible: true,
                isLocked: false,
                type: 'visual',
                clips: []
            }];
        });
        setManualLayerCount(prev => prev + 1);
    }, [manualLayerCount]);

    const handleLayerUpdate = useCallback((layerId: string, updates: Partial<TimelineLayer>) => {
        setLayersState(prev => prev.map(l => l.id === layerId ? { ...l, ...updates } : l));
    }, []);

    const handleLayerReorder = useCallback((fromIndex: number, toIndex: number) => {
        setLayersState(prev => {
            const newLayers = [...prev];
            // Ensure sorted by order before splice (just in case)
            newLayers.sort((a, b) => a.order - b.order);

            // Move layer
            const [movedLayer] = newLayers.splice(fromIndex, 1);
            newLayers.splice(toIndex, 0, movedLayer);

            // Re-normalize 'order' and build map
            // Map: LayerID -> NewOrder
            const orderMap = new Map<string, number>();

            newLayers.forEach((l, index) => {
                l.order = index;
                orderMap.set(l.id, index);
            });

            // Update items to match new layer structure
            setVideoTrackItems(prevItems => {
                return prevItems.map(item => {
                    // Strategy 1: Direct Link (V2)
                    if (item.layerId && orderMap.has(item.layerId)) {
                        return { ...item, layerIndex: orderMap.get(item.layerId)! };
                    }

                    // Strategy 2: Implicit Link (V1 Index Match) - Fallback
                    // Find which layer WAS at the item's current layerIndex
                    // But 'prev' (layersState) is closed over.
                    // Actually, fromIndex/toIndex logic implies we know the permutation.
                    // But safely, we can see if we can find the layer that effectively claims this item.
                    // Ideally V1 items should be linked or we rely on 'movedLayer'.

                    // If simple swap:
                    // If item was at `fromIndex`, it moves to `toIndex`.
                    // If item was between, it shifts.
                    // Actually, if we just track ID... 
                    // Let's assume V2 Linkage is primary. If missing, we might de-sync slightly but V1->V2 migration happens on save.
                    // Let's rely on mapping current items' layerIndex? 
                    // No, simpler: 
                    // If item.layerIndex === fromIndex -> toIndex? 
                    // This is only true for the moved layer.
                    // Other layers shifted up/down.

                    // Let's implement robust shift logic for fallback:
                    let newIndex = item.layerIndex ?? 0;
                    if (newIndex === fromIndex) {
                        newIndex = toIndex;
                    } else if (fromIndex < toIndex) {
                        // Moved down (e.g. 0 -> 2). Items at 1, 2 shift to 0, 1. (Index - 1)
                        if (newIndex > fromIndex && newIndex <= toIndex) {
                            newIndex--;
                        }
                    } else if (fromIndex > toIndex) {
                        // Moved up (e.g. 2 -> 0). Items at 0, 1 shift to 1, 2. (Index + 1)
                        if (newIndex >= toIndex && newIndex < fromIndex) {
                            newIndex++;
                        }
                    }
                    return { ...item, layerIndex: newIndex };
                });
            });

            return newLayers;
        });
    }, []);

    const handleDeleteLayer = useCallback((layerId: string) => {
        // Try V2 Layer State First
        const layer = layersState.find(l => l.id === layerId);

        // V1 Fallback (Regex for t-video-X)
        const match = layerId.match(/^t-video-(\d+)$/);
        const layerIndex = match ? parseInt(match[1]) : (layer?.order ?? -1);

        if (!layer && !match) return;

        // Count items to confirm
        const layerItems = videoTrackItems.filter(i =>
            (i.layerId === layerId) || (layerIndex !== -1 && i.layerIndex === layerIndex)
        );

        if (layerItems.length > 0) {
            if (!confirm(`Layer "${layer?.name || `Layer ${layerIndex}`}" contains ${layerItems.length} clips. Delete anyway?`)) {
                return;
            }
        }

        // 1. Remove items
        setVideoTrackItems(prev => prev.filter(i =>
            !((i.layerId === layerId) || (layerIndex !== -1 && i.layerIndex === layerIndex))
        ));

        // 2. Remove V2 layer if exists
        if (layer) {
            setLayersState(prev => prev.filter(l => l.id !== layerId));
        }

        // 3. Handle V1 Manual Count reduction
        if (manualLayerCount > 1) {
            setManualLayerCount(prev => prev - 1);
            // Shift items down if V1
            if (layerIndex !== -1) {
                setVideoTrackItems(prev => prev.map(item => {
                    if (item.layerIndex !== undefined && item.layerIndex !== null && item.layerIndex > layerIndex) {
                        return { ...item, layerIndex: item.layerIndex - 1 };
                    }
                    return item;
                }));
            }
        }
    }, [layersState, videoTrackItems, manualLayerCount]);



    const handleClearLayer = useCallback((layerId: string) => {
        const layer = layersState.find(l => l.id === layerId);
        if (!layer) return;

        if (confirm(`Clear all clips from "${layer.name}"?`)) {
            setVideoTrackItems(prev => prev.filter(i =>
                !((i.layerId === layerId) || (!i.layerId && i.layerIndex === layer.order))
            ));
        }
    }, [layersState]);

    const handleDuplicateLayer = useCallback((layerId: string) => {
        const layer = layersState.find(l => l.id === layerId);
        if (!layer) return;

        const newLayerId = uuidv4();
        const newOrder = layersState.length; // Add to top? Or below current?
        // User behavior: usually duplicates below? Or at bottom?
        // Let's add at bottom (top of stack visually)

        // Clone Items
        const layerItems = videoTrackItems.filter(i =>
            (i.layerId === layerId) || (!i.layerId && i.layerIndex === layer.order)
        );

        const newItems = layerItems.map(item => ({
            ...item,
            id: uuidv4(),
            layerId: newLayerId,
            layerIndex: newOrder // Temporary
        }));

        setLayersState(prev => [
            ...prev,
            { ...layer, id: newLayerId, order: newOrder, name: `${layer.name} (Copy)` }
        ]);

        setVideoTrackItems(prev => [...prev, ...newItems]);
        setManualLayerCount(prev => prev + 1);
    }, [layersState, videoTrackItems]);

    // 2. Timeline Persistence (videoTrackItems -> projects.blocks_json)
    const saveTimeline = useCallback(async (itemsToSave: TimelineItem[], opts?: { force?: boolean }) => {
        // [Safety Guard] Prevent Empty Saves (Wipe Protection) unless forced
        const force = !!opts?.force;
        if (!force && !itemsToSave.length && layersStateRef.current.length === 0) {
            console.warn('[Timeline Save] Skipped empty timeline save (Safety Guard)');
            return;
        }

        // V2: Structure Data
        const structuredData = structureTimelineData(
            itemsToSave,
            manualLayerCount,
            activePresetId,
            layersStateRef.current
        );

        // [Safety Guard] Schema Assertion
        if (structuredData.kind !== "projectData" || structuredData.version !== 2 || !Array.isArray(structuredData.layers)) {
            console.error('[Timeline Save] Invalid timeline schema generated. Save aborted.', structuredData);
            throw new Error('Invalid timeline schema assertion failed');
        }

        console.log(`[Persistence] Saving Timeline V2 (${structuredData.layers.length} layers, ${itemsToSave.length} clips)`);

        // Sync back generated IDs/Layers to state so we permit them next time
        // Only update if IDs changed or new layers added to avoid loops
        const hasChanges = structuredData.layers.length !== layersStateRef.current.length ||
            structuredData.layers.some((l, i) => l.id !== layersStateRef.current[i]?.id);

        if (hasChanges) {
            console.log("[Persistence] Updating Layer State with new IDs");
            // We need to defer this to avoid "cannot update while rendering" if triggered synchronously
            setTimeout(() => setLayersState(structuredData.layers), 0);
        }

        try {
            await fetch(`/api/project/save-timeline`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    projectId: projectId,
                    blocksJson: structuredData,
                }),
            });
        } catch (err: any) {
            console.error("Timeline save failed:", err);
        }
    }, [projectId, activePresetId, manualLayerCount]);

    const lastSavedCardsState = useRef<string>("");
    const lastSavedTimelineState = useRef<string>("");

    // Effect: Autosave Voice Blocks
    useEffect(() => {
        if (isInitialLoad.current) return;

        const handler = setTimeout(() => {
            // [Guard] Only save if not initial load (allow empty voice saves)
            if (!isInitialLoad.current) {
                const currentCardsString = JSON.stringify(cards.map(c => ({
                    ...c,
                    isGenerating: false,
                    voiceSelected: c.voiceSelected
                })));

                if (currentCardsString !== lastSavedCardsState.current) {
                    saveVoiceBlocks(cards);
                    lastSavedCardsState.current = currentCardsString;
                }
            }
        }, 1500);
        return () => clearTimeout(handler);
    }, [cards, saveVoiceBlocks]);

    // Effect: Autosave Timeline
    useEffect(() => {
        if (isInitialLoad.current) {
            isInitialLoad.current = false;
            return;
        }
        if (!timelineLoaded) return; // Guard: Do not save if timeline not loaded (prevents wiping)

        const handler = setTimeout(() => {
            // [Perf] Minimal signature for autosave detection
            const currentItemsString = JSON.stringify(videoTrackItems);

            if (currentItemsString !== lastSavedTimelineState.current) {
                saveTimeline(videoTrackItems);
                lastSavedTimelineState.current = currentItemsString;
            }
        }, 3000); // Wait 3 seconds of settling

        return () => clearTimeout(handler);
    }, [videoTrackItems, saveTimeline, timelineLoaded]);

    // Effect: Resume Background AI Transcription Polling
    useEffect(() => {
        if (!timelineLoaded || !videoTrackItems) return;
        
        // Find items that were left processing when the user exited the page
        const processingItems = videoTrackItems.filter(i => i.transcriptStatus === 'processing' && i.transcriptJobId);
        
        processingItems.forEach(item => {
            const uploadId = item.transcriptJobId;
            if (!uploadId) return;
            
            console.log(`[AI Recovery] Resuming transcript polling for item: ${item.id}`);
            
            const pollInterval = setInterval(async () => {
                try {
                    const pollRes = await fetch(`/api/transcript/result/${encodeURIComponent(uploadId)}`);
                    if (!pollRes.ok) return;
                    const pollData = await pollRes.json();
                    
                    if (pollData.status === 'done') {
                        clearInterval(pollInterval);
                        setVideoTrackItems(prev => prev.map(i => i.id === item.id ? {
                            ...i,
                            transcript: pollData.text,
                            transcriptSegments: pollData.segments,
                            transcriptStatus: 'done'
                        } : i));
                        toast.success('AI Transcript recovered & ready!', { icon: '📝' });
                    } else if (pollData.status === 'error') {
                        clearInterval(pollInterval);
                        setVideoTrackItems(prev => prev.map(i => i.id === item.id ? { ...i, transcriptStatus: 'error' } : i));
                        toast.error('Recovered transcription failed.');
                    }
                } catch (err) {
                    console.error('Polling recovery error:', err);
                }
            }, 5000);
            
            setTimeout(() => clearInterval(pollInterval), 5 * 60 * 1000); // 5 min timeout
        });
        
    }, [timelineLoaded]); // Only run once when timeline natively loads;

    const addCard = useCallback((currentVoices = voices) => {
        const newCardId = uuidv4();
        const defaultVoice = "ar-EG-ShakirNeural";

        setCards(prevCards => {
            const newCard: StudioBlock = {
                id: newCardId,
                project_id: projectId,
                block_index: prevCards.length.toString(),
                content: {
                    time: Date.now(),
                    blocks: [{ id: uuidv4(), type: 'paragraph', data: { text: '' } }],
                    version: "2.28.2"
                },
                s3_url: '',
                created_at: new Date().toISOString(),
                voice: defaultVoice,
                isGenerating: false,
                isArabic: enableTashkeel,
                voiceSelected: false,
            };
            const next = [...prevCards, newCard];
            recordHistory(next, videoTrackItems);
            return next;
        });
        setActiveCardId(newCardId);
    }, [voices, projectId, enableTashkeel]);

    // Effect to calculate audio durations when audioUrl is present - REMOVED (Server handles this)
    // useEffect(() => { ... }, [cards]);

    const updateCard = useCallback((id: string, data: Partial<StudioBlock>) => {
        setCards(currentCards =>
            currentCards.map(card =>
                card.id === id ? { ...card, ...data } : card
            )
        );
    }, []);

    const removeCard = useCallback(async (id: string) => {
        setCards(prev => prev.filter(card => card.id !== id));
    }, []);

    const handleApplyVoice = (voiceName: string) => {
        if (activeCardId) {
            const selectedVoice = voices.find(v => v.name === voiceName);
            const isArabicVoice = false;
            updateCard(activeCardId, {
                voice: voiceName,
                isArabic: isArabicVoice,
                voiceSelected: true,
                audioUrl: undefined,
                s3_url: '',
                duration: undefined,
                job_id: undefined,
            });
            toast.success(`Voice applied. Audio will be regenerated.`);
        }
    };

    const handleCreateAndGenerateVoice = async (text: string, voice: Voice, provider: string, speed: number, pitch: number) => {
        if (!user) return;

        let targetBlockId = uuidv4();
        let isNewBlock = true;

        // Check if we can reuse the active block
        if (activeCardId) {
            const activeCard = cards.find(c => c.id === activeCardId);
            // Reuse if it has no audio (is a draft/ghost)
            if (activeCard && !activeCard.audioUrl && !activeCard.s3_url) {
                targetBlockId = activeCardId;
                isNewBlock = false;
            }
        }

        if (isNewBlock) {
            // [LIMIT] Check total voice duration
            const totalDuration = cards.reduce((acc, c) => acc + (c.duration || 0), 0);
            if (totalDuration >= MAX_TIMELINE_DURATION) {
                toast.error(`Cannot add more blocks. Timeline limit is ${MAX_TIMELINE_DURATION}s.`);
                return;
            }

            // Create initial card
            const newCard: StudioBlock = {
                id: targetBlockId,
                project_id: projectId,
                block_index: String(cards.length),
                content: {
                    time: Date.now(),
                    blocks: [{ id: uuidv4(), type: 'paragraph', data: { text } }],
                    version: "2.28.2"
                },
                s3_url: '',
                created_at: new Date().toISOString(),
                voice: voice.name,
                provider: provider,
                speed: speed,
                pitch: pitch,
                isGenerating: true,
                isArabic: enableTashkeel,
                voiceSelected: true,
            };

            const updatedCards = [...cards, newCard];
            setCards(updatedCards);
            setActiveCardId(targetBlockId);

            // Force save immediately
            await saveVoiceBlocks(updatedCards);
        } else {
            // Update existing card state to generating
            updateCard(targetBlockId, {
                voice: voice.name,
                isGenerating: true,
                isArabic: enableTashkeel,
                voiceSelected: true,
                error: undefined,
                content: {
                    time: Date.now(),
                    blocks: [{ id: uuidv4(), type: 'paragraph', data: { text } }],
                    version: "2.28.2"
                }
            });
        }

        try {
            // Use block ID as toast ID so subscription can update it
            toast.loading('جاري توليد الصوت...', { id: targetBlockId, position: 'top-right' });
            const sanitizedText = text.replace(/[^\u0621-\u064A\u0660-\u0669\u064B-\u0652a-zA-Z0-9\s،.؟]/g, '');

            const res = await fetch(`/api/tts/generate-segment`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    text: sanitizedText,
                    voice: voice.voiceId,
                    provider: voice.provider,
                    project_id: projectId,
                    user_id: user.id,
                    arabic: enableTashkeel,
                    block_id: targetBlockId // Pass block ID for server update
                }),
            });

            const job = await res.json();
            if (!res.ok) {
                throw new Error(job.error || 'Generation failed');
            }

            // Update card with job_id, but don't wait. Subscription will handle the rest.
            updateCard(targetBlockId, {
                job_id: job.job_id,
                isGenerating: true
            });

            const toastId = toast.loading('جاري بدء التوليد...', { position: 'top-right' });
            toast.success('تم بدء التوليد', { id: toastId, position: 'top-right' });

        } catch (error: any) {
            console.error("Generation error:", error);
            updateCard(targetBlockId, { error: error.message, isGenerating: false });
            toast.error(`فشل بدء التوليد: ${error.message}`, { position: 'top-right' });
        }
    };

    const handleGenerate = async () => {
        if (isGenerating) return;
        if (!user) return;

        if (cards.length > 50) {
            toast.error('لقد تجاوزت الحد الأقصى لعدد الكتل المسموح به وهو 50.');
            return;
        }

        for (const card of cards) {
            const text = card.content.blocks.map(b => b.data.text).join(' \n');
            const wordCount = text.split(/\s+/).filter(Boolean).length;
            if (wordCount > 1000) {
                toast.error(`تجاوزت كتلة واحدة الحد الأقصى للكلمات وهو 1000 كلمة. (الكتلة الحالية: ${wordCount} كلمة)`);
                return;
            }
        }

        const cardsToGenerate = cards.filter(card =>
            card.content.blocks.some(b => b.data.text && b.data.text.trim().length > 0) &&
            !card.audioUrl &&
            !card.isGenerating
        );
        if (cardsToGenerate.length === 0) {
            toast.error('أضف نصًا لإنشاء الصوت أو انتظر حتى تكتمل العملية الحالية.');
            return;
        }

        setIsGenerating(true);
        posthog.capture('tts_generation_started', { block_count: cardsToGenerate.length, project_id: project?.id });
        const generationToastId = toast.loading(`Generating audio for ${cardsToGenerate.length} block(s)...`);

        setCards(currentCards =>
            currentCards.map(card =>
                cardsToGenerate.find(c => c.id === card.id)
                    ? { ...card, isGenerating: true, job_id: undefined, error: undefined } // Reset error state
                    : card
            )
        );

        const BATCH_SIZE = 1;

        type GenerationResult = {
            id: string;
            s3_url: string;
            audioUrl: string;
            duration: number;
            job_id: string;
            error?: undefined;
        } | {
            id: string;
            error: string;
            s3_url?: undefined;
            audioUrl?: undefined;
            duration?: undefined;
            job_id?: undefined;
        };

        const allResults: GenerationResult[] = [];
        for (let i = 0; i < cardsToGenerate.length; i += BATCH_SIZE) {
            const batch = cardsToGenerate.slice(i, i + BATCH_SIZE);

            const generationPromises = batch.map(async (card): Promise<GenerationResult> => {
                const sanitizedText = card.content.blocks.map(b => b.data.text).join(' \n').replace(/[^\u0621-\u064A\u0660-\u0669\u064B-\u0652a-zA-Z0-9\s،.؟]/g, '');
                const selectedVoice = voices.find(v => v.name === card.voice);

                const doGenerate = async (withDiacritics: boolean): Promise<GenerationResult> => {
                    if (selectedVoice?.provider === 'ghaymah' && MAINTENANCE_VOICES.includes(selectedVoice.voiceId)) {
                        const voiceName = selectedVoice?.characterName || card.voice;
                        throw new Error(`Voice "${voiceName}" is currently under maintenance.`);
                    }

                    if (!selectedVoice) {
                        throw new Error(`Voice for block with text "${card.content.blocks[0].data.text.substring(0, 20)}"... not found. Please re-select a voice.`);
                    }

                    const provider = selectedVoice.provider;

                    const res = await fetch(`/api/tts/generate-segment`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            text: sanitizedText,
                            voice: selectedVoice.voiceId,
                            provider: provider,
                            project_id: projectId,
                            user_id: user?.id,
                            arabic: withDiacritics,

                            block_id: card.id,
                            speed: card.speed || 1,
                            pitch: card.pitch || 1
                        }),
                    });
                    const job = await res.json();
                    if (!res.ok) {
                        let errorMessage = 'Failed to start generation job.';
                        if (job.error) {
                            errorMessage = typeof job.error === 'object' ? JSON.stringify(job.error) : job.error;
                        }
                        throw new Error(errorMessage);
                    }

                    // For batch generation, we might still want to wait or just rely on subscriptions.
                    // If we rely on subscriptions, we can't easily track "batch progress" here.
                    // So for now, let's keep the polling logic for BATCH generation, OR refactor it to just fire-and-forget
                    // and let the subscription update the UI.
                    // Given the requirement is to use subscriptions, let's switch to fire-and-forget for batch too.

                    // However, to keep the "toast" progress accurate, we might need to listen to the subscription updates
                    // which is hard inside this loop.
                    // For simplicity and robustness in this refactor, I will keep the polling for BATCH generation
                    // BUT I will use the new server-side worker if possible? No, the worker is fire-and-forget.
                    // So if I use the new API, I get a job_id immediately.
                    // I should probably just return the job_id and let the subscription handle the update.

                    return { id: card.id, job_id: job.job_id, s3_url: '', audioUrl: '', duration: 0 };
                };

                try {
                    // const toastId = toast.loading('جاري توليد الصوت...', { position: 'top-right' });
                    const result = await doGenerate(card.isArabic || false);
                    // toast.success('تم توليد الصوت بنجاح', { id: toastId, position: 'top-right' });
                    return result;
                } catch (error: any) {
                    return { id: card.id, error: error.message };
                }
            });

            const batchResults = await Promise.all(generationPromises);
            allResults.push(...batchResults);

            if (i + BATCH_SIZE < cardsToGenerate.length) {
                await new Promise(resolve => setTimeout(resolve, 2000));
            }
        }

        // Update cards with job_ids so subscription can pick them up (or just to show generating state)
        setCards(currentCards => {
            const newCards = [...currentCards];
            allResults.forEach(result => {
                const cardIndex = newCards.findIndex(c => c.id === result.id);
                if (cardIndex !== -1) {
                    if (result.error) {
                        newCards[cardIndex] = {
                            ...newCards[cardIndex],
                            isGenerating: false,
                            error: result.error,
                        };
                    } else {
                        newCards[cardIndex] = {
                            ...newCards[cardIndex],
                            isGenerating: true, // Keep generating until subscription updates it
                            job_id: result.job_id,
                            error: undefined,
                        };
                    }
                }
            });
            return newCards;
        });

        const successCount = allResults.filter(r => !r.error).length;
        const errorCount = allResults.filter(r => r.error).length;
        posthog.capture('tts_generation_completed', { success_count: successCount, error_count: errorCount, project_id: project?.id });
        toast.success(`Started generation for ${successCount} blocks.`, { id: generationToastId });
        setIsGenerating(false);
    };

    const handleUpdateBlock = async (blockId: string, text: string, voice: Voice, provider: string, speed: number, pitch: number) => {
        // Reuse generation logic but update existing block
        const card = cards.find(c => c.id === blockId);
        if (!card) return;

        updateCard(blockId, {
            voice: voice.name,
            provider: voice.provider,
            speed: speed,
            pitch: pitch,
            isGenerating: true,
            isArabic: enableTashkeel,
            voiceSelected: true,
            error: undefined
        });

        try {
            const toastId = toast.loading('جاري تحديث الصوت...', { position: 'top-right' });
            const sanitizedText = text.replace(/[^\u0621-\u064A\u0660-\u0669\u064B-\u0652a-zA-Z0-9\s،.؟]/g, '');

            const res = await fetch(`/api/tts/generate-segment`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    text: sanitizedText,
                    voice: voice.voiceId,
                    provider: voice.provider,
                    project_id: projectId,
                    user_id: user?.id,
                    arabic: enableTashkeel,
                    block_id: blockId // Pass block ID
                }),
            });

            const job = await res.json();
            if (!res.ok) {
                throw new Error(job.error || 'Generation failed');
            }

            updateCard(blockId, {
                job_id: job.job_id,
                isGenerating: true,
                content: {
                    ...card.content,
                    blocks: [{ ...card.content.blocks[0], data: { text } }]
                }
            });

            toast.success('تم بدء التحديث', { id: toastId, position: 'top-right' });

        } catch (error: any) {
            console.error("Update error:", error);
            updateCard(blockId, { error: error.message, isGenerating: false });
            toast.error(`فشل بدء التحديث: ${error.message}`, { position: 'top-right' });
        }
    };

    const handleDeleteBlock = async (blockId: string) => {
        if (confirm('هل أنت متأكد من حذف هذا المقطع؟')) {
            const cardToDelete = cards.find(c => c.id === blockId);

            // Optimistic update
            await removeCard(blockId);
            if (activeCardId === blockId) {
                setActiveCardId(null);
            }

            // Server update
            try {
                console.log("Deleting block:", blockId);
                await deleteBlock(blockId);
                toast.success('تم حذف المقطع', { position: 'top-right' });
            } catch (error: any) {
                console.warn("Failed to delete block by ID, trying by index...", error);

                // Fallback: Try deleting by index if ID fails (e.g. mismatch)
                if (cardToDelete && cardToDelete.block_index) {
                    try {
                        await deleteBlockByIndex(projectId, cardToDelete.block_index);
                        toast.success('تم حذف المقطع (بالفهرس)', { position: 'top-right' });
                        return;
                    } catch (indexError) {
                        console.error("Failed to delete block by index:", indexError);
                    }
                }

                toast.error("فشل حذف المقطع من السيرفر. حاول مرة أخرى.");
            }
        }
    };

    const handleAddGhostBlock = (text: string, voice: Voice, provider: string, speed: number, pitch: number) => {
        // [LIMIT] Check total voice duration
        const totalDuration = cards.reduce((acc, c) => acc + (c.duration || 0), 0);
        if (totalDuration >= MAX_TIMELINE_DURATION) {
            toast.error(`Cannot add blocks. Timeline limit is ${MAX_TIMELINE_DURATION}s.`);
            return;
        }

        const newCardId = uuidv4();
        setCards(prevCards => {
            const newCard: StudioBlock = {
                id: newCardId,
                project_id: projectId,
                block_index: prevCards.length.toString(),
                content: {
                    time: Date.now(),
                    blocks: [{ id: uuidv4(), type: 'paragraph', data: { text } }],
                    version: "2.28.2"
                },
                s3_url: '',
                created_at: new Date().toISOString(),
                voice: voice.name,
                provider: provider,
                speed: speed,
                pitch: pitch,
                isGenerating: false,
                isArabic: enableTashkeel,
                voiceSelected: true,
                duration: 0, // 0 indicates uninitialized duration (will be auto-updated on load)
            };
            return [...prevCards, newCard];
        });
        toast.success('Added to timeline', { icon: '📝', position: 'top-center' });
        scrollToTop();
    };

    const handleGenerateAll = async () => {
        const ungeneratedCards = cards.filter(c => !c.audioUrl && c.content.blocks[0]?.data?.text);
        if (ungeneratedCards.length === 0) {
            toast('No blocks to generate', { icon: 'ℹ️', position: 'top-right' });
            return;
        }

        toast.loading(`Starting batch generation for ${ungeneratedCards.length} blocks...`, { id: 'batch-gen', position: 'top-right' });

        for (const card of ungeneratedCards) {
            const text = card.content.blocks[0].data.text;
            const voiceName = card.voice;
            const voice = voices.find(v => v.name === voiceName);

            if (voice) {
                try {
                    await handleUpdateBlock(card.id, text, voice, voice.provider || '', 1, 1);
                } catch (e) {
                    console.error(`Failed to generate block ${card.id}`, e);
                }
            }
        }

        toast.success('Batch generation completed', { id: 'batch-gen', position: 'top-right' });
    };

    const handleDownloadAll = async () => {
        const audioCards = cards.filter(card => card.s3_url || card.audioUrl);
        if (audioCards.length === 0) {
            toast.error("No audio has been generated and saved yet.");
            return;
        }

        // Get actual URLs (prefer s3_url, fallback to audioUrl if it's a blob/local)
        const urlsToMerge = audioCards.map(c => c.s3_url || c.audioUrl!).filter(Boolean);

        const toastId = toast.loading('جاري دمج الملفات في المتصفح...');

        try {
            // Dynamic import to avoid SSR issues with ffmpeg.wasm
            const { mergeAudioFiles } = await import('@/lib/ffmpeg-merger');

            const mergedBlob = await mergeAudioFiles(urlsToMerge);

            // Create download link
            const url = URL.createObjectURL(mergedBlob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `${projectTitle || 'project'}_full.mp3`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);

            toast.success('تم تحميل الملف المدمج', { id: toastId });
        } catch (error: any) {
            console.error("Merging failed:", error);
            toast.error(`فشل الدمج: ${error.message}`, { id: toastId });
        }
    };

    const handleAssetsUpdated = (newAssets: any[]) => {
        if (!project) return;
        setProject(prev => {
            if (!prev) return null;
            return {
                ...prev,
                image_url: newAssets
            };
        });
    };

    const handleAddText = useCallback((type: 'heading' | 'subheading' | 'body' | string, customStyle?: any, customContent?: string) => {
        let textContent = customContent || 'New Text';
        let style = customStyle || {
            fontSize: 24,
            fontWeight: 'normal',
            color: '#ffffff',
            backgroundColor: 'transparent',
            textAlign: 'center'
        };

        if (!customStyle) {
            if (type === 'heading') {
                textContent = 'Heading';
                style = { ...style, fontSize: 48, fontWeight: 'bold', color: '#ffffff' };
            } else if (type === 'subheading') {
                textContent = 'Subheading';
                style = { ...style, fontSize: 32, fontWeight: 'bold', color: '#e0e0e0' };
            } else if (type === 'body') {
                textContent = 'Body Text';
                style = { ...style, fontSize: 24, color: '#cccccc' };
            }
        }

        const newItem: TimelineItem = {
            id: uuidv4(),
            type: 'text',
            start: currentTime, // Add at current playhead
            duration: 3,
            content: textContent,
            textStyle: {
                xPosition: 50,
                yPosition: 50,
                ...style
            } as any,
            transform: {
                x: 50,
                y: 50,
                scale: 1,
                rotation: 0
            },
            layerIndex: Math.max(0, manualLayerCount - 1)
        };

        setVideoTrackItems(prev => {
            const next = [...prev, newItem];
            recordHistory(undefined, next); // Use ref for cards, pass new items
            return next;
        });
        toast.success(`Text added`);
    }, [currentTime, manualLayerCount, recordHistory]);

    const handleAddAsset = useCallback((file: { url: string; width?: number; height?: number; type: string }) => {
        const ASSET_W = file.width || 1000;
        const ASSET_H = file.height || 1000;

        const CANVAS_W = ASPECT_RATIO_PRESETS.find(p => p.id === activePresetId)?.width || 1920;
        const CANVAS_H = ASPECT_RATIO_PRESETS.find(p => p.id === activePresetId)?.height || 1080;

        const scaleX = (CANVAS_W * 0.8) / ASSET_W;
        const scaleY = (CANVAS_H * 0.8) / ASSET_H;
        let autoFitScale = Math.min(scaleX, scaleY);
        if (autoFitScale > 1) autoFitScale = 1;

        const isVideo = file.type?.startsWith('video/');
        const assetType = isVideo ? 'video' : 'image';
        const defaultDur = isVideo ? 10 : 5;

        // [LIMIT] Check against MAX_TIMELINE_DURATION
        if (currentTime + defaultDur > MAX_TIMELINE_DURATION) {
            toast.error(`Cannot add asset here. It would exceed ${MAX_TIMELINE_DURATION}s.`);
            return;
        }

        const newItem: TimelineItem = {
            id: uuidv4(),
            type: assetType, // Dynamic Type
            start: currentTime,
            duration: defaultDur, // Default video duration longer
            content: file.url,
            url: file.url, // Explicitly provide URL for PreviewPlayer
            transform: {
                x: 50,
                y: 50,
                scale: autoFitScale,
                rotation: 0,
                width: ASSET_W,
                height: ASSET_H
            },
            opacity: 1,
            visible: true,
            // [Fix] Quick Upload Layer Logic: Match Add Asset (Top)
            layerIndex: Math.max(0, manualLayerCount - 1),
            // Video specific props
            sourceDuration: isVideo ? 10 : undefined,
            volume: isVideo ? 1 : undefined
        };

        setVideoTrackItems(prev => {
            const next = [...prev, newItem];
            recordHistory(undefined, next);
            return next;
        });
        setSelectedItemIds([newItem.id]);
        toast.success(isVideo ? 'Video added to timeline' : 'Image added to timeline');
    }, [currentTime, manualLayerCount, cards, recordHistory]);

    // Tracks the timeline start time of the most recently added transcript video
    // so subtitles can be offset to match the video's position
    const transcriptVideoStartRef = useRef<number>(0);

    // Handler for TranscriptPanel: add video to timeline
    const handleAddTranscriptVideo = useCallback((file: { url: string; type: string; duration?: number }) => {
        // External transcript API videos are at uploads/ prefix in S3 - outside our Wasabi credentials scope.
        // Add directly to timeline using the public URL (no asset-proxy needed).
        const duration = file.duration || 10;
        const videoStart = currentTime; // capture current position for subtitle sync
        transcriptVideoStartRef.current = videoStart;
        const newItem: TimelineItem = {
            id: uuidv4(),
            type: 'video',
            start: videoStart,
            duration,
            content: file.url,
            url: file.url, // use direct public URL, not proxied
            transform: { x: 50, y: 50, scale: 1, rotation: 0, width: 1920, height: 1080 },
            opacity: 1,
            visible: true,
            layerIndex: Math.max(0, manualLayerCount - 1),
            sourceDuration: duration,
            volume: 1,
        };
        setVideoTrackItems(prev => {
            const next = [...prev, newItem];
            recordHistory(undefined, next);
            return next;
        });
        // NOTE: Toast is shown by TranscriptPanel's own toast flow — no duplicate needed here
    }, [currentTime, manualLayerCount, recordHistory]);

    // Handler for TranscriptPanel: inject transcript segments as subtitle text items
    const handleAddSubtitles = useCallback((segments: { text: string; start: number; end: number }[]) => {
        if (!segments.length) return;

        const offset = transcriptVideoStartRef.current;

        setVideoTrackItems(prev => {
            // Find the highest layerIndex in use → put subtitles one layer above
            const maxExistingLayer = prev.reduce((max, item) => {
                const li = Number.isFinite(item.layerIndex) ? (item.layerIndex as number) : 0;
                return Math.max(max, li);
            }, 0);
            const subtitleLayer = maxExistingLayer + 1; // guaranteed empty layer

            // Register the new layer in layersState so the Timeline row always exists
            setLayersState(layers => {
                const alreadyExists = layers.some(l => l.order === subtitleLayer);
                if (alreadyExists) return layers;
                return [...layers, {
                    id: `subtitle-layer-${subtitleLayer}`,
                    name: `Subtitles`,
                    order: subtitleLayer,
                    isVisible: true,
                    isLocked: false,
                    type: 'visual' as const,
                    clips: [],
                }];
            });

            // Bump manualLayerCount so the Timeline always renders this row
            setManualLayerCount(prev => Math.max(prev, subtitleLayer + 1));

            const subtitleItems: TimelineItem[] = segments.map(seg => ({
                id: uuidv4(),
                type: 'text' as const,
                start: offset + seg.start,
                duration: Math.max(0.5, seg.end - seg.start),
                content: seg.text.trim(),
                url: '',
                layerId: `subtitle-layer-${subtitleLayer}`, // link to registered layer
                transform: {
                    x: 50,
                    y: 85,
                    scale: 1,
                    rotation: 0,
                    width: 900,
                    height: 80,
                },
                opacity: 1,
                visible: true,
                layerIndex: subtitleLayer,
                textStyle: {
                    xPosition: 50,
                    yPosition: 85,
                    fontSize: 28,
                    fontFamily: 'Cairo',
                    color: '#FFFFFF',
                    textAlign: 'center',
                    fontWeight: 'bold',
                    textShadow: { enabled: true, color: '#000000', blur: 6, x: 2, y: 2 },
                    backgroundColor: '#000000',
                    backgroundOpacity: 0.5,
                },
            }));

            const next = [...prev, ...subtitleItems];
            recordHistory(undefined, next);
            return next;
        });

        toast.success(`${segments.length} subtitle segments added to timeline! 🎉`);
    }, [recordHistory]);




    const handleSplit = useCallback((itemId: string, splitTime: number, trackType: string) => {
        if (trackType === 'voice') {
            setCards(prevCards => {
                const cardIndex = prevCards.findIndex(c => c.id === itemId || c.block_index === itemId);
                if (cardIndex === -1) return prevCards;

                const card = prevCards[cardIndex];

                let currentStart = 0;
                for (let i = 0; i < cardIndex; i++) {
                    currentStart += (prevCards[i].duration || 0);
                }

                const splitPointInTimeline = splitTime - currentStart;
                const cardDuration = card.duration || 0;

                if (splitPointInTimeline <= 0.1 || splitPointInTimeline >= cardDuration - 0.1) {
                    toast.error("Split point too close to edge.");
                    return prevCards;
                }

                const playbackRate = card.playbackRate || 1;
                const mediaTimeConsumed = splitPointInTimeline * playbackRate;

                const firstPart: StudioBlock = {
                    ...card,
                    duration: splitPointInTimeline,
                    fadeOut: undefined
                };

                const secondPart: StudioBlock = {
                    ...card,
                    id: uuidv4(),
                    created_at: new Date().toISOString(),
                    duration: cardDuration - splitPointInTimeline,
                    trimStart: (card.trimStart || 0) + mediaTimeConsumed,
                    fadeIn: undefined
                };

                const newCards = [...prevCards];
                newCards.splice(cardIndex, 1, firstPart, secondPart);
                newCards.forEach((c, i) => c.block_index = i.toString());

                // [FIX] Record history asynchronously or outside if possible, but safely inside setter for now
                setTimeout(() => recordHistory(newCards, videoTrackItems), 0);
                setTimeout(() => toast.success('Audio block split successfully.'), 0);

                return newCards;
            });
        } else {
            setVideoTrackItems(prevItems => {
                const itemIndex = prevItems.findIndex(item => item.id === itemId);
                if (itemIndex === -1) return prevItems;

                const itemToSplit = prevItems[itemIndex];
                const splitPointInTimeline = splitTime - itemToSplit.start;

                if (splitPointInTimeline <= 0.1 || splitPointInTimeline >= itemToSplit.duration - 0.1) {
                    toast.error("Split point too close to edge.");
                    return prevItems;
                }

                const playbackRate = itemToSplit.playbackRate || 1;
                const mediaTimeConsumed = splitPointInTimeline * playbackRate;

                const firstPart: TimelineItem = {
                    ...itemToSplit,
                    duration: splitPointInTimeline,
                    fadeOut: undefined,
                    animation: itemToSplit.animation ? {
                        in: itemToSplit.animation.in,
                        out: undefined
                    } : undefined
                };

                const currentOffset = typeof itemToSplit.mediaStartOffset === 'number' ? itemToSplit.mediaStartOffset : 0;
                const newOffset = currentOffset + mediaTimeConsumed;

                const secondPart: TimelineItem = {
                    ...itemToSplit,
                    id: uuidv4(),
                    start: splitTime,
                    duration: itemToSplit.duration - splitPointInTimeline,
                    mediaStartOffset: itemToSplit.type === 'video' || itemToSplit.type === 'audio' || itemToSplit.type === 'music' ? newOffset : undefined,
                    layerIndex: itemToSplit.layerIndex ?? 0,
                    fadeIn: undefined,
                    animation: itemToSplit.animation ? {
                        in: undefined,
                        out: itemToSplit.animation.out
                    } : undefined
                };

                console.log(`[DEBUG_SPLIT] Split Time: ${splitTime}, Item Start: ${itemToSplit.start}`);
                console.log(`[DEBUG_SPLIT] Part 1: dur=${firstPart.duration}`);
                console.log(`[DEBUG_SPLIT] Part 2: start=${secondPart.start}, dur=${secondPart.duration}, offset=${secondPart.mediaStartOffset}`);

                const newItems = [...prevItems];
                newItems.splice(itemIndex, 1, firstPart, secondPart);

                // Clear selection
                setTimeout(() => setSelectedItemIds([]), 0);
                setTimeout(() => recordHistory(cards, newItems), 0);

                if (itemToSplit.type === 'video' || itemToSplit.type === 'audio' || itemToSplit.type === 'music') {
                    setTimeout(() => toast.success(`Media split correctly. (Offset: ${newOffset.toFixed(2)}s)`), 0);
                } else {
                    setTimeout(() => toast.success(`${itemToSplit.type} element split.`), 0);
                }

                return newItems;
            });
        }
    }, [cards, videoTrackItems, recordHistory]);

    const languages = Array.from(new Map(voices.map(v => [v.languageCode, { code: v.languageCode, name: v.languageName }])).values());
    const countries = Array.from(new Map(voices.map(v => [v.countryCode, { code: v.countryCode, name: v.countryName }])).values()).sort((a, b) => a.name.localeCompare(b.name, 'ar'));
    const providers = Array.from(new Set(voices.map(v => v.provider))).filter(p => p);

    const filteredVoices = voices
        .filter(voice => (languageFilter === 'all' || voice.languageCode === languageFilter))
        .filter(voice => (countryFilter === 'all' || voice.countryCode === countryFilter))
        .filter(voice => (genderFilter === 'all' || voice.gender === genderFilter))
        .filter(voice => (providerFilter === 'all' || voice.provider === providerFilter))
        .filter(voice => {
            if (searchTerm.trim() === '') return true;
            const lowerSearchTerm = searchTerm.toLowerCase();
            return (voice.characterName.toLowerCase().includes(lowerSearchTerm) || voice.countryName.toLowerCase().includes(lowerSearchTerm));
        });

    const handleTextUpdate = useCallback((id: string, newStyle: any) => {
        setVideoTrackItems(prev => {
            return prev.map(item =>
                item.id === id
                    ? { ...item, textStyle: newStyle }
                    : item
            );
        });
        setSelectedItemIds([id]);
    }, []);

    const handleUpdateText = useCallback((content: string, style: any) => {
        if (!activeVideoId) return;

        setVideoTrackItems(prev => {
            return prev.map(item =>
                item.id === activeVideoId && item.type === 'text'
                    ? { ...item, content: content, textStyle: style }
                    : item
            );
        });
    }, [activeVideoId]);

    // Phase 4: Text Logic
    // --------------------------------------------------------------------------------
    const selectedTextItem = useMemo(() => {
        if (!activeVideoId) return null;
        return videoTrackItems.find(i => i.id === activeVideoId && i.type === 'text') || null;
    }, [activeVideoId, videoTrackItems]);

    const handleApplyPreset = useCallback((presetKey: string) => {
        if (!activeVideoId) return;
        const preset = TEXT_PRESETS[presetKey as keyof typeof TEXT_PRESETS];
        if (!preset) return;

        setVideoTrackItems(prev => prev.map(item => {
            if (item.id === activeVideoId && item.type === 'text') {
                return {
                    ...item,
                    textStyle: {
                        ...item.textStyle,
                        ...preset.textStyle
                    },
                    transform: {
                        ...item.transform,
                        x: preset.layout.x,
                        y: preset.layout.y
                        // Preserve scale/rotation
                    } as any // Cast to any to bypass strict type check for now if needed, or ensure type matches
                };
            }
            return item;
        }));
    }, [activeVideoId]);

    const handleUpdateTextStyle = useCallback((newStyle: Partial<any>) => {
        if (!activeVideoId) return;
        setVideoTrackItems(prev => prev.map(item => {
            if (item.id === activeVideoId && item.type === 'text') {
                return {
                    ...item,
                    textStyle: {
                        ...item.textStyle,
                        ...newStyle
                    }
                };
            }
            return item;
        }));
    }, [activeVideoId]);

    const handleApplyStyleToAllText = useCallback(() => {
        if (!activeVideoId) return;
        setVideoTrackItems(prev => {
            const activeItem = prev.find(item => item.id === activeVideoId && item.type === 'text');
            if (!activeItem || !activeItem.textStyle) return prev;
            
            return prev.map(item => {
                if (item.type === 'text') {
                    return {
                        ...item,
                        textStyle: {
                            ...item.textStyle,
                            ...activeItem.textStyle
                        }
                    };
                }
                return item;
            });
        });
    }, [activeVideoId]);

    const handleUpdateAnimation = useCallback((newAnimation: any) => {
        if (!activeVideoId) return;
        setVideoTrackItems(prev => prev.map(item => {
            if (item.id === activeVideoId && item.type === 'text') {
                return {
                    ...item,
                    animation: newAnimation
                };
            }
            return item;
        }));
    }, [activeVideoId]);

    const handleUpdateAdjustments = useCallback((newAdjustments: any) => {
        if (!activeVideoId) return;
        setVideoTrackItems(prev => prev.map(item =>
            item.id === activeVideoId
                ? {
                    ...item,
                    adjustments: newAdjustments,
                    opacity: newAdjustments.opacity // Sync top-level opacity for PreviewPlayer
                }
                : item
        ));
    }, [activeVideoId]);

    const handleUpdateCrop = useCallback((newCrop: any) => {
        if (!activeVideoId) return;
        setVideoTrackItems(prev => prev.map(item =>
            item.id === activeVideoId
                ? { ...item, crop: newCrop }
                : item
        ));
    }, [activeVideoId]);

    // ─────────────────────────────────────────────────────────
    // AI VIDEO & AUDIO TOOLS
    // ─────────────────────────────────────────────────────────
    const handleSplitAtPlayhead = useCallback(() => {
        if (timelineRef.current) {
            timelineRef.current.split();
            toast.success('Cut made at playhead', { icon: '✂️' });
        }
    }, []);

    const handleAutoRemoveSilence = useCallback(() => {
        toast('Analyzing audio for silence and noise...', { icon: '✨' });
        setTimeout(() => {
            toast.success('Feature Coming Soon! (AI Silence Removal is under development)', { icon: '🚀' });
        }, 1500);
    }, []);
    const handleAnalyzeVideo = useCallback(async () => {
        if (!activeVideoId) return;
        const targetItem = videoTrackItems.find(i => i.id === activeVideoId);
        if (!targetItem || !targetItem.transcriptSegments) return;

        toast('Analyzing video script...', { icon: '🤖' });

        try {
            const res = await fetch('/api/ai/analyze-transcript', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    surveyDescription: project?.description || '',
                    transcriptSegments: targetItem.transcriptSegments
                })
            });

            if (!res.ok) throw new Error('Analysis failed');
            
            const data = await res.json();
            
            setVideoTrackItems(prev => prev.map(item => 
                item.id === activeVideoId ? { ...item, aiAnalysis: data } : item
            ));
            
            toast.success('AI Analysis Complete!', { icon: '✨' });
        } catch (error) {
            console.error('AI Analysis Error:', error);
            toast.error('Failed to analyze video.');
        }
    }, [activeVideoId, videoTrackItems, project]);

    const handleApplyAutoCut = useCallback(() => {
        if (!activeVideoId) return;
        
        toast('Auto-Cut is processing...', { icon: '✂️' });

        // Currently marking it directly since array reduction/math requires significant state manipulation.
        // For Phase 1 we log and mutate UI explicitly to approve cut.
        console.log("Applying mathematical auto-cut to remove stumbles!");
        setVideoTrackItems(prev => prev.map(item => {
            if (item.id === activeVideoId && item.aiAnalysis) {
                return {
                    ...item,
                    aiAnalysis: {
                        ...item.aiAnalysis,
                        feedback: item.aiAnalysis.feedback + "\n\n[Auto-Cut Applied! Stumbles logged for renderer.]",
                        stumblesToCut: []
                    }
                };
            }
            return item;
        }));
        
        toast.success('Auto-Cut applied!');
    }, [activeVideoId]);

    // [Fix] Handle Metadata Update from PreviewPlayer (Duration Fix)
    const handleMediaMetaUpdate = useCallback((id: string, meta: { w: number; h: number; dur?: number }) => {
        setVideoTrackItems(prev => prev.map(item => {
            if (item.id === id) {
                // If duration from video is available
                if (meta.dur) {
                    const currentDur = item.duration || 0;

                    // Logic: 
                    // 1. ALWAYS update sourceDuration so boundaries/clamps work
                    // 2. Only update the actual timeline `duration` if it's currently 0 (uninitialized)
                    // 3. Do NOT update `duration` if it's already smaller than `meta.dur` (means user trimmed or split it)

                    const shouldUpdateTimelineDuration = currentDur === 0 ||
                        (Math.abs(currentDur - meta.dur) > 0.2 && currentDur > meta.dur); // Only shrink if file is actually shorter

                    console.log(`[DEBUG_META] ID: ${id}, Type: ${item.type}, currentDur: ${currentDur}, meta.dur: ${meta.dur}, shouldUpdate: ${shouldUpdateTimelineDuration}`);

                    if (shouldUpdateTimelineDuration) {
                        console.log(`[DEBUG_META] -> Action: OVERWRITE duration to ${meta.dur}`);
                        return { ...item, duration: meta.dur, sourceDuration: meta.dur };
                    } else {
                        // Just update source knowledge, leave the trimmed timeline duration alone
                        console.log(`[DEBUG_META] -> Action: PRESERVE duration as ${currentDur}`);
                        return { ...item, sourceDuration: meta.dur };
                    }
                }
            }
            return item;
        }));
    }, []);

    // Fast Quick Upload Handlers (Phase 6)
    const handleQuickUpload = useCallback(() => {
        fileInputRef.current?.click();
    }, []);

    const handleFileChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;

        const url = URL.createObjectURL(file);
        const type = file.type.startsWith('video') ? 'video' : 'image';
        const defaultDur = 5;

        // [LIMIT] Check against MAX_TIMELINE_DURATION
        if (currentTime + defaultDur > MAX_TIMELINE_DURATION) {
            toast.error(`Cannot quick upload here. It would exceed ${MAX_TIMELINE_DURATION}s.`);
            return;
        }

        const newItemId = uuidv4();

        // [Fix] Basic creation - Ensure URL is passed for PreviewPlayer
        const newItem: TimelineItem = {
            id: newItemId,
            type: type,
            start: currentTime,
            duration: defaultDur, // Default duration
            content: url,
            url: url, // [Fix] Missing URL property causing black screen
            transform: { x: 50, y: 50, scale: 1, rotation: 0 },
            opacity: 1,
            visible: true,
            layerIndex: Math.max(0, manualLayerCount - 1), // Put on top
            sourceDuration: type === 'video' ? 10 : undefined,
            volume: type === 'video' ? 1 : undefined,
            transcriptStatus: type === 'video' ? 'processing' : undefined
        };

        setVideoTrackItems(prev => [...prev, newItem]);
        toast.success(`${type === 'video' ? 'Video' : 'Image'} added to timeline`);

        // If it's a video, kick off transcription in the background!
        if (type === 'video') {
            const formData = new FormData();
            formData.append('file', file);
            
            toast('AI Transcription started in background...', { icon: '🤖' });

            // Launch background async task without blocking UI
            (async () => {
                try {
                    const uploadRes = await fetch('/api/transcript', {
                        method: 'POST',
                        body: formData
                    });
                    
                    if (!uploadRes.ok) throw new Error('Upload to API failed');
                    const uploadData = await uploadRes.json();
                    
                    // Sometimes it's instant:
                    if (uploadData.transcript) {
                        setVideoTrackItems(prev => prev.map(item => item.id === newItemId ? {
                            ...item,
                            transcript: uploadData.transcript,
                            transcriptSegments: uploadData.segments,
                            transcriptStatus: 'done'
                        } : item));
                        toast.success('AI Transcript is ready!', { icon: '📝' });
                        return;
                    }
                    
                    const uploadId = uploadData.uploadId;
                    if (!uploadId) throw new Error('No upload ID returned');

                    // Save the ID so it persists across refreshes
                    setVideoTrackItems(prev => prev.map(item => item.id === newItemId ? {
                        ...item, transcriptJobId: uploadId
                    } : item));

                    // Polling loop
                    const pollInterval = setInterval(async () => {
                        try {
                            const pollRes = await fetch(`/api/transcript/result/${encodeURIComponent(uploadId)}`);
                            if (!pollRes.ok) return; // Keep trying if 404/500 temporarily
                            const pollData = await pollRes.json();
                            
                            if (pollData.status === 'done') {
                                clearInterval(pollInterval);
                                setVideoTrackItems(prev => prev.map(item => item.id === newItemId ? {
                                    ...item,
                                    transcript: pollData.text,
                                    transcriptSegments: pollData.segments,
                                    transcriptStatus: 'done'
                                } : item));
                                toast.success('AI Transcript is ready!', { icon: '📝' });
                            } else if (pollData.status === 'error') {
                                clearInterval(pollInterval);
                                setVideoTrackItems(prev => prev.map(item => item.id === newItemId ? { ...item, transcriptStatus: 'error' } : item));
                                toast.error('Transcription failed.');
                            }
                        } catch (err) {
                            console.error('Polling error:', err);
                        }
                    }, 5000); // Check every 5 seconds
                    
                    // Stop polling after 5 minutes to prevent infinite loops
                    setTimeout(() => clearInterval(pollInterval), 5 * 60 * 1000);

                } catch (err) {
                    console.error('Transcription background task error:', err);
                    setVideoTrackItems(prev => prev.map(item => item.id === newItemId ? { ...item, transcriptStatus: 'error' } : item));
                }
            })();
        }

        // Reset input
        if (fileInputRef.current) fileInputRef.current.value = '';
    }, [currentTime]);

    // --------------------------------------------------------------------------------

    const activeTextItems = useMemo(() => {
        return videoTrackItems
            .filter(item => item.type === 'text' && currentTime >= item.start && currentTime < (item.start + item.duration))
            .map(item => ({
                id: item.id,
                content: item.content,
                style: item.textStyle,
                animation: item.animation,
                start: item.start,
                duration: item.duration
            }));
    }, [videoTrackItems, currentTime]);

    const handleUpdateItemSpeed = useCallback((newSpeed: number) => {
        if (activeCardId) {
            // [Undo/Redo] Update voice card speed
            handleCardsUpdate((prev: StudioBlock[]) => prev.map(c => {
                if (c.id === activeCardId) {
                    return { ...c, playbackRate: newSpeed };
                }
                return c;
            }));
            return;
        }

        const targetId = activeVideoId || activeMedia?.id;
        if (!targetId) return;

        handleVideoTrackUpdate(prev => prev.map(item => {
            if (item.id === targetId) {
                // Ensure we have sourceDuration (original duration at 1x)
                const sourceDuration = item.sourceDuration || item.duration;
                // Calculate new duration: duration = source / speed
                const newDuration = sourceDuration / newSpeed;

                return {
                    ...item,
                    playbackRate: newSpeed,
                    sourceDuration: sourceDuration,
                    duration: newDuration
                };
            }
            return item;
        }));
    }, [activeVideoId, activeMedia, activeCardId, handleCardsUpdate, handleVideoTrackUpdate]);










    const handleManualSave = useCallback(async () => {
        const toastId = toast.loading('Saving project...');
        try {
            await Promise.all([
                saveVoiceBlocks(cards),
                saveTimeline(videoTrackItems)
            ]);
            toast.success('Project saved successfully!', { id: toastId });
        } catch (error) {
            console.error(error);
            toast.error('Failed to save project', { id: toastId });
        }
    }, [cards, videoTrackItems, saveVoiceBlocks, saveTimeline]);

    // --- Import/Export Project File ---
    const handleExportProject = useCallback(async () => {
        const toastId = toast.loading('Packing project file (this might take a while)...');
        try {
            const { createMuejamFile } = await import('@/lib/project-file');
            const blob = await createMuejamFile(projectTitle, cards, videoTrackItems, activePresetId);

            // Download
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `${projectTitle.replace(/[^a-z0-9]/gi, '_').toLowerCase()}.muejam`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);

            posthog.capture('project_file_exported', { project_title: projectTitle, project_id: project?.id });
            toast.success('Project exported successfully!', { id: toastId });
        } catch (e) {
            console.error(e);
            toast.error('Failed to export project', { id: toastId });
        }
    }, [projectTitle, cards, videoTrackItems, activePresetId, project]);

    const handleImportProject = useCallback(async (file: File) => {
        const toastId = toast.loading('Importing project & unpacking assets...');
        try {
            const { parseMuejamFile } = await import('@/lib/project-file');
            const projectData = await parseMuejamFile(file);

            // Restore State
            setProjectTitle(projectData.metadata.title);
            setProjectDescription(projectData.metadata.description);
            if (projectData.settings?.activePresetId) {
                setActivePresetId(projectData.settings.activePresetId);
            }

            // IMPORTANT: cards need to be mapped to be compatible if needed, assuming direct match for now
            // But checking types is safer.
            setCards(projectData.content.voiceBlocks);
            setVideoTrackItems(projectData.content.timelineItems);

            // Auto-Save imported state
            await Promise.all([
                saveVoiceBlocks(projectData.content.voiceBlocks),
                saveTimeline(projectData.content.timelineItems)
            ]);

            posthog.capture('project_file_imported', { project_title: projectData.metadata.title });
            toast.success('Project imported successfully!', { id: toastId });
        } catch (e) {
            console.error(e);
            toast.error('Failed to import project', { id: toastId });
        }
    }, [saveVoiceBlocks, saveTimeline]);


    if (!user) {
        return null;
=======
    if (isExporting) {
      console.warn("[Export] Already exporting, ignoring");
      return;
>>>>>>> 5dddf02967b6e38ff806688cf72b0d98e600470c
    }

    console.log("[Export] Starting export process...");
    setShowExportModal(false);
    setIsExporting(true);
    const toastId = toast.loading("Initializing video export engine (WASM)...");

    try {
      // Dynamic import to load WASM module only on demand
      // [Fix] Handle ChunkLoadError (version mismatch) by forcing reload
      let renderTimelineToVideo;
      try {
        const mod = await import("@/lib/ffmpeg-video");
        renderTimelineToVideo = mod.renderTimelineToVideo;
      } catch (err: any) {
        console.error("[Export] Failed to load export engine:", err);
        if (
          err.name === "ChunkLoadError" ||
          err.message?.includes("Loading chunk")
        ) {
          toast.error("New version detected! Reloading...", { id: toastId });
          setTimeout(() => window.location.reload(), 500);
          return;
        }
        throw err;
      }

      // 1. Prepare Video Items
      // Already compatible: videoTrackItems is TimelineItem[]

      // 2. Prepare Audio Items
      let currentAudioStart = 0;
      const voiceItems: TimelineItem[] = cards
        .filter((c) => c.audioUrl)
        .map((c) => {
          const duration = c.duration || 0;
          const item: TimelineItem = {
            id: c.id,
            start: currentAudioStart,
            duration,
            content: "audio",
            type: "voice",
            audioUrl: c.audioUrl,
            // [Fix] Export Correctness: Include audio props
            volume: c.isMuted ? 0 : (c.volume ?? 1),
            mediaStartOffset: c.trimStart ?? 0,
            fadeIn: c.fadeIn ?? 0,
            fadeOut: c.fadeOut ?? 0,
            playbackRate: c.playbackRate ?? 1,
          };
          currentAudioStart += duration;
          return item;
        });
      const musicItems = videoTrackItems.filter((i) => i.type === "music");
      const allAudioItems = [...voiceItems, ...musicItems];

      // Visual items (exclude music) -> [Changed] Replaced by visualItemsForExport logic below
      // const visualItems = videoTrackItems.filter(i => i.type !== 'music');

      console.log("[Studio] Starting export process...", { settings });
      toast.loading(`Rendering video (${settings.resolution})...`, {
        id: toastId,
      });

      // Resolve Settings & Preset
      const currentPreset =
        ASPECT_RATIO_PRESETS.find((p) => p.id === activePresetId) ||
        ASPECT_RATIO_PRESETS[0];
      const ratio = currentPreset.ratio;
      const editorW = currentPreset.width;
      // const editorH = currentPreset.height;

      let width, height;

      if (settings.resolution === "native" && nativeDimensions) {
        // Use Native Dimensions
        width = nativeDimensions.width;
        height = nativeDimensions.height;
      } else {
        // Use Standard Presets
        const resConfig =
          RES_MAP[settings.resolution as "480p" | "720p" | "1080p"];
        const baseSize = resConfig?.height || 1080; // Fallback

        if (ratio >= 1) {
          // Landscape or Square: Height is base, Width is derived
          height = baseSize;
          width = Math.round(height * ratio);
        } else {
          // Vertical: Width is base, Height is derived
          width = baseSize;
          height = Math.round(width / ratio);
        }
      }

<<<<<<< HEAD
                                {/* Panel Body - Scrollable */}
                                <div className="flex-1 overflow-y-auto custom-scrollbar">
                                    {activeLeftTool === 'properties' ? (
                                        <PropertiesPanel
                                            selectedItem={selectedItem as any}
                                            canvasSettings={canvasSettings}
                                            onUpdateCanvasSettings={setCanvasSettings}
                                            currentGlobalSpeed={selectedItem?.playbackRate ?? playbackRate}
                                            onDetachAudio={handleDetachAudio}
                                            onUpdateVolume={handleUpdateVolume}
                                            onUpdateSpeed={handleUpdateItemSpeed}
                                            onDelete={handleDeleteSelection}
                                            onUpdateText={handleUpdateText}
                                            onApplyStyleToAllText={handleApplyStyleToAllText}
                                            onUpdateTransform={(newTransform: any) => {
                                                if (activeVideoId) {
                                                    setVideoTrackItems(prev => prev.map(item =>
                                                        item.id === activeVideoId
                                                            ? { ...item, transform: newTransform }
                                                            : item
                                                    ));
                                                }
                                            }}
                                            onUpdateVisibility={(visible: boolean) => {
                                                if (activeVideoId) {
                                                    setVideoTrackItems(prev => prev.map(item =>
                                                        item.id === activeVideoId
                                                            ? { ...item, visible: visible }
                                                            : item
                                                    ));
                                                }
                                            }}
                                            onUpdateAnimation={handleUpdateAnimation}
                                            onUpdateAdjustments={handleUpdateAdjustments}
                                            onUpdateCrop={handleUpdateCrop}
                                            onUpdateMute={(muted) => {
                                                if (activeCardId) {
                                                    handleCardsUpdate(prev => prev.map(c => c.id === activeCardId ? { ...c, isMuted: muted } : c));
                                                } else if (activeVideoId) {
                                                    handleVideoTrackUpdate(prev => prev.map(i => i.id === activeVideoId ? { ...i, isMuted: muted } : i));
                                                }
                                            }}
                                            onUpdateFade={(fadeIn, fadeOut) => {
                                                if (activeCardId) {
                                                    handleCardsUpdate(prev => prev.map(c => c.id === activeCardId ? { ...c, fadeIn, fadeOut } : c));
                                                } else if (activeVideoId) {
                                                    handleVideoTrackUpdate(prev => prev.map(i => i.id === activeVideoId ? { ...i, fadeIn, fadeOut } : i));
                                                }
                                            }}
                                            onUpdateTrimStart={(trimStart) => {
                                                if (activeCardId) {
                                                    handleCardsUpdate(prev => prev.map(c => c.id === activeCardId ? { ...c, trimStart } : c));
                                                } else if (activeVideoId) {
                                                    handleVideoTrackUpdate(prev => prev.map(i => i.id === activeVideoId ? { ...i, mediaStartOffset: trimStart } : i));
                                                }
                                            }}
                                            onAnalyzeVideo={handleAnalyzeVideo}
                                            onApplyAutoCut={handleApplyAutoCut}
                                            onSplitAtPlayhead={handleSplitAtPlayhead}
                                            onAutoRemoveSilence={handleAutoRemoveSilence}
                                        />
                                    ) : (
                                        <>
                                            {/* Sub-Tabs for Add */}
                                            {activeLeftTool === 'add' && (
                                                <div className="flex p-2 gap-2 border-b border-border bg-muted/20 shrink-0">
                                                    {[
                                                        { id: 'voice', label: 'صوت AI' },
                                                        { id: 'text', label: 'نص' },
                                                        { id: 'image', label: 'صورة' },
                                                    ].map(t => (
                                                        <button
                                                            key={t.id}
                                                            onClick={() => setSubTool(t.id)}
                                                            className={`flex-1 text-xs py-1.5 rounded-md transition-colors font-medium ${subTool === t.id ? 'bg-primary text-white shadow-sm' : 'hover:bg-muted text-muted-foreground'}`}
                                                        >
                                                            {t.label}
                                                        </button>
                                                    ))}
                                                </div>
                                            )}
=======
      // Ensure even numbers
      if (width % 2 !== 0) width++;
      if (height % 2 !== 0) height++;
>>>>>>> 5dddf02967b6e38ff806688cf72b0d98e600470c

      // [Fix] Zoom/Scale Rebase: Calculate scale factor from Editor Space -> Export Space
      // Both maintain the same Aspect Ratio, so width ratio is sufficient
      const scaleFactor = width / editorW;
      console.log(
        `[Export] Rebase Factor: ${scaleFactor.toFixed(3)} (Editor: ${editorW}px -> Export: ${width}px)`,
      );

      // [Fix] Prepare Items for Export (Scale + Layer Order + Visibility)
      const layerOrderMap = new Map<string, number>(
        (layersStateRef.current || []).map((l) => [l.id, l.order]),
      );

      const toExportLayerIndex = (item: any) => {
        // If V2 layerId exists, use it
        if (item.layerId && layerOrderMap.has(item.layerId)) {
          return layerOrderMap.get(item.layerId)!;
        }
        // Fallback to layerIndex (V1)
        return Number.isFinite(item.layerIndex) ? item.layerIndex : 0;
      };

<<<<<<< HEAD
                                {/* Center Preview Area */}
                                <div ref={previewContainerRef} className="flex-1 flex flex-col items-center justify-center relative overflow-hidden z-10 p-4 bg-studio-bg">
                                    <PreviewPlayer
                                        layers={activeVisualLayers}
                                        globalFilter={globalFilter}
                                        activeId={activeVideoId}
                                        activeMedia={activeMedia}
                                        isPlaying={isPlaying}
                                        currentTime={currentTime}
                                        playbackRate={playbackRate}
                                        onPlayPause={() => timelineRef.current?.togglePlayPause()}
                                        onSeek={(t) => timelineRef.current?.seek(t)}
                                        onVolumeChange={handleUpdateVolume}
                                        activeTextItems={activeTextItems}
                                        onTextUpdate={handleTextUpdate}
                                        canvasSettings={canvasSettings}
                                        aspectRatio={(ASPECT_RATIO_PRESETS.find(p => p.id === activePresetId) || ASPECT_RATIO_PRESETS[0]).ratio}
                                        activeTransform={
                                            activeVideoId
                                                ? (videoTrackItems.find(i => i.id === activeVideoId)?.transform || normalizeTransform(undefined))
                                                : (activeMedia?.id ? videoTrackItems.find(i => i.id === activeMedia.id)?.transform || normalizeTransform(undefined) : normalizeTransform(undefined))
                                        }
                                        onEditItem={(id, type) => {
                                            if (id) {
                                                setSelectedItemIds([id]);
                                                setActiveLeftTool('properties'); // Auto-switch to properties
                                            } else {
                                                setSelectedItemIds([]);
                                            }
                                            if (type === 'text') window.dispatchEvent(new Event('studio:focus-text'));
                                        }}
                                        onTransformUpdate={(newTransform) => {
                                            const targetId = activeVideoId || activeMedia?.id;
                                            if (targetId) {
                                                handleVideoTrackUpdate(prev => prev.map(item =>
                                                    item.id === targetId
                                                        ? { ...item, transform: newTransform }
                                                        : item
                                                ));
                                            }
                                        }}
                                        onMediaMetaUpdate={handleMediaMetaUpdate}
                                    />
=======
      const typePriority = (item: any) => {
        // Scene at bottom, Text at top (matches Preview behavior)
        if (item.type === "scene") return -1000;
        if (item.type === "text") return 1000;
        return 0;
      };
>>>>>>> 5dddf02967b6e38ff806688cf72b0d98e600470c

      const visualItemsForExport = videoTrackItems
        .filter((i) => i.type !== "music")
        .filter((i) => i.visible ?? true) // Important: Don't render hidden clips
        .map((i) => {
          const t = normalizeTransform(i.transform);
          return {
            ...i,
            layerIndex: toExportLayerIndex(i),
            transform: {
              ...t,
              // [Fix] Do NOT pre-apply scaleFactor here — ffmpeg-video.ts handles
              // scaling internally via editorWidth. Applying it here caused BG
              // items to be double-scaled (BG already uses W/iw ratio formula).
              scale: t.scale ?? 1,
            },
          };
        })
        .sort((a, b) => {
          // [Fix] Strictly adhere to layer index first
          // Higher layer index = rendered on top (later in array)
          const layerA = a.layerIndex ?? 0;
          const layerB = b.layerIndex ?? 0;
          if (layerA !== layerB) {
            return layerA - layerB;
          }

          // Secondary sort: Type Priority (Text > Image > Video)
          const typePriority = (type: string) => {
            switch (type) {
              case "text":
                return 100;
              case "image":
                return 50;
              case "video":
                return 10;
              default:
                return 0;
            }
          };

<<<<<<< HEAD
                                {/* Timeline Section - Attached to bottom of Right Area */}
                                <div className="flex-shrink-0 border-t border-studio-border bg-studio-panel z-30 w-full relative flex flex-col">
                                    {/* Timeline Resize Handle */}
                                    <div
                                        className="absolute -top-1.5 left-0 w-full h-3 cursor-ns-resize z-50 group flex items-center justify-center"
                                        onMouseDown={(e) => {
                                            e.preventDefault();
                                            setIsResizingTimeline(true);
                                        }}
                                    >
                                        <div className="w-16 h-1 rounded-full bg-transparent group-hover:bg-primary/50 transition-colors" />
                                    </div>
                                    
                                    <StudioToolbar
                                        isPlaying={isPlaying}
                                        onPlayPause={() => timelineRef.current?.togglePlayPause()}
                                        onSeekStart={() => timelineRef.current?.seek(0)}
                                        zoomLevel={zoomLevel}
                                        onZoomIn={handleZoomIn}
                                        onZoomOut={handleZoomOut}
                                        onZoomChange={setZoomLevel}
                                        activeTool={activeTool}
                                        onToolChange={setActiveTool}
                                        onUndo={handleUndo}
                                        onRedo={handleRedo}
                                        canUndo={canUndo}
                                        canRedo={canRedo}
                                        onDelete={handleDeleteSelection}
                                        onSplit={() => timelineRef.current?.split()}
                                        onAddLayer={handleAddLayer}
                                        currentTime={currentTime}
                                        isCreatorMode={isCreatorMode}
                                        onToggleCreatorMode={() => setIsCreatorMode(!isCreatorMode)}
                                        creatorPlatform={creatorPlatform}
                                        onPlatformChange={setCreatorPlatform}
                                        activeVolume={activeMedia?.volume ?? 1}
                                        onVolumeChange={setMasterVolume}
                                        onToggleFullscreen={handleToggleFullscreen}
                                    />

                                    <div style={{ height: `${timelineHeight}px` }} className="min-h-[150px]">
                                        <Timeline
                                            ref={timelineRef}
                                            cards={cards}
                                            voices={voices}
                                            onCardsUpdate={(updater: any) => handleCardsUpdate(updater, true)}
                                            isBlocksProcessing={isGenerating}
                                            onBlockClick={(id) => {
                                                handleBlockClick(id);
                                                setActiveLeftTool('add'); // Voice block edits are in 'add' > 'voice'
                                                setSubTool('voice');
                                            }}
                                            onAddBlock={addNewBlock}
                                            onGenerateAll={handleGenerateAll}
                                            videoTrackItems={videoTrackItems}
                                            onVideoTrackUpdate={handleVideoTrackUpdate}
                                            activeBlockId={activeCardId}
                                            onActiveMediaChange={setActiveMedia}
                                            onTimeUpdate={setCurrentTime}
                                            masterVolume={masterVolume}
                                            onIsPlayingChange={setIsPlaying}
                                            onTrackVolumeChange={handleTrackVolumeChange}
                                            selectedItemIds={selectedItemIds}
                                            onVideoClick={(id) => {
                                                handleVideoClick(id);
                                                setActiveLeftTool('properties');
                                            }}
                                            onPlaybackRateChange={setPlaybackRate}
                                            activeTool={activeTool as 'select' | 'razor'}
                                            onSplit={handleSplit}
                                            onToolChange={setActiveTool as any}
                                            onDelete={handleDeleteSelection}
                                            onUndo={handleUndo}
                                            onRedo={handleRedo}
                                            canUndo={canUndo}
                                            canRedo={canRedo}
                                            zoomLevel={zoomLevel}
                                            manualLayerCount={manualLayerCount}
                                            layers={layersState}
                                            onLayerUpdate={handleLayerUpdate}
                                            onRequestAddLayer={handleRequestAddLayer}
                                            onLayerReorder={handleLayerReorder}
                                            onDeleteLayer={handleDeleteLayer}
                                            isCreatorMode={isCreatorMode}
                                            creatorPlatform={creatorPlatform}
                                            onClearLayer={handleClearLayer}
                                            onDuplicateLayer={handleDuplicateLayer}
                                            onItemAdded={(id) => {
                                                setSelectedItemIds([id]);
                                                setActiveLeftTool('properties');
                                            }}
                                        />
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* AI Script Assistant (Bottom Right) */}
            <ScriptAssistant
                projectTitle={projectTitle}
                projectDescription={projectDescription}
                timelineBlocks={cards}
                onAddBlock={(content) => {
                    if (voices.length > 0) {
                        handleAddGhostBlock(content, voices[0], voices[0].provider || "", 1, 1);
                    } else {
                        // Fallback or show error
                        console.error("No voices available to add block");
                    }
                }}
            />
        </PerformanceProvider>
=======
          const pA = typePriority(a.type);
          const pB = typePriority(b.type);
          if (pA !== pB) return pA - pB;

          // Tertiary sort: Start time (to avoid z-fighting)
          return a.start - b.start;
        });

      // [Debug] Verify Export Items
      console.log("[Export] Visual Items Table:");
      console.table(
        visualItemsForExport.map((i) => ({
          id: i.id,
          type: i.type,
          start: i.start.toFixed(2),
          dur: i.duration.toFixed(2),
          layer: i.layerIndex,
          scale: i.transform?.scale?.toFixed(2),
          x: i.transform?.x,
          y: i.transform?.y,
        })),
      );

      // 3. Render
      const startTime = Date.now();
      const blob = await renderTimelineToVideo(
        visualItemsForExport,
        allAudioItems,
        {
          width,
          height,
          editorWidth: editorW, // [Fix] Pass editor width so ffmpeg can scale overlays correctly
          presetId: settings.presetId, // New preset system
          projectId: project?.id, // Required for resolving UUID-based asset URLs
          canvasSettings, // Apply global canvas states
          onProgress: (p) => {
            toast.loading(
              `Rendering video (${settings.resolution}) ... ${p}%`,
              { id: toastId },
            );
          },
        },
      );
      const endTime = Date.now();
      const durationInSeconds = ((endTime - startTime) / 1000).toFixed(1);

      // 4. Download
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${projectTitle || "video"}_${settings.resolution}.mp4`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      toast.success(
        `Video exported successfully! (Took ${durationInSeconds}s)`,
        { id: toastId },
      );
    } catch (error: any) {
      console.error("Export Error:", error);
      toast.error(`Export failed: ${error.message || "Unknown error"}`, {
        id: toastId,
      });
    } finally {
      setIsExporting(false);
    }
  };
  const [isGenerating, setIsGenerating] = useState(false);
  const [isCriticalLoading, setIsCriticalLoading] = useState(true);
  const pendingDeletionsRef = useRef<Set<string>>(new Set());
  const [subTool, setSubTool] = useState("voice"); // For Add Tab
  const [librarySubTool, setLibrarySubTool] = useState("uploads"); // For Library Tab

  // Compute which tool to show in DynamicPanel
  const currentDynamicToolName = useMemo(() => {
    // Legacy mapping
    if (activeLeftTool === "add") return subTool;
    if (activeLeftTool === "library") return librarySubTool;
    // New sidebar IDs pass through directly to DynamicPanel
    return activeLeftTool;
  }, [activeLeftTool, subTool, librarySubTool]);
  const [activeCardId, setActiveCardId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [activeTool, setActiveTool] = useState<"select" | "razor">("select");

  const addNewBlock = () => {
    if (voices.length > 0) {
      handleAddGhostBlock("", voices[0], voices[0].provider || "", 1, 1);
    } else {
      toast.error("No voices available");
    }
  };

  // Tools Shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        (e.target instanceof HTMLDivElement && e.target.isContentEditable)
      )
        return;

      if (e.key.toLowerCase() === "v") setActiveTool("select");
      if (e.key.toLowerCase() === "c") setActiveTool("razor");
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);
  const isInitialLoad = useRef(true);

  const [languageFilter, setLanguageFilter] = useState("all");
  const [countryFilter, setCountryFilter] = useState("all");
  const [genderFilter, setGenderFilter] = useState("all");
  const [providerFilter, setProviderFilter] = useState("all");
  const [enableTashkeel, setEnableTashkeel] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");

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

  const activeVisualLayers = useMemo(() => {
    const layers = videoTrackItems
      .filter(
        (item) =>
          (item.type === "video" ||
            item.type === "image" ||
            item.type === "scene") &&
          currentTime >= item.start &&
          currentTime < item.start + item.duration &&
          (item.visible ?? true),
      )
      .sort((a, b) => {
        // [Fix] Strictly adhere to layer index first
        const layerA = a.layerIndex ?? 0;
        const layerB = b.layerIndex ?? 0;
        if (layerA !== layerB) return layerA - layerB;

        // Secondary: Type Priority
        const typePriority = (type: string) => {
          switch (type) {
            case "text":
              return 100;
            case "image":
              return 50;
            case "video":
              return 10;
            default:
              return 0;
          }
        };
        return typePriority(a.type) - typePriority(b.type);
      });

    // Strict Fallback: If no layers are playing, showcase the selected item
    if (layers.length === 0 && activeVideoId && !isPlaying) {
      const selected = videoTrackItems.find((i) => i.id === activeVideoId);
      if (
        selected &&
        (selected.type === "video" ||
          selected.type === "image" ||
          selected.type === "scene")
      ) {
        return [selected];
      }
    }
    return layers;
  }, [videoTrackItems, currentTime, activeVideoId, isPlaying]);

  const scrollToTop = () => {
    if (dynamicPanelRef.current) {
      dynamicPanelRef.current.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    } else {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };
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

  const currentMenuVolume = useMemo(() => {
    if (activeVideoId)
      return videoTrackItems.find((i) => i.id === activeVideoId)?.volume ?? 1;
    if (activeCardId)
      return cards.find((c) => c.id === activeCardId)?.volume ?? 1;
    return 1;
  }, [activeVideoId, activeCardId, videoTrackItems, cards]);

  // Resizing Handlers
  const handleStartResize = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    setIsResizing(true);
  }, []);

  const handleStartResizeTimeline = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    setIsResizingTimeline(true);
  }, []);

  useEffect(() => {
    if (isResizingTimeline) {
      document.body.style.cursor = "ns-resize";
      document.body.style.userSelect = "none";
    }

    return () => {
      document.body.style.cursor = "default";
      document.body.style.userSelect = "auto";
    };
  }, [isResizing, isResizingTimeline]);

  // Handle Resize Move
  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (isResizing) {
        const newWidth = e.clientX - 74;
        if (newWidth >= minLeftPanelWidth && newWidth <= maxLeftPanelWidth) {
          setLeftPanelWidth(newWidth);
        }
      }
      if (isResizingTimeline) {
        const windowHeight = window.innerHeight;
        const newHeight = Math.max(
          minTimelineHeight,
          Math.min(maxTimelineHeight, windowHeight - e.clientY),
        );
        setTimelineHeight(newHeight);
      }
    };

    const handleMouseUp = () => {
      setIsResizing(false);
      setIsResizingTimeline(false);
    };

    if (isResizing || isResizingTimeline) {
      window.addEventListener("mousemove", handleMouseMove);
      window.addEventListener("mouseup", handleMouseUp);
    }

    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
      document.body.style.userSelect = "";
    };
  }, [isResizing, isResizingTimeline, maxLeftPanelWidth, minLeftPanelWidth]);

  // Global Context Menu Handler
  useEffect(() => {
    const handleContextMenu = (e: MouseEvent) => {
      e.preventDefault(); // This effectively disables "Inspect" via right click

      let menuType: "general" | "item" | "block" = "general";
      if (activeVideoId) menuType = "item";
      else if (activeCardId) menuType = "block";

      setContextMenu({
        visible: true,
        x: e.clientX,
        y: e.clientY,
        type: menuType,
      });
    };

    const handleClick = () => {
      if (contextMenu.visible)
        setContextMenu((prev) => ({ ...prev, visible: false }));
    };

    const container = document.getElementById("studio-main-container");
    if (container) {
      container.addEventListener("contextmenu", handleContextMenu);
    }
    window.addEventListener("click", handleClick);
    return () => {
      if (container) {
        container.removeEventListener("contextmenu", handleContextMenu);
      }
      window.removeEventListener("click", handleClick);
    };
  }, []); // [Fix] Bind once, refs handle state access

  const handleVideoClick = useCallback((id: string, e?: React.MouseEvent) => {
    if (e?.shiftKey) {
      setSelectedItemIds((prev) => {
        if (prev.includes(id)) {
          return prev.filter((item) => item !== id);
        } else {
          return [...prev, id];
        }
      });
    } else {
      setSelectedItemIds([id]);
    }
    setActiveCardId(null); // Clear card selection when selecting video
  }, []);

  const handleVideoSelect = (id: string) => {
    setSelectedItemIds([id]);
    setActiveCardId(null);
  };

  const handleBlockClick = (blockId: string) => {
    setActiveCardId(blockId);
    setSelectedItemIds([]); // Deselect video
    setActiveLeftTool("add");
    setSubTool("voice");
    setIsSidebarOpen(true);
  };

  const handleCanvasClick = (e: React.MouseEvent) => {
    // If clicked on canvas background (not on an item)
    // We rely on bubbling being stopped by items.
    // But if we click on "EditorCanvas" wrapper...
    // For now, if this triggers, we deselect.
    setSelectedItemIds([]); // Deselect video
    setActiveCardId(null);
  };

  // Selection Logic for Properties Panel (New)
  const selectedItem = useMemo(() => {
    if (activeVideoId) {
      const item = videoTrackItems.find((i) => i.id === activeVideoId);
      // Ensure we return the item with its transform property
      return item || null;
    }
    if (activeCardId) {
      const c = cards.find((ca) => ca.id === activeCardId);
      if (c)
        return {
          id: c.id,
          type: "voice" as const,
          volume: c.volume,
          playbackRate: c.playbackRate ?? 1, // [Fix] Use playbackRate for playback, speed for generation
          content: c.content?.blocks?.[0]?.data?.text,
          // [Audio Inspector] Add audio properties
          isMuted: c.isMuted,
          fadeIn: c.fadeIn,
          fadeOut: c.fadeOut,
          trimStart: c.trimStart,
          duration: c.duration,
        };
    }
    return null;
  }, [activeVideoId, activeCardId, videoTrackItems, cards]);

  const handleUpdateVolume = useCallback(
    (vol: number) => {
      // Voice block
      if (activeCardId) {
        handleCardsUpdate((prev: StudioBlock[]) =>
          prev.map((c) => (c.id === activeCardId ? { ...c, volume: vol } : c)),
        );
        return;
      }

      // Visual item (selected or activeMedia fallback)
      const targetId = activeVideoId || activeMedia?.id;
      if (!targetId) return;

      handleVideoTrackUpdate((prev) =>
        prev.map((item) =>
          item.id === targetId ? { ...item, volume: vol } : item,
        ),
      );
    },
    [
      activeCardId,
      activeVideoId,
      activeMedia?.id,
      handleCardsUpdate,
      handleVideoTrackUpdate,
    ],
  );

  const handleDeleteSelection = () => {
    handleContextAction("delete");
  };

  const handleContextAction = (action: string, value?: any) => {
    switch (action) {
      case "volume":
        if (typeof value === "number") {
          if (activeVideoId) {
            setVideoTrackItems((prev) =>
              prev.map((item) =>
                item.id === activeVideoId ? { ...item, volume: value } : item,
              ),
            );
          } else if (activeCardId) {
            setCards((prev) =>
              prev.map((c) =>
                c.id === activeCardId ? { ...c, volume: value } : c,
              ),
            );
          }
        }
        break;
      case "delete":
        if (activeCardId) {
          const idToDelete = activeCardId;

          // Optimistic UI Update
          setCards((prev) => {
            const next = prev.filter((c) => c.id !== idToDelete);
            recordHistory(next, videoTrackItems);
            return next;
          });

          // Prevent reappearance from subscription
          pendingDeletionsRef.current.add(idToDelete);
          setActiveCardId(null);

          // API Call
          deleteBlock(idToDelete)
            .then(() => {
              pendingDeletionsRef.current.delete(idToDelete);
              toast.success("تم الحذف");
            })
            .catch((err) => {
              console.error("Failed to delete block", err);
              pendingDeletionsRef.current.delete(idToDelete);
              toast.error("فشل الحذف");
              // Ideally revert UI here, but complex with history
            });
        } else if (selectedItemIds.length > 0) {
          setVideoTrackItems((prev) => {
            const next = prev.filter((i) => !selectedItemIds.includes(i.id));
            recordHistory(cards, next);
            return next;
          });
          setSelectedItemIds([]);
          toast.success(`Deleted ${selectedItemIds.length} items`);
        }
        break;
      case "copy":
        if (activeCardId) {
          const card = cards.find((c) => c.id === activeCardId);
          if (card) {
            setStudioClipboard({ type: "block", data: card });
            toast.success("تم النسخ");
          }
        } else if (activeVideoId) {
          const item = videoTrackItems.find((i) => i.id === activeVideoId);
          if (item) {
            setStudioClipboard({ type: "video", data: item });
            toast.success("تم نسخ العنصر");
          }
        } else {
          toast("لم يتم تحديد عنصر");
        }
        break;
      case "cut":
        if (activeCardId) {
          const card = cards.find((c) => c.id === activeCardId);
          if (card) {
            setStudioClipboard({ type: "block", data: card });
            setCards((prev) => {
              const next = prev.filter((c) => c.id !== activeCardId);
              recordHistory(next, videoTrackItems);
              return next;
            });
            setActiveCardId(null);
            toast.success("تم القص");
          }
        } else if (activeVideoId) {
          const item = videoTrackItems.find((i) => i.id === activeVideoId);
          if (item) {
            setStudioClipboard({ type: "video", data: item });
            setVideoTrackItems((prev) => {
              const next = prev.filter((i) => i.id !== activeVideoId);
              recordHistory(cards, next);
              return next;
            });
            setSelectedItemIds([]);
            toast.success("تم قص العنصر");
          }
        }
        break;
      case "paste":
        if (studioClipboard) {
          if (studioClipboard.type === "block") {
            const newId = uuidv4();
            const newBlock = { ...studioClipboard.data, id: newId };
            setCards((prev) => {
              const next = [...prev, newBlock];
              recordHistory(next, videoTrackItems);
              return next;
            });
            toast.success("تم اللصق");
          } else if (studioClipboard.type === "video") {
            const newId = uuidv4();
            const newItem = {
              ...studioClipboard.data,
              id: newId,
              start: currentTime, // Paste at Playhead
            };
            setVideoTrackItems((prev) => {
              const next = [...prev, newItem];
              recordHistory(cards, next);
              return next;
            });
            toast.success("تم لصق العنصر");
          }
        } else {
          toast("الحافظة فارغة");
        }
        break;
      case "duplicate":
        if (activeCardId) {
          const card = cards.find((c) => c.id === activeCardId);
          if (card) {
            const newId = uuidv4();
            const newBlock = { ...card, id: newId };
            // Insert after current
            const index = cards.findIndex((c) => c.id === activeCardId);
            setCards((prev) => {
              const newCards = [...prev];
              newCards.splice(index + 1, 0, newBlock);
              recordHistory(newCards, videoTrackItems);
              return newCards;
            });
            toast.success("تم التكرار");
          }
        } else if (activeVideoId) {
          const item = videoTrackItems.find((i) => i.id === activeVideoId);
          if (item) {
            const newId = uuidv4();
            const newItem = {
              ...item,
              id: newId,
              start: item.start + item.duration,
            };
            setVideoTrackItems((prev) => {
              const next = [...prev, newItem];
              recordHistory(cards, next);
              return next;
            });
            toast.success("تم تكرار العنصر");
          }
        }
        break;
      case "info":
        if (activeCardId) {
          const card = cards.find((c) => c.id === activeCardId);
          toast(`Block ID: ${card?.id}\nVoice: ${card?.voice}`);
        } else if (activeVideoId) {
          const item = videoTrackItems.find((i) => i.id === activeVideoId);
          toast(
            `Type: ${item?.type}\nContent: ${item?.content}\nDuration: ${item?.duration}s`,
          );
        } else {
          toast(
            `Project: ${projectTitle}\nBlocks: ${cards.length}\nDuration: ${videoTrackItems.length > 0 ? "..." : "0s"}`,
          );
        }
        break;
    }
  };

  useEffect(() => {
    if (!token) return;

    const fetchData = async () => {
      setIsCriticalLoading(true);
      setLoadingProgress(10);
      setLoadingMessage("يتم تحميل المشروع...");

      try {
        // 1. Fetch Project

        //   Uncomment this after testing {BATOL}

        const projectData = await getProjectById(projectId);
        setLoadingProgress(40);

        if (!projectData) {
          notFound();
          return;
        }

        // 2. Fetch Voices
        setLoadingMessage("يتم تحضير الاصوات...");
        const voicesData = await fetchVoices().catch((e) => {
          console.error("Voice fetch failed:", e);
          return [];
        });
        setLoadingProgress(70);

        // 3. Fetch Records/Assets
        setLoadingMessage("يتم تحضير assets...");

        //   Uncomment this after testing {BATOL}

        const blocksData = await fetch(
          getApiUrl(`/api/project/get-records?projectId=${projectId}`),
          {
            cache: "no-store",
            headers: { Authorization: `Bearer ${token}` },
          },
        ).then((res) => (res.ok ? res.json() : []));
        setLoadingProgress(90);

        if (!projectData) {
          notFound();
          return;
        }

        const allVoices = voicesData.map((v: Voice) => ({
          ...v,
          isPro: v.provider === "ghaymah" && PRO_VOICES_IDS.includes(v.name),
        }));

        //   Uncomment this after testing {BATOL}

        setProject(projectData);

        let loadedItems: any[] = [];
        let loadedLayers: TimelineLayer[] = [];
        let settings: any = {};
        let layerCount = 2;

        //   Uncomment this after testing {BATOL}

        if (projectData.blocks_json) {
          // V2: Layer-Based Architecture
          if (
            !Array.isArray(projectData.blocks_json) &&
            projectData.blocks_json.kind === "projectData"
          ) {
            console.log("[Persistence] Loading V2 Project Data");
            const projectDataV2 = projectData.blocks_json as ProjectDataV2;
            const flattened = flattenTimelineData(projectDataV2);

            // Normalize transforms during V2 load
            loadedItems = flattened.items.map((item) => ({
              ...item,
              transform: normalizeTransform(item.transform),
            }));
            layerCount = flattened.layerCount;
            loadedLayers = flattened.layers;
            if (flattened.settings?.activePresetId) {
              setActivePresetId(flattened.settings.activePresetId);
            }
          }
          // V1: Legacy Flat Array
          else if (Array.isArray(projectData.blocks_json)) {
            console.log("[Persistence] Loading V1 Legacy Data");
            loadedItems = projectData.blocks_json;

            // Extract Settings (Legacy Piggyback)
            const settingsItemIndex = loadedItems.findIndex(
              (i: any) => i.type === "settings",
            );
            if (settingsItemIndex !== -1) {
              try {
                const s = JSON.parse(loadedItems[settingsItemIndex].content);
                if (s.activePresetId) setActivePresetId(s.activePresetId);
              } catch (e) {
                console.error("[Persistence] Failed to parse settings", e);
              }
              loadedItems.splice(settingsItemIndex, 1);
            }

            // Sanitize Items logic (same as before)
            loadedItems = loadedItems.map((item: any) => ({
              ...item,
              transform: normalizeTransform(item.transform),
              start: Number(item.start) || 0,
              duration: Number(item.duration) || 5,
              layerIndex:
                item.layerIndex !== undefined && item.layerIndex !== null
                  ? Number(item.layerIndex)
                  : 0,
            }));

            // Calculate Max Layer
            loadedItems.forEach((item: any) => {
              if (item.layerIndex !== undefined) {
                layerCount = Math.max(layerCount, item.layerIndex + 1);
              }
            });
          }

          setVideoTrackItems(loadedItems);
          setManualLayerCount(layerCount);
          setLayersState(loadedLayers); // Sync V2 layers
        }

        setTimelineLoaded(true);
        // Uncomment this after testing {BATOL}

        setProjectTitle(projectData.name || "Untitled Project");
        setProjectDescription(projectData.description || "");

        // TEMPORARY - Delete this after testing {BATOL}
        // setProject(mockProjects[0]);
        // setVoices(allVoices);

        //  Uncomment this after testing {BATOL}

        const processedCards = blocksData
          .filter((b: any) => {
            if (
              b.id === "merge" ||
              b.block_index === "merge" ||
              b.block_index === "record" ||
              b.block_index === "merged_blocks"
            )
              return false;
            if (
              b.s3_url &&
              typeof b.s3_url === "string" &&
              (b.s3_url.includes("_block") || b.s3_url.includes("_final"))
            )
              return false;
            return true;
          })
          .map((card: StudioBlock) => {
            let parsedContent = card.content;
            if (typeof parsedContent === "string") {
              try {
                parsedContent = JSON.parse(parsedContent);
              } catch (e) {
                console.error("Failed to parse card content:", e);
                parsedContent = { blocks: [] };
              }
            }
            if (!parsedContent || !parsedContent.blocks) {
              parsedContent = {
                blocks: [],
                time: Date.now(),
                version: "2.28.2",
              };
            }

            return {
              ...card,
              content: parsedContent,
              audioUrl: card.s3_url || card.audioUrl,
              duration: card.duration
                ? card.duration > 100
                  ? card.duration / 1000
                  : card.duration
                : card.duration,
              isGenerating: false,
            };
          });

        setCards(processedCards);

        if (blocksData.length > 0) {
          setActiveCardId(blocksData[0].id);
        }

        // Initialize History with loaded data
        resetHistory({
          cards: processedCards,
          videoTrackItems: loadedItems,

          // TEMPORARY - Delete this after testing {BATOL}
          // cards: [],
          // videoTrackItems: []
        });
      } catch (err) {
        console.error("Failed to fetch project data:", err);
        setError("Failed to load project data.");
      } finally {
        setIsCriticalLoading(false);
      }
    };

    fetchData();
  }, [projectId]);

  // Keep track of active card ID in a ref to use inside subscription callback
  const activeCardIdRef = useRef<string | null>(null);
  useEffect(() => {
    activeCardIdRef.current = activeCardId;
  }, [activeCardId]);

  // Keep track of layers in a ref to avoid circular dependencies in saveTimeline
  const layersStateRef = useRef<TimelineLayer[]>([]);
  useEffect(() => {
    layersStateRef.current = layersState;
  }, [layersState]);

  // Subscription Effect
  //   Uncomment this after testing {BATOL}

  useEffect(() => {
    if (!projectId) return;

    const unsubscribe = subscribeToBlocks(
      projectId,
      (serverBlocks) => {
        console.groupCollapsed("🔔 Subscription Update");
        console.log("Server Blocks:", serverBlocks);
        console.log(
          "Server IDs:",
          serverBlocks.map((b) => b.id),
        );

        setCards((currentCards) => {
          const rawServerIds = new Set(serverBlocks.map((b) => b.id));

          const validServerBlocks = Array.from(
            new Map(serverBlocks.map((b) => [b.id, b])).values(),
          ).filter((b) => {
            if (pendingDeletionsRef.current.has(b.id)) return false; // Ignore if pending delete
            if (
              b.id === "merge" ||
              b.block_index === "merge" ||
              b.block_index === "record" ||
              b.block_index === "merged_blocks"
            )
              return false;
            if (!b.content || !Array.isArray(b.content.blocks)) return false;
            if (
              b.s3_url &&
              (b.s3_url.includes("_block") || b.s3_url.includes("_final"))
            ) {
              return false;
            }
            return true;
          });

          const serverCards = validServerBlocks.map((serverBlock) => {
            const existingCard = currentCards.find(
              (c) => c.id === serverBlock.id,
            );
            const isGenerated = !!serverBlock.s3_url;

            // CRITICAL FIX: If this is the active card, prefer local state for content/voice to avoid flickering/overwriting user input from stale server echoes
            const isActive =
              existingCard && existingCard.id === activeCardIdRef.current;

            const localAudioUrl = existingCard?.audioUrl;
            const localIsGenerating = existingCard?.isGenerating;

            let newIsGenerating = false;

            if (localIsGenerating) {
              // If we are locally generating, only stop if:
              // 1. Error occurred
              // 2. We got a NEW s3_url (different from previous)
              if (serverBlock.error) {
                newIsGenerating = false;
              } else if (
                serverBlock.s3_url &&
                serverBlock.s3_url !== localAudioUrl
              ) {
                newIsGenerating = false;
              } else {
                // Still waiting for update (s3_url is same as old one, or empty)
                newIsGenerating = true;
              }
            } else {
              // Not generating locally? Then we aren't generating.
              newIsGenerating = false;
            }

            return {
              ...serverBlock,
              content: isActive ? existingCard!.content : serverBlock.content, // Trust local content if active
              // [Audio Inspector] Preserve local audio props if server missed them
              volume: serverBlock.volume ?? existingCard?.volume ?? 1,
              isMuted: serverBlock.isMuted ?? existingCard?.isMuted ?? false,
              fadeIn: serverBlock.fadeIn ?? existingCard?.fadeIn ?? 0,
              fadeOut: serverBlock.fadeOut ?? existingCard?.fadeOut ?? 0,
              trimStart: serverBlock.trimStart ?? existingCard?.trimStart ?? 0,
              playbackRate:
                serverBlock.playbackRate ?? existingCard?.playbackRate ?? 1,

              audioUrl: serverBlock.s3_url || existingCard?.audioUrl,
              duration: serverBlock.duration
                ? serverBlock.duration > 100
                  ? serverBlock.duration / 1000
                  : serverBlock.duration
                : existingCard?.duration || 0,
              isGenerating: newIsGenerating,
              // Use server voice if available, otherwise fallback to existing or default. Trust local if active.
              voice: isActive
                ? existingCard!.voice
                : serverBlock.voice ||
                  existingCard?.voice ||
                  "ar-EG-ShakirNeural",
              // Provide provider if available
              provider: isActive
                ? existingCard?.provider
                : serverBlock.provider || existingCard?.provider,
              voiceSelected: existingCard?.voiceSelected ?? true,
              isArabic: existingCard?.isArabic ?? true,
              job_id: newIsGenerating ? existingCard?.job_id : undefined,
              error: serverBlock.error,
            } as StudioBlock;
          });

          const localOnlyCards = currentCards.filter(
            (localCard) => !rawServerIds.has(localCard.id),
          );

          const mergedCards = [...serverCards, ...localOnlyCards].sort(
            (a, b) => {
              const idxA = parseInt(a.block_index);
              const idxB = parseInt(b.block_index);
              const indexA = Number.isFinite(idxA) ? idxA : 1e9;
              const indexB = Number.isFinite(idxB) ? idxB : 1e9;
              if (indexA !== indexB) {
                return indexA - indexB;
              }
              // Secondary sort by creation time to prevent jitter
              const timeA = new Date(a.created_at || 0).getTime();
              const timeB = new Date(b.created_at || 0).getTime();
              if (timeA !== timeB) return timeA - timeB;
              return a.id.localeCompare(b.id);
            },
          );

          console.log(
            "Current Local Cards:",
            currentCards.map((c) => c.id),
          );
          console.log(
            "Merged Cards Result:",
            mergedCards.map((c) => c.id),
          );
          console.groupEnd();

          setTimeout(() => {
            serverCards.forEach((newCard) => {
              const oldCard = currentCards.find((c) => c.id === newCard.id);
              if (oldCard && !oldCard.audioUrl && newCard.audioUrl) {
                toast.success("تم توليد الصوت بنجاح", {
                  id: newCard.id,
                  position: "top-right",
                });
              }
              if (oldCard && !oldCard.error && newCard.error) {
                toast.error(`فشل توليد الصوت: ${newCard.error}`, {
                  id: newCard.id,
                  position: "top-right",
                });
              }
            });
          }, 0);

          return mergedCards;
        });
      },
      (err) => {
        console.error("Subscription Error:", err);
        toast.error(
          "Service disconnected. You may need to refresh if issues persist.",
          { id: "conn-err" },
        );
      },
>>>>>>> 5dddf02967b6e38ff806688cf72b0d98e600470c
    );

    return () => {
      if (unsubscribe && typeof unsubscribe.unsubscribe === "function") {
        unsubscribe.unsubscribe();
      }
    };
  }, [projectId]);

  const activeCard = cards.find((c) => c.id === activeCardId);

  const toggleSidebar = () => {
    setIsSidebarOpen(!isSidebarOpen);
  };

  // Auto-save for project name and description
  useEffect(() => {
    if (isInitialLoad.current) return;
    if (!token) return;
    if (!project) return; // Guard: Project not loaded
    if (!projectTitle || projectTitle.trim() === "") return; // Guard: Empty title overwrite prevents

    console.log("[AutoSave] Queueing metadata save:", {
      projectTitle,
      projectDescription,
    });

    const handler = setTimeout(() => {
      console.log("[AutoSave] Executing metadata save...", { projectTitle });
      //   Uncomment this after testing {BATOL}

      updateProject(projectId, projectTitle, projectDescription, token)
        .then((res) => console.log("[AutoSave] Metadata saved details:", res))
        .catch((err) => {
          console.error("Auto-save for metadata failed:", err);
        });
    }, 2000);
    return () => clearTimeout(handler);
  }, [projectTitle, projectDescription, projectId, project, token]);

  // --- Persistence Logic ---

  // 1. Voice Blocks Persistence (cards -> blocks table)
  const saveVoiceBlocks = useCallback(
    async (blocksToSave: StudioBlock[]) => {
      // console.log("Saving voice blocks...", blocksToSave.length);
      try {
        const payload = JSON.stringify({
          projectId: projectId,
          blocksJson: blocksToSave,
        });
        console.log(
          `[Persistence] Saving blocks. Payload size: ${payload.length} chars`,
        );

        await fetch(`/api/project/save-editor-blocks`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: payload,
        });
      } catch (err) {
        console.error("Voice blocks save failed:", err);
      }
    },
    [projectId],
  );

  const handleRequestAddLayer = useCallback(() => {
    const newLayerId = uuidv4();
    setLayersState((prev) => {
      const newOrder =
        prev.length > 0
          ? Math.max(...prev.map((l) => l.order)) + 1
          : manualLayerCount;
      return [
        ...prev,
        {
          id: newLayerId,
          name: `Layer ${newOrder + 1}`,
          order: newOrder,
          isVisible: true,
          isLocked: false,
          type: "visual",
          clips: [],
        },
      ];
    });
    setManualLayerCount((prev) => prev + 1);
  }, [manualLayerCount]);

  const handleLayerUpdate = useCallback(
    (layerId: string, updates: Partial<TimelineLayer>) => {
      setLayersState((prev) =>
        prev.map((l) => (l.id === layerId ? { ...l, ...updates } : l)),
      );
    },
    [],
  );

  const handleLayerReorder = useCallback(
    (fromIndex: number, toIndex: number) => {
      setLayersState((prev) => {
        const newLayers = [...prev];
        // Ensure sorted by order before splice (just in case)
        newLayers.sort((a, b) => a.order - b.order);

        // Move layer
        const [movedLayer] = newLayers.splice(fromIndex, 1);
        newLayers.splice(toIndex, 0, movedLayer);

        // Re-normalize 'order' and build map
        // Map: LayerID -> NewOrder
        const orderMap = new Map<string, number>();

        newLayers.forEach((l, index) => {
          l.order = index;
          orderMap.set(l.id, index);
        });

        // Update items to match new layer structure
        setVideoTrackItems((prevItems) => {
          return prevItems.map((item) => {
            // Strategy 1: Direct Link (V2)
            if (item.layerId && orderMap.has(item.layerId)) {
              return { ...item, layerIndex: orderMap.get(item.layerId)! };
            }

            // Strategy 2: Implicit Link (V1 Index Match) - Fallback
            // Find which layer WAS at the item's current layerIndex
            // But 'prev' (layersState) is closed over.
            // Actually, fromIndex/toIndex logic implies we know the permutation.
            // But safely, we can see if we can find the layer that effectively claims this item.
            // Ideally V1 items should be linked or we rely on 'movedLayer'.

            // If simple swap:
            // If item was at `fromIndex`, it moves to `toIndex`.
            // If item was between, it shifts.
            // Actually, if we just track ID...
            // Let's assume V2 Linkage is primary. If missing, we might de-sync slightly but V1->V2 migration happens on save.
            // Let's rely on mapping current items' layerIndex?
            // No, simpler:
            // If item.layerIndex === fromIndex -> toIndex?
            // This is only true for the moved layer.
            // Other layers shifted up/down.

            // Let's implement robust shift logic for fallback:
            let newIndex = item.layerIndex ?? 0;
            if (newIndex === fromIndex) {
              newIndex = toIndex;
            } else if (fromIndex < toIndex) {
              // Moved down (e.g. 0 -> 2). Items at 1, 2 shift to 0, 1. (Index - 1)
              if (newIndex > fromIndex && newIndex <= toIndex) {
                newIndex--;
              }
            } else if (fromIndex > toIndex) {
              // Moved up (e.g. 2 -> 0). Items at 0, 1 shift to 1, 2. (Index + 1)
              if (newIndex >= toIndex && newIndex < fromIndex) {
                newIndex++;
              }
            }
            return { ...item, layerIndex: newIndex };
          });
        });

        return newLayers;
      });
    },
    [],
  );

  const handleDeleteLayer = useCallback(
    (layerId: string) => {
      // Try V2 Layer State First
      const layer = layersState.find((l) => l.id === layerId);

      // V1 Fallback (Regex for t-video-X)
      const match = layerId.match(/^t-video-(\d+)$/);
      const layerIndex = match ? parseInt(match[1]) : (layer?.order ?? -1);

      if (!layer && !match) return;

      // Count items to confirm
      const layerItems = videoTrackItems.filter(
        (i) =>
          i.layerId === layerId ||
          (layerIndex !== -1 && i.layerIndex === layerIndex),
      );

      if (layerItems.length > 0) {
        if (
          !confirm(
            `Layer "${layer?.name || `Layer ${layerIndex}`}" contains ${layerItems.length} clips. Delete anyway?`,
          )
        ) {
          return;
        }
      }

      // 1. Remove items
      setVideoTrackItems((prev) =>
        prev.filter(
          (i) =>
            !(
              i.layerId === layerId ||
              (layerIndex !== -1 && i.layerIndex === layerIndex)
            ),
        ),
      );

      // 2. Remove V2 layer if exists
      if (layer) {
        setLayersState((prev) => prev.filter((l) => l.id !== layerId));
      }

      // 3. Handle V1 Manual Count reduction
      if (manualLayerCount > 1) {
        setManualLayerCount((prev) => prev - 1);
        // Shift items down if V1
        if (layerIndex !== -1) {
          setVideoTrackItems((prev) =>
            prev.map((item) => {
              if (
                item.layerIndex !== undefined &&
                item.layerIndex !== null &&
                item.layerIndex > layerIndex
              ) {
                return { ...item, layerIndex: item.layerIndex - 1 };
              }
              return item;
            }),
          );
        }
      }
    },
    [layersState, videoTrackItems, manualLayerCount],
  );

  const handleClearLayer = useCallback(
    (layerId: string) => {
      const layer = layersState.find((l) => l.id === layerId);
      if (!layer) return;

      if (confirm(`Clear all clips from "${layer.name}"?`)) {
        setVideoTrackItems((prev) =>
          prev.filter(
            (i) =>
              !(
                i.layerId === layerId ||
                (!i.layerId && i.layerIndex === layer.order)
              ),
          ),
        );
      }
    },
    [layersState],
  );

  const handleDuplicateLayer = useCallback(
    (layerId: string) => {
      const layer = layersState.find((l) => l.id === layerId);
      if (!layer) return;

      const newLayerId = uuidv4();
      const newOrder = layersState.length; // Add to top? Or below current?
      // User behavior: usually duplicates below? Or at bottom?
      // Let's add at bottom (top of stack visually)

      // Clone Items
      const layerItems = videoTrackItems.filter(
        (i) =>
          i.layerId === layerId || (!i.layerId && i.layerIndex === layer.order),
      );

      const newItems = layerItems.map((item) => ({
        ...item,
        id: uuidv4(),
        layerId: newLayerId,
        layerIndex: newOrder, // Temporary
      }));

      setLayersState((prev) => [
        ...prev,
        {
          ...layer,
          id: newLayerId,
          order: newOrder,
          name: `${layer.name} (Copy)`,
        },
      ]);

      setVideoTrackItems((prev) => [...prev, ...newItems]);
      setManualLayerCount((prev) => prev + 1);
    },
    [layersState, videoTrackItems],
  );

  // 2. Timeline Persistence (videoTrackItems -> projects.blocks_json)
  const saveTimeline = useCallback(
    async (itemsToSave: TimelineItem[], opts?: { force?: boolean }) => {
      // [Safety Guard] Prevent Empty Saves (Wipe Protection) unless forced
      const force = !!opts?.force;
      if (
        !force &&
        !itemsToSave.length &&
        layersStateRef.current.length === 0
      ) {
        console.warn(
          "[Timeline Save] Skipped empty timeline save (Safety Guard)",
        );
        return;
      }

      // V2: Structure Data
      const structuredData = structureTimelineData(
        itemsToSave,
        manualLayerCount,
        activePresetId,
        layersStateRef.current,
      );

      // [Safety Guard] Schema Assertion
      if (
        structuredData.kind !== "projectData" ||
        structuredData.version !== 2 ||
        !Array.isArray(structuredData.layers)
      ) {
        console.error(
          "[Timeline Save] Invalid timeline schema generated. Save aborted.",
          structuredData,
        );
        throw new Error("Invalid timeline schema assertion failed");
      }

      console.log(
        `[Persistence] Saving Timeline V2 (${structuredData.layers.length} layers, ${itemsToSave.length} clips)`,
      );

      // Sync back generated IDs/Layers to state so we permit them next time
      // Only update if IDs changed or new layers added to avoid loops
      const hasChanges =
        structuredData.layers.length !== layersStateRef.current.length ||
        structuredData.layers.some(
          (l, i) => l.id !== layersStateRef.current[i]?.id,
        );

      if (hasChanges) {
        console.log("[Persistence] Updating Layer State with new IDs");
        // We need to defer this to avoid "cannot update while rendering" if triggered synchronously
        setTimeout(() => setLayersState(structuredData.layers), 0);
      }

      try {
        await fetch(`/api/project/save-timeline`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            projectId: projectId,
            blocksJson: structuredData,
          }),
        });
      } catch (err: any) {
        console.error("Timeline save failed:", err);
      }
    },
    [projectId, activePresetId, manualLayerCount],
  );

  const lastSavedCardsState = useRef<string>("");
  const lastSavedTimelineState = useRef<string>("");

  // Effect: Autosave Voice Blocks
  useEffect(() => {
    if (isInitialLoad.current) return;

    const handler = setTimeout(() => {
      // [Guard] Only save if not initial load (allow empty voice saves)
      if (!isInitialLoad.current) {
        const currentCardsString = JSON.stringify(
          cards.map((c) => ({
            ...c,
            isGenerating: false,
            voiceSelected: c.voiceSelected,
          })),
        );

        if (currentCardsString !== lastSavedCardsState.current) {
          saveVoiceBlocks(cards);
          lastSavedCardsState.current = currentCardsString;
        }
      }
    }, 1500);
    return () => clearTimeout(handler);
  }, [cards, saveVoiceBlocks]);

  // Effect: Autosave Timeline
  useEffect(() => {
    if (isInitialLoad.current) {
      isInitialLoad.current = false;
      return;
    }
    if (!timelineLoaded) return; // Guard: Do not save if timeline not loaded (prevents wiping)

    const handler = setTimeout(() => {
      // [Perf] Minimal signature for autosave detection
      const currentItemsString = JSON.stringify(videoTrackItems);

      if (currentItemsString !== lastSavedTimelineState.current) {
        saveTimeline(videoTrackItems);
        lastSavedTimelineState.current = currentItemsString;
      }
    }, 3000); // Wait 3 seconds of settling

    return () => clearTimeout(handler);
  }, [videoTrackItems, saveTimeline, timelineLoaded]);

  // Effect: Resume Background AI Transcription Polling
  useEffect(() => {
    if (!timelineLoaded || !videoTrackItems) return;

    // Find items that were left processing when the user exited the page
    const processingItems = videoTrackItems.filter(
      (i) => i.transcriptStatus === "processing" && i.transcriptJobId,
    );

    processingItems.forEach((item) => {
      const uploadId = item.transcriptJobId;
      if (!uploadId) return;

      console.log(
        `[AI Recovery] Resuming transcript polling for item: ${item.id}`,
      );

      const pollInterval = setInterval(async () => {
        try {
          const pollRes = await fetch(
            `/api/transcript/result/${encodeURIComponent(uploadId)}`,
          );
          if (!pollRes.ok) return;
          const pollData = await pollRes.json();

          if (pollData.status === "done") {
            clearInterval(pollInterval);
            setVideoTrackItems((prev) =>
              prev.map((i) =>
                i.id === item.id
                  ? {
                      ...i,
                      transcript: pollData.text,
                      transcriptSegments: pollData.segments,
                      transcriptStatus: "done",
                    }
                  : i,
              ),
            );
            toast.success("AI Transcript recovered & ready!", { icon: "📝" });
          } else if (pollData.status === "error") {
            clearInterval(pollInterval);
            setVideoTrackItems((prev) =>
              prev.map((i) =>
                i.id === item.id ? { ...i, transcriptStatus: "error" } : i,
              ),
            );
            toast.error("Recovered transcription failed.");
          }
        } catch (err) {
          console.error("Polling recovery error:", err);
        }
      }, 5000);

      setTimeout(() => clearInterval(pollInterval), 5 * 60 * 1000); // 5 min timeout
    });
  }, [timelineLoaded]); // Only run once when timeline natively loads;

  const addCard = useCallback(
    (currentVoices = voices) => {
      const newCardId = uuidv4();
      const defaultVoice = "ar-EG-ShakirNeural";

      setCards((prevCards) => {
        const newCard: StudioBlock = {
          id: newCardId,
          project_id: projectId,
          block_index: prevCards.length.toString(),
          content: {
            time: Date.now(),
            blocks: [{ id: uuidv4(), type: "paragraph", data: { text: "" } }],
            version: "2.28.2",
          },
          s3_url: "",
          created_at: new Date().toISOString(),
          voice: defaultVoice,
          isGenerating: false,
          isArabic: enableTashkeel,
          voiceSelected: false,
        };
        const next = [...prevCards, newCard];
        recordHistory(next, videoTrackItems);
        return next;
      });
      setActiveCardId(newCardId);
    },
    [voices, projectId, enableTashkeel],
  );

  // Effect to calculate audio durations when audioUrl is present - REMOVED (Server handles this)
  // useEffect(() => { ... }, [cards]);

  const updateCard = useCallback((id: string, data: Partial<StudioBlock>) => {
    setCards((currentCards) =>
      currentCards.map((card) =>
        card.id === id ? { ...card, ...data } : card,
      ),
    );
  }, []);

  const removeCard = useCallback(async (id: string) => {
    setCards((prev) => prev.filter((card) => card.id !== id));
  }, []);

  const handleApplyVoice = (voiceName: string) => {
    if (activeCardId) {
      const selectedVoice = voices.find((v) => v.name === voiceName);
      const isArabicVoice = false;
      updateCard(activeCardId, {
        voice: voiceName,
        isArabic: isArabicVoice,
        voiceSelected: true,
        audioUrl: undefined,
        s3_url: "",
        duration: undefined,
        job_id: undefined,
      });
      toast.success(`Voice applied. Audio will be regenerated.`);
    }
  };

  const handleCreateAndGenerateVoice = async (
    text: string,
    voice: Voice,
    provider: string,
    speed: number,
    pitch: number,
  ) => {
    // if (!user) return;

    let targetBlockId = uuidv4();
    let isNewBlock = true;

    // Check if we can reuse the active block
    if (activeCardId) {
      const activeCard = cards.find((c) => c.id === activeCardId);
      // Reuse if it has no audio (is a draft/ghost)
      if (activeCard && !activeCard.audioUrl && !activeCard.s3_url) {
        targetBlockId = activeCardId;
        isNewBlock = false;
      }
    }

    if (isNewBlock) {
      // [LIMIT] Check total voice duration
      const totalDuration = cards.reduce(
        (acc, c) => acc + (c.duration || 0),
        0,
      );
      if (totalDuration >= MAX_TIMELINE_DURATION) {
        toast.error(
          `Cannot add more blocks. Timeline limit is ${MAX_TIMELINE_DURATION}s.`,
        );
        return;
      }

      // Create initial card
      const newCard: StudioBlock = {
        id: targetBlockId,
        project_id: projectId,
        block_index: String(cards.length),
        content: {
          time: Date.now(),
          blocks: [{ id: uuidv4(), type: "paragraph", data: { text } }],
          version: "2.28.2",
        },
        s3_url: "",
        created_at: new Date().toISOString(),
        voice: voice.name,
        provider: provider,
        speed: speed,
        pitch: pitch,
        isGenerating: true,
        isArabic: enableTashkeel,
        voiceSelected: true,
      };

      const updatedCards = [...cards, newCard];
      setCards(updatedCards);
      setActiveCardId(targetBlockId);

      // Force save immediately
      await saveVoiceBlocks(updatedCards);
    } else {
      // Update existing card state to generating
      updateCard(targetBlockId, {
        voice: voice.name,
        isGenerating: true,
        isArabic: enableTashkeel,
        voiceSelected: true,
        error: undefined,
        content: {
          time: Date.now(),
          blocks: [{ id: uuidv4(), type: "paragraph", data: { text } }],
          version: "2.28.2",
        },
      });
    }

    try {
      // Use block ID as toast ID so subscription can update it
      toast.loading("جاري توليد الصوت...", {
        id: targetBlockId,
        position: "top-right",
      });
      const sanitizedText = text.replace(
        /[^\u0621-\u064A\u0660-\u0669\u064B-\u0652a-zA-Z0-9\s،.؟]/g,
        "",
      );

      //   Uncomment this after testing {BATOL}

      const res = await fetch(`/api/tts/generate-segment`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: sanitizedText,
          voice: voice.voiceId,
          provider: voice.provider,
          project_id: projectId,
          user_id: user?.id,
          arabic: enableTashkeel,
          block_id: targetBlockId, // Pass block ID for server update
        }),
      });

      const job = await res.json();
      if (!res.ok) {
        throw new Error(job.error || "Generation failed");
      }

      // Update card with job_id, but don't wait. Subscription will handle the rest.
      updateCard(targetBlockId, {
        job_id: job.job_id,
        isGenerating: true,
      });

      const toastId = toast.loading("جاري بدء التوليد...", {
        position: "top-right",
      });
      toast.success("تم بدء التوليد", { id: toastId, position: "top-right" });
    } catch (error: any) {
      console.error("Generation error:", error);
      updateCard(targetBlockId, { error: error.message, isGenerating: false });
      toast.error(`فشل بدء التوليد: ${error.message}`, {
        position: "top-right",
      });
    }
  };

  const handleGenerate = async () => {
    if (isGenerating) return;

    //   Uncomment this after testing {BATOL}

    if (!user) return;

    if (cards.length > 50) {
      toast.error("لقد تجاوزت الحد الأقصى لعدد الكتل المسموح به وهو 50.");
      return;
    }

    for (const card of cards) {
      const text = card.content.blocks.map((b) => b.data.text).join(" \n");
      const wordCount = text.split(/\s+/).filter(Boolean).length;
      if (wordCount > 1000) {
        toast.error(
          `تجاوزت كتلة واحدة الحد الأقصى للكلمات وهو 1000 كلمة. (الكتلة الحالية: ${wordCount} كلمة)`,
        );
        return;
      }
    }

    const cardsToGenerate = cards.filter(
      (card) =>
        card.content.blocks.some(
          (b) => b.data.text && b.data.text.trim().length > 0,
        ) &&
        !card.audioUrl &&
        !card.isGenerating,
    );
    if (cardsToGenerate.length === 0) {
      toast.error("أضف نصًا لإنشاء الصوت أو انتظر حتى تكتمل العملية الحالية.");
      return;
    }

    setIsGenerating(true);
    posthog.capture("tts_generation_started", {
      block_count: cardsToGenerate.length,
      project_id: project?.id,
    });
    const generationToastId = toast.loading(
      `Generating audio for ${cardsToGenerate.length} block(s)...`,
    );

    setCards((currentCards) =>
      currentCards.map((card) =>
        cardsToGenerate.find((c) => c.id === card.id)
          ? { ...card, isGenerating: true, job_id: undefined, error: undefined } // Reset error state
          : card,
      ),
    );

    const BATCH_SIZE = 1;

    type GenerationResult =
      | {
          id: string;
          s3_url: string;
          audioUrl: string;
          duration: number;
          job_id: string;
          error?: undefined;
        }
      | {
          id: string;
          error: string;
          s3_url?: undefined;
          audioUrl?: undefined;
          duration?: undefined;
          job_id?: undefined;
        };

    const allResults: GenerationResult[] = [];
    for (let i = 0; i < cardsToGenerate.length; i += BATCH_SIZE) {
      const batch = cardsToGenerate.slice(i, i + BATCH_SIZE);

      const generationPromises = batch.map(
        async (card): Promise<GenerationResult> => {
          const sanitizedText = card.content.blocks
            .map((b) => b.data.text)
            .join(" \n")
            .replace(
              /[^\u0621-\u064A\u0660-\u0669\u064B-\u0652a-zA-Z0-9\s،.؟]/g,
              "",
            );
          const selectedVoice = voices.find((v) => v.name === card.voice);

          const doGenerate = async (
            withDiacritics: boolean,
          ): Promise<GenerationResult> => {
            if (
              selectedVoice?.provider === "ghaymah" &&
              MAINTENANCE_VOICES.includes(selectedVoice.voiceId)
            ) {
              const voiceName = selectedVoice?.characterName || card.voice;
              throw new Error(
                `Voice "${voiceName}" is currently under maintenance.`,
              );
            }

            if (!selectedVoice) {
              throw new Error(
                `Voice for block with text "${card.content.blocks[0].data.text.substring(0, 20)}"... not found. Please re-select a voice.`,
              );
            }

            const provider = selectedVoice.provider;

            const res = await fetch(`/api/tts/generate-segment`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },

              //   Uncomment this after testing {BATOL}

              body: JSON.stringify({
                text: sanitizedText,
                voice: selectedVoice.voiceId,
                provider: provider,
                project_id: projectId,
                user_id: user?.id,
                arabic: withDiacritics,

                block_id: card.id,
                speed: card.speed || 1,
                pitch: card.pitch || 1,
              }),
            });
            const job = await res.json();
            if (!res.ok) {
              let errorMessage = "Failed to start generation job.";
              if (job.error) {
                errorMessage =
                  typeof job.error === "object"
                    ? JSON.stringify(job.error)
                    : job.error;
              }
              throw new Error(errorMessage);
            }

            // For batch generation, we might still want to wait or just rely on subscriptions.
            // If we rely on subscriptions, we can't easily track "batch progress" here.
            // So for now, let's keep the polling logic for BATCH generation, OR refactor it to just fire-and-forget
            // and let the subscription update the UI.
            // Given the requirement is to use subscriptions, let's switch to fire-and-forget for batch too.

            // However, to keep the "toast" progress accurate, we might need to listen to the subscription updates
            // which is hard inside this loop.
            // For simplicity and robustness in this refactor, I will keep the polling for BATCH generation
            // BUT I will use the new server-side worker if possible? No, the worker is fire-and-forget.
            // So if I use the new API, I get a job_id immediately.
            // I should probably just return the job_id and let the subscription handle the update.

            return {
              id: card.id,
              job_id: job.job_id,
              s3_url: "",
              audioUrl: "",
              duration: 0,
            };
          };

          try {
            // const toastId = toast.loading('جاري توليد الصوت...', { position: 'top-right' });
            const result = await doGenerate(card.isArabic || false);
            // toast.success('تم توليد الصوت بنجاح', { id: toastId, position: 'top-right' });
            return result;
          } catch (error: any) {
            return { id: card.id, error: error.message };
          }
        },
      );

      const batchResults = await Promise.all(generationPromises);
      allResults.push(...batchResults);

      if (i + BATCH_SIZE < cardsToGenerate.length) {
        await new Promise((resolve) => setTimeout(resolve, 2000));
      }
    }

    // Update cards with job_ids so subscription can pick them up (or just to show generating state)
    setCards((currentCards) => {
      const newCards = [...currentCards];
      allResults.forEach((result) => {
        const cardIndex = newCards.findIndex((c) => c.id === result.id);
        if (cardIndex !== -1) {
          if (result.error) {
            newCards[cardIndex] = {
              ...newCards[cardIndex],
              isGenerating: false,
              error: result.error,
            };
          } else {
            newCards[cardIndex] = {
              ...newCards[cardIndex],
              isGenerating: true, // Keep generating until subscription updates it
              job_id: result.job_id,
              error: undefined,
            };
          }
        }
      });
      return newCards;
    });

    const successCount = allResults.filter((r) => !r.error).length;
    const errorCount = allResults.filter((r) => r.error).length;
    posthog.capture("tts_generation_completed", {
      success_count: successCount,
      error_count: errorCount,
      project_id: project?.id,
    });
    toast.success(`Started generation for ${successCount} blocks.`, {
      id: generationToastId,
    });
    setIsGenerating(false);
  };

  const handleUpdateBlock = async (
    blockId: string,
    text: string,
    voice: Voice,
    provider: string,
    speed: number,
    pitch: number,
  ) => {
    // Reuse generation logic but update existing block
    const card = cards.find((c) => c.id === blockId);
    if (!card) return;

    updateCard(blockId, {
      voice: voice.name,
      provider: voice.provider,
      speed: speed,
      pitch: pitch,
      isGenerating: true,
      isArabic: enableTashkeel,
      voiceSelected: true,
      error: undefined,
    });

    try {
      const toastId = toast.loading("جاري تحديث الصوت...", {
        position: "top-right",
      });
      const sanitizedText = text.replace(
        /[^\u0621-\u064A\u0660-\u0669\u064B-\u0652a-zA-Z0-9\s،.؟]/g,
        "",
      );

      const res = await fetch(`/api/tts/generate-segment`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        //   Uncomment this after testing {BATOL}

        body: JSON.stringify({
          text: sanitizedText,
          voice: voice.voiceId,
          provider: voice.provider,
          project_id: projectId,
          user_id: user?.id,
          arabic: enableTashkeel,
          block_id: blockId, // Pass block ID
        }),
      });

      const job = await res.json();
      if (!res.ok) {
        throw new Error(job.error || "Generation failed");
      }

      updateCard(blockId, {
        job_id: job.job_id,
        isGenerating: true,
        content: {
          ...card.content,
          blocks: [{ ...card.content.blocks[0], data: { text } }],
        },
      });

      toast.success("تم بدء التحديث", { id: toastId, position: "top-right" });
    } catch (error: any) {
      console.error("Update error:", error);
      updateCard(blockId, { error: error.message, isGenerating: false });
      toast.error(`فشل بدء التحديث: ${error.message}`, {
        position: "top-right",
      });
    }
  };

  const handleDeleteBlock = async (blockId: string) => {
    if (confirm("هل أنت متأكد من حذف هذا المقطع؟")) {
      const cardToDelete = cards.find((c) => c.id === blockId);

      // Optimistic update
      await removeCard(blockId);
      if (activeCardId === blockId) {
        setActiveCardId(null);
      }

      // Server update
      try {
        console.log("Deleting block:", blockId);
        await deleteBlock(blockId);
        toast.success("تم حذف المقطع", { position: "top-right" });
      } catch (error: any) {
        console.warn("Failed to delete block by ID, trying by index...", error);

        // Fallback: Try deleting by index if ID fails (e.g. mismatch)
        if (cardToDelete && cardToDelete.block_index) {
          try {
            await deleteBlockByIndex(projectId, cardToDelete.block_index);
            toast.success("تم حذف المقطع (بالفهرس)", { position: "top-right" });
            return;
          } catch (indexError) {
            console.error("Failed to delete block by index:", indexError);
          }
        }

        toast.error("فشل حذف المقطع من السيرفر. حاول مرة أخرى.");
      }
    }
  };

  const handleAddGhostBlock = (
    text: string,
    voice: Voice,
    provider: string,
    speed: number,
    pitch: number,
  ) => {
    // [LIMIT] Check total voice duration
    const totalDuration = cards.reduce((acc, c) => acc + (c.duration || 0), 0);
    if (totalDuration >= MAX_TIMELINE_DURATION) {
      toast.error(
        `Cannot add blocks. Timeline limit is ${MAX_TIMELINE_DURATION}s.`,
      );
      return;
    }

    const newCardId = uuidv4();
    setCards((prevCards) => {
      const newCard: StudioBlock = {
        id: newCardId,
        project_id: projectId,
        block_index: prevCards.length.toString(),
        content: {
          time: Date.now(),
          blocks: [{ id: uuidv4(), type: "paragraph", data: { text } }],
          version: "2.28.2",
        },
        s3_url: "",
        created_at: new Date().toISOString(),
        voice: voice.name,
        provider: provider,
        speed: speed,
        pitch: pitch,
        isGenerating: false,
        isArabic: enableTashkeel,
        voiceSelected: true,
        duration: 0, // 0 indicates uninitialized duration (will be auto-updated on load)
      };
      return [...prevCards, newCard];
    });
    toast.success("Added to timeline", { icon: "📝", position: "top-center" });
    scrollToTop();
  };

  const handleGenerateAll = async () => {
    const ungeneratedCards = cards.filter(
      (c) => !c.audioUrl && c.content.blocks[0]?.data?.text,
    );
    if (ungeneratedCards.length === 0) {
      toast("No blocks to generate", { icon: "ℹ️", position: "top-right" });
      return;
    }

    toast.loading(
      `Starting batch generation for ${ungeneratedCards.length} blocks...`,
      { id: "batch-gen", position: "top-right" },
    );

    for (const card of ungeneratedCards) {
      const text = card.content.blocks[0].data.text;
      const voiceName = card.voice;
      const voice = voices.find((v) => v.name === voiceName);

      if (voice) {
        try {
          await handleUpdateBlock(
            card.id,
            text,
            voice,
            voice.provider || "",
            1,
            1,
          );
        } catch (e) {
          console.error(`Failed to generate block ${card.id}`, e);
        }
      }
    }

    toast.success("Batch generation completed", {
      id: "batch-gen",
      position: "top-right",
    });
  };

  const handleDownloadAll = async () => {
    const audioCards = cards.filter((card) => card.s3_url || card.audioUrl);
    if (audioCards.length === 0) {
      toast.error("No audio has been generated and saved yet.");
      return;
    }

    // Get actual URLs (prefer s3_url, fallback to audioUrl if it's a blob/local)
    const urlsToMerge = audioCards
      .map((c) => c.s3_url || c.audioUrl!)
      .filter(Boolean);

    const toastId = toast.loading("جاري دمج الملفات في المتصفح...");

    try {
      // Dynamic import to avoid SSR issues with ffmpeg.wasm
      const { mergeAudioFiles } = await import("@/lib/ffmpeg-merger");

      const mergedBlob = await mergeAudioFiles(urlsToMerge);

      // Create download link
      const url = URL.createObjectURL(mergedBlob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${projectTitle || "project"}_full.mp3`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      toast.success("تم تحميل الملف المدمج", { id: toastId });
    } catch (error: any) {
      console.error("Merging failed:", error);
      toast.error(`فشل الدمج: ${error.message}`, { id: toastId });
    }
  };

  const handleAssetsUpdated = (newAssets: any[]) => {
    if (!project) return;
    setProject((prev) => {
      if (!prev) return null;
      return {
        ...prev,
        image_url: newAssets,
      };
    });
  };

  const handleAddText = useCallback(
    (
      type: "heading" | "subheading" | "body" | string,
      customStyle?: any,
      customContent?: string,
    ) => {
      let textContent = customContent || "New Text";
      let style = customStyle || {
        fontSize: 24,
        fontWeight: "normal",
        color: "#ffffff",
        backgroundColor: "transparent",
        textAlign: "center",
      };

      if (!customStyle) {
        if (type === "heading") {
          textContent = "Heading";
          style = {
            ...style,
            fontSize: 48,
            fontWeight: "bold",
            color: "#ffffff",
          };
        } else if (type === "subheading") {
          textContent = "Subheading";
          style = {
            ...style,
            fontSize: 32,
            fontWeight: "bold",
            color: "#e0e0e0",
          };
        } else if (type === "body") {
          textContent = "Body Text";
          style = { ...style, fontSize: 24, color: "#cccccc" };
        }
      }

      const newItem: TimelineItem = {
        id: uuidv4(),
        type: "text",
        start: currentTime, // Add at current playhead
        duration: 3,
        content: textContent,
        textStyle: {
          xPosition: 50,
          yPosition: 50,
          ...style,
        } as any,
        transform: {
          x: 50,
          y: 50,
          scale: 1,
          rotation: 0,
        },
        layerIndex: Math.max(0, manualLayerCount - 1),
      };

      setVideoTrackItems((prev) => {
        const next = [...prev, newItem];
        recordHistory(undefined, next); // Use ref for cards, pass new items
        return next;
      });
      toast.success(`Text added`);
    },
    [currentTime, manualLayerCount, recordHistory],
  );

  const handleAddAsset = useCallback(
    (file: { url: string; width?: number; height?: number; type: string }) => {
      const ASSET_W = file.width || 1000;
      const ASSET_H = file.height || 1000;

      const CANVAS_W =
        ASPECT_RATIO_PRESETS.find((p) => p.id === activePresetId)?.width ||
        1920;
      const CANVAS_H =
        ASPECT_RATIO_PRESETS.find((p) => p.id === activePresetId)?.height ||
        1080;

      const scaleX = (CANVAS_W * 0.8) / ASSET_W;
      const scaleY = (CANVAS_H * 0.8) / ASSET_H;
      let autoFitScale = Math.min(scaleX, scaleY);
      if (autoFitScale > 1) autoFitScale = 1;

      const isVideo = file.type?.startsWith("video/");
      const assetType = isVideo ? "video" : "image";
      const defaultDur = isVideo ? 10 : 5;

      // [LIMIT] Check against MAX_TIMELINE_DURATION
      if (currentTime + defaultDur > MAX_TIMELINE_DURATION) {
        toast.error(
          `Cannot add asset here. It would exceed ${MAX_TIMELINE_DURATION}s.`,
        );
        return;
      }

      const newItem: TimelineItem = {
        id: uuidv4(),
        type: assetType, // Dynamic Type
        start: currentTime,
        duration: defaultDur, // Default video duration longer
        content: file.url,
        url: file.url, // Explicitly provide URL for PreviewPlayer
        transform: {
          x: 50,
          y: 50,
          scale: autoFitScale,
          rotation: 0,
          width: ASSET_W,
          height: ASSET_H,
        },
        opacity: 1,
        visible: true,
        // [Fix] Quick Upload Layer Logic: Match Add Asset (Top)
        layerIndex: Math.max(0, manualLayerCount - 1),
        // Video specific props
        sourceDuration: isVideo ? 10 : undefined,
        volume: isVideo ? 1 : undefined,
      };

      setVideoTrackItems((prev) => {
        const next = [...prev, newItem];
        recordHistory(undefined, next);
        return next;
      });
      setSelectedItemIds([newItem.id]);
      toast.success(
        isVideo ? "Video added to timeline" : "Image added to timeline",
      );
    },
    [currentTime, manualLayerCount, cards, recordHistory],
  );

  // Tracks the timeline start time of the most recently added transcript video
  // so subtitles can be offset to match the video's position
  const transcriptVideoStartRef = useRef<number>(0);

  // Handler for TranscriptPanel: add video to timeline
  const handleAddTranscriptVideo = useCallback(
    (file: { url: string; type: string; duration?: number }) => {
      // External transcript API videos are at uploads/ prefix in S3 - outside our Wasabi credentials scope.
      // Add directly to timeline using the public URL (no asset-proxy needed).
      const duration = file.duration || 10;
      const videoStart = currentTime; // capture current position for subtitle sync
      transcriptVideoStartRef.current = videoStart;
      const newItem: TimelineItem = {
        id: uuidv4(),
        type: "video",
        start: videoStart,
        duration,
        content: file.url,
        url: file.url, // use direct public URL, not proxied
        transform: {
          x: 50,
          y: 50,
          scale: 1,
          rotation: 0,
          width: 1920,
          height: 1080,
        },
        opacity: 1,
        visible: true,
        layerIndex: Math.max(0, manualLayerCount - 1),
        sourceDuration: duration,
        volume: 1,
      };
      setVideoTrackItems((prev) => {
        const next = [...prev, newItem];
        recordHistory(undefined, next);
        return next;
      });
      // NOTE: Toast is shown by TranscriptPanel's own toast flow — no duplicate needed here
    },
    [currentTime, manualLayerCount, recordHistory],
  );

  // Handler for TranscriptPanel: inject transcript segments as subtitle text items
  const handleAddSubtitles = useCallback(
    (segments: { text: string; start: number; end: number }[]) => {
      if (!segments.length) return;

      const offset = transcriptVideoStartRef.current;

      setVideoTrackItems((prev) => {
        // Find the highest layerIndex in use → put subtitles one layer above
        const maxExistingLayer = prev.reduce((max, item) => {
          const li = Number.isFinite(item.layerIndex)
            ? (item.layerIndex as number)
            : 0;
          return Math.max(max, li);
        }, 0);
        const subtitleLayer = maxExistingLayer + 1; // guaranteed empty layer

        // Register the new layer in layersState so the Timeline row always exists
        setLayersState((layers) => {
          const alreadyExists = layers.some((l) => l.order === subtitleLayer);
          if (alreadyExists) return layers;
          return [
            ...layers,
            {
              id: `subtitle-layer-${subtitleLayer}`,
              name: `Subtitles`,
              order: subtitleLayer,
              isVisible: true,
              isLocked: false,
              type: "visual" as const,
              clips: [],
            },
          ];
        });

        // Bump manualLayerCount so the Timeline always renders this row
        setManualLayerCount((prev) => Math.max(prev, subtitleLayer + 1));

        const subtitleItems: TimelineItem[] = segments.map((seg) => ({
          id: uuidv4(),
          type: "text" as const,
          start: offset + seg.start,
          duration: Math.max(0.5, seg.end - seg.start),
          content: seg.text.trim(),
          url: "",
          layerId: `subtitle-layer-${subtitleLayer}`, // link to registered layer
          transform: {
            x: 50,
            y: 85,
            scale: 1,
            rotation: 0,
            width: 900,
            height: 80,
          },
          opacity: 1,
          visible: true,
          layerIndex: subtitleLayer,
          textStyle: {
            xPosition: 50,
            yPosition: 85,
            fontSize: 28,
            fontFamily: "Cairo",
            color: "#FFFFFF",
            textAlign: "center",
            fontWeight: "bold",
            textShadow: {
              enabled: true,
              color: "#000000",
              blur: 6,
              x: 2,
              y: 2,
            },
            backgroundColor: "#000000",
            backgroundOpacity: 0.5,
          },
        }));

        const next = [...prev, ...subtitleItems];
        recordHistory(undefined, next);
        return next;
      });

      toast.success(
        `${segments.length} subtitle segments added to timeline! 🎉`,
      );
    },
    [recordHistory],
  );

  const handleSplit = useCallback(
    (itemId: string, splitTime: number, trackType: string) => {
      if (trackType === "voice") {
        setCards((prevCards) => {
          const cardIndex = prevCards.findIndex(
            (c) => c.id === itemId || c.block_index === itemId,
          );
          if (cardIndex === -1) return prevCards;

          const card = prevCards[cardIndex];

          let currentStart = 0;
          for (let i = 0; i < cardIndex; i++) {
            currentStart += prevCards[i].duration || 0;
          }

          const splitPointInTimeline = splitTime - currentStart;
          const cardDuration = card.duration || 0;

          if (
            splitPointInTimeline <= 0.1 ||
            splitPointInTimeline >= cardDuration - 0.1
          ) {
            toast.error("Split point too close to edge.");
            return prevCards;
          }

          const playbackRate = card.playbackRate || 1;
          const mediaTimeConsumed = splitPointInTimeline * playbackRate;

          const firstPart: StudioBlock = {
            ...card,
            duration: splitPointInTimeline,
            fadeOut: undefined,
          };

          const secondPart: StudioBlock = {
            ...card,
            id: uuidv4(),
            created_at: new Date().toISOString(),
            duration: cardDuration - splitPointInTimeline,
            trimStart: (card.trimStart || 0) + mediaTimeConsumed,
            fadeIn: undefined,
          };

          const newCards = [...prevCards];
          newCards.splice(cardIndex, 1, firstPart, secondPart);
          newCards.forEach((c, i) => (c.block_index = i.toString()));

          // [FIX] Record history asynchronously or outside if possible, but safely inside setter for now
          setTimeout(() => recordHistory(newCards, videoTrackItems), 0);
          setTimeout(() => toast.success("Audio block split successfully."), 0);

          return newCards;
        });
      } else {
        setVideoTrackItems((prevItems) => {
          const itemIndex = prevItems.findIndex((item) => item.id === itemId);
          if (itemIndex === -1) return prevItems;

          const itemToSplit = prevItems[itemIndex];
          const splitPointInTimeline = splitTime - itemToSplit.start;

          if (
            splitPointInTimeline <= 0.1 ||
            splitPointInTimeline >= itemToSplit.duration - 0.1
          ) {
            toast.error("Split point too close to edge.");
            return prevItems;
          }

          const playbackRate = itemToSplit.playbackRate || 1;
          const mediaTimeConsumed = splitPointInTimeline * playbackRate;

          const firstPart: TimelineItem = {
            ...itemToSplit,
            duration: splitPointInTimeline,
            fadeOut: undefined,
            animation: itemToSplit.animation
              ? {
                  in: itemToSplit.animation.in,
                  out: undefined,
                }
              : undefined,
          };

          const currentOffset =
            typeof itemToSplit.mediaStartOffset === "number"
              ? itemToSplit.mediaStartOffset
              : 0;
          const newOffset = currentOffset + mediaTimeConsumed;

          const secondPart: TimelineItem = {
            ...itemToSplit,
            id: uuidv4(),
            start: splitTime,
            duration: itemToSplit.duration - splitPointInTimeline,
            mediaStartOffset:
              itemToSplit.type === "video" ||
              itemToSplit.type === "audio" ||
              itemToSplit.type === "music"
                ? newOffset
                : undefined,
            layerIndex: itemToSplit.layerIndex ?? 0,
            fadeIn: undefined,
            animation: itemToSplit.animation
              ? {
                  in: undefined,
                  out: itemToSplit.animation.out,
                }
              : undefined,
          };

          console.log(
            `[DEBUG_SPLIT] Split Time: ${splitTime}, Item Start: ${itemToSplit.start}`,
          );
          console.log(`[DEBUG_SPLIT] Part 1: dur=${firstPart.duration}`);
          console.log(
            `[DEBUG_SPLIT] Part 2: start=${secondPart.start}, dur=${secondPart.duration}, offset=${secondPart.mediaStartOffset}`,
          );

          const newItems = [...prevItems];
          newItems.splice(itemIndex, 1, firstPart, secondPart);

          // Clear selection
          setTimeout(() => setSelectedItemIds([]), 0);
          setTimeout(() => recordHistory(cards, newItems), 0);

          if (
            itemToSplit.type === "video" ||
            itemToSplit.type === "audio" ||
            itemToSplit.type === "music"
          ) {
            setTimeout(
              () =>
                toast.success(
                  `Media split correctly. (Offset: ${newOffset.toFixed(2)}s)`,
                ),
              0,
            );
          } else {
            setTimeout(
              () => toast.success(`${itemToSplit.type} element split.`),
              0,
            );
          }

          return newItems;
        });
      }
    },
    [cards, videoTrackItems, recordHistory],
  );

  const languages = Array.from(
    new Map(
      voices.map((v) => [
        v.languageCode,
        { code: v.languageCode, name: v.languageName },
      ]),
    ).values(),
  );
  const countries = Array.from(
    new Map(
      voices.map((v) => [
        v.countryCode,
        { code: v.countryCode, name: v.countryName },
      ]),
    ).values(),
  ).sort((a, b) => a.name.localeCompare(b.name, "ar"));
  const providers = Array.from(new Set(voices.map((v) => v.provider))).filter(
    (p) => p,
  );

  const filteredVoices = voices
    .filter(
      (voice) =>
        languageFilter === "all" || voice.languageCode === languageFilter,
    )
    .filter(
      (voice) => countryFilter === "all" || voice.countryCode === countryFilter,
    )
    .filter((voice) => genderFilter === "all" || voice.gender === genderFilter)
    .filter(
      (voice) => providerFilter === "all" || voice.provider === providerFilter,
    )
    .filter((voice) => {
      if (searchTerm.trim() === "") return true;
      const lowerSearchTerm = searchTerm.toLowerCase();
      return (
        voice.characterName.toLowerCase().includes(lowerSearchTerm) ||
        voice.countryName.toLowerCase().includes(lowerSearchTerm)
      );
    });

  const handleTextUpdate = useCallback((id: string, newStyle: any) => {
    setVideoTrackItems((prev) => {
      return prev.map((item) =>
        item.id === id ? { ...item, textStyle: newStyle } : item,
      );
    });
    setSelectedItemIds([id]);
  }, []);

  const handleUpdateText = useCallback(
    (content: string, style: any) => {
      if (!activeVideoId) return;

      setVideoTrackItems((prev) => {
        return prev.map((item) =>
          item.id === activeVideoId && item.type === "text"
            ? { ...item, content: content, textStyle: style }
            : item,
        );
      });
    },
    [activeVideoId],
  );

  // Phase 4: Text Logic
  // --------------------------------------------------------------------------------
  const selectedTextItem = useMemo(() => {
    if (!activeVideoId) return null;
    return (
      videoTrackItems.find(
        (i) => i.id === activeVideoId && i.type === "text",
      ) || null
    );
  }, [activeVideoId, videoTrackItems]);

  const handleApplyPreset = useCallback(
    (presetKey: string) => {
      if (!activeVideoId) return;
      const preset = TEXT_PRESETS[presetKey as keyof typeof TEXT_PRESETS];
      if (!preset) return;

      setVideoTrackItems((prev) =>
        prev.map((item) => {
          if (item.id === activeVideoId && item.type === "text") {
            return {
              ...item,
              textStyle: {
                ...item.textStyle,
                ...preset.textStyle,
              },
              transform: {
                ...item.transform,
                x: preset.layout.x,
                y: preset.layout.y,
                // Preserve scale/rotation
              } as any, // Cast to any to bypass strict type check for now if needed, or ensure type matches
            };
          }
          return item;
        }),
      );
    },
    [activeVideoId],
  );

  const handleUpdateTextStyle = useCallback(
    (newStyle: Partial<any>) => {
      if (!activeVideoId) return;
      setVideoTrackItems((prev) =>
        prev.map((item) => {
          if (item.id === activeVideoId && item.type === "text") {
            return {
              ...item,
              textStyle: {
                ...item.textStyle,
                ...newStyle,
              },
            };
          }
          return item;
        }),
      );
    },
    [activeVideoId],
  );

  const handleApplyStyleToAllText = useCallback(() => {
    if (!activeVideoId) return;
    setVideoTrackItems((prev) => {
      const activeItem = prev.find(
        (item) => item.id === activeVideoId && item.type === "text",
      );
      if (!activeItem || !activeItem.textStyle) return prev;

      return prev.map((item) => {
        if (item.type === "text") {
          return {
            ...item,
            textStyle: {
              ...item.textStyle,
              ...activeItem.textStyle,
            },
          };
        }
        return item;
      });
    });
  }, [activeVideoId]);

  const handleUpdateAnimation = useCallback(
    (newAnimation: any) => {
      if (!activeVideoId) return;
      setVideoTrackItems((prev) =>
        prev.map((item) => {
          if (item.id === activeVideoId && item.type === "text") {
            return {
              ...item,
              animation: newAnimation,
            };
          }
          return item;
        }),
      );
    },
    [activeVideoId],
  );

  const handleUpdateAdjustments = useCallback(
    (newAdjustments: any) => {
      if (!activeVideoId) return;
      setVideoTrackItems((prev) =>
        prev.map((item) =>
          item.id === activeVideoId
            ? {
                ...item,
                adjustments: newAdjustments,
                opacity: newAdjustments.opacity, // Sync top-level opacity for PreviewPlayer
              }
            : item,
        ),
      );
    },
    [activeVideoId],
  );

  const handleUpdateCrop = useCallback(
    (newCrop: any) => {
      if (!activeVideoId) return;
      setVideoTrackItems((prev) =>
        prev.map((item) =>
          item.id === activeVideoId ? { ...item, crop: newCrop } : item,
        ),
      );
    },
    [activeVideoId],
  );

  // ─────────────────────────────────────────────────────────
  // AI VIDEO TOOLS
  // ─────────────────────────────────────────────────────────
  const handleAnalyzeVideo = useCallback(async () => {
    if (!activeVideoId) return;
    const targetItem = videoTrackItems.find((i) => i.id === activeVideoId);
    if (!targetItem || !targetItem.transcriptSegments) return;

    toast("Analyzing video script...", { icon: "🤖" });

    try {
      const res = await fetch("/api/ai/analyze-transcript", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          surveyDescription: project?.description || "",
          transcriptSegments: targetItem.transcriptSegments,
        }),
      });

      if (!res.ok) throw new Error("Analysis failed");

      const data = await res.json();

      setVideoTrackItems((prev) =>
        prev.map((item) =>
          item.id === activeVideoId ? { ...item, aiAnalysis: data } : item,
        ),
      );

      toast.success("AI Analysis Complete!", { icon: "✨" });
    } catch (error) {
      console.error("AI Analysis Error:", error);
      toast.error("Failed to analyze video.");
    }
  }, [activeVideoId, videoTrackItems, project]);

  const handleApplyAutoCut = useCallback(() => {
    if (!activeVideoId) return;

    toast("Auto-Cut is processing...", { icon: "✂️" });

    // Currently marking it directly since array reduction/math requires significant state manipulation.
    // For Phase 1 we log and mutate UI explicitly to approve cut.
    console.log("Applying mathematical auto-cut to remove stumbles!");
    setVideoTrackItems((prev) =>
      prev.map((item) => {
        if (item.id === activeVideoId && item.aiAnalysis) {
          return {
            ...item,
            aiAnalysis: {
              ...item.aiAnalysis,
              feedback:
                item.aiAnalysis.feedback +
                "\n\n[Auto-Cut Applied! Stumbles logged for renderer.]",
              stumblesToCut: [],
            },
          };
        }
        return item;
      }),
    );

    toast.success("Auto-Cut applied!");
  }, [activeVideoId]);

  // [Fix] Handle Metadata Update from PreviewPlayer (Duration Fix)
  const handleMediaMetaUpdate = useCallback(
    (id: string, meta: { w: number; h: number; dur?: number }) => {
      setVideoTrackItems((prev) =>
        prev.map((item) => {
          if (item.id === id) {
            // If duration from video is available
            if (meta.dur) {
              const currentDur = item.duration || 0;

              // Logic:
              // 1. ALWAYS update sourceDuration so boundaries/clamps work
              // 2. Only update the actual timeline `duration` if it's currently 0 (uninitialized)
              // 3. Do NOT update `duration` if it's already smaller than `meta.dur` (means user trimmed or split it)

              const shouldUpdateTimelineDuration =
                currentDur === 0 ||
                (Math.abs(currentDur - meta.dur) > 0.2 &&
                  currentDur > meta.dur); // Only shrink if file is actually shorter

              console.log(
                `[DEBUG_META] ID: ${id}, Type: ${item.type}, currentDur: ${currentDur}, meta.dur: ${meta.dur}, shouldUpdate: ${shouldUpdateTimelineDuration}`,
              );

              if (shouldUpdateTimelineDuration) {
                console.log(
                  `[DEBUG_META] -> Action: OVERWRITE duration to ${meta.dur}`,
                );
                return {
                  ...item,
                  duration: meta.dur,
                  sourceDuration: meta.dur,
                };
              } else {
                // Just update source knowledge, leave the trimmed timeline duration alone
                console.log(
                  `[DEBUG_META] -> Action: PRESERVE duration as ${currentDur}`,
                );
                return { ...item, sourceDuration: meta.dur };
              }
            }
          }
          return item;
        }),
      );
    },
    [],
  );

  // Fast Quick Upload Handlers (Phase 6)
  const handleQuickUpload = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleFileChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;

      const url = URL.createObjectURL(file);
      const type = file.type.startsWith("video") ? "video" : "image";
      const defaultDur = 5;

      // [LIMIT] Check against MAX_TIMELINE_DURATION
      if (currentTime + defaultDur > MAX_TIMELINE_DURATION) {
        toast.error(
          `Cannot quick upload here. It would exceed ${MAX_TIMELINE_DURATION}s.`,
        );
        return;
      }

      const newItemId = uuidv4();

      // [Fix] Basic creation - Ensure URL is passed for PreviewPlayer
      const newItem: TimelineItem = {
        id: newItemId,
        type: type,
        start: currentTime,
        duration: defaultDur, // Default duration
        content: url,
        url: url, // [Fix] Missing URL property causing black screen
        transform: { x: 50, y: 50, scale: 1, rotation: 0 },
        opacity: 1,
        visible: true,
        layerIndex: Math.max(0, manualLayerCount - 1), // Put on top
        sourceDuration: type === "video" ? 10 : undefined,
        volume: type === "video" ? 1 : undefined,
        transcriptStatus: type === "video" ? "processing" : undefined,
      };

      setVideoTrackItems((prev) => [...prev, newItem]);
      toast.success(
        `${type === "video" ? "Video" : "Image"} added to timeline`,
      );

      // If it's a video, kick off transcription in the background!
      if (type === "video") {
        const formData = new FormData();
        formData.append("file", file);

        toast("AI Transcription started in background...", { icon: "🤖" });

        // Launch background async task without blocking UI
        (async () => {
          try {
            const uploadRes = await fetch("/api/transcript", {
              method: "POST",
              body: formData,
            });

            if (!uploadRes.ok) throw new Error("Upload to API failed");
            const uploadData = await uploadRes.json();

            // Sometimes it's instant:
            if (uploadData.transcript) {
              setVideoTrackItems((prev) =>
                prev.map((item) =>
                  item.id === newItemId
                    ? {
                        ...item,
                        transcript: uploadData.transcript,
                        transcriptSegments: uploadData.segments,
                        transcriptStatus: "done",
                      }
                    : item,
                ),
              );
              toast.success("AI Transcript is ready!", { icon: "📝" });
              return;
            }

            const uploadId = uploadData.uploadId;
            if (!uploadId) throw new Error("No upload ID returned");

            // Save the ID so it persists across refreshes
            setVideoTrackItems((prev) =>
              prev.map((item) =>
                item.id === newItemId
                  ? {
                      ...item,
                      transcriptJobId: uploadId,
                    }
                  : item,
              ),
            );

            // Polling loop
            const pollInterval = setInterval(async () => {
              try {
                const pollRes = await fetch(
                  `/api/transcript/result/${encodeURIComponent(uploadId)}`,
                );
                if (!pollRes.ok) return; // Keep trying if 404/500 temporarily
                const pollData = await pollRes.json();

                if (pollData.status === "done") {
                  clearInterval(pollInterval);
                  setVideoTrackItems((prev) =>
                    prev.map((item) =>
                      item.id === newItemId
                        ? {
                            ...item,
                            transcript: pollData.text,
                            transcriptSegments: pollData.segments,
                            transcriptStatus: "done",
                          }
                        : item,
                    ),
                  );
                  toast.success("AI Transcript is ready!", { icon: "📝" });
                } else if (pollData.status === "error") {
                  clearInterval(pollInterval);
                  setVideoTrackItems((prev) =>
                    prev.map((item) =>
                      item.id === newItemId
                        ? { ...item, transcriptStatus: "error" }
                        : item,
                    ),
                  );
                  toast.error("Transcription failed.");
                }
              } catch (err) {
                console.error("Polling error:", err);
              }
            }, 5000); // Check every 5 seconds

            // Stop polling after 5 minutes to prevent infinite loops
            setTimeout(() => clearInterval(pollInterval), 5 * 60 * 1000);
          } catch (err) {
            console.error("Transcription background task error:", err);
            setVideoTrackItems((prev) =>
              prev.map((item) =>
                item.id === newItemId
                  ? { ...item, transcriptStatus: "error" }
                  : item,
              ),
            );
          }
        })();
      }

      // Reset input
      if (fileInputRef.current) fileInputRef.current.value = "";
    },
    [currentTime],
  );

  // --------------------------------------------------------------------------------

  const activeTextItems = useMemo(() => {
    return videoTrackItems
      .filter(
        (item) =>
          item.type === "text" &&
          currentTime >= item.start &&
          currentTime < item.start + item.duration,
      )
      .map((item) => ({
        id: item.id,
        content: item.content,
        style: item.textStyle,
        animation: item.animation,
        start: item.start,
        duration: item.duration,
      }));
  }, [videoTrackItems, currentTime]);

  const handleUpdateItemSpeed = useCallback(
    (newSpeed: number) => {
      if (activeCardId) {
        // [Undo/Redo] Update voice card speed
        handleCardsUpdate((prev: StudioBlock[]) =>
          prev.map((c) => {
            if (c.id === activeCardId) {
              return { ...c, playbackRate: newSpeed };
            }
            return c;
          }),
        );
        return;
      }

      const targetId = activeVideoId || activeMedia?.id;
      if (!targetId) return;

      handleVideoTrackUpdate((prev) =>
        prev.map((item) => {
          if (item.id === targetId) {
            // Ensure we have sourceDuration (original duration at 1x)
            const sourceDuration = item.sourceDuration || item.duration;
            // Calculate new duration: duration = source / speed
            const newDuration = sourceDuration / newSpeed;

            return {
              ...item,
              playbackRate: newSpeed,
              sourceDuration: sourceDuration,
              duration: newDuration,
            };
          }
          return item;
        }),
      );
    },
    [
      activeVideoId,
      activeMedia,
      activeCardId,
      handleCardsUpdate,
      handleVideoTrackUpdate,
    ],
  );

  const handleManualSave = useCallback(async () => {
    const toastId = toast.loading("Saving project...");
    try {
      await Promise.all([
        saveVoiceBlocks(cards),
        saveTimeline(videoTrackItems),
      ]);
      toast.success("Project saved successfully!", { id: toastId });
    } catch (error) {
      console.error(error);
      toast.error("Failed to save project", { id: toastId });
    }
  }, [cards, videoTrackItems, saveVoiceBlocks, saveTimeline]);

  // --- Import/Export Project File ---
  const handleExportProject = useCallback(async () => {
    const toastId = toast.loading(
      "Packing project file (this might take a while)...",
    );
    try {
      const { createMuejamFile } = await import("@/lib/project-file");
      const blob = await createMuejamFile(
        projectTitle,
        cards,
        videoTrackItems,
        activePresetId,
      );

      // Download
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${projectTitle.replace(/[^a-z0-9]/gi, "_").toLowerCase()}.muejam`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      posthog.capture("project_file_exported", {
        project_title: projectTitle,
        project_id: project?.id,
      });
      toast.success("Project exported successfully!", { id: toastId });
    } catch (e) {
      console.error(e);
      toast.error("Failed to export project", { id: toastId });
    }
  }, [projectTitle, cards, videoTrackItems, activePresetId, project]);

  const handleImportProject = useCallback(
    async (file: File) => {
      const toastId = toast.loading("Importing project & unpacking assets...");
      try {
        const { parseMuejamFile } = await import("@/lib/project-file");
        const projectData = await parseMuejamFile(file);

        // Restore State
        setProjectTitle(projectData.metadata.title);
        setProjectDescription(projectData.metadata.description);
        if (projectData.settings?.activePresetId) {
          setActivePresetId(projectData.settings.activePresetId);
        }

        // IMPORTANT: cards need to be mapped to be compatible if needed, assuming direct match for now
        // But checking types is safer.
        setCards(projectData.content.voiceBlocks);
        setVideoTrackItems(projectData.content.timelineItems);

        // Auto-Save imported state
        await Promise.all([
          saveVoiceBlocks(projectData.content.voiceBlocks),
          saveTimeline(projectData.content.timelineItems),
        ]);

        posthog.capture("project_file_imported", {
          project_title: projectData.metadata.title,
        });
        toast.success("Project imported successfully!", { id: toastId });
      } catch (e) {
        console.error(e);
        toast.error("Failed to import project", { id: toastId });
      }
    },
    [saveVoiceBlocks, saveTimeline],
  );

  //   Uncomment this after testing {BATOL}

  if (!user) {
    return null;
  }

  return (
    <PerformanceProvider>
      <ExportModal
        isOpen={showExportModal}
        onClose={() => setShowExportModal(false)}
        onExport={confirmExport}
        isExporting={isExporting}
        nativeDimensions={nativeDimensions}
        aspectRatio={
          ASPECT_RATIO_PRESETS.find((p) => p.id === activePresetId)?.ratio ||
          "16:9"
        }
      />
      {isCriticalLoading && (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-background transition-colors duration-300">
          <div className="w-full max-w-md px-6 flex flex-col items-center gap-6">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-12 h-12 rounded-xl bg-primary flex items-center justify-center shadow-lg shadow-primary/20">
                <span className="text-white font-bold text-2xl">S</span>
              </div>
              <h1 className="text-2xl font-bold text-foreground">
                Studio muejam
              </h1>
            </div>
            <div className="w-full bg-muted h-2 rounded-full overflow-hidden border border-border relative">
              <div
                className="h-full bg-primary transition-all duration-300 ease-out relative overflow-hidden"
                style={{ width: `${loadingProgress}%` }}
              >
                <div className="absolute inset-0 bg-white/20 animate-pulse" />
              </div>
            </div>
            <p className="text-muted-foreground animate-pulse font-medium">
              {loadingMessage}
            </p>
          </div>
        </div>
      )}

      {project && (
        <div className="flex h-screen font-sans overflow-hidden flex-row">
          {/* 1. Sidebar (Full Height, Leftmost) */}
          <div className="flex-shrink-0  z-40 ">
            <StudioSidebar
              activeItem={activeLeftTool}
              onItemClick={(id) => {
                if (activeLeftTool === id && isSidebarOpen) {
                  setIsSidebarOpen(false);
                } else {
                  setActiveLeftTool(id as any);
                  setIsSidebarOpen(true);
                }
              }}
              onUndo={handleUndo}
              onRedo={handleRedo}
              canUndo={canUndo}
              canRedo={canRedo}
              onExportVideo={handleExportClick}
              onBack={() => router.push("/projects")}
              onSave={handleManualSave}
            />
          </div>

          {/* 2. Main Area (Everything else to the right) */}
          <div className="flex flex-col flex-1 h-full overflow-hidden min-w-0">
            {/* 2a. Top Header */}
            <div className="h-[60px] bg-[#0A1C29] z-30 shrink-0">
              <ProjectHeader
                projectTitle={projectTitle}
                setProjectTitle={setProjectTitle}
                projectDescription={projectDescription}
                setProjectDescription={setProjectDescription}
                isGenerating={isGenerating}
                isGenerateDisabled={isExporting}
                handleGenerate={handleGenerate}
                handleDownloadAll={handleExportClick}
                handleSave={handleManualSave}
                //   Uncomment this after testing {BATOL}

                subscription={subscription}
                activePresetId={activePresetId}
                setActivePresetId={setActivePresetId}
              />
            </div>

            {/* 2b. Content Area (Below Header) */}
            <div
              className="flex flex-1 overflow-hidden relative"
              style={{ cursor: isResizing ? "col-resize" : "default" }}
            >
              {/* 2b-1. Left Panel (Contextual Tools) */}
              <div
                ref={dynamicPanelRef}
                className={`flex-shrink-0 flex flex-col transition-all duration-75 relative z-10 ${!isSidebarOpen ? "hidden" : ""}`}
                style={{ width: `${leftPanelWidth}px` }}
              >
                {/* Resize Handle */}
                <div
                  onMouseDown={handleStartResize}
                  className="absolute right-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-studio-accent/50 z-50 group"
                >
                  <div
                    className={`absolute top-1/2 -translate-y-1/2 right-1/2 translate-x-1/2 w-1 h-8 rounded-full bg-studio-border transition-colors ${isResizing ? "bg-studio-accent" : "group-hover:bg-studio-accent"}`}
                  />
                </div>

                {/* Panel Header */}
                <div className="h-screen flex flex-col border border-[#e4ebf04d] m-1 rounded-lg">
                  <div className="h-12 border-b border-border flex items-center px-4 justify-between bg-muted/10 shrink-0">
                    <h2 className="text-lg font-semibold text-foreground flex items-center gap-2">
                      {activeLeftTool === "properties" ? (
                        <>
                          <SlidersHorizontal className="w-4 h-4" />
                          <span>
                            Properties —{" "}
                            {selectedItem
                              ? `${selectedItem.type.charAt(0).toUpperCase() + selectedItem.type.slice(1)}: ${(selectedItem as any).name || selectedItem.id.slice(0, 8)}`
                              : "Selection"}
                          </span>
                        </>
                      ) : activeLeftTool === "media" ||
                        activeLeftTool === "library" ? (
                        <>
                          <LayoutGrid className="w-4 h-4" />
                          <span>Media</span>
                        </>
                      ) : activeLeftTool === "text" ? (
                        <>
                          <Type className="w-4 h-4" />
                          <span>Text</span>
                        </>
                      ) : activeLeftTool === "ai_voice" ||
                        activeLeftTool === "add" ? (
                        <>
                          <Mic className="w-4 h-4" />
                          <span>AI Voice</span>
                        </>
                      ) : activeLeftTool === "audio" ? (
                        <>
                          <Music className="w-4 h-4" />
                          <span>Audio Effects</span>
                        </>
                      ) : activeLeftTool === "filter" ? (
                        <>
                          <Filter className="w-4 h-4" />
                          <span>Filters</span>
                        </>
                      ) : activeLeftTool === "ai_assistant" ? (
                        <>
                          <Sparkles className="w-4 h-4" />
                          <span>AI Assistant</span>
                        </>
                      ) : activeLeftTool === "transcript" ? (
                        <>
                          <FileText className="w-4 h-4" />
                          <span>Transcript</span>
                        </>
                      ) : (
                        <span>Studio</span>
                      )}
                    </h2>
                    <button
                      onClick={() => setIsSidebarOpen(false)}
                      className="p-1 hover:bg-studio-accent/20 rounded-md text-studio-text-muted hover:text-studio-text transition-colors cursor-pointer z-50 relative"
                      title="Collapse Panel"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Panel Body - Scrollable */}
                  <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar border-t border-[#e4ebf034] mt-2 pb-16">
                    {activeLeftTool === "properties" ? (
                      <PropertiesPanel
                        selectedItem={selectedItem as any}
                        canvasSettings={canvasSettings}
                        onUpdateCanvasSettings={setCanvasSettings}
                        currentGlobalSpeed={
                          selectedItem?.playbackRate ?? playbackRate
                        }
                        onUpdateVolume={handleUpdateVolume}
                        onUpdateSpeed={handleUpdateItemSpeed}
                        onDelete={handleDeleteSelection}
                        onUpdateText={handleUpdateText}
                        onApplyStyleToAllText={handleApplyStyleToAllText}
                        onUpdateTransform={(newTransform: any) => {
                          if (activeVideoId) {
                            setVideoTrackItems((prev) =>
                              prev.map((item) =>
                                item.id === activeVideoId
                                  ? { ...item, transform: newTransform }
                                  : item,
                              ),
                            );
                          }
                        }}
                        onUpdateVisibility={(visible: boolean) => {
                          if (activeVideoId) {
                            setVideoTrackItems((prev) =>
                              prev.map((item) =>
                                item.id === activeVideoId
                                  ? { ...item, visible: visible }
                                  : item,
                              ),
                            );
                          }
                        }}
                        onUpdateAnimation={handleUpdateAnimation}
                        onUpdateAdjustments={handleUpdateAdjustments}
                        onUpdateCrop={handleUpdateCrop}
                        onUpdateMute={(muted) => {
                          if (activeCardId) {
                            handleCardsUpdate((prev) =>
                              prev.map((c) =>
                                c.id === activeCardId
                                  ? { ...c, isMuted: muted }
                                  : c,
                              ),
                            );
                          } else if (activeVideoId) {
                            handleVideoTrackUpdate((prev) =>
                              prev.map((i) =>
                                i.id === activeVideoId
                                  ? { ...i, isMuted: muted }
                                  : i,
                              ),
                            );
                          }
                        }}
                        onUpdateFade={(fadeIn, fadeOut) => {
                          if (activeCardId) {
                            handleCardsUpdate((prev) =>
                              prev.map((c) =>
                                c.id === activeCardId
                                  ? { ...c, fadeIn, fadeOut }
                                  : c,
                              ),
                            );
                          } else if (activeVideoId) {
                            handleVideoTrackUpdate((prev) =>
                              prev.map((i) =>
                                i.id === activeVideoId
                                  ? { ...i, fadeIn, fadeOut }
                                  : i,
                              ),
                            );
                          }
                        }}
                        onUpdateTrimStart={(trimStart) => {
                          if (activeCardId) {
                            handleCardsUpdate((prev) =>
                              prev.map((c) =>
                                c.id === activeCardId ? { ...c, trimStart } : c,
                              ),
                            );
                          } else if (activeVideoId) {
                            handleVideoTrackUpdate((prev) =>
                              prev.map((i) =>
                                i.id === activeVideoId
                                  ? { ...i, mediaStartOffset: trimStart }
                                  : i,
                              ),
                            );
                          }
                        }}
                        onAnalyzeVideo={handleAnalyzeVideo}
                        onApplyAutoCut={handleApplyAutoCut}
                      />
                    ) : (
                      <>
                        {/* Sub-Tabs for Add */}
                        {activeLeftTool === "add" && (
                          <div className="flex p-2 gap-2 border-b border-border bg-muted/20 shrink-0">
                            {[
                              { id: "voice", label: "صوت AI" },
                              { id: "text", label: "نص" },
                              { id: "image", label: "صورة" },
                            ].map((t) => (
                              <button
                                key={t.id}
                                onClick={() => setSubTool(t.id)}
                                className={`flex-1 text-xs py-1.5 rounded-md transition-colors font-medium ${subTool === t.id ? "bg-primary text-white shadow-sm" : "hover:bg-muted text-muted-foreground"}`}
                              >
                                {t.label}
                              </button>
                            ))}
                          </div>
                        )}

                        {/* Sub-Tabs for Library */}
                        {activeLeftTool === "library" && (
                          <div className="flex p-2 gap-2 border-b border-border bg-muted/20 shrink-0">
                            {[
                              { id: "uploads", label: "الرفوعات" },
                              { id: "assets", label: "المكتبة" },
                              { id: "templates", label: "قوالب" },
                              { id: "transcript", label: "Transcript" },
                            ].map((t) => (
                              <button
                                key={t.id}
                                onClick={() => setLibrarySubTool(t.id)}
                                className={`flex-1 text-xs py-1.5 rounded-md transition-colors font-medium ${librarySubTool === t.id ? "bg-primary text-white shadow-sm" : "hover:bg-muted text-muted-foreground"}`}
                              >
                                {t.label}
                              </button>
                            ))}
                          </div>
                        )}

                        <div className="p-0">
                          <DynamicPanel
                            voices={voices}
                            activeTool={currentDynamicToolName}
                            onGenerateVoice={handleCreateAndGenerateVoice}
                            activeBlock={activeCard}
                            onUpdateBlock={handleUpdateBlock}
                            onDeleteBlock={handleDeleteBlock}
                            onClearSelection={() => setActiveCardId(null)}
                            onAddGhostBlock={handleAddGhostBlock}
                            project={project}
                            onAssetsUpdated={handleAssetsUpdated}
                            onAddText={handleAddText}
                            onAddImage={handleAddAsset}
                            onUpdateGlobalFilter={setGlobalFilter}
                            activeGlobalFilter={globalFilter}
                            onAddVideo={handleAddTranscriptVideo}
                            onAddSubtitles={handleAddSubtitles}
                            videoTrackItems={videoTrackItems}
                          />
                        </div>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {/* 2b-2. Right Area (Preview Top, Timeline Bottom) */}
              <div className="flex flex-col flex-1 h-full min-w-[600px]">
                {/* Center Preview Area */}
                <div className="flex-1 flex flex-col items-center justify-center relative overflow-hidden z-10 p-4">
                  <PreviewPlayer
                    layers={activeVisualLayers}
                    globalFilter={globalFilter}
                    activeId={activeVideoId}
                    activeMedia={activeMedia}
                    isPlaying={isPlaying}
                    currentTime={currentTime}
                    playbackRate={playbackRate}
                    onPlayPause={() => timelineRef.current?.togglePlayPause()}
                    onSeek={(t) => timelineRef.current?.seek(t)}
                    onVolumeChange={handleUpdateVolume}
                    activeTextItems={activeTextItems}
                    onTextUpdate={handleTextUpdate}
                    canvasSettings={canvasSettings}
                    aspectRatio={
                      (
                        ASPECT_RATIO_PRESETS.find(
                          (p) => p.id === activePresetId,
                        ) || ASPECT_RATIO_PRESETS[0]
                      ).ratio
                    }
                    activeTransform={
                      activeVideoId
                        ? videoTrackItems.find((i) => i.id === activeVideoId)
                            ?.transform || DEFAULT_TRANSFORM
                        : activeMedia?.id
                          ? videoTrackItems.find((i) => i.id === activeMedia.id)
                              ?.transform || DEFAULT_TRANSFORM
                          : DEFAULT_TRANSFORM
                    }
                    onEditItem={(id, type) => {
                      if (id) {
                        setSelectedItemIds([id]);
                        setActiveLeftTool("properties"); // Auto-switch to properties
                      } else {
                        setSelectedItemIds([]);
                      }
                      if (type === "text")
                        window.dispatchEvent(new Event("studio:focus-text"));
                    }}
                    onTransformUpdate={(newTransform) => {
                      const targetId = activeVideoId || activeMedia?.id;
                      if (targetId) {
                        handleVideoTrackUpdate((prev) =>
                          prev.map((item) =>
                            item.id === targetId
                              ? { ...item, transform: newTransform }
                              : item,
                          ),
                        );
                      }
                    }}
                    onMediaMetaUpdate={handleMediaMetaUpdate}
                  />

                  {/* Empty Project Overlay */}
                  {!hasDismissedEmptyOverlay &&
                    videoTrackItems.length === 0 &&
                    cards.length === 0 && (
                      <div className="absolute inset-0 z-30 flex flex-col items-center justify-center backdrop-blur-md">
                        <div className="flex flex-col items-center gap-8">
                          {/* Aspect Ratio Selection */}
                          <div className="flex gap-5">
                            {ASPECT_RATIO_PRESETS.map((preset) => (
                              <button
                                key={preset.id}
                                onClick={() => setActivePresetId(preset.id)}
                                className={`flex flex-col items-center gap-2 p-3 rounded-xl border-2 transition-all ${
                                  activePresetId === preset.id
                                    ? "border-studio-accent text-studio-text"
                                    : "border-transparent text-studio-text-muted"
                                }`}
                              >
                                <div
                                  className="border-2 border-current rounded-md"
                                  style={{
                                    width: "32px",
                                    height: `${32 / preset.ratio}px`,
                                    maxHeight: "32px",
                                  }}
                                />
                                <span className="text-xs font-semibold">
                                  {preset.name}
                                </span>
                              </button>
                            ))}
                          </div>

                          {/* Upload Trigger */}
                          <button
                            onClick={() => fileInputRef.current?.click()}
                            className="group w-full mt-3 rounded-xl hover:bg-[#7A8286] bg-[#7A8286]/90 transition-all cursor-pointer py-10 flex flex-col items-center justify-center"
                          >
                            <div className="flex items-center justify-center mb-3 gap-4">
                              <h3 className="text-lg font-medium text-[#E5E7EB] mb-1">
                                Click to upload
                              </h3>
                              <Upload className="w-6 h-6 text-[#E5E7EB]" />
                            </div>
                            <p className="text-sm text-[#D1D5DB]">
                              Or drag and drop here
                            </p>
                          </button>
                          {/* Hidden Input for Quick Upload */}
                          <input
                            type="file"
                            ref={fileInputRef}
                            onChange={handleFileChange}
                            className="hidden"
                            accept="image/*,video/*"
                          />
                          <button
                            onClick={() => setHasDismissedEmptyOverlay(true)}
                            className="mb-9 text-studio-text-muted hover:text-white transition-colors text-sm underline underline-offset-4"
                          >
                            Start with a blank canvas
                          </button>
                        </div>
                      </div>
                    )}
                </div>

                {/* Timeline Section - Attached to bottom of Right Area */}
                <div className="flex-shrink-0 border-t border-studio-border z-30 w-full relative flex flex-col">
                  {/* Timeline Resize Handle */}
                  <div
                    className="absolute -top-1.5 left-0 w-full h-3 cursor-ns-resize z-50 group flex items-center justify-center"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      setIsResizingTimeline(true);
                    }}
                  >
                    <div className="w-16 h-1 rounded-full bg-transparent group-hover:bg-primary/50 transition-colors" />
                  </div>

                  <StudioToolbar
                    isPlaying={isPlaying}
                    onPlayPause={() => timelineRef.current?.togglePlayPause()}
                    onSeekStart={() => timelineRef.current?.seek(0)}
                    zoomLevel={zoomLevel}
                    onZoomIn={handleZoomIn}
                    onZoomOut={handleZoomOut}
                    onZoomChange={setZoomLevel}
                    activeTool={activeTool}
                    onToolChange={setActiveTool}
                    onUndo={handleUndo}
                    onRedo={handleRedo}
                    canUndo={canUndo}
                    canRedo={canRedo}
                    onDelete={handleDeleteSelection}
                    onSplit={() => timelineRef.current?.split()}
                    onAddLayer={handleAddLayer}
                    currentTime={currentTime}
                    isCreatorMode={isCreatorMode}
                    onToggleCreatorMode={() => setIsCreatorMode(!isCreatorMode)}
                    creatorPlatform={creatorPlatform}
                    onPlatformChange={setCreatorPlatform}
                  />

                  <div
                    style={{ height: `${timelineHeight}px` }}
                    className="min-h-[150px]"
                  >
                    <Timeline
                      ref={timelineRef}
                      cards={cards}
                      voices={voices}
                      onCardsUpdate={(updater: any) =>
                        handleCardsUpdate(updater, true)
                      }
                      isBlocksProcessing={isGenerating}
                      onBlockClick={(id) => {
                        handleBlockClick(id);
                        setActiveLeftTool("add"); // Voice block edits are in 'add' > 'voice'
                        setSubTool("voice");
                      }}
                      onAddBlock={addNewBlock}
                      onGenerateAll={handleGenerateAll}
                      videoTrackItems={videoTrackItems}
                      onVideoTrackUpdate={handleVideoTrackUpdate}
                      activeBlockId={activeCardId}
                      onActiveMediaChange={setActiveMedia}
                      onTimeUpdate={setCurrentTime}
                      onIsPlayingChange={setIsPlaying}
                      selectedItemIds={selectedItemIds}
                      onVideoClick={(id) => {
                        handleVideoClick(id);
                        setActiveLeftTool("properties");
                      }}
                      onPlaybackRateChange={setPlaybackRate}
                      activeTool={activeTool as "select" | "razor"}
                      onSplit={handleSplit}
                      onToolChange={setActiveTool as any}
                      onDelete={handleDeleteSelection}
                      onUndo={handleUndo}
                      onRedo={handleRedo}
                      canUndo={canUndo}
                      canRedo={canRedo}
                      zoomLevel={zoomLevel}
                      manualLayerCount={manualLayerCount}
                      layers={layersState}
                      onLayerUpdate={handleLayerUpdate}
                      onRequestAddLayer={handleRequestAddLayer}
                      onLayerReorder={handleLayerReorder}
                      onDeleteLayer={handleDeleteLayer}
                      isCreatorMode={isCreatorMode}
                      creatorPlatform={creatorPlatform}
                      onClearLayer={handleClearLayer}
                      onDuplicateLayer={handleDuplicateLayer}
                      onItemAdded={(id) => {
                        setSelectedItemIds([id]);
                        setActiveLeftTool("properties");
                      }}
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </PerformanceProvider>
  );
}
