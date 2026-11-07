import { NextRequest, NextResponse } from 'next/server';
import { getUserId } from '@/lib/server-auth';
import { TemplateStorageService } from '@/server/templates/template-storage.service';

export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * POST /api/templates/[id]/duplicate
 * Clones the template into a new independent template for the user.
 */
export async function POST(req: NextRequest, context: RouteContext) {
  try {
    const userId = getUserId(req);
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized: Authentication required.' }, { status: 401 });
    }

    const { id } = await context.params;
    if (!id) {
      return NextResponse.json({ error: 'Template ID is required.' }, { status: 400 });
    }

    const duplicated = await TemplateStorageService.duplicateTemplate(userId, id);
    return NextResponse.json({ template: duplicated }, { status: 201 });
  } catch (error: any) {
    console.error('[API /api/templates/[id]/duplicate POST] Error:', error);
    return NextResponse.json({ error: error?.message || 'Failed to duplicate template.' }, { status: 500 });
  }
}
