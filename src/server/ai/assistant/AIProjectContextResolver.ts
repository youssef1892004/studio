import { 
  AIProjectContext, 
  TranscriptContext, 
  TranscriptSegment, 
  VoiceAnalysisContext, 
  ConversationContext,
  AIAssistantIntent
} from './assistant-types';
import { ProjectMemoryService } from '../memory/ProjectMemoryService';
import { resolveLatestAudit, resolveTranscript } from '@/lib/project-state';
import { ContentAuditResult, ProjectAIMemoryItem } from '../director-types';

export class AIProjectContextResolver {
  /**
   * Helper to parse a single time token like "0:35", "1:10", "35", "دقيقة و 10", "دقيقة"
   */
  public static parseSingleTimeToken(token: string): number | null {
    if (!token) return null;
    const t = token.trim();
    
    // mm:ss or m:ss (e.g. 0:35, 1:10)
    const mmssMatch = t.match(/^(\d{1,2}):(\d{2})$/);
    if (mmssMatch) {
      return parseInt(mmssMatch[1], 10) * 60 + parseInt(mmssMatch[2], 10);
    }
    
    // "دقيقة و 10" or "دقيقة و10" or "دقيقة و 10 ثواني"
    const minAndSecMatch = t.match(/دقيق(?:ة|تين|ه)?\s*(?:و|\+)?\s*(\d+)/i);
    if (minAndSecMatch) {
      const isTwo = t.includes('دقيقتين');
      return (isTwo ? 120 : 60) + parseInt(minAndSecMatch[1], 10);
    }
    
    if (t === 'دقيقة' || t === 'دقيقه') return 60;
    if (t === 'دقيقتين') return 120;
    
    // Plain number in seconds
    const num = parseFloat(t);
    if (!isNaN(num)) return num;
    
    return null;
  }

  /**
   * Parses time ranges like '0:35 إلى 1:10', 'من 35 لي دقيقه و 10', 'من 35 الى 70', '0:35 - 1:10'
   */
  public static parseTimestampRangeFromQuery(query: string): { start: number; end: number } | null {
    if (!query) return null;

    // Pattern: (من)? [Token 1] (إلى|الى|لـ|لي|ل|حتى|to|-|–) [Token 2]
    const rangeRegex = /(?:من\s+)?((?:\d{1,2}:\d{2})|\d+(?:\.\d+)?|دقيق(?:ة|تين|ه)?(?:\s*(?:و|\+)?\s*\d+)?)\s*(?:إلى|الى|لـ|لي|ل|حتى|to|-|–)\s*((?:\d{1,2}:\d{2})|\d+(?:\.\d+)?|دقيق(?:ة|تين|ه)?(?:\s*(?:و|\+)?\s*\d+)?)/i;
    
    const match = query.match(rangeRegex);
    if (match) {
      const start = this.parseSingleTimeToken(match[1]);
      const end = this.parseSingleTimeToken(match[2]);
      if (start !== null && end !== null) {
        return {
          start: Math.min(start, end),
          end: Math.max(start, end)
        };
      }
    }

    return null;
  }

  /**
   * Parses single time expressions like '00:31', '1:20', 'الثانية 31', '31 ثانية', '31s', '31.5' into seconds.
   */
  public static parseTimestampFromQuery(query: string): number | null {
    if (!query) return null;

    // Check if it's a range first
    const range = this.parseTimestampRangeFromQuery(query);
    if (range) return range.start;

    // Pattern 1: mm:ss or m:ss (e.g. 01:20, 0:31, 1:20)
    const mmssMatch = query.match(/\b(\d{1,2}):(\d{2})\b/);
    if (mmssMatch) {
      const minutes = parseInt(mmssMatch[1], 10);
      const seconds = parseInt(mmssMatch[2], 10);
      return minutes * 60 + seconds;
    }

    // Pattern 2: Arabic 'الثانية 31' or 'عند 31 ثانية' or 'ثانية 31'
    const arabicSecMatch = query.match(/(?:الثانية|ثانية|عند)\s*(\d+(?:\.\d+)?)\s*(?:ثانية|ثواني)?/i) || 
                           query.match(/(\d+(?:\.\d+)?)\s*(?:ثانية|ثواني)/i);
    if (arabicSecMatch) {
      const sec = parseFloat(arabicSecMatch[1]);
      if (!isNaN(sec)) return sec;
    }

    // Pattern 3: English '31s', 'at 31 seconds', '31 sec'
    const engSecMatch = query.match(/\b(?:at\s*)?(\d+(?:\.\d+)?)\s*(?:s|sec|seconds)\b/i);
    if (engSecMatch) {
      const sec = parseFloat(engSecMatch[1]);
      if (!isNaN(sec)) return sec;
    }

    return null;
  }

  /**
   * Finds all segments overlapping with a time range [start, end].
   */
  public static findSegmentsInRange(
    segments: TranscriptSegment[],
    start: number,
    end: number
  ): TranscriptSegment[] {
    if (!segments || segments.length === 0) return [];
    return segments.filter(s => (s.start <= end && s.end >= start) || (s.start >= start && s.start <= end));
  }

  /**
   * Resolves the full AIProjectContext from project and video items.
   */
  public static resolveContext(
    project: any,
    videoTrackItems: any[] = [],
    conversationState?: ConversationContext
  ): AIProjectContext {
    const projectId = project?.id || 'default_project';
    const projectName = project?.name || 'Untitled Project';
    const projectDescription = project?.description || '';

    // 1. Resolve structured Project Creative Context & Memories
    const projectContext = ProjectMemoryService.getProjectContext(project || { id: projectId, name: projectName, description: projectDescription });
    const allMemories: ProjectAIMemoryItem[] = projectContext.activeMemories || [];

    const explicitRules = allMemories.filter(m => m.source === 'creator_explicit');
    const avoidanceRules = allMemories.filter(m => m.category === 'rejected_patterns' || (m.value && m.value.avoid));
    const preferredPatterns = allMemories.filter(m => m.category === 'accepted_patterns' || (m.value && m.value.preferred));

    // 2. Resolve Transcript & Timestamped Segments
    const transcriptInfo = resolveTranscript(project, videoTrackItems);
    const rawSegments = transcriptInfo.segments || [];
    
    const segments: TranscriptSegment[] = rawSegments.map((seg: any, index: number) => ({
      id: seg.id || `seg_${String(index + 1).padStart(3, '0')}`,
      start: typeof seg.start === 'number' ? seg.start : (typeof seg.startTime === 'number' ? seg.startTime : 0),
      end: typeof seg.end === 'number' ? seg.end : (typeof seg.endTime === 'number' ? seg.endTime : 0),
      text: (seg.text || '').trim(),
      confidence: typeof seg.confidence === 'number' ? seg.confidence : 0.95
    }));

    const duration = segments.length > 0 ? segments[segments.length - 1].end : 0;
    const fullText = transcriptInfo.text || segments.map(s => s.text).join(' ');

    const transcript: TranscriptContext = {
      fullText,
      segments,
      duration,
      hasTranscript: segments.length > 0 && !!fullText,
      source: transcriptInfo.source
    };

    // 3. Resolve AI Audit Intelligence
    let audit: ContentAuditResult | null = resolveLatestAudit(project);

    // 4. Resolve Voice / Speech Profile
    let voiceAnalysis: VoiceAnalysisContext | undefined;
    if (audit?.pacingAnalysis) {
      voiceAnalysis = {
        wpm: audit.pacingAnalysis.wordsPerMinute || 145,
        speechDensity: audit.pacingAnalysis.speechDensity || 'moderate',
        averageSentenceLength: audit.pacingAnalysis.averageSentenceLength,
        intentionalPausesCount: audit.pacingProfile?.intentionalPausesCount,
        deadAirCount: audit.pacingProfile?.deadAirCount,
        speechObservations: [audit.pacingAnalysis.explanation]
      };
    } else if (segments.length > 0 && duration > 0) {
      const wordsCount = fullText.split(/\s+/).filter(Boolean).length;
      const wpm = Math.round((wordsCount / (duration / 60)) || 140);
      voiceAnalysis = {
        wpm,
        speechDensity: wpm > 170 ? 'dense' : (wpm > 130 ? 'moderate' : 'low'),
        speechObservations: ['Standard calculated speech density']
      };
    }

    return {
      project: {
        projectId,
        projectName,
        projectDescription,
        niche: projectContext.contentProfile.niche,
        platform: projectContext.contentProfile.platform,
        format: projectContext.contentProfile.format,
        goal: projectContext.contentProfile.goal,
        audience: projectContext.audienceProfile,
        contentProfile: projectContext.contentProfile
      },
      transcript,
      voiceAnalysis,
      audit,
      memory: {
        activeMemories: allMemories,
        explicitRules,
        avoidanceRules,
        preferredPatterns
      },
      conversationState
    };
  }

  /**
   * Deterministically finds transcript segment(s) for a given timestamp.
   */
  public static findSegmentsAtTimestamp(
    segments: TranscriptSegment[],
    timestamp: number,
    windowSeconds: number = 3.0
  ): TranscriptSegment[] {
    if (!segments || segments.length === 0) return [];

    // Exact segment match
    const exact = segments.filter(s => timestamp >= s.start && timestamp <= s.end);
    if (exact.length > 0) return exact;

    // Nearby segment match within window
    return segments.filter(s => Math.abs(s.start - timestamp) <= windowSeconds || Math.abs(s.end - timestamp) <= windowSeconds);
  }

  /**
   * Deterministically searches transcript by phrase or keyword.
   */
  public static searchTranscriptByPhrase(
    segments: TranscriptSegment[],
    phrase: string
  ): TranscriptSegment[] {
    if (!segments || !phrase) return [];
    const normalized = phrase.toLowerCase().trim();
    return segments.filter(s => s.text.toLowerCase().includes(normalized));
  }

  /**
   * Extracts targeted context payload tailored for the specific intent.
   */
  public static extractTargetedContext(
    context: AIProjectContext,
    intent: AIAssistantIntent,
    queryTimestamp: number | null,
    matchedSegments: TranscriptSegment[]
  ): string {
    const { project, transcript, audit, memory } = context;

    let targeted = `PROJECT INFO:\n- Name: "${project.projectName}"\n- Description: "${project.projectDescription}"\n- Niche: ${project.niche}\n`;

    if (intent === 'TIMESTAMP_LOOKUP' || intent === 'TRANSCRIPT_LOOKUP') {
      targeted += `\nEXACT TRANSCRIPT SEGMENTS MATCHED:\n`;
      if (matchedSegments.length > 0) {
        matchedSegments.forEach(s => {
          targeted += `[${s.start.toFixed(1)}s - ${s.end.toFixed(1)}s] (ID: ${s.id}, Conf: ${s.confidence}): "${s.text}"\n`;
        });
      } else {
        targeted += `(No transcript segment found for timestamp: ${queryTimestamp}s)\n`;
      }
      return targeted;
    }

    if (intent === 'HOOK_ANALYSIS') {
      targeted += `\nHOOK INTELLIGENCE (AI Content Director V1):\n`;
      if (audit?.hook) {
        targeted += `- Hook Score: ${audit.hook.score}/100\n- Actual Hook: "${audit.hook.actualHook}"\n- Strengths: ${audit.hook.strengths.join(', ')}\n- Weaknesses: ${audit.hook.weaknesses.join(', ')}\n- Improved Hook: "${audit.hook.improvedHook}"\n- Alternatives: ${JSON.stringify(audit.hook.alternatives)}\n- Rubric: ${JSON.stringify(audit.hook.rubric)}\n`;
      } else {
        const opening = transcript.segments.slice(0, 3).map(s => s.text).join(' ');
        targeted += `- Opening Transcript: "${opening}"\n(AI Audit not yet run)\n`;
      }
      return targeted;
    }

    if (intent === 'RETENTION_ANALYSIS') {
      targeted += `\nRETENTION INTELLIGENCE:\n`;
      if (audit?.retentionRisks) {
        targeted += `- Retention Risks Found: ${audit.retentionRisks.length}\n`;
        audit.retentionRisks.forEach((r, i) => {
          targeted += `  • [${r.startTime}s - ${r.endTime}s] (${r.retentionRisk}): ${r.reason} (Evidence: "${r.evidence}")\n`;
        });
      }
      if (audit?.pacingAnalysis) {
        targeted += `- Pacing: ${audit.pacingAnalysis.state} (${audit.pacingAnalysis.wordsPerMinute} WPM) - ${audit.pacingAnalysis.explanation}\n`;
      }
      return targeted;
    }

    if (intent === 'CTA_ANALYSIS') {
      targeted += `\nCTA INTELLIGENCE:\n`;
      if (audit?.cta) {
        targeted += `- Current CTA: "${audit.cta.currentCTA}" (Score: ${audit.cta.effectiveness}/100)\n- Recommended CTA: "${audit.cta.recommendedCTA}"\n- Reason: ${audit.cta.reason}\n`;
      }
      return targeted;
    }

    if (intent === 'AUDIT_QUESTION' || intent === 'CONTENT_QUESTION') {
      if (audit) {
        targeted += `\nDIRECTOR VERDICT & TOP 3 FIXES:\n- Summary: "${audit.directorsVerdict?.summary}"\n`;
        audit.directorsVerdict?.top3Actions?.forEach(a => {
          targeted += `  • [${a.priority}] ${a.actionTitle}: ${a.reason} (At: ${a.timestamp}s)\n`;
        });
        targeted += `- What to Keep: ${JSON.stringify(audit.whatToKeepAsIs || [])}\n- What NOT to change: ${JSON.stringify(audit.whatWouldNotChange || [])}\n`;
      }
    }

    // Always append matched segments if available
    if (matchedSegments.length > 0) {
      targeted += `\nRELEVANT SPOKEN TRANSCRIPT SEGMENTS FOR THIS QUERY:\n`;
      matchedSegments.forEach(s => {
        targeted += `[${s.start.toFixed(1)}s - ${s.end.toFixed(1)}s]: "${s.text}"\n`;
      });
    } else if (transcript.segments.length > 0 && transcript.segments.length <= 50) {
      targeted += `\nFULL TIMELINE TRANSCRIPT SEGMENTS:\n`;
      transcript.segments.forEach(s => {
        targeted += `[${s.start.toFixed(1)}s - ${s.end.toFixed(1)}s]: "${s.text}"\n`;
      });
    } else {
      targeted += `\nTRANSCRIPT SUMMARY:\n${transcript.fullText.slice(0, 800)}...\n`;
    }

    if (memory.explicitRules.length > 0 || memory.avoidanceRules.length > 0) {
      targeted += `\nACTIVE PROJECT MEMORY RULES:\n`;
      memory.avoidanceRules.forEach(m => {
        targeted += `  • Avoid: ${m.key} (${JSON.stringify(m.value)})\n`;
      });
      memory.explicitRules.forEach(m => {
        targeted += `  • Explicit Rule: ${m.key} (${JSON.stringify(m.value)})\n`;
      });
    }

    return targeted;
  }
}
