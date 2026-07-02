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
  eventBus.subscribe('WorkflowFinished', (e: any) => {
    console.log('\n--- Telemetry Dashboard ---');
    console.log(`Workflow (${e.payload.workflowId})`);
    
    let totalTokens = 0, totalCost = 0, totalDuration = 0, cacheHits = 0, totalRetries = 0, totalRules = 0;
    
    const telemetry = e.payload.telemetry || {};
    const plannerIds = Object.keys(telemetry);
    
    plannerIds.forEach((plannerId, index) => {
        const metrics = telemetry[plannerId];
        const isLast = index === plannerIds.length - 1;
        const prefix = isLast ? '│   ' : '├── ';
        const childPrefix = isLast ? '    ' : '│   ';
        
        console.log(`├── ${plannerId}`);
        console.log(`│      ├── Tokens: ${metrics.tokensUsed || 0}`);
        console.log(`│      ├── Cost: $${(metrics.estimatedCost || 0).toFixed(4)}`);
        console.log(`│      ├── Duration: ${metrics.durationMs || 0}ms`);
        console.log(`│      ├── Cache Hit: ${metrics.cacheHit || false}`);
        console.log(`│      ├── Retries: ${metrics.retryCount || 0}`);
        console.log(`│      ├── Failed Rules: ${metrics.ruleFailures || 0}`);
        console.log(`│      └── Status: COMPLETED`);
        
        totalTokens += metrics.tokensUsed || 0;
        totalCost += metrics.estimatedCost || 0;
        totalDuration += metrics.durationMs || 0;
        if (metrics.cacheHit) cacheHits++;
        totalRetries += metrics.retryCount || 0;
        totalRules += metrics.ruleFailures || 0;
    });
    
    console.log(`└── Total`);
    console.log(`       ├── Tokens: ${totalTokens}`);
    console.log(`       ├── Cost: $${totalCost.toFixed(4)}`);
    console.log(`       ├── Duration: ${totalDuration}ms`);
    console.log(`       ├── Cache Hits: ${cacheHits}`);
    console.log(`       ├── Retries: ${totalRetries}`);
    console.log(`       └── Failed Rules: ${totalRules}\n`);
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

  // 5. Execute DAG with Parallel Execution Joining Test
  try {
    const projectRun1 = JSON.parse(JSON.stringify(mockProject));
    
    console.log('\n> Triggering 1st Workflow request (Seeding Cache)...');
    const exec1 = await workflowEngine.startWorkflow(MotionWorkflow, projectRun1, mockUser, 'stable');
    console.log(`✓ 1st Execution Success: ${exec1.id}`);
    
    console.log('\n> Triggering sequential Workflow request (Testing Cache Hits)...');
    const projectRun2 = JSON.parse(JSON.stringify(mockProject));
    const execCache = await workflowEngine.startWorkflow(MotionWorkflow, projectRun2, mockUser, 'stable');
    
    const allCacheHits = Object.values(execCache.telemetry).every((m: any) => m.cacheHit === true);
    if (allCacheHits) {
        console.log('✓ Cache System Success: 100% Cache Hits on identical subsequent request.');
    } else {
        console.error('✗ Cache System Failed: Not all nodes hit the cache.');
    }

    console.log('\n> Triggering Failure & Retry Tests...');
    const projectRun3 = JSON.parse(JSON.stringify(mockProject));
    projectRun3.blocks_json.aiArtifacts[0].metadata.text = "Retry test bust";
    const contentAnalysisPlanner = registry.find('muejam-content-analysis', '1.0.0') as any;
    
    // Mock a Retriable failure (Simulate Network/JSON error)
    let callCount = 0;
    const originalGenerate = contentAnalysisPlanner.deps.llm.generate.bind(contentAnalysisPlanner.deps.llm);
    contentAnalysisPlanner.deps.llm.generate = async (p: any, s: any) => {
        callCount++;
        if (callCount === 1) {
            console.log('[Mock] Simulating Retriable Error...');
            throw new Error('LLM Timeout');
        }
        return originalGenerate(p, s);
    };

    try {
       const execRetry = await workflowEngine.startWorkflow(MotionWorkflow, projectRun3, mockUser, 'stable');
       if (execRetry.telemetry['step_content_analysis'].retries === 1) {
           console.log('✓ Retry System Success: Recovered from error after 1 retry.');
       }
    } catch (e) {
       console.error('✗ Retry System Failed.', e);
    } finally {
       contentAnalysisPlanner.deps.llm.generate = originalGenerate;
    }

    console.log('\n> Triggering Rule Engine Failure Test...');
    const projectRun4 = JSON.parse(JSON.stringify(mockProject));
    // Bust cache to ensure execution
    projectRun4.blocks_json.aiArtifacts[0].metadata.text = "Rule engine bust text";
    const motionPlanner = registry.find('muejam-motion-planner', '1.0.0') as any;
    
    // Mock Rule failure (simulate bad schema)
    const originalRunRules = motionPlanner.deps.ruleEngine.runRules.bind(motionPlanner.deps.ruleEngine);
    motionPlanner.deps.ruleEngine.runRules = async (a: any, r: any) => {
        throw new Error('RuleEngine Failed: MaxDensityRule exceeded (15 > 10)');
    };

    try {
       await workflowEngine.startWorkflow(MotionWorkflow, projectRun4, mockUser, 'stable');
       console.error('✗ Rule Engine Failed: It should have thrown an error but completed.');
    } catch (e: any) {
       if (e.message.includes('RuleEngine Failed')) {
           console.log('✓ Rule Engine Success: Caught and aborted workflow on Rule failure.');
       } else {
           console.error('✗ Rule Engine Failed: Unknown error.', e);
       }
    } finally {
       motionPlanner.deps.ruleEngine.runRules = originalRunRules;
    }

  } catch (error) {
    console.error('\n✗ Workflow Execution Failed.');
    console.error(error);
  }
}

// Ensure Node runs this by simply catching top level errors
runTest().catch(console.error);
