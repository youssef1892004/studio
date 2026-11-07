import { NextRequest, NextResponse } from 'next/server';
import { RemotionRenderService } from '@/server/remotion/RemotionRenderService';
import { getUserId } from '@/lib/server-auth';
import { RemotionSceneDocument } from '@/lib/remotion/types';

export const maxDuration = 60; // 60 seconds max execution time for Next.js route

export async function POST(request: NextRequest) {
  try {
    const userId = getUserId(request);
    // Note: In development mode, allow render test even if cookies/session are pending
    if (!userId && process.env.NODE_ENV === 'production') {
      return NextResponse.json(
        { error: 'Unauthorized: Authentication required to render Remotion scenes' },
        { status: 401 }
      );
    }

    const body = await request.json();
    const { sceneDocument, projectId = 'poc-project' } = body as {
      sceneDocument: RemotionSceneDocument;
      projectId?: string;
    };

    if (!sceneDocument) {
      return NextResponse.json(
        { error: 'Bad Request: Missing sceneDocument' },
        { status: 400 }
      );
    }

    const result = await RemotionRenderService.renderScene(sceneDocument, projectId);

    return NextResponse.json({
      success: true,
      sceneId: sceneDocument.id,
      renderedAssetUrl: result.renderedAssetUrl,
      durationSeconds: result.durationSeconds,
      dimensions: {
        width: result.width,
        height: result.height,
        fps: result.fps,
      },
      renderedAt: new Date().toISOString(),
    });
  } catch (error: any) {
    console.error('[API /api/remotion/render] Error:', error);
    return NextResponse.json(
      {
        success: false,
        error: error.message || 'Failed to render Remotion scene',
      },
      { status: 500 }
    );
  }
}
