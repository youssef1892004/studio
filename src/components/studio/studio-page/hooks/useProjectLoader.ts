import { useEffect, useRef } from "react";
import { getProjectById } from "@/lib/graphql";
import { notFound } from "next/navigation";
import { Voice, TimelineLayer } from "@/lib/types";
import { PRO_VOICES_IDS } from "../constants";
import {
  buildCardsFromRecords,
  parseTimelineFromBlocksJson,
} from "../utils/projectLoading";
import { compactProjectAiMetadataForPersistence } from "@/lib/persistence/creative-metadata-compactor";
import { serializeTimelinePersistenceSnapshot } from "@/lib/persistence/timeline-save-controller";
import { assetIntelligenceManager } from "@/lib/director/asset-intelligence-manager";
import type { StudioState } from "./useStudioState";
import type { EditorHistory } from "./useEditorHistory";

/**
 * Loads the project, its blocks and its timeline (V1 legacy / V2 layer-based) once the auth token is ready
 * and re-runs when the project id changes. Also seeds the undo/redo history with the loaded data.
 */
export function useProjectLoader(state: StudioState, history: EditorHistory) {
  const {
    setProject,
    setProjectTitle,
    setProjectDescription,
    setCards,
    setVideoTrackItems,
    setActivePresetId,
    setManualLayerCount,
    setLayersState,
    setIsCriticalLoading,
    setActiveCardId,
    setError,
    setLoadingMessage,
    setLoadingProgress,
    token,
    projectId,
    setTimelineLoaded,
    lastSavedCardsState,
    lastSavedTimelineState,
    setScenes,
    setAssetSlots,
    setStyleTokens,
    setAiMetadata,
    setSchemaRevision,
    timelineRevisionRef,
    baselineAiMetadataRef,
  } = state;
  const { resetHistory } = history;
  const loadedProjectIdRef = useRef<string | null>(null);

  useEffect(() => {
    const effectiveToken =
      token || (typeof window !== "undefined" ? localStorage.getItem("token") : null);
    if (!effectiveToken) return;
    // Prevent token refresh from reloading and wiping live timeline/history for the same project.
    if (loadedProjectIdRef.current === projectId) return;
    loadedProjectIdRef.current = projectId;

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
        const voicesData: any[] = [];
        setLoadingProgress(70);

        // 3. Fetch Records/Assets
        setLoadingMessage("يتم تحضير assets...");

        const blocksData = await fetch(
          `/api/project/get-records?projectId=${projectId}`,
          {
            cache: "no-store",
            headers: { Authorization: `Bearer ${effectiveToken}` },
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

        setProject(projectData);

        let loadedItems: any[] = [];
        let loadedLayers: TimelineLayer[] = [];
        let layerCount = 1;
        let loadedActivePresetId: string | undefined = undefined;
        let loadedScenes: any[] = [];
        let loadedAssetSlots: Record<string, any> = {};
        let loadedStyleTokens: any = undefined;
        let loadedAiMetadata: any = undefined;
        let loadedSchemaRevision = "2.0";

        if (projectData.blocks_json) {
          const timeline = parseTimelineFromBlocksJson(projectData.blocks_json);
          loadedItems = timeline.items;
          loadedLayers = timeline.layers;
          layerCount = timeline.layerCount;
          loadedActivePresetId = timeline.activePresetId;
          loadedScenes = timeline.scenes || [];
          loadedAssetSlots = timeline.assetSlots || {};
          loadedStyleTokens = timeline.styleTokens;
          loadedAiMetadata = timeline.aiMetadata;
          loadedSchemaRevision = timeline.schemaRevision || "2.0";

          if (loadedActivePresetId) {
            setActivePresetId(loadedActivePresetId);
          }

          setVideoTrackItems(loadedItems);
          setManualLayerCount(layerCount);
          setLayersState(loadedLayers); // Sync V2 layers
          setScenes(loadedScenes);
          setAssetSlots(loadedAssetSlots);
          setStyleTokens(loadedStyleTokens);
          setAiMetadata(loadedAiMetadata);
          setSchemaRevision(loadedSchemaRevision);
          timelineRevisionRef.current = timeline.timelineRevision ?? 0;
          const compactedLoadedMeta = compactProjectAiMetadataForPersistence(loadedAiMetadata);
          baselineAiMetadataRef.current = compactedLoadedMeta
            ? JSON.parse(JSON.stringify(compactedLoadedMeta))
            : undefined;
          assetIntelligenceManager.registerMetadataUpdater(projectId, setAiMetadata);
          if (loadedAiMetadata) {
            assetIntelligenceManager.hydrateFromProjectMetadata(projectId, loadedAiMetadata);
          }

          if (lastSavedTimelineState) {
            lastSavedTimelineState.current = serializeTimelinePersistenceSnapshot({
              items: loadedItems,
              layers: loadedLayers || [],
              scenes: loadedScenes,
              assetSlots: loadedAssetSlots,
              styleTokens: loadedStyleTokens,
              aiMetadata: loadedAiMetadata,
            });
          }
        } else {
          setVideoTrackItems([]);
          setManualLayerCount(2);
          setLayersState([]);
          setScenes([]);
          setAssetSlots({});
          setStyleTokens(undefined);
          setAiMetadata(undefined);
          setSchemaRevision("2.0");
          timelineRevisionRef.current = 0;
          baselineAiMetadataRef.current = undefined;
          assetIntelligenceManager.registerMetadataUpdater(projectId, setAiMetadata);

          if (lastSavedTimelineState) {
            lastSavedTimelineState.current = serializeTimelinePersistenceSnapshot({
              items: [],
              layers: [],
              scenes: [],
              assetSlots: {},
              styleTokens: undefined,
              aiMetadata: undefined,
            });
          }
        }

        setTimelineLoaded(true);

        setProjectTitle(projectData.name || "Untitled Project");
        setProjectDescription(projectData.description || "");

        const processedCards = buildCardsFromRecords(blocksData);
        setCards(processedCards);
        if (lastSavedCardsState) {
          lastSavedCardsState.current = JSON.stringify(
            processedCards.map((c: any) => ({
              ...c,
              isGenerating: false,
              voiceSelected: c.voiceSelected,
            })),
          );
        }

        if (blocksData.length > 0) {
          setActiveCardId(blocksData[0].id);
        }

        // Initialize History with loaded data
        resetHistory({
          cards: processedCards,
          videoTrackItems: loadedItems,
          layersState: loadedLayers,
          manualLayerCount: Math.max(1, loadedLayers.length),
          scenes: loadedScenes,
          assetSlots: loadedAssetSlots,
          styleTokens: loadedStyleTokens,
          activePresetId: loadedActivePresetId,
          creativePlanContract: loadedAiMetadata?.creativePlanContract,
          lastCreativeBrainApplication: loadedAiMetadata?.lastCreativeBrainApplication ?? null,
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
}
