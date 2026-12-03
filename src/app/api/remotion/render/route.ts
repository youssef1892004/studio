import { NextRequest, NextResponse } from 'next/server';
import {
  RemotionRenderService,
  RemotionServerRenderDisabledError,
} from '@/server/remotion/RemotionRenderService';
import { getUserId } from '@/lib/server-auth';
import { RemotionSceneDocument } from '@/lib/remotion/types';

export const maxDuration = 60; // 60 seconds max execution time for Next.js route

export async function POST(request: NextRequest) {
  try {
    const userId = getUserId(request);
    if (!userId) {
      return NextResponse.json(
        {
          success: false,
          error: 'Unauthorized: Authentication required to render Remotion scenes',
        },
        { status: 401 }
      );
    }

    const body = await request.json().catch(() => null);
    const { sceneDocument, projectId = 'poc-project' } = (body || {}) as {
      sceneDocument?: RemotionSceneDocument;
      projectId?: string;
    };

    if (!sceneDocument) {
      return NextResponse.json(
        { success: false, error: 'Bad Request: Missing sceneDocument' },
        { status: 400 }
      );
    }

    await RemotionRenderService.renderScene(sceneDocument, projectId);

    return NextResponse.json(
      {
        success: false,
        code: 'SERVER_RENDER_DISABLED',
        error: 'الرندرة السحابية لمشاهد Remotion غير مفعّلة حالياً. يُرجى استخدام المعاينة والتصدير عبر المتصفح.',
      },
      { status: 501 }
    );
  } catch (error: any) {
    if (error instanceof RemotionServerRenderDisabledError || error?.code === 'SERVER_RENDER_DISABLED') {
      return NextResponse.json(
        {
          success: false,
          code: 'SERVER_RENDER_DISABLED',
          error: 'الرندرة السحابية لمشاهد Remotion غير مفعّلة حالياً. يُرجى استخدام المعاينة والتصدير المباشر عبر المتصفح.',
          detail: error.message,
        },
        { status: 501 }
      );
    }

    console.error('[API /api/remotion/render] Error:', error);
    return NextResponse.json(
      {
        success: false,
        error: error.message || 'Failed to render Remotion scene',
      },
      { status: 400 }
    );
  }
}
