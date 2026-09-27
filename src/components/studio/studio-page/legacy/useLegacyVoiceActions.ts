import { useState, useCallback } from "react";
import { v4 as uuidv4 } from "uuid";
import { StudioBlock } from "@/lib/types";
import toast from "react-hot-toast";
import posthog from "posthog-js";
import { MAINTENANCE_VOICES } from "../constants";
import { downloadBlob } from "../utils/downloadBlob";
import { sanitizeTtsText } from "../utils/ttsText";
import type { StudioState } from "../hooks/useStudioState";
import type { EditorHistory } from "../hooks/useEditorHistory";
import type { VoiceBlockActions } from "../hooks/useVoiceBlockActions";

/**
 * LEGACY — kept on purpose, not wired into the page.
 * These members existed in the original StudioPageClient but nothing referenced them.
 * They are preserved (unchanged) for future use; delete this file once you are sure they are not needed.
 */
export function useLegacyVoiceActions(
  state: StudioState,
  history: EditorHistory,
  voiceBlocks: VoiceBlockActions,
) {
  const {
    project,
    projectTitle,
    voices,
    setCards,
    cards,
    videoTrackItems,
    isGenerating,
    setIsGenerating,
    setActiveCardId,
    activeCardId,
    enableTashkeel,
    user,
    projectId,
  } = state;
  const { recordHistory } = history;
  const { updateCard, handleUpdateBlock } = voiceBlocks;

  const [languageFilter, setLanguageFilter] = useState("all");
  const [countryFilter, setCountryFilter] = useState("all");
  const [genderFilter, setGenderFilter] = useState("all");
  const [providerFilter, setProviderFilter] = useState("all");

  const [searchTerm, setSearchTerm] = useState("");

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

  const handleGenerate = async () => {
    if (isGenerating) return;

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
          const sanitizedText = sanitizeTtsText(
            card.content.blocks.map((b) => b.data.text).join(" \n"),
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
      downloadBlob(mergedBlob, `${projectTitle || "project"}_full.mp3`);

      toast.success("تم تحميل الملف المدمج", { id: toastId });
    } catch (error: any) {
      console.error("Merging failed:", error);
      toast.error(`فشل الدمج: ${error.message}`, { id: toastId });
    }
  };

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

  return {
    languageFilter,
    setLanguageFilter,
    countryFilter,
    setCountryFilter,
    genderFilter,
    setGenderFilter,
    providerFilter,
    setProviderFilter,
    searchTerm,
    setSearchTerm,
    addCard,
    handleApplyVoice,
    handleGenerate,
    handleGenerateAll,
    handleDownloadAll,
    languages,
    countries,
    providers,
    filteredVoices,
  };
}
