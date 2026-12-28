import { NextRequest, NextResponse } from 'next/server';
import { getUserId } from '@/lib/server-auth';
import { detectBriefLanguageAndTone, type PromptFirstTone } from '@/lib/voice-led-demo/prompt-first';
import { discoverAndRankArabicVoicesForDemo } from '@/server/voice-led-demo/prompt-first-voices';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/demo/prompt-first/voices
 *
 * Lists the repo's available ElevenLabs Arabic voices (Curated Arabic, Egyptian Catalog,
 * and connected account voices) and returns the top 3 tone-matched suggestions.
 */
export async function GET(req: NextRequest) {
  try {
    const userId = getUserId(req);
    if (!userId && process.env.NODE_ENV === 'production') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const brief = searchParams.get('brief') || '';
    const rawTone = searchParams.get('tone') as PromptFirstTone | null;
    const detected = detectBriefLanguageAndTone(brief);

    const { suggestedVoices, allArabicVoices } = await discoverAndRankArabicVoicesForDemo({
      brief,
      tone: rawTone || detected.tone,
      language: detected.language,
    });

    return NextResponse.json({
      success: true,
      detectedLanguage: detected.language,
      detectedTone: rawTone || detected.tone,
      suggestedVoices,
      allArabicVoices,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('[API /api/demo/prompt-first/voices GET] Error:', msg);
    return NextResponse.json(
      { success: false, error: msg || 'Failed to load Arabic voices' },
      { status: 500 }
    );
  }
}
