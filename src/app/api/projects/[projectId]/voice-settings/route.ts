import { NextRequest, NextResponse } from 'next/server';
import { verifyProjectOwnership } from '@/lib/project-auth';
import { EgyptianVoiceCatalogService } from '@/server/voice/EgyptianVoiceCatalogService';
import type { ProjectVoiceSettings } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ projectId: string }> }
) {
  const { projectId } = await context.params;
  const ownership = await verifyProjectOwnership(req, projectId);
  if (!ownership.authorized) {
    return NextResponse.json({ error: ownership.error }, { status: ownership.status });
  }

  try {
    const voiceSettings = await EgyptianVoiceCatalogService.getProjectVoiceSettings(projectId);
    return NextResponse.json({ success: true, voiceSettings });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to read project voice settings' },
      { status: 500 }
    );
  }
}

export async function PUT(
  req: NextRequest,
  context: { params: Promise<{ projectId: string }> }
) {
  const { projectId } = await context.params;
  const ownership = await verifyProjectOwnership(req, projectId);
  if (!ownership.authorized) {
    return NextResponse.json({ error: ownership.error }, { status: ownership.status });
  }

  try {
    const body = await req.json();
    const incoming = (body?.voiceSettings || body) as ProjectVoiceSettings;
    if (!incoming?.defaultVoiceId) {
      return NextResponse.json(
        { error: 'defaultVoiceId is required in project voice settings' },
        { status: 400 }
      );
    }

    const saved = await EgyptianVoiceCatalogService.saveProjectVoiceSettings(projectId, incoming);
    return NextResponse.json({ success: true, voiceSettings: saved });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to save project voice settings' },
      { status: 500 }
    );
  }
}
