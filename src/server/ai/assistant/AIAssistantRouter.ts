import { AIAssistantIntent, AIProjectContext } from './assistant-types';
import { AIProjectContextResolver } from './AIProjectContextResolver';

export interface RouteAnalysis {
  intent: AIAssistantIntent;
  targetTimestamp: number | null;
  searchPhrase?: string;
  isAuditRequired: boolean;
  isTimestampQuery: boolean;
}

export class AIAssistantRouter {
  public static routeQuery(query: string, context: AIProjectContext): RouteAnalysis {
    const q = query.trim().toLowerCase();
    const range = AIProjectContextResolver.parseTimestampRangeFromQuery(query);
    const timestamp = AIProjectContextResolver.parseTimestampFromQuery(query);

    // 0. Time Range Lookups (e.g. '0:35 إلى 1:10', 'من 35 لي دقيقه و 10')
    if (range !== null) {
      return {
        intent: 'TIMESTAMP_LOOKUP',
        targetTimestamp: range.start,
        isAuditRequired: false,
        isTimestampQuery: true
      };
    }

    // 1. Timestamp Lookups (Exact & Relative like 'بداية الفيديو')
    if (q.includes('بداية') || q.includes('أول') || q.includes('اول') || q.includes('start') || q.includes('beginning')) {
      if (q.includes('اتقال') || q.includes('بيقول') || q.includes('بيتكلم') || q.includes('ماذا قيل') || q.includes('said') || q.includes('text') || q.includes('كلام') || q.includes('حصل')) {
        return {
          intent: 'TIMESTAMP_LOOKUP',
          targetTimestamp: 0,
          isAuditRequired: false,
          isTimestampQuery: true
        };
      }
    }

    if (timestamp !== null) {
      if (q.includes('اتقال') || q.includes('بيقول') || q.includes('بيتكلم') || q.includes('ماذا قيل') || q.includes('said') || q.includes('text') || q.includes('كلام') || q.includes('مقطع') || q.includes('جزئية') || q.includes('في')) {
        return {
          intent: 'TIMESTAMP_LOOKUP',
          targetTimestamp: timestamp,
          isAuditRequired: false,
          isTimestampQuery: true
        };
      }
    }

    // 2. Hook Analysis (Feedback / Evaluation / Rewrite)
    if (q.includes('هوك') || q.includes('hook') || q.includes('المقدمة') || q.includes('افتتاحية') || (q.includes('بداية') && (q.includes('رأيك') || q.includes('تقييم') || q.includes('كويسة') || q.includes('حلوة')))) {
      const isRewrite = q.includes('اكتب') || q.includes('اعمل') || q.includes('بديل') || q.includes('أقوى') || q.includes('rewrite');
      return {
        intent: isRewrite ? 'SCRIPT_REWRITE' : 'HOOK_ANALYSIS',
        targetTimestamp: 0,
        isAuditRequired: !context.audit,
        isTimestampQuery: false
      };
    }

    // 3. Retention & Pacing
    if (q.includes('ممل') || q.includes('زهق') || q.includes('retention') || q.includes('استبقاء') || q.includes('drop off') || q.includes('مشكلة في الفيديو')) {
      return {
        intent: 'RETENTION_ANALYSIS',
        targetTimestamp: null,
        isAuditRequired: !context.audit,
        isTimestampQuery: false
      };
    }

    if (q.includes('pacing') || q.includes('إيقاع') || q.includes('سرعة') || q.includes('بطيء') || q.includes('سريع') || q.includes('wpm')) {
      return {
        intent: 'PACING_ANALYSIS',
        targetTimestamp: null,
        isAuditRequired: !context.audit,
        isTimestampQuery: false
      };
    }

    // 4. CTA Analysis
    if (q.includes('cta') || q.includes('خاتمة') || q.includes('دعوة') || q.includes('اشتراك') || q.includes('كومنت') || q.includes('call to action')) {
      return {
        intent: 'CTA_ANALYSIS',
        targetTimestamp: null,
        isAuditRequired: !context.audit,
        isTimestampQuery: false
      };
    }

    // 5. Project Information
    if (q.includes('المشروع ده عن إيه') || q.includes('هدف المشروع') || q.includes('مين الجمهور') || q.includes('ما هو هذا المشروع') || q.includes('about this project')) {
      return {
        intent: 'PROJECT_QUESTION',
        targetTimestamp: null,
        isAuditRequired: false,
        isTimestampQuery: false
      };
    }

    // 6. Audit & High-Leverage Recommendations
    if (q.includes('فحص') || q.includes('audit') || q.includes('توصيات') || q.includes('أعدل') || q.includes('أهم 3') || q.includes('top 3') || q.includes('score') || q.includes('تقييم')) {
      return {
        intent: 'AUDIT_QUESTION',
        targetTimestamp: null,
        isAuditRequired: !context.audit,
        isTimestampQuery: false
      };
    }

    // 7. General Transcript Searches (e.g. 'فين اتكلم عن Docker')
    if (q.includes('فين') || q.includes('أين') || q.includes('where')) {
      const phraseMatch = q.replace(/فين|أين|اتكلم عن|شرح|ذكر|where/g, '').trim();
      if (phraseMatch.length > 2) {
        return {
          intent: 'TRANSCRIPT_LOOKUP',
          targetTimestamp: null,
          searchPhrase: phraseMatch,
          isAuditRequired: false,
          isTimestampQuery: false
        };
      }
    }

    // 8. Follow-up resolution: If user asks 'طب الجزء ده كويس؟' using conversationState
    if ((q.includes('الجزء ده') || q.includes('الحته دي') || q.includes('this part')) && context.conversationState?.lastReferencedTimestamp !== undefined) {
      return {
        intent: 'AUDIT_QUESTION',
        targetTimestamp: context.conversationState.lastReferencedTimestamp,
        isAuditRequired: !context.audit,
        isTimestampQuery: true
      };
    }

    // Default general query
    return {
      intent: 'CONTENT_QUESTION',
      targetTimestamp: timestamp,
      isAuditRequired: false,
      isTimestampQuery: timestamp !== null
    };
  }
}
