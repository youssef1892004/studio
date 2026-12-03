import { NextRequest, NextResponse } from 'next/server';
import { getUserId } from '@/lib/server-auth';
import { EgyptianVoiceCatalogService } from '@/server/voice/EgyptianVoiceCatalogService';
import {
  setUserFavoriteVoice,
  updateCatalogCurationStatus,
  upsertCatalogVoice,
} from '@/server/voice/voice-catalog-db';
import type {
  EgyptianCatalogVoice,
  EgyptianVoiceCurationStatus,
} from '@/lib/voice/egyptian-voice-catalog';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/voice/egyptian-catalog
 *
 * Returns persisted curated Egyptian Arabic voices, Round-1 auditions,
 * optional live Egyptian voice discovery results, user favorites, and
 * active project voice settings.
 */
export async function GET(req: NextRequest) {
  try {
    const userId = getUserId(req);
    const { searchParams } = new URL(req.url);
    const projectId = searchParams.get('projectId') || undefined;
    const includeLiveDiscovery = searchParams.get('includeLive') === 'true';

    const payload = await EgyptianVoiceCatalogService.getVoiceLibraryPayload({
      userId,
      projectId,
      includeLiveDiscovery,
    });

    return NextResponse.json({
      success: true,
      ...payload,
    });
  } catch (err: any) {
    console.error('[API /api/voice/egyptian-catalog GET] Error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to load Egyptian voice catalog' },
      { status: 500 }
    );
  }
}

/**
 * PATCH /api/voice/egyptian-catalog
 *
 * Handles favorite toggles, human owner approval/rejection transitions,
 * and promoting live-discovered Egyptian voices into the internal curated catalog.
 */
export async function PATCH(req: NextRequest) {
  try {
    const userId = getUserId(req);
    if (!userId && process.env.NODE_ENV === 'production') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const action = String(body?.action || '');

    if (action === 'favorite') {
      const voiceId = String(body?.voiceId || '').trim();
      if (!voiceId) {
        return NextResponse.json({ error: 'voiceId is required' }, { status: 400 });
      }
      if (!userId || !/^[0-9a-f-]{36}$/i.test(userId)) {
        return NextResponse.json({ success: true, favoriteIds: [] });
      }
      const favoriteIds = await setUserFavoriteVoice({
        userId,
        voiceId,
        isFavorite: Boolean(body?.isFavorite),
      });
      return NextResponse.json({ success: true, favoriteIds });
    }

    if (action === 'curation_status') {
      const voiceId = String(body?.voiceId || '').trim();
      const curationStatus = String(body?.curationStatus || '').trim() as EgyptianVoiceCurationStatus;
      const validStatuses = new Set(['discovered', 'shortlisted', 'auditioned', 'approved', 'rejected']);
      if (!voiceId || !validStatuses.has(curationStatus)) {
        return NextResponse.json({ error: 'Invalid voiceId or curationStatus' }, { status: 400 });
      }
      const updated = await updateCatalogCurationStatus({
        voiceId,
        curationStatus,
        curationNotes: typeof body?.curationNotes === 'string' ? body.curationNotes : undefined,
      });
      return NextResponse.json({ success: true, voice: updated });
    }

    if (action === 'add_to_catalog') {
      const incoming = body?.voice as EgyptianCatalogVoice | undefined;
      if (!incoming?.voiceId || !incoming?.name || !incoming?.previewUrl) {
        return NextResponse.json({ error: 'Complete discovered voice metadata is required' }, { status: 400 });
      }
      await upsertCatalogVoice({
        ...incoming,
        curationStatus: incoming.curationStatus || 'discovered',
      });
      return NextResponse.json({ success: true, voiceId: incoming.voiceId });
    }

    return NextResponse.json({ error: 'Unsupported action' }, { status: 400 });
  } catch (err: any) {
    console.error('[API /api/voice/egyptian-catalog PATCH] Error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to update Egyptian voice catalog' },
      { status: 500 }
    );
  }
}
