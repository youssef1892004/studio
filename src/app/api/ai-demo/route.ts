import { NextResponse } from 'next/server';
import { WorkflowEngine } from '@/server/ai/core/WorkflowEngine';
import { EventBus } from '@/server/ai/core/EventBus';
import { PlannerRegistry } from '@/server/ai/core/PlannerRegistry';
import { MotionWorkflow } from '@/server/ai/core/workflows/ai/motion.workflow';

import { ContentAnalysisPlanner } from '@/server/ai/director/strategy/ContentAnalysisPlanner';
import { CreativeBriefPlanner } from '@/server/ai/director/strategy/CreativeBriefPlanner';
import { ContentStrategyPlanner } from '@/server/ai/director/strategy/ContentStrategyPlanner';
import { CreativeStrategyPlanner } from '@/server/ai/director/strategy/CreativeStrategyPlanner';
import { VisualLanguagePlanner } from '@/server/ai/director/strategy/VisualLanguagePlanner';
import { MotionPlanner } from '@/server/ai/director/motion/MotionPlanner';
import { PlannerContainer } from '@/server/ai/core/PlannerContainer';

// Initialize Singletons for the API route
PlannerContainer.resetInstance();
const eventBus = new EventBus();
const workflowEngine = new WorkflowEngine(eventBus);
const registry = PlannerRegistry.getInstance();

// Register only if not already registered
if (!registry.find('muejam-content-analysis', '1.0.0')) {
  registry.register(new ContentAnalysisPlanner());
  registry.register(new CreativeBriefPlanner());
  registry.register(new ContentStrategyPlanner());
  registry.register(new CreativeStrategyPlanner());
  registry.register(new VisualLanguagePlanner());
  registry.register(new MotionPlanner());
}

export async function POST(request: Request) {
  try {
    const { transcriptText } = await request.json();

    const project = {
      id: `proj_demo_${Date.now()}`,
      name: 'Internal Demo Project',
      blocks_json: {
        aiArtifacts: [
          { id: 't1', type: 'transcript', status: 'completed', metadata: { text: transcriptText || "لو عايز تكبر البيزنس بتاعك أي تصميم ناجح لازم يحل مشكلة" } }
        ],
        currentSelections: { transcriptId: 't1' }
      }
    };

    const mockUser = { id: 'usr_demo', tier: 'pro' };

    // Execute the Workflow
    const result = await workflowEngine.startWorkflow(MotionWorkflow, project, mockUser, 'stable');

    return NextResponse.json({
      success: true,
      telemetry: result.telemetry,
      artifacts: project.blocks_json.aiArtifacts
    });
  } catch (error: any) {
    console.error('API Error:', error);
    return NextResponse.json({ success: false, error: String(error) }, { status: 500 });
  }
}
