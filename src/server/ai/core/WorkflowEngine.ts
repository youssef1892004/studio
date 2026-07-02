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
  private activePromises = new Map<string, Promise<WorkflowExecution>>();
  
  constructor(private eventBus: EventBus) {}

  public async startWorkflow(
    workflow: WorkflowDefinition, 
    project: any, 
    user: any,
    strategy: ResolutionStrategy = 'stable'
  ): Promise<WorkflowExecution> {
    const runKey = `${project.id}:${workflow.id}`;
    
    // Cancellation Check: Parallel Execution handling
    // If the workflow is already running for this project, join it.
    if (this.activePromises.has(runKey)) {
      console.log(`[WorkflowEngine] Joining existing workflow execution for ${runKey}`);
      return this.activePromises.get(runKey)!;
    }

    const promise = this._executeWorkflow(workflow, project, user, strategy);
    this.activePromises.set(runKey, promise);

    try {
      return await promise;
    } finally {
      this.activePromises.delete(runKey);
    }
  }

  private async _executeWorkflow(
    workflow: WorkflowDefinition, 
    project: any, 
    user: any,
    strategy: ResolutionStrategy
  ): Promise<WorkflowExecution> {
    const executionId = crypto.randomUUID();
    
    const execution: WorkflowExecution = {
      id: executionId,
      workflowId: workflow.id,
      state: 'RUNNING',
      startedAt: new Date().toISOString(),
      nodeStates: {},
      results: {},
      errors: {},
      telemetry: {}
    };

    await this.eventBus.emit('WorkflowStarted', project.id, { workflowId: workflow.id, executionId });

    try {
      for (const node of workflow.nodes) {
        if (execution.state === 'CANCELLED') break;

        execution.nodeStates[node.id] = 'RUNNING';
        
        // 1. Resolve Planner
        const planner = this.resolver.resolve(node.plannerId, strategy);
        
        // 2. Gather inputs
        const inputData = {}; 

        // 3. Execute via Execution Engine
        const result = await this.executionEngine.execute(planner, project, user, inputData);
        
        execution.results[node.id] = result.artifact.id;
        execution.telemetry[node.id] = result.telemetry;
        execution.nodeStates[node.id] = 'COMPLETED';
      }

      if (execution.state !== 'CANCELLED') {
        execution.state = 'COMPLETED';
        execution.completedAt = new Date().toISOString();
        await this.eventBus.emit('WorkflowFinished', project.id, { workflowId: workflow.id, executionId, telemetry: execution.telemetry });
      }
      return execution;
    } catch (error) {
      execution.state = 'FAILED';
      await this.eventBus.emit('WorkflowCancelled', project.id, { workflowId: workflow.id, error: String(error) });
      throw error;
    }
  }
}
