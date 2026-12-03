import { RemotionSceneDocument } from '@/lib/remotion/types';
import { validateRemotionSceneDocument } from '@/lib/remotion/templates';

export interface RenderResult {
  success: boolean;
  renderedAssetUrl?: string;
  durationSeconds: number;
  width: number;
  height: number;
  fps: number;
  error?: string;
}

export class RemotionServerRenderDisabledError extends Error {
  public readonly code = 'SERVER_RENDER_DISABLED';

  constructor(
    message: string = 'Server-side Remotion rendering is disabled because headless Remotion rendering is not configured. Use browser-side preview and export instead.'
  ) {
    super(message);
    this.name = 'RemotionServerRenderDisabledError';
  }
}

/**
 * Server-Side Remotion Rendering Service
 * Disabled until real headless Remotion composition rendering is implemented;
 * prevents synthetic placeholder videos from being generated or saved as scene renders.
 */
export class RemotionRenderService {
  public static async renderScene(
    sceneDoc: RemotionSceneDocument,
    _projectId: string
  ): Promise<RenderResult> {
    const validation = validateRemotionSceneDocument(sceneDoc);
    if (!validation.valid) {
      throw new Error(`Invalid scene document: ${validation.errors.join(', ')}`);
    }

    throw new RemotionServerRenderDisabledError();
  }
}
