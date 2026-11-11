import { NextRequest, NextResponse } from 'next/server';
import { VoiceDiscoveryService } from '@/server/ai/director/VoiceDiscoveryService';

/**
 * GET /api/ai/director/voices
 *
 * Discovers accessible ElevenLabs voices, filters for verified Arabic compatibility,
 * and returns curated Male and Female Arabic voice profiles.
 */
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const brief = searchParams.get('brief') || undefined;
    const stylePreset = searchParams.get('stylePreset') || undefined;

    const result = await VoiceDiscoveryService.discoverVoices({
      creativeBrief: brief,
      stylePreset,
    });

    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (error: any) {
    console.error('[API] /api/ai/director/voices error:', error);
    return NextResponse.json(
      { success: false, error: error.message || 'Failed to discover voices' },
      { status: 500 }
    );
  }
}

