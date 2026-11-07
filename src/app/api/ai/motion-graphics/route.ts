import { NextRequest, NextResponse } from 'next/server';
import { getUserId } from '@/lib/server-auth';
import { MotionGeneratorService } from '@/server/ai/motion-graphics/motion-generator.service';

export async function POST(req: NextRequest) {
  try {
    const userId = getUserId(req);
    // Allow generation for authenticated users or local studio sessions
    const body = await req.json();
    const {
      prompt,
      duration,
      aspectRatio,
      templateId,
      primaryColor,
      accentColor,
      brandName,
      isCodeAuthored,
      language,
      referenceStyle,
      assets,
    } = body;

    const generator = new MotionGeneratorService();
    const result = await generator.generateScene({
      prompt: prompt || '',
      duration: duration ? Number(duration) : undefined,
      aspectRatio,
      templateId,
      primaryColor,
      accentColor,
      brandName,
      isCodeAuthored,
      language,
      referenceStyle,
      assets,
    });

    return NextResponse.json({
      success: true,
      document: result.document,
      artDirection: result.artDirection,
      html: result.html,
      css: result.css,
      js: result.js,
      compiledHtml: result.compiledHtml,
      designConcept: result.designConcept,
      capabilitiesUsed: result.capabilitiesUsed,
      elementCount: result.elementCount,
      providerUsed: result.providerUsed,
      providerNote: result.providerNote,
    });
  } catch (error: any) {
    console.error('[API Motion Graphics] AI Generation failed:', error);
    return NextResponse.json(
      {
        success: false,
        error: error?.message || 'Failed to generate motion graphics scene',
      },
      { status: 500 }
    );
  }
}
