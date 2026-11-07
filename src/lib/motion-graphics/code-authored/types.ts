/**
 * Muejam Studio — Phase 7D: Code-Authored Motion Scene Contract
 *
 * Defines the formal versioned contract, capability declarations, and runtime
 * interfaces for AI-authored HTML/CSS/JavaScript motion scenes.
 */

import { MotionElement, MotionGraphicsDocument } from '../types';

export type CodeAuthoredCapability =
  | 'transform-animation'
  | 'split-screen-region'
  | 'moving-divider'
  | 'svg-diagram-pipeline'
  | 'rtl-arabic-shaping'
  | 'keyword-highlighter'
  | 'ambient-layered-bg'
  | 'deterministic-seek'
  | 'ken-burns-pan-zoom';

export interface CodeAuthoredSourceBundle {
  readonly html: string;
  readonly css: string;
  readonly js: string;
  readonly fullDocument: string;
}

export interface CodeAuthoredAssetSlot {
  readonly slotId: string;
  readonly role: 'main_footage' | 'ui_screenshot' | 'diagram' | 'logo' | 'supporting_visual';
  readonly defaultUrl?: string;
  readonly fallbackType: 'wireframe' | 'gradient';
  readonly label: string;
}

export interface CodeAuthoredValidationReport {
  readonly isValid: boolean;
  readonly elementCount: number;
  readonly hasScriptInjection: boolean;
  readonly disallowedFeatures: string[];
  readonly errors: string[];
  readonly warnings: string[];
  readonly sanitizedAt: string;
}

export interface CodeAuthoredRuntimeInterface {
  readonly durationProperty: 'window.DURATION';
  readonly renderFrameMethod: 'window.renderFrame(timeSeconds)';
  readonly readyProperty: 'window.__ready';
  readonly seekFrameMethod: 'window.__SEEK_FRAME(timeSeconds)';
}

export interface CodeAuthoredSceneContract {
  readonly schemaVersion: '1.0';
  readonly sceneId: string;
  readonly name: string;
  readonly prompt?: string;
  readonly language: 'ar' | 'en';
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly duration: number; // in seconds
  readonly aspectRatio: '16:9' | '9:16' | '1:1';

  // Declared capabilities supported by this scene
  readonly capabilities: CodeAuthoredCapability[];

  // Pure HTML, CSS, JavaScript source code representation
  readonly source: CodeAuthoredSourceBundle;

  // Structured motion primitives for native Timeline editing & Canvas/GPU export
  readonly elements: MotionElement[];

  // Deterministic time control specification
  readonly runtimeInterface: CodeAuthoredRuntimeInterface;

  // Media slots
  readonly assetSlots?: CodeAuthoredAssetSlot[];

  // Validation & safety report
  readonly validation: CodeAuthoredValidationReport;

  // Native document bridge
  readonly nativeDocument: MotionGraphicsDocument;
}
