export type TextEditOperation =
  | 'proofread'
  | 'rewrite'
  | 'shorten'
  | 'title'
  | 'alternative_titles'
  | 'tone'
  | 'simplify'
  | 'translate';

export interface TextEditContext {
  contextBefore?: string;
  contextAfter?: string;
  sceneTopic?: string;
  spokenLanguage?: string;
  projectLanguage?: string;
  duration?: number;
  maxChars?: number;
}

export interface TextEditRequest {
  projectId: string;
  textId?: string;
  originalText: string;
  operation: TextEditOperation;
  instruction?: string;
  tone?: string;
  targetLanguage?: string;
  context?: TextEditContext;
}

export interface AITextEditResult {
  originalText: string;
  proposedText: string;
  alternatives?: string[];
  operation: TextEditOperation;
  explanation: string;
  language: string;
  charCountOriginal: number;
  charCountProposed: number;
  warnings?: string[];
}

export interface GenerateSceneTitleRequest {
  projectId: string;
  currentPlayhead?: number;
  transcriptSnippet?: string;
  sceneTopic?: string;
  count?: number;
  language?: string;
}

export interface SceneTitleSuggestion {
  title: string;
  subtitle?: string;
  stylePreset?: string;
  explanation: string;
}

export interface CorrectTranscriptSegmentRequest {
  projectId: string;
  segments: {
    index: number;
    text: string;
    start: number;
    end: number;
  }[];
  contextTopic?: string;
  language?: string;
}

export interface CorrectedTranscriptSegment {
  index: number;
  text: string;
  originalText?: string;
  changes?: string[];
}

export interface CorrectTranscriptResult {
  correctedSegments: CorrectedTranscriptSegment[];
  summary: {
    totalSegments: number;
    correctedCount: number;
    highlights: string[];
  };
}
