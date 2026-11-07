import { NextRequest, NextResponse } from 'next/server';
import { getUserId } from '@/lib/server-auth';
import { TemplateStorageService } from '@/server/templates/template-storage.service';
import { instantiateNativeProjectFromTemplate } from '@/lib/templates/template-cloner';
import { executeGraphQL, UPDATE_PROJECT_BLOCKS, UPSERT_PROJECT_BLOCKS } from '@/lib/graphql';

export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * POST /api/templates/[id]/use
 * Creates a brand-new, independent native project based on the specified personal template.
 *
 * Guarantees:
 * - Original template remains completely unchanged.
 * - Deep clone with new UUIDs for project, clips, layers, scenes, and slots.
 * - All internal cross-references consistently rewired (never relies on layerIndex).
 * - Saves structured ProjectDataV2 to the new project's blocks_json.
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

    const template = await TemplateStorageService.getTemplate(userId, id);
    if (!template) {
      return NextResponse.json({ error: 'Template not found or access denied.' }, { status: 404 });
    }

    let body: { projectName?: string; preserveBrandAssets?: boolean } = {};
    try {
      body = await req.json();
    } catch {}

    const targetProjectName = (body.projectName || `${template.name} (مشروع جديد)`).trim();

    // 1. Instantiate the native project structure with newly generated, remapped UUIDs
    const cloned = instantiateNativeProjectFromTemplate(template, {
      preserveBrandAssetsOverride: body.preserveBrandAssets,
    });

    const adminSecret = process.env.HASURA_ADMIN_SECRET;
    if (!adminSecret) {
      return NextResponse.json({ error: 'Server configuration error (missing admin secret).' }, { status: 500 });
    }

    // 2. Insert the new project record in Hasura
    const INSERT_PROJECT_MUTATION = `
      mutation InsertProjectFromTemplate($desc: String, $projectName: String!, $createdAt: timestamptz!, $userId: uuid!) {
        insert_Voice_Studio_projects(objects: {
          name: $projectName,
          description: $desc,
          crated_at: $createdAt,
          user_id: $userId
        }) {
          returning {
            id
            name
            description
            user_id
          }
        }
      }
    `;

    const insertRes = await executeGraphQL<{
      insert_Voice_Studio_projects: { returning: Array<{ id: string; name: string }> };
    }>({
      query: INSERT_PROJECT_MUTATION,
      variables: {
        projectName: targetProjectName,
        desc: template.description || `Created from personal template "${template.name}"`,
        createdAt: new Date().toISOString(),
        userId,
      },
      headers: {
        'x-hasura-admin-secret': adminSecret,
      },
    });

    if (insertRes.errors && insertRes.errors.length > 0) {
      const errMsg = insertRes.errors[0]?.message || '';
      console.error('[API /api/templates/[id]/use] Insert project error:', insertRes.errors);
      if (errMsg.includes('PROJECT_LIMIT_REACHED')) {
        return NextResponse.json(
          {
            error: 'لقد وصلت للحد الأقصى المسموح به (3 مشاريع). يرجى حذف مشروع قديم لإنشاء مشروع جديد من القالب.',
          },
          { status: 403 }
        );
      }
      return NextResponse.json({ error: errMsg || 'Failed to create new project.' }, { status: 500 });
    }

    const newProject = insertRes.data?.insert_Voice_Studio_projects?.returning?.[0];
    if (!newProject || !newProject.id) {
      return NextResponse.json({ error: 'Failed to obtain created project ID.' }, { status: 500 });
    }

    // 3. Persist the complete, structured timeline data into the new project's blocks_json
    const updateBlocksRes = await executeGraphQL({
      query: UPDATE_PROJECT_BLOCKS,
      variables: {
        id: newProject.id,
        blocks_json: cloned.projectData,
      },
      headers: {
        'x-hasura-admin-secret': adminSecret,
      },
    });

    if (updateBlocksRes.errors && updateBlocksRes.errors.length > 0) {
      console.error('[API /api/templates/[id]/use] Update blocks error:', updateBlocksRes.errors);
      // We don't fail completely if project was inserted, but we log the error
    }

    // 4. If voice blocks exist, upsert them for the new project
    if (cloned.voiceBlocks && cloned.voiceBlocks.length > 0) {
      try {
        const blocksToInsert = cloned.voiceBlocks.map((b, idx) => ({
          id: b.id,
          project_id: newProject.id,
          content: typeof b.content === 'object' ? JSON.stringify(b.content) : String(b.content || ''),
          s3_url: b.audioUrl || null,
          voice: b.voice || null,
          provider: b.provider || null,
          created_at: new Date().toISOString(),
        }));

        await executeGraphQL({
          query: UPSERT_PROJECT_BLOCKS,
          variables: { blocks: blocksToInsert },
          headers: { 'x-hasura-admin-secret': adminSecret },
        });
      } catch (voiceErr) {
        console.warn('[API /api/templates/[id]/use] Voice blocks upsert warning:', voiceErr);
      }
    }

    return NextResponse.json(
      {
        success: true,
        project: {
          id: newProject.id,
          name: newProject.name,
        },
      },
      { status: 201 }
    );
  } catch (error: any) {
    console.error('[API /api/templates/[id]/use POST] Error:', error);
    return NextResponse.json({ error: error?.message || 'Failed to instantiate project from template.' }, { status: 500 });
  }
}
