import { NextRequest, NextResponse } from 'next/server';
import { getUserId } from '@/lib/server-auth';
import { TemplateStorageService } from '@/server/templates/template-storage.service';
import { SaveTemplatePayload } from '@/lib/templates/types';

export const runtime = 'nodejs';

/**
 * GET /api/templates
 * Lists all personal templates belonging to the authenticated user.
 */
export async function GET(req: NextRequest) {
  try {
    const userId = getUserId(req);
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized: Authentication required.' }, { status: 401 });
    }

    const templates = await TemplateStorageService.listTemplates(userId);
    return NextResponse.json({ templates }, { status: 200 });
  } catch (error: any) {
    console.error('[API /api/templates GET] Error:', error);
    return NextResponse.json({ error: error?.message || 'Failed to list templates.' }, { status: 500 });
  }
}

/**
 * POST /api/templates
 * Saves a new personal template. Validates that no temporary blob URLs exist.
 */
export async function POST(req: NextRequest) {
  try {
    const userId = getUserId(req);
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized: Authentication required.' }, { status: 401 });
    }

    const body: SaveTemplatePayload = await req.json();

    if (!body || !body.name || !body.projectData) {
      return NextResponse.json(
        { error: 'Invalid payload: Template name and native project data are required.' },
        { status: 400 }
      );
    }

    // Check media durability
    const validation = TemplateStorageService.validateMediaReferences(body);
    if (!validation.isValid) {
      return NextResponse.json(
        {
          error: 'Cannot save template with transient media references.',
          issues: validation.issues,
        },
        { status: 422 }
      );
    }

    const savedTemplate = await TemplateStorageService.saveTemplate(userId, body);
    return NextResponse.json({ template: savedTemplate }, { status: 201 });
  } catch (error: any) {
    console.error('[API /api/templates POST] Error:', error);
    return NextResponse.json({ error: error?.message || 'Failed to save template.' }, { status: 500 });
  }
}
