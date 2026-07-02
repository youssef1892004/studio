/**
 * AI Core OS: Workflow Engine
 */

import { WorkflowDefinition, WorkflowExecution } from './WorkflowTypes';
import { PlannerResolver, ResolutionStrategy } from './PlannerResolver';
import { ExecutionEngine } from './ExecutionEngine';
import { EventBus } from './EventBus';

/**
 * WorkflowEngine dynamically orchestrates the DAG defined in WorkflowDefinitions.
 */
export class WorkflowEngine {
  private resolver = new PlannerResolver();
  private executionEngine = new ExecutionEngine();
  private activeExecutions = new Map<string, WorkflowExecution>();
  
  constructor(private eventBus: EventBus) {}

  public async startWorkflow(
    workflow: WorkflowDefinition, 
    project: any, 
    user: any,
    strategy: ResolutionStrategy = 'stable'
  ) {
    const executionId = crypto.randomUUID();
    
    // Cancellation Check: Cancel previously running instances of this workflow for this project
    for (const [id, exec] of this.activeExecutions.entries()) {
      if (exec.workflowId === workflow.id && exec.state === 'RUNNING') {
        exec.state = 'CANCELLED';
        await this.eventBus.emit('WorkflowCancelled', project.id, { workflowId: workflow.id, executionId: id });
      }
    }

    const execution: WorkflowExecution = {
      id: executionId,
      workflowId: workflow.id,
      state: 'RUNNING',
      startedAt: new Date().toISOString(),
      nodeStates: {},
      results: {},
      errors: {}
    };

    this.activeExecutions.set(executionId, execution);
    await this.eventBus.emit('WorkflowStarted', project.id, { workflowId: workflow.id, executionId });

    try {
      // Very naive topological DAG execution for demonstration.
      // In production, this would traverse `node.dependsOn` properly.
      for (const node of workflow.nodes) {
        if (execution.state === 'CANCELLED') break;

        execution.nodeStates[node.id] = 'RUNNING';
        
        // 1. Resolve Planner
        const planner = this.resolver.resolve(node.plannerId, strategy);
        
        // 2. Gather inputs from previous nodes if needed
        const inputData = {}; 

        // 3. Execute via Execution Engine
        const result = await this.executionEngine.execute(planner, project, user, inputData);
        
        execution.results[node.id] = result.artifact.id;
        execution.nodeStates[node.id] = 'COMPLETED';
      }

      if (execution.state !== 'CANCELLED') {
        execution.state = 'COMPLETED';
        execution.completedAt = new Date().toISOString();
        await this.eventBus.emit('WorkflowFinished', project.id, { workflowId: workflow.id, executionId });
      }
    } catch (error) {
      execution.state = 'FAILED';
      await this.eventBus.emit('WorkflowCancelled', project.id, { workflowId: workflow.id, error: String(error) });
      throw error;
    }
  }
}
