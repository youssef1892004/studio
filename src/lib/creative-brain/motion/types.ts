/**
 * Muejam Studio — Phase 4 AI Motion Direction Types
 *
 * Contracts bridging V4 Pro CreativeProductionPlans to cinematic Remotion
 * camera rigs, beat-synchronized keyframe choreography, and visual transition FX.
 */

import { TransitionPatternId } from '@/lib/motion-graphics/types';
import {
  CameraPulseBeat,
  CameraRigSegment,
  CinematicCameraRig,
} from '@/remotion/motion/cameraAndKeyframeEvaluator';

export type { CameraPulseBeat, CameraRigSegment, CinematicCameraRig };

export interface AudioSyncCue {
  timeSec: number;
  source: 'voiceover' | 'sfx' | 'beat';
  label: string;
  intensity: 'subtle' | 'medium' | 'prominent';
}

export type TransitionFxStyle =
  | 'glitch_morph'
  | 'flash_cut'
  | 'zoom_pullback'
  | 'grid_wipe'
  | 'crossfade';

export interface TransitionFxSpec {
  pattern: TransitionPatternId;
  originalType: string;
  durationSec: number;
  fxStyle: TransitionFxStyle;
  accentHex: string;
}

export interface SceneMotionReport {
  sceneId: string;
  sceneNumber: number;
  cameraTrajectorySummary: string;
  cameraStartScale: number;
  cameraEndScale: number;
  cameraStartXPercent: number;
  cameraEndXPercent: number;
  cameraStartYPercent: number;
  cameraEndYPercent: number;
  keyframedElementIds: string[];
  syncedAudioCueTimesSec: number[];
  transitionFx: TransitionFxSpec;
  continuousEffectsApplied: string[];
  antiBlackOpeningApplied: boolean;
}

export interface DirectSceneMotionParams {
  scene: import('../types').CreativeScenePlan;
  palette: import('../types').CreativeColorPaletteSpec;
  elements: import('@/lib/motion-graphics/types').MotionElement[];
  canvasW: number;
  canvasH: number;
  timeOffset: number;
  effectiveDurationSec: number;
  idPrefix: string;
  isErrorScene: boolean;
  isStandaloneScene: boolean;
  resolvedVoDurationSec?: number;
}

export interface AIMotionDirectorResult {
  cameraRig: CinematicCameraRig;
  transitionFx: TransitionFxSpec;
  elements: import('@/lib/motion-graphics/types').MotionElement[];
  report: SceneMotionReport;
}
