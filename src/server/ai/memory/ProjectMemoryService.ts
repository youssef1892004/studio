import { 
  ProjectCreativeContext, 
  ProjectAIMemoryItem, 
  ContentAuditResult, 
  FeedbackEvent, 
  SupportedLanguage, 
  SupportedDialect,
  MemoryCategory,
  CreatorFeedbackAction
} from '../director-types';
import crypto from 'crypto';

/**
 * ProjectMemoryService manages persistent project-scoped AI intelligence,
 * structured memory extraction, context priority ranking, and multi-turn feedback learning.
 */
export class ProjectMemoryService {
  /**
   * Builds or retrieves the structured ProjectCreativeContext for a project.
   */
  public static getProjectContext(project: any): ProjectCreativeContext {
    const projectId = project?.id || 'unknown_project';
    const projectName = project?.name || 'Untitled Project';
    const projectDescription = project?.description || '';

    // Inspect existing stored context or infer base defaults
    const storedContext = project?.blocks_json?.aiContext || {};
    const existingMemories: ProjectAIMemoryItem[] = project?.blocks_json?.aiMemory || [];

    // Bootstrap initial inferred context from project description
    let inferredCategory = 'Technology & Software';
    let inferredKnowledgeLevel: 'beginner' | 'intermediate' | 'advanced' | 'expert' | 'mixed' = 'beginner';
    let inferredDialect: SupportedDialect = 'egyptian';

    const descLower = projectDescription.toLowerCase();
    if (descLower.includes('devops') || descLower.includes('programming') || descLower.includes('برمجة') || descLower.includes('كود') || descLower.includes('software')) {
      inferredCategory = 'Technology & Software Engineering';
      inferredKnowledgeLevel = 'intermediate';
    } else if (descLower.includes('saas') || descLower.includes('marketing') || descLower.includes('تسويق') || descLower.includes('business')) {
      inferredCategory = 'Business & Marketing';
      inferredKnowledgeLevel = 'intermediate';
    }

    if (descLower.includes('مبتدئ') || descLower.includes('beginner') || descLower.includes('مبتدئين') || descLower.includes('junior') || descLower.includes('introductory') || descLower.includes('basics')) {
      inferredKnowledgeLevel = 'beginner';
    } else if (descLower.includes('advanced') || descLower.includes('متقدم') || descLower.includes('خبير') || descLower.includes('expert')) {
      inferredKnowledgeLevel = 'advanced';
    }

    if (descLower.includes('saudi') || descLower.includes('سعودي') || descLower.includes('خليجي')) {
      inferredDialect = 'saudi';
    } else if (descLower.includes('english') || descLower.includes('إنجليزي')) {
      inferredDialect = 'english';
    } else if (descLower.includes('levantine') || descLower.includes('شامي')) {
      inferredDialect = 'levantine';
    } else if (descLower.includes('maghrebi') || descLower.includes('مغاربي')) {
      inferredDialect = 'maghrebi';
    }

    const activeMemories = existingMemories.filter(m => m.status === 'active' && m.projectId === projectId);

    return {
      projectId,
      projectName,
      projectDescription,
      creatorProfile: storedContext.creatorProfile || {
        language: 'ar',
        dialect: inferredDialect,
        tone: 'educational, engaging, authentic',
        personality: 'practical expert and friendly mentor',
        speakingStyle: 'direct, example-driven',
        technicalLevel: inferredKnowledgeLevel
      },
      audienceProfile: storedContext.audienceProfile || {
        targetAudience: inferredCategory === 'Technology & Software Engineering' 
          ? 'Developers, CS Students, Tech Enthusiasts' 
          : 'Target Viewers & Creators',
        primaryAudience: inferredCategory === 'Technology & Software Engineering' 
          ? 'Developers, CS Students, Tech Enthusiasts' 
          : 'Target Viewers & Creators',
        knowledgeLevel: inferredKnowledgeLevel,
        painPoints: ['Complex theory with no practical examples', 'Slow pacing', 'Boring explanations'],
        objections: ['Is this too hard for me?', 'Will this save me time?'],
        expectedOutcome: 'Gain practical, actionable workflow improvements',
        jargonTolerance: 'moderate'
      },
      contentProfile: storedContext.contentProfile || {
        niche: inferredCategory,
        contentType: 'Educational Video',
        platform: 'youtube_shorts',
        format: 'talking_head',
        goal: 'Explain core concept and deliver clear actionable value'
      },
      editorialPreferences: storedContext.editorialPreferences || {
        density: 'balanced',
        preferredVisualStyle: 'explanatory metric charts and key term callouts',
        pacingStyle: 'brisk and focused'
      },
      learnedPreferences: storedContext.learnedPreferences || [],
      confirmedPreferences: storedContext.confirmedPreferences || [],
      previousDecisions: storedContext.previousDecisions || [],
      activeMemories,
      createdAt: storedContext.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      version: '1.0.0'
    };
  }

  /**
   * Ranks and retrieves relevant memories based on context hierarchy:
   * Priority: Explicit (1.0) > Confirmed (0.85-0.95) > Feedback (0.80) > Learned (0.70-0.85) > Inferred (0.55).
   */
  public static retrieveRelevantMemories(
    context: ProjectCreativeContext, 
    task: 'audit' | 'rewrite' | 'timeline' | 'cta' | 'hook',
    topic?: string
  ): ProjectAIMemoryItem[] {
    const allMemories = context.activeMemories || [];
    
    const filtered = allMemories.filter(mem => {
      if (mem.status !== 'active') return false;
      if (task === 'hook' && (mem.category === 'hook' || mem.category === 'dialect' || mem.category === 'audience')) return true;
      if (task === 'cta' && (mem.category === 'cta' || mem.category === 'dialect' || mem.category === 'audience')) return true;
      if (task === 'rewrite' && (mem.category === 'dialect' || mem.category === 'tone' || mem.category === 'creator_style' || mem.category === 'creator_preference')) return true;
      
      // General audit tasks retrieve all memories with confidence >= 0.6
      return mem.confidence >= 0.6;
    });

    // Sort by priority weight
    return filtered.sort((a, b) => {
      const getWeight = (source: string) => {
        if (source === 'creator_explicit') return 5;
        if (source === 'creator_confirmed') return 4;
        if (source === 'creator_feedback') return 3;
        if (source === 'learned') return 2;
        return 1;
      };
      return (getWeight(b.source) * b.confidence) - (getWeight(a.source) * a.confidence);
    }).slice(0, 10);
  }

  /**
   * Records user feedback (Apply, Ignore, Reject, Modify, Keep, Undo) to adapt future AI suggestions.
   */
  public static recordFeedback(
    currentMemories: ProjectAIMemoryItem[],
    feedback: FeedbackEvent
  ): ProjectAIMemoryItem[] {
    const updated = [...currentMemories];
    const { projectId, action, originalRecommendation, modifiedRecommendation } = feedback;

    if (!originalRecommendation) return updated;

    const key = originalRecommendation.effectKey || 
      (originalRecommendation.audio?.type === 'whoosh' ? 'whoosh' : 
       (originalRecommendation.visual?.type || originalRecommendation.audio?.type || originalRecommendation.type || 'general_effect'));

    const existingIndex = updated.findIndex(m => m.projectId === projectId && m.key === key);

    if (action === 'reject' || action === 'ignore') {
      if (existingIndex >= 0) {
        // Accumulate rejection confidence
        const existing = updated[existingIndex];
        const newConfidence = Math.min(0.98, Number((existing.confidence + 0.15).toFixed(2)));
        updated[existingIndex] = {
          ...existing,
          confidence: newConfidence,
          category: 'rejected_patterns',
          value: { pattern: key, avoid: true },
          source: 'creator_feedback',
          updatedAt: new Date().toISOString()
        };
      } else {
        // Create new rejection memory
        updated.push({
          id: `mem_${crypto.randomUUID()}`,
          projectId,
          category: 'rejected_patterns',
          key,
          value: { pattern: key, avoid: true },
          source: 'creator_feedback',
          confidence: 0.65,
          evidence: [`Creator rejected/ignored ${key} recommendation at ${originalRecommendation.timestamp || 0}s`],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          status: 'active'
        });
      }
    } else if (action === 'apply' || action === 'keep') {
      if (existingIndex >= 0) {
        const existing = updated[existingIndex];
        updated[existingIndex] = {
          ...existing,
          confidence: Math.min(1.0, existing.confidence + 0.1),
          category: 'accepted_patterns',
          value: { pattern: key, preferred: true },
          source: 'creator_feedback',
          updatedAt: new Date().toISOString()
        };
      } else {
        updated.push({
          id: `mem_${crypto.randomUUID()}`,
          projectId,
          category: 'accepted_patterns',
          key,
          value: { pattern: key, preferred: true },
          source: 'creator_feedback',
          confidence: 0.8,
          evidence: [`Creator accepted ${key} recommendation at ${originalRecommendation.timestamp || 0}s`],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          status: 'active'
        });
      }
    } else if (action === 'modify' || action === 'undo' || action === 'edit') {
      // Modify/Edit stores explicit creator rule with maximum priority (1.0)
      updated.push({
        id: `mem_${crypto.randomUUID()}`,
        projectId,
        category: 'explicit_creator_rules',
        key: `custom_${key}`,
        value: modifiedRecommendation || { pattern: key, customized: true },
        source: 'creator_explicit',
        confidence: 1.0,
        evidence: [`Creator explicitly customized ${key} recommendation presentation`],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        status: 'active'
      });
    }

    return updated;
  }

  /**
   * Extracts confirmed, stable memories from a completed audit.
   */
  public static extractStableMemories(
    projectId: string,
    existingMemories: ProjectAIMemoryItem[],
    auditResult: ContentAuditResult
  ): ProjectAIMemoryItem[] {
    const updated = [...existingMemories];

    // 1. Dialect Memory
    if (auditResult.languageProfile?.dialect && auditResult.languageProfile.confidence >= 0.85) {
      const dialectKey = 'creator_primary_dialect';
      const existingIdx = updated.findIndex(m => m.projectId === projectId && m.key === dialectKey);
      const memoryItem: ProjectAIMemoryItem = {
        id: existingIdx >= 0 ? updated[existingIdx].id : `mem_${crypto.randomUUID()}`,
        projectId,
        category: 'dialect',
        key: dialectKey,
        value: {
          language: auditResult.languageProfile.language,
          dialect: auditResult.languageProfile.dialect
        },
        source: 'learned',
        confidence: auditResult.languageProfile.confidence,
        evidence: auditResult.languageProfile.evidence || [],
        createdAt: existingIdx >= 0 ? updated[existingIdx].createdAt : new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        status: 'active'
      };

      if (existingIdx >= 0) {
        updated[existingIdx] = memoryItem;
      } else {
        updated.push(memoryItem);
      }
    }

    // 2. Audience Knowledge Level
    if (auditResult.audienceProfile?.knowledgeLevel) {
      const audienceKey = 'target_knowledge_level';
      const existingIdx = updated.findIndex(m => m.projectId === projectId && m.key === audienceKey);
      const memoryItem: ProjectAIMemoryItem = {
        id: existingIdx >= 0 ? updated[existingIdx].id : `mem_${crypto.randomUUID()}`,
        projectId,
        category: 'audience',
        key: audienceKey,
        value: {
          knowledgeLevel: auditResult.audienceProfile.knowledgeLevel,
          targetAudience: auditResult.audienceProfile.targetAudience || auditResult.audienceProfile.primaryAudience
        },
        source: 'learned',
        confidence: 0.85,
        evidence: [`Audience profile from content analysis: ${auditResult.audienceProfile.targetAudience || auditResult.audienceProfile.primaryAudience}`],
        createdAt: existingIdx >= 0 ? updated[existingIdx].createdAt : new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        status: 'active'
      };

      if (existingIdx >= 0) {
        updated[existingIdx] = memoryItem;
      } else {
        updated.push(memoryItem);
      }
    }

    return updated;
  }
}
