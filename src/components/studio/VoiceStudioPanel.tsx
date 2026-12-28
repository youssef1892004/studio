"use client";

import React, { useState, useEffect, useRef } from "react";
import {
  Mic,
  Loader2,
  Play,
  Pause,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import Button from "@/components/ui/Button";
import toast from "react-hot-toast";
import { useAuth } from "@/contexts/AuthContext";
import { emitProjectEvent } from "@/lib/project-events";
import { useCredits } from "@/hooks/useCredits";
import CreditsLimitModal from "@/components/studio/CreditsLimitModal";
import { calculateVoiceGenerationCredits } from "@/server/credits/credits.pricing";
import { EgyptianVoiceLibraryPanel } from "@/components/voice/EgyptianVoiceLibrary";
import {
  toVoicePreviewProxyUrl,
  type EgyptianCatalogVoice,
} from "@/lib/voice/egyptian-voice-catalog";
import type {
  NarrationControlSettings,
  ProjectVoiceSettings,
} from "@/lib/types";

interface Voice {
  voiceId: string;
  name: string;
  previewUrl?: string;
  publicOwnerId?: string;
}

interface VoiceStudioPanelProps {
  project?: any;
  projectId: string;
  onAddToTimeline: (assetData: {
    assetId: string;
    generationId: string;
    url: string;
    text: string;
    duration: number;
    voiceName?: string;
  }) => void;
  videoTrackItems?: any[];
}

export default function VoiceStudioPanel({
  project,
  projectId,
  onAddToTimeline,
  videoTrackItems = [],
}: VoiceStudioPanelProps) {
  const { token } = useAuth();
  const { remainingCredits, unlimited, refreshCredits } = useCredits();
  const [activeTab, setActiveTab] = useState<
    "generate" | "egyptian_library" | "history"
  >("generate");
  const [text, setText] = useState("");
  const [voices, setVoices] = useState<Voice[]>([]);
  const [selectedVoice, setSelectedVoice] = useState<string>("");
  const [selectedPublicOwnerId, setSelectedPublicOwnerId] = useState<
    string | undefined
  >(project?.blocks_json?.aiMetadata?.voiceSettings?.defaultPublicOwnerId);
  const [narrationControls, setNarrationControls] = useState<
    NarrationControlSettings | undefined
  >(project?.blocks_json?.aiMetadata?.voiceSettings?.narrationControls);
  const [voiceSettings, setVoiceSettings] =
    useState<ProjectVoiceSettings | null>(
      project?.blocks_json?.aiMetadata?.voiceSettings || null,
    );
  const [isLoadingVoices, setIsLoadingVoices] = useState(true);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isLimitModalOpen, setIsLimitModalOpen] = useState(false);

  const [history, setHistory] = useState<any[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [isDeleting, setIsDeleting] = useState<Record<string, boolean>>({});

  const requiredCredits = calculateVoiceGenerationCredits(text);
  const isInsufficientCredits = !unlimited && remainingCredits < requiredCredits;

  const [generatedAsset, setGeneratedAsset] = useState<{
    assetId: string;
    generationId: string;
    url: string;
    duration: number;
    voiceName?: string;
  } | null>(null);

  // We need a way to track which specific asset is playing in the history
  const [playingUrl, setPlayingUrl] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    fetchVoices();
  }, []);

  useEffect(() => {
    if (activeTab === "history") {
      fetchHistory();
    }
  }, [activeTab]);

  // Voice Pre-fill from Approved Rewrite
  useEffect(() => {
    if (project?.blocks_json?.aiRewrites) {
      const rewrites = project.blocks_json.aiRewrites;
      const selected =
        rewrites.find((r: any) => r.selectedForVoice) ||
        rewrites.find((r: any) => r.status === "approved");

      if (selected && !text.trim()) {
        setText(selected.script);
      }
    }
  }, [project, text]);

  const fetchVoices = async () => {
    setIsLoadingVoices(true);
    try {
      const res = await fetch(
        `/api/voice/library?projectId=${encodeURIComponent(projectId)}`,
        {
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        },
      );
      const data = await res.json();
      if (data.projectVoiceSettings) {
        const pvs = data.projectVoiceSettings as ProjectVoiceSettings;
        setVoiceSettings(pvs);
        if (pvs.defaultVoiceId) setSelectedVoice(pvs.defaultVoiceId);
        if (pvs.defaultPublicOwnerId) setSelectedPublicOwnerId(pvs.defaultPublicOwnerId);
        if (pvs.narrationControls) setNarrationControls(pvs.narrationControls);
      }
      if (data.voices) {
        setVoices(data.voices);
        if (!data.projectVoiceSettings?.defaultVoiceId && data.voices.length > 0) {
          setSelectedVoice((prev) => prev || data.voices[0].voiceId);
        }
      } else {
        toast.error("Failed to load voices");
      }
    } catch (err) {
      toast.error("Error connecting to voice library");
    } finally {
      setIsLoadingVoices(false);
    }
  };

  const fetchHistory = async () => {
    setIsLoadingHistory(true);
    try {
      const res = await fetch(`/api/voice/history?projectId=${projectId}`);
      const data = await res.json();
      if (data.success) {
        setHistory(data.data);
      } else {
        toast.error(data.error || "Failed to load history");
      }
    } catch (err) {
      toast.error("Error fetching voice history");
    } finally {
      setIsLoadingHistory(false);
    }
  };

  const handleGenerate = async () => {
    if (!text.trim()) {
      toast.error("Please enter some text");
      return;
    }
    if (!selectedVoice) {
      toast.error("Please select a voice");
      return;
    }

    if (isInsufficientCredits) {
      setIsLimitModalOpen(true);
      return;
    }

    setIsGenerating(true);
    setGeneratedAsset(null);

    try {
      const voiceObj = voices.find((v) => v.voiceId === selectedVoice);

      const res = await fetch("/api/voice/generate", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          text,
          voiceId: selectedVoice,
          voiceName: voiceObj?.name || voiceSettings?.defaultVoiceName,
          publicOwnerId:
            selectedPublicOwnerId ||
            voiceObj?.publicOwnerId ||
            (voiceSettings?.defaultVoiceId === selectedVoice
              ? voiceSettings?.defaultPublicOwnerId
              : undefined),
          narrationControls,
          projectId,
        }),
      });

      const data = await res.json();

      if (res.status === 429 || data.error === "CREDITS_LIMIT_REACHED") {
        setIsLimitModalOpen(true);
        return;
      }

      if (res.ok && data.success) {
        const audio = new Audio(data.url);
        audio.addEventListener("loadedmetadata", () => {
          setGeneratedAsset({
            assetId: data.assetId,
            generationId: data.generationId,
            url: data.url,
            duration: audio.duration || (text.split(" ").length / 150) * 60,
            voiceName: voiceObj?.name || voiceSettings?.defaultVoiceName,
          });
          fetchHistory();
        });
        audio.addEventListener("error", () => {
          setGeneratedAsset({
            assetId: data.assetId,
            generationId: data.generationId,
            url: data.url,
            duration: (text.split(" ").length / 150) * 60,
            voiceName: voiceObj?.name || voiceSettings?.defaultVoiceName,
          });
          fetchHistory();
        });

        if (project && token) {
          emitProjectEvent(
            "voice_generated",
            { generationId: data.generationId },
            project,
            token,
          );
        }

        // Refresh user credits status after generation
        await refreshCredits();

        toast.success("Voice generated!");
      } else {
        toast.error(
          data.messageAr || data.messageEn || data.error || "Failed to generate voice",
        );
      }
    } catch (err) {
      toast.error("Error generating voice");
    } finally {
      setIsGenerating(false);
    }
  };

  const togglePlayback = (url: string) => {
    if (!audioRef.current) return;

    if (playingUrl === url) {
      audioRef.current.pause();
      setPlayingUrl(null);
    } else {
      const proxiedUrl =
        url.includes("elevenlabs.io") || url.includes("eleven-public-prod")
          ? toVoicePreviewProxyUrl(url)
          : url.startsWith("http")
            ? `/api/asset-proxy?url=${encodeURIComponent(url)}`
            : url;

      audioRef.current.src = proxiedUrl;
      audioRef.current.play().catch((e) => console.error("Playback error:", e));
      setPlayingUrl(url);
    }
  };

  const handleAudioEnded = () => {
    setPlayingUrl(null);
  };

  const handleAddClick = (asset: any, isHistory = false) => {
    onAddToTimeline({
      assetId: asset.assetId || asset.id,
      generationId: asset.generationId || asset.id,
      url: asset.url || asset.assetUrl,
      text: asset.text || asset.textContent,
      duration: asset.duration,
      voiceName: asset.voiceName,
    });

    if (!isHistory) {
      setGeneratedAsset(null);
      setText("");
    }

    if (project && token) {
      emitProjectEvent(
        "voice_added_to_timeline",
        { assetId: asset.assetId || asset.id },
        project,
        token,
      );
    }

    toast.success("Added to timeline");
  };

  const handleDelete = async (item: any) => {
    const isUsedInTimeline = videoTrackItems.some(
      (trackItem) =>
        trackItem.type === "voice" && trackItem.generationId === item.id,
    );

    if (isUsedInTimeline) {
      const confirmMsg =
        "This voice is currently used in the project.\nRemoving it from the library will not remove it from the timeline.\n\nContinue with deletion?";
      if (!window.confirm(confirmMsg)) {
        return;
      }
    } else {
      if (
        !window.confirm(
          "Are you sure you want to remove this voice from your library?",
        )
      ) {
        return;
      }
    }

    setIsDeleting((prev) => ({ ...prev, [item.id]: true }));
    try {
      const res = await fetch(`/api/voice/history?generationId=${item.id}`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error("Failed to delete");

      setHistory((prev) => prev.filter((h) => h.id !== item.id));
      toast.success("Voice removed from library");
    } catch (err) {
      console.error(err);
      toast.error("Error removing voice");
    } finally {
      setIsDeleting((prev) => ({ ...prev, [item.id]: false }));
    }
  };

  return (
    <div className="flex flex-col h-full bg-studio-panel text-white overflow-hidden w-full">
      <div className="p-4 border-b border-[#2A2A2A] bg-studio-bg flex items-center justify-between sticky top-0 z-10 shrink-0">
        <h2 className="text-sm font-semibold flex items-center">
          <Mic className="w-4 h-4 mr-2 text-[#00A6FB]" />
          AI Voice Generator
        </h2>
      </div>

      <div className="px-4 pt-4 pb-3 border-b border-studio-ui-border/30">
        <div className="flex gap-1 p-1 rounded-lg">
          {(["generate", "egyptian_library", "history"] as const).map((tab) => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={[
                "flex-1 py-1.5 text-xs sm:text-sm font-semibold rounded-lg transition-all",
                activeTab === tab
                  ? "bg-studio-bg text-white"
                  : "bg-transparent border border-transparent text-white/40 hover:text-white/70",
              ].join(" ")}
            >
              {tab === "generate"
                ? "Generate"
                : tab === "egyptian_library"
                  ? "أصوات مصرية"
                  : "Library"}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4">
        {activeTab === "egyptian_library" ? (
          <EgyptianVoiceLibraryPanel
            compact
            projectId={projectId}
            uiLocale="ar"
            authToken={token}
            initialVoiceSettings={voiceSettings}
            selectedVoiceId={selectedVoice}
            onVoiceSelected={(voice: EgyptianCatalogVoice, nextSettings: ProjectVoiceSettings) => {
              setVoiceSettings(nextSettings);
              setSelectedVoice(voice.voiceId);
              setSelectedPublicOwnerId(voice.publicOwnerId);
              setNarrationControls(nextSettings.narrationControls);
              setVoices((prev) =>
                prev.some((v) => v.voiceId === voice.voiceId)
                  ? prev
                  : [
                      {
                        voiceId: voice.voiceId,
                        name: voice.displayNameAr || voice.displayNameEn,
                        previewUrl: voice.auditionAudioUrl || voice.previewUrl,
                        publicOwnerId: voice.publicOwnerId,
                      },
                      ...prev,
                    ],
              );
              setActiveTab("generate");
              toast.success(`تم اختيار الصوت: ${voice.displayNameAr}`);
            }}
            onVoiceSettingsSaved={(nextSettings) => {
              setVoiceSettings(nextSettings);
              setNarrationControls(nextSettings.narrationControls);
            }}
          />
        ) : activeTab === "generate" ? (
          <div className="space-y-6">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-gray-400">
                  Select Voice
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveTab("egyptian_library")}
                    className="text-[11px] font-semibold text-cyan-300 hover:text-cyan-200"
                  >
                    المكتبة المصرية →
                  </button>
                  <button
                    onClick={fetchVoices}
                    disabled={isLoadingVoices}
                    className="text-gray-500 hover:text-white"
                  >
                    <RefreshCw
                      className={`w-3 h-3 ${isLoadingVoices ? "animate-spin" : ""}`}
                    />
                  </button>
                </div>
              </div>
              <select
                value={selectedVoice}
                onChange={(e) => {
                  const id = e.target.value;
                  const found = voices.find((v) => v.voiceId === id);
                  setSelectedVoice(id);
                  setSelectedPublicOwnerId(found?.publicOwnerId);
                }}
                disabled={isLoadingVoices || isGenerating}
                className="w-full bg-studio-bg border border-[#3A3A3A] text-sm rounded-md p-2 focus:border-[#00A6FB] focus:outline-none focus:ring-1 focus:ring-[#00A6FB] disabled:opacity-50"
              >
                {isLoadingVoices ? (
                  <option>Loading voices...</option>
                ) : voices.length === 0 ? (
                  <option>No voices found</option>
                ) : ( 
                  voices.map((v) => (
                    <option key={v.voiceId} value={v.voiceId}>
                      {v.name}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-medium text-gray-400">
                Script
              </label>
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                disabled={isGenerating}
                placeholder="Type what you want the AI to say..."
                className="w-full h-32 bg-studio-bg border border-[#3A3A3A] text-sm rounded-md p-3 resize-none focus:border-[#00A6FB] focus:outline-none focus:ring-1 focus:ring-[#00A6FB] disabled:opacity-50"
              />
              <div className="flex justify-between items-center text-[10px]">
                <span
                  className={
                    isInsufficientCredits
                      ? "text-amber-400 font-bold"
                      : "text-gray-400"
                  }
                >
                  {text.trim()
                    ? `التكلفة: ${requiredCredits} رصيد`
                    : "1 رصيد / 10 حروف"}
                </span>
                <span className="text-gray-500">{text.length} characters</span>
              </div>
            </div>

            <Button
              onClick={handleGenerate}
              disabled={isGenerating || !text.trim() || !selectedVoice}
              className={`w-full text-white py-2 rounded-md transition-colors flex items-center justify-center font-medium ${
                isInsufficientCredits
                  ? "bg-amber-600 hover:bg-amber-700"
                  : "bg-[#00A6FB] hover:bg-[#7C3AED]"
              }`}
            >
              {isGenerating ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Generating...
                </>
              ) : isInsufficientCredits ? (
                `رصيدك لا يكفي (يحتاج ${requiredCredits} رصيد)`
              ) : (
                `توليد الصوت (${requiredCredits} رصيد)`
              )}
            </Button>

            <CreditsLimitModal
              isOpen={isLimitModalOpen}
              onClose={() => setIsLimitModalOpen(false)}
              requiredCredits={requiredCredits}
              remainingCredits={remainingCredits}
            />

            {generatedAsset && (
              <div className="mt-6 p-4 bg-[#222222] border border-[#333333] rounded-lg space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-green-400">
                    Generation Complete
                  </span>
                  <span className="text-xs text-gray-400">
                    {Math.round(generatedAsset.duration)}s
                  </span>
                </div>

                <div className="flex space-x-2">
                  <Button
                    onClick={() => togglePlayback(generatedAsset.url)}
                    variant="secondary"
                    className="flex-1 py-2 rounded-md flex items-center justify-center text-sm"
                  >
                    {playingUrl === generatedAsset.url ? (
                      <Pause className="w-4 h-4 mr-2" />
                    ) : (
                      <Play className="w-4 h-4 mr-2" />
                    )}
                    {playingUrl === generatedAsset.url ? "Pause" : "Preview"}
                  </Button>

                  <Button
                    onClick={() => handleAddClick(generatedAsset)}
                    className="flex-1 bg-white text-black hover:bg-gray-200 py-2 rounded-md flex items-center justify-center text-sm font-medium"
                  >
                    <Plus className="w-4 h-4 mr-2" />
                    Add
                  </Button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            {isLoadingHistory ? (
              <div className="flex justify-center items-center h-32">
                <Loader2 className="w-6 h-6 animate-spin text-gray-500" />
              </div>
            ) : history.length === 0 ? (
              <div className="text-center text-sm text-gray-500 mt-10">
                No voice generations yet.
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                {history.map((item) => (
                  <div
                    key={item.id}
                    className="bg-[#222222] border border-[#333333] rounded-lg p-3 hover:border-[#444] transition-colors"
                  >
                    <div className="flex justify-between items-start mb-2">
                      <div className="flex flex-col">
                        <span className="text-xs font-medium text-gray-200">
                          {item.voiceName}
                        </span>
                        <span className="text-[10px] text-gray-500">
                          {new Date(item.createdAt).toLocaleDateString()}
                        </span>
                      </div>
                      <span className="text-[10px] bg-[#111] px-2 py-1 rounded text-gray-400">
                        {Math.round(item.duration)}s
                      </span>
                    </div>

                    <p className="text-xs text-gray-400 line-clamp-2 mb-3 bg-[#1A1A1A] p-2 rounded">
                      "{item.textContent}"
                    </p>

                    <div className="flex space-x-2">
                      <Button
                        onClick={() => togglePlayback(item.assetUrl)}
                        variant="secondary"
                        disabled={!item.assetUrl || isDeleting[item.id]}
                        className="flex-1 h-8 py-0 rounded flex items-center justify-center text-xs"
                      >
                        {playingUrl === item.assetUrl ? (
                          <Pause className="w-3 h-3 mr-1" />
                        ) : (
                          <Play className="w-3 h-3 mr-1" />
                        )}
                        {playingUrl === item.assetUrl ? "Pause" : "Play"}
                      </Button>

                      <Button
                        onClick={() => handleAddClick(item, true)}
                        disabled={!item.assetUrl || isDeleting[item.id]}
                        className="flex-1 bg-[#00A6FB] hover:bg-[#7C3AED] text-white h-8 py-0 rounded flex items-center justify-center text-xs font-medium"
                      >
                        <Plus className="w-3 h-3 mr-1" />
                        Add
                      </Button>

                      <Button
                        onClick={() => handleDelete(item)}
                        disabled={isDeleting[item.id]}
                        className="bg-red-500/10 hover:bg-red-500/20 text-red-500 h-8 px-3 rounded flex items-center justify-center transition-colors"
                        title="Remove from library"
                      >
                        {isDeleting[item.id] ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Trash2 className="w-3 h-3" />
                        )}
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <audio ref={audioRef} onEnded={handleAudioEnded} className="hidden" />
    </div>
  );
}
