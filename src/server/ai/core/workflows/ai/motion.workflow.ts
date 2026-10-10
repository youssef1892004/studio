import { WorkflowDefinition } from '../../WorkflowTypes';

/**
 * Definition of the standard AI Motion generation pipeline.
 * This DAG strictly defines "what" happens, independent of "how".
 */
export const MotionWorkflow: WorkflowDefinition = {
  id: 'motion_workflow',
  name: 'Motion Intelligence Generation',
  description: 'Generates the Creative Brief, Strategies, and the final Motion Plan.',
  nodes: [
    {
      id: 'step_content_analysis',
      plannerId: 'muejam-content-analysis',
      dependsOn: [],
      requiredContext: ['transcript', 'knowledgeGraph']
    },
    {
      id: 'step_creative_brief',
      plannerId: 'muejam-creative-brief',
      dependsOn: ['step_content_analysis'],
      requiredContext: ['contentAnalysis']
    },
    {
      id: 'step_content_strategy',
      plannerId: 'muejam-content-strategy',
      dependsOn: ['step_creative_brief'],
      requiredContext: ['contentStrategy']
    },
    {
      id: 'step_creative_strategy',
      plannerId: 'muejam-creative-strategy',
      dependsOn: ['step_content_strategy'],
      requiredContext: ['creativeStrategy']
    },
    {
      id: 'step_visual_language',
      plannerId: 'muejam-visual-language',
      dependsOn: ['step_creative_strategy'],
      requiredContext: ['creativeStrategy', 'brandMemory']
    },
    {
      id: 'step_motion_plan',
      plannerId: 'muejam-motion-planner',
      dependsOn: ['step_visual_language'],
      requiredContext: ['visualLanguage', 'creativeStrategy', 'rewrite']
    }
  ]
};
