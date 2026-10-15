import { TimelineItem } from '../types';

export type CaptionTemplateId =
  | 'caption_basic'
  | 'caption_moving_pill'
  | 'caption_popping_word'
  | 'caption_rounded'
  | 'caption_word_highlight';

export type SupportedCaptionControl =
  | 'fontFamily'
  | 'fontSize'
  | 'textColor'
  | 'highlightColor'
  | 'pillBgColor'
  | 'pillTextColor'
  | 'backgroundColor'
  | 'backgroundOpacity'
  | 'borderRadius'
  | 'padding'
  | 'yPosition'
  | 'textAlign'
  | 'animation'
  | 'wordSync';

export interface CaptionStyleConfig {
  fontFamily: string;
  fontSize: number;
  fontWeight: string | number;
  textColor: string;
  highlightColor?: string;
  pillBgColor?: string;
  pillTextColor?: string;
  backgroundColor?: string;
  backgroundOpacity?: number;
  borderRadius?: number;
  paddingX?: number;
  paddingY?: number;
  yPosition?: number; // 0 - 100 percentage from top, default 82
  textAlign?: 'left' | 'center' | 'right';
  animationIn?: 'none' | 'fade' | 'slide' | 'scale' | 'pop';
  animationDuration?: number;
  popScale?: number; // e.g. 1.15 for popping words
  wordSyncEnabled?: boolean;
}

export interface CaptionTemplateDefinition {
  id: CaptionTemplateId;
  name: string;
  nameArabic: string;
  description: string;
  descriptionArabic: string;
  category: 'captions';
  tag: string;
  tagArabic: string;
  tagColor: string;
  requiresWordTimestamps: boolean;
  hasAnimation: boolean;
  referenceUrl: string;
  defaultStyle: CaptionStyleConfig;
  supportedControls: SupportedCaptionControl[];
  rendererType: 'css_canvas' | 'word_span';
}

export interface ApplyCaptionTemplateOptions {
  templateId: CaptionTemplateId;
  customConfig?: Partial<CaptionStyleConfig>;
  targetScope: 'selected' | 'all';
  selectedItemIds?: string[];
}
