/**
 * AI Core OS: Planner Manifest
 */

import { ArtifactType } from '@/lib/ai-artifacts';

/**
 * AI Capabilities
 * Planners declare which capability they implement.
 */
export type AICapability = 
  | 'CreativeBriefCapability'
  | 'ContentStrategyCapability'
  | 'CreativeStrategyCapability'
  | 'VisualLanguageCapability'
  | 'MotionCapability'
  | 'ThumbnailCapability'
  | 'VoiceCapability'
  | 'CaptionCapability'
  | 'AuditCapability'
  | 'RewriteCapability';

/**
 * The strict manifest every Planner must define to be registered in the system.
 */
export interface PlannerManifest {
  id: string;                  // e.g. 'muejam-motion-planner'
  version: string;            // e.g. '1.0.0'
  name: string;               // e.g. 'Core Motion Planner'
  description: string;
  capabilities: AICapability[]; // e.g. ['MotionCapability']
  
  // Pipeline Resolution
  dependencies: ArtifactType[]; // Which artifacts must be present in project state before this runs?
  inputArtifacts: string[];     // specific artifact requirements (or same as dependencies)
  outputArtifact: ArtifactType; // Which artifact does this planner generate?
  requiredContext: string[];    // Which context namespaces must be built by AIContextEngine?
  schemaVersion: string;        // e.g. '1.0'
  
  // Platform Support
  supportedLanguages: string[]; // e.g. ['ar', 'en']
  supportedPlatforms: string[]; // e.g. ['web', 'mobile']
  
  // Telemetry Estimates
  estimatedCost: number;        // e.g. 0.002
  estimatedLatency: number;     // milliseconds, e.g. 7000
}
