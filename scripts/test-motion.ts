import { WorkflowEngine } from '../src/server/ai/core/WorkflowEngine';
import { EventBus } from '../src/server/ai/core/EventBus';
import { PlannerRegistry } from '../src/server/ai/core/PlannerRegistry';
import { MotionWorkflow } from '../src/server/ai/core/workflows/ai/motion.workflow';

// Import Planners
import { ContentAnalysisPlanner } from '../src/server/ai/director/strategy/ContentAnalysisPlanner';
import { CreativeBriefPlanner } from '../src/server/ai/director/strategy/CreativeBriefPlanner';
import { ContentStrategyPlanner } from '../src/server/ai/director/strategy/ContentStrategyPlanner';
import { CreativeStrategyPlanner } from '../src/server/ai/director/strategy/CreativeStrategyPlanner';
import { VisualLanguagePlanner } from '../src/server/ai/director/strategy/VisualLanguagePlanner';
import { MotionPlanner } from '../src/server/ai/director/motion/MotionPlanner';

async function runTest() {
  console.log('\n--- Muejam AI OS: Motion Workflow Headless Test ---\n');

  // 1. Setup OS Infrastructure
  const eventBus = new EventBus();
  const workflowEngine = new WorkflowEngine(eventBus);
  const registry = PlannerRegistry.getInstance();

  // 2. Register Planners
  registry.register(new ContentAnalysisPlanner());
  registry.register(new CreativeBriefPlanner());
  registry.register(new ContentStrategyPlanner());
  registry.register(new CreativeStrategyPlanner());
  registry.register(new VisualLanguagePlanner());
  registry.register(new MotionPlanner());

  // 3. Setup Telemetry/Event Listeners for Test Output
  eventBus.subscribe('WorkflowStarted', () => console.log('✓ Workflow Started'));
  eventBus.subscribe('PlannerStarted', (e: any) => console.log(`✓ Planner Started: ${e.payload.plannerId}`));
  eventBus.subscribe('ArtifactCreated', (e: any) => console.log(`✓ Artifact Registered: ${e.payload.artifactId}`));
  eventBus.subscribe('PlannerFinished', (e: any) => console.log(`✓ Planner Finished: ${e.payload.plannerId}`));
  eventBus.subscribe('WorkflowFinished', () => console.log('✓ Workflow Finished Successfully!'));
  eventBus.subscribe('PlannerFailed', (e: any) => {
    console.error(`\n✗ Planner Failed: ${e.payload.plannerId}`);
    console.error(`Reason: ${e.payload.error}`);
  });

  // 4. Mock Project State (Transcript Loaded)
  const mockProject = {
    id: 'proj_test_123',
    name: 'AI Test Project',
    blocks_json: {
      aiArtifacts: [
        {
          id: 'mock_transcript_1',
          type: 'transcript',
          status: 'completed',
          metadata: { text: "Hello everyone, today we'll talk about AI video editing." }
        }
      ],
      currentSelections: {
        transcriptId: 'mock_transcript_1'
      }
    }
  };

  const mockUser = { id: 'usr_1', tier: 'pro' };

  console.log('✓ Transcript Loaded');

  // 5. Execute DAG
  try {
    await workflowEngine.startWorkflow(MotionWorkflow, mockProject, mockUser, 'stable');
  } catch (error) {
    console.error('\n✗ Workflow Execution Failed.');
    console.error(error);
  }
}

// Ensure Node runs this by simply catching top level errors
runTest().catch(console.error);
