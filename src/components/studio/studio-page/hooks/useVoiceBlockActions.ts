import { useCallback } from "react";
import toast from "react-hot-toast";
import { StudioBlock, Voice } from "@/lib/types";
import { v4 as uuidv4 } from "uuid";
import { MAX_TIMELINE_DURATION } from "@/lib/constants";
import { deleteBlock, deleteBlockByIndex } from "@/lib/graphql";
import { sanitizeTtsText } from "../utils/ttsText";
import type { StudioState } from "./useStudioState";
import type { Persistence } from "./usePersistence";

/**
 * undefined
 */
export function useVoiceBlockActions(
  state: StudioState,
  persistence: Persistence,
) {
  const {
    voices,
    setCards,
    cards,
    activeCardId,
    setActiveCardId,
    enableTashkeel,
    user,
    projectId,
    dynamicPanelRef,
  } = state;
  const { saveVoiceBlocks } = persistence;

  const addNewBlock = () => {
    if (voices.length > 0) {
      handleAddGhostBlock("", voices[0], voices[0].provider || "", 1, 1);
    } else {
      toast.error("No voices available");
    }
  };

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
      const sanitizedText = sanitizeTtsText(text);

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
      const sanitizedText = sanitizeTtsText(text);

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

  return {
    addNewBlock,
    updateCard,
    handleCreateAndGenerateVoice,
    handleUpdateBlock,
    handleDeleteBlock,
    handleAddGhostBlock,
  };
}

export type VoiceBlockActions = ReturnType<typeof useVoiceBlockActions>;
