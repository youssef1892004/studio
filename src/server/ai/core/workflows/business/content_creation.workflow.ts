import { WorkflowDefinition } from '../../WorkflowTypes';

/**
 * High-level business workflow representing full video content creation.
 * Demonstrates the scale of the AI OS.
 */
export const ContentCreationWorkflow: WorkflowDefinition = {
  id: 'full_content_creation',
  name: 'Full Video AI Creation Pipeline',
  description: 'Executes the entire stack from Script to Thumbnails.',
  nodes: [
    {
      id: 'audit_phase',
      plannerId: 'muejam-audit-planner',
      dependsOn: []
    },
    {
      id: 'rewrite_phase',
      plannerId: 'muejam-rewrite-planner',
      dependsOn: ['audit_phase']
    },
    {
      id: 'motion_phase',
      plannerId: 'muejam-motion-planner',
      dependsOn: ['rewrite_phase']
    },
    {
      id: 'voice_phase',
      plannerId: 'muejam-voice-planner',
      dependsOn: ['rewrite_phase']
    },
    {
      id: 'thumbnail_phase',
      plannerId: 'muejam-thumbnail-planner',
      dependsOn: ['rewrite_phase', 'motion_phase'] // E.g., wants to know visual language
    },
    {
      id: 'caption_phase',
      plannerId: 'muejam-caption-planner',
      dependsOn: ['voice_phase']
    }
  ]
};
