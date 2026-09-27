import type { StudioBlock } from "@/lib/types";

interface MergeServerBlocksInput {
  /** Payload of the blocks subscription (shape defined by `subscribeToBlocks`). */
  serverBlocks: any[];
  currentCards: StudioBlock[];
  activeCardId: string | null;
  /** Ids of blocks that are being deleted locally and must not reappear from the subscription. */
  pendingDeletions: Set<string>;
}

/**
 * Merges the server's blocks into the local cards.
 *
 * - Drops merge/record artefacts, malformed blocks and blocks pending deletion.
 * - The active card keeps its local content / voice / provider (avoids flicker from stale server echoes).
 * - Local-only cards are kept; the result is ordered by block index, then creation time, then id.
 */
export function mergeServerBlocks({
  serverBlocks,
  currentCards,
  activeCardId,
  pendingDeletions,
}: MergeServerBlocksInput) {
  const rawServerIds = new Set(serverBlocks.map((b) => b.id));

  const validServerBlocks = Array.from(
    new Map(serverBlocks.map((b) => [b.id, b])).values(),
  ).filter((b) => {
    if (pendingDeletions.has(b.id)) return false; // Ignore if pending delete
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
    const existingCard = currentCards.find((c) => c.id === serverBlock.id);

    // CRITICAL FIX: If this is the active card, prefer local state for content/voice to avoid flickering/overwriting user input from stale server echoes
    const isActive = existingCard && existingCard.id === activeCardId;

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
      duration: serverBlock.duration
        ? serverBlock.duration > 100
          ? serverBlock.duration / 1000
          : serverBlock.duration
        : existingCard?.duration || 0,
      isGenerating: newIsGenerating,
      // Use server voice if available, otherwise fallback to existing or default. Trust local if active.
      voice: isActive
        ? existingCard!.voice
        : serverBlock.voice || existingCard?.voice || "ar-EG-ShakirNeural",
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

  return { serverCards, mergedCards };
}
