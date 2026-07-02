import { resolveTranscript, resolveLatestAudit, resolveApprovedRewrite } from './project-state';

export interface AIContext {
  projectName: string;
  targetAudience: string;
  videoIntent: string;
  projectLanguage: string;
  transcriptText: string | null;
  auditResult: any | null;
  approvedScript: string | null;
}

/**
 * AI Context Builder
 * 
 * Unifies prompt generation across all AI operations (Audit, Rewrite, Voice, Scene Gen)
 * by securely grabbing data through the ProjectState engine.
 */
export function buildAIContext(project: any, videoTrackItems: any[] = [], locale: string = 'en'): AIContext {
  const rawDescription = project?.description || '';
  
  // Extract Survey Profession (e.g. "[Type: content_creator] my video idea")
  let profession = 'General Audience';
  let promptIntent = rawDescription;
  
  const typeMatch = rawDescription.match(/\[Type:\s*(.*?)\]/i);
  if (typeMatch) {
    profession = typeMatch[1];
    promptIntent = rawDescription.replace(typeMatch[0], '').trim();
  }

  const transcript = resolveTranscript(project, videoTrackItems);
  const audit = resolveLatestAudit(project);
  const rewrite = resolveApprovedRewrite(project);

  return {
    projectName: project?.name || 'Untitled Video',
    targetAudience: profession,
    videoIntent: promptIntent || 'Create an engaging video',
    projectLanguage: locale,
    transcriptText: transcript?.text || null,
    auditResult: audit || null,
    approvedScript: rewrite?.rewrittenText || null,
  };
}

/**
 * Builds the specific system prompt header injected into AI calls.
 */
export function buildSystemPromptHeader(context: AIContext): string {
  return `
--- CONTEXT ---
Video Intent: ${context.videoIntent}
Target Audience: ${context.targetAudience}
Language: ${context.projectLanguage}
---------------
  `.trim();
}
