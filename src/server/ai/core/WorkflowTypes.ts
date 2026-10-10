/**
 * AI Core OS: Workflow Types
 */

import { ArtifactType } from '@/lib/ai-artifacts';

/**
 * Defines a node in a Workflow DAG
 */
export interface WorkflowNode {
  id: string; // E.g., 'motion_plan_generation'
  plannerId: string; // The registered planner to execute
  dependsOn?: string[]; // IDs of other WorkflowNodes that must complete first
  requiredContext?: string[]; // Keys of contexts this node needs
}

/**
 * Defines the Directed Acyclic Graph (DAG) for a workflow
 */
export interface WorkflowDefinition {
  id: string; // E.g., 'motion_workflow'
  name: string;
  description: string;
  nodes: WorkflowNode[];
}

export type ExecutionState = 'PENDING' | 'RUNNING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';

/**
 * Represents a running instance of a Workflow
 */
export interface WorkflowExecution {
  id: string;
  workflowId: string;
  state: ExecutionState;
  startedAt: string;
  completedAt?: string;
  nodeStates: Record<string, ExecutionState>;
  results: Record<string, any>;
  errors: Record<string, string>;
  telemetry: Record<string, any>;
}
