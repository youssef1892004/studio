export type TransitionCategory =
  | 'basic'
  | 'cinematic'
  | 'movement'
  | 'zoom'
  | 'wipe'
  | 'light'
  | 'glitch'
  | 'creative'
  | 'minimal';

export type TransitionDirection =
  | 'left'
  | 'right'
  | 'up'
  | 'down'
  | 'in'
  | 'out'
  | 'clockwise'
  | 'counter_clockwise';

export type TransitionParameterType =
  | 'number'
  | 'color'
  | 'select'
  | 'boolean'
  | 'string';

export interface TransitionParameterDef {
  id: string;
  name: string;
  type: TransitionParameterType;
  defaultValue: any;
  min?: number;
  max?: number;
  step?: number;
  options?: { label: string; value: string }[];
  description?: string;
}

export interface TransitionRenderContext {
  ctx: CanvasRenderingContext2D;
  from: CanvasImageSource;
  to: CanvasImageSource;
  progress: number; // Normalized 0.0 to 1.0
  params: Record<string, any>;
  width: number;
  height: number;
  direction?: TransitionDirection;
}

export type TransitionRenderFn = (context: TransitionRenderContext) => void;

export interface TransitionTemplate {
  id: string;
  name: string;
  category: TransitionCategory;
  description: string;
  duration: number; // Default duration in seconds (e.g. 0.5)
  supportedDirections?: TransitionDirection[];
  defaultParameters: Record<string, any>;
  supportedParameters: string[];
  parametersSchema?: TransitionParameterDef[];
  rendererType: string;
  render: TransitionRenderFn;
}

export interface TransitionData {
  id: string;
  presetId: string;
  duration: number;
  fromClipId?: string;
  toClipId?: string;
  direction?: TransitionDirection;
  params?: Record<string, any>;
  boundaryTime?: number;
  layerIndex?: number;
}

export interface TimelineBoundary {
  id: string;
  layerIndex: number;
  boundaryTime: number;
  fromClip: {
    id: string;
    name?: string;
    type: string;
    start: number;
    duration: number;
    sourceDuration?: number;
    mediaStartOffset?: number;
  };
  toClip: {
    id: string;
    name?: string;
    type: string;
    start: number;
    duration: number;
    sourceDuration?: number;
    mediaStartOffset?: number;
  };
  existingTransition?: TransitionData;
  availableHandleFrom: number; // in seconds
  availableHandleTo: number; // in seconds
  maxSafeDuration: number;
}
