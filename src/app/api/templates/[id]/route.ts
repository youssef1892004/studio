import { NextRequest, NextResponse } from 'next/server';
import { getUserId } from '@/lib/server-auth';
import { TemplateStorageService } from '@/server/templates/template-storage.service';
import { UpdateTemplatePayload } from '@/lib/templates/types';

export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * GET /api/templates/[id]
 * Fetches a single template by ID, verifying user authorization.
 */
export async function GET(req: NextRequest, context: RouteContext) {
  try {
    const userId = getUserId(req);
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized: Authentication required.' }, { status: 401 });
    }

    const { id } = await context.params;
    if (!id) {
      return NextResponse.json({ error: 'Template ID is required.' }, { status: 400 });
    }

    const template = await TemplateStorageService.getTemplate(userId, id);
    if (!template) {
      return NextResponse.json({ error: 'Template not found or access denied.' }, { status: 404 });
    }

    return NextResponse.json({ template }, { status: 200 });
  } catch (error: any) {
    console.error('[API /api/templates/[id] GET] Error:', error);
    return NextResponse.json({ error: error?.message || 'Failed to fetch template.' }, { status: 500 });
  }
}

/**
 * PATCH /api/templates/[id]
 * Updates template metadata (name, description, category, tags, etc.)
 */
export async function PATCH(req: NextRequest, context: RouteContext) {
  try {
    const userId = getUserId(req);
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized: Authentication required.' }, { status: 401 });
    }

    const { id } = await context.params;
    if (!id) {
      return NextResponse.json({ error: 'Template ID is required.' }, { status: 400 });
    }

    const body: UpdateTemplatePayload = await req.json();
    const updatedTemplate = await TemplateStorageService.updateTemplate(userId, id, body);

    return NextResponse.json({ template: updatedTemplate }, { status: 200 });
  } catch (error: any) {
    console.error('[API /api/templates/[id] PATCH] Error:', error);
    return NextResponse.json({ error: error?.message || 'Failed to update template.' }, { status: 500 });
  }
}

/**
 * DELETE /api/templates/[id]
 * Deletes a template.
 */
export async function DELETE(req: NextRequest, context: RouteContext) {
  try {
    const userId = getUserId(req);
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized: Authentication required.' }, { status: 401 });
    }

    const { id } = await context.params;
    if (!id) {
      return NextResponse.json({ error: 'Template ID is required.' }, { status: 400 });
    }

    const success = await TemplateStorageService.deleteTemplate(userId, id);
    if (!success) {
      return NextResponse.json({ error: 'Template not found or already deleted.' }, { status: 404 });
    }

    return NextResponse.json({ message: 'Template deleted successfully.' }, { status: 200 });
  } catch (error: any) {
    console.error('[API /api/templates/[id] DELETE] Error:', error);
    return NextResponse.json({ error: error?.message || 'Failed to delete template.' }, { status: 500 });
  }
}
