import type { CreationChatAttachment, CreationChatState } from '@/lib/types';

export const STUDIO_DESKTOP_MIN_WIDTH_PX = 768;

/**
 * Full Professional Studio requires desktop width (>= 768px).
 * Phones use the Creation Chat experience instead.
 */
export function shouldAllowFullStudioViewport(viewportWidthPx: number): boolean {
  return Number.isFinite(viewportWidthPx) && viewportWidthPx >= STUDIO_DESKTOP_MIN_WIDTH_PX;
}

/**
 * Resolves where an existing project card navigates based on viewport width:
 * desktop opens full Studio, mobile (< 768px) opens AI Creation Chat.
 */
export function resolveExistingProjectHref(params: {
  projectId: string;
  locale: 'ar' | 'en' | string;
  viewportWidthPx: number;
}): string {
  const uiLocale = params.locale === 'en' ? 'en' : 'ar';
  if (shouldAllowFullStudioViewport(params.viewportWidthPx)) {
    return `/${uiLocale}/studio/${params.projectId}`;
  }
  return `/${uiLocale}/projects/${params.projectId}/create`;
}

/**
 * Derives a clean, concise project title from a free-form video brief without invoking AI.
 */
export function deriveProjectTitleFromBrief(
  brief: string,
  locale: 'ar' | 'en' | string = 'ar'
): string {
  const uiLocale = locale === 'en' ? 'en' : 'ar';
  const fallback = uiLocale === 'ar' ? 'مشروع فيديو جديد' : 'New AI Video Project';
  const normalized = (brief || '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/^[-*•\d.)\s]+/, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!normalized || normalized.length < 2) {
    return fallback;
  }

  // Stop at the first sentence delimiter if reasonably long
  const firstSentenceMatch = normalized.match(/^(.{12,56}?)[.!؟\n]/);
  if (firstSentenceMatch && firstSentenceMatch[1]) {
    return firstSentenceMatch[1].trim();
  }

  const maxLen = 56;
  if (normalized.length <= maxLen) {
    return normalized;
  }

  const slice = normalized.slice(0, maxLen);
  const lastSpace = slice.lastIndexOf(' ');
  const trimmed = lastSpace >= 20 ? slice.slice(0, lastSpace) : slice;
  return `${trimmed.trim()}…`;
}

/**
 * Builds the initial persisted `creationChat` payload when landing composer
 * or project creation wizard seeds a new project before entering AI Creation Chat.
 * Never starts AI generation or marks the brief as already sent.
 */
export function buildInitialDraftChatState(params: {
  draftBrief: string;
  attachments?: CreationChatAttachment[];
  activeBrief?: CreationChatState['activeBrief'];
}): CreationChatState {
  const cleanDraft = (params.draftBrief || '').trim();
  const readyAttachments = (params.attachments || []).filter((a) => Boolean(a?.url));

  return {
    version: '1.0',
    stage: 'collecting_brief',
    ...(cleanDraft ? { draftBrief: cleanDraft } : {}),
    ...(params.activeBrief ? { activeBrief: params.activeBrief } : {}),
    attachments: readyAttachments,
    messages: [],
  };
}
