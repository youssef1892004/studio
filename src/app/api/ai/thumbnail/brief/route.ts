import { NextRequest, NextResponse } from 'next/server';
import { OpenAI } from 'openai';
import { calculateDeepSeekCost, recordAIUsage } from '@/server/ai/usage';
import { calculateOperationCredits } from '@/server/credits/credits.pricing';
import {
  acquireSynchronousCreditGuard,
  authenticateAndAuthorizeSyncAiRequest,
  type SynchronousCreditGuard,
} from '@/server/credits/synchronous-ai-billing';
import {
  ThumbnailCreativeBrief,
  CompositionLayout,
  ThumbnailStyleCategory,
  ThumbnailCreativeConcept,
} from '@/types/thumbnail-studio';

export const runtime = 'nodejs';
export const maxDuration = 60;

/**
 * Generates 3 distinct, high-impact creative directions inspired by
 * top creator workflows (Cinematic storytelling, High-CTR reaction, and Clean modern tech).
 */
function generateCreativeConcepts(
  cleanTitle: string,
  subjectPrompt: string,
  styleCategory: ThumbnailStyleCategory,
  headlines: string[]
): ThumbnailCreativeConcept[] {
  const hl1 = headlines[0] || 'السر الأكبر!';
  const hl2 = headlines[1] || 'مستحيل أصدق!';
  const hl3 = headlines[2] || 'الدليل الشامل!';

  return [
    {
      id: 'concept_cinematic',
      title: '١. درامي سينمائي (Cinematic Focus)',
      description: 'تركيز عميق على الترقب والغموض مع إضاءة دافئة وتدرج ذهبي ناري',
      styleCategory: 'cinematic',
      composition: 'subject_right_text_left',
      headline: hl1,
      typographyPresetId: 'cinematic_gradient',
      colorPalette: ['#FFAA00', '#FF3300', '#FFFFFF', '#0A0A0C'],
      imagePrompt: `Cinematic movie-still YouTube thumbnail background, ${subjectPrompt}, positioned strictly on the right third of the frame, dramatic warm amber and golden volumetric rim lighting, moody deep shadows, completely clean empty dark negative space on the left 45% of the frame with no people and no objects, 8k resolution, cinematic color grading, solo single subject only, no duplicate people, no cloned faces, completely text-free, no text, no words`,
      rationale: 'يخلق فضولاً سردياً مشابهاً للملصقات السينمائية ويرفع متوسط مدة المشاهدة',
    },
    {
      id: 'concept_creator_punch',
      title: '٢. صدمة وإثارة (Creator High-CTR)',
      description: 'طابع يوتيوب الجريء مع تباين أصفر وأسود فائق لجذب النقرات في أجزاء من الثانية',
      styleCategory: 'reaction',
      composition: 'subject_right_text_left',
      headline: hl2,
      typographyPresetId: 'yellow_dark_shadow',
      colorPalette: ['#FFDE00', '#FFFFFF', '#000000', '#DC2626'],
      imagePrompt: `Viral YouTube thumbnail background, high-contrast dynamic composition, expressive single solo subject on the right side reacting with shock, vibrant rim lighting, completely clean dark atmospheric negative space on the left 45% for huge typography, solo individual only, absolutely no duplicate people, no cloned faces, 8k photorealistic, completely text-free, no letters, no watermark`,
      rationale: 'مصمم لتحقيق أعلى معدل نقر للظهور (CTR) على تطبيق الجوال بمجرد التمرير',
    },
    {
      id: 'concept_modern_clean',
      title: '٣. تقني عصري وأنيق (Clean Modern)',
      description: 'تصميم نظيف ومستقبلي مع توهج نيون سماوي وتنسيق هندسي مريح للعين',
      styleCategory: styleCategory === 'business' ? 'business' : 'technology',
      composition: 'subject_right_text_left',
      headline: hl3,
      typographyPresetId: styleCategory === 'business' ? 'white_yellow_mixed' : 'neon_glow',
      colorPalette: ['#00F0FF', '#0284C7', '#FFFFFF', '#0F172A'],
      imagePrompt: `Ultra-clean modern professional thumbnail background, ${subjectPrompt}, sleek futuristic studio atmosphere, soft cyan and cobalt blue volumetric rim light, spacious empty dark backdrop on the left 45% reserved for clean typography, solo single subject, 8k commercial photography, completely text-free, no words, no logos`,
      rationale: 'يعطي انطباعاً بالجودة العالية والمصداقية الاحترافية للمحتوى التعليمي والتقني',
    },
  ];
}

function getArtDirectionForCategory(
  category: ThumbnailStyleCategory,
  headline: string,
  secondaryText?: string
) {
  switch (category) {
    case 'gaming':
      return {
        styleCategory: category,
        headline,
        secondaryText,
        typographyPresetId: 'heavy_gaming_title',
        primaryColor: '#FF1155',
        accentColor: '#FFDE00',
        strokeColor: '#000000',
        strokeWidth: 5,
        glowColor: 'rgba(255, 0, 85, 0.5)',
        lightingIntensity: 0.7,
        composition: 'subject_right_text_left' as const,
        rationale: 'نمط ألعاب حاد ومكثف مع تباين قرمزي وتوهج نيون متوازن لجذب نقرات سريعة',
      };
    case 'technology':
      return {
        styleCategory: category,
        headline,
        secondaryText,
        typographyPresetId: 'neon_glow',
        primaryColor: '#00F0FF',
        accentColor: '#FFFFFF',
        strokeColor: '#000000',
        strokeWidth: 3,
        glowColor: 'rgba(0, 240, 255, 0.5)',
        lightingIntensity: 0.65,
        composition: 'subject_right_text_left' as const,
        rationale: 'طابع تقني مستقبلي مع توهج سماوي وإضاءة حادة تفصل النص عن الخلفية',
      };
    case 'business':
      return {
        styleCategory: category,
        headline,
        secondaryText,
        typographyPresetId: 'white_yellow_mixed',
        primaryColor: '#FFDE00',
        accentColor: '#FFFFFF',
        strokeColor: '#000000',
        strokeWidth: 4,
        glowColor: 'rgba(255, 215, 0, 0.45)',
        lightingIntensity: 0.6,
        composition: 'subject_right_text_left' as const,
        rationale: 'تدرج ذهبي وأبيض فاخر يعكس المصداقية والاحترافية مع تباين قوي',
      };
    case 'reaction':
      return {
        styleCategory: category,
        headline,
        secondaryText,
        typographyPresetId: 'bold_white_black_outline',
        primaryColor: '#FFFFFF',
        accentColor: '#FFDE00',
        strokeColor: '#000000',
        strokeWidth: 4,
        glowColor: 'rgba(255, 255, 255, 0.35)',
        lightingIntensity: 0.7,
        composition: 'subject_right_text_left' as const,
        rationale: 'عنوان صادم أبيض ناصع مع إطار أسود متزن لأعلى وضوح فوري',
      };
    case 'educational':
      return {
        styleCategory: category,
        headline,
        secondaryText,
        typographyPresetId: 'yellow_dark_shadow',
        primaryColor: '#FFDE00',
        accentColor: '#FFFFFF',
        strokeColor: '#000000',
        strokeWidth: 4,
        glowColor: 'rgba(0, 166, 251, 0.35)',
        lightingIntensity: 0.55,
        composition: 'subject_right_text_left' as const,
        rationale: 'أصفر كلاسيكي عالي القراءة وسهل الاستيعاب على شاشات الهواتف',
      };
    case 'cinematic':
    default:
      return {
        styleCategory: category,
        headline,
        secondaryText,
        typographyPresetId: 'cinematic_gradient',
        primaryColor: '#FFAA00',
        accentColor: '#FFFFFF',
        strokeColor: '#080200',
        strokeWidth: 4,
        glowColor: 'rgba(255, 120, 0, 0.45)',
        lightingIntensity: 0.65,
        composition: 'subject_right_text_left' as const,
        rationale: 'تدرج ناري سينمائي مع تباين درامي وعمق ثلاثي الأبعاد',
      };
  }
}

/**
 * Intelligent rule-based contextual extractor used as resilient fallback
 * when DeepSeek API is unreachable or not configured.
 */
function generateContextualBriefFallback(
  projectTitle: string,
  transcriptText: string,
  auditFeedback?: any
): { brief: ThumbnailCreativeBrief; headlines: string[] } {
  const cleanTitle = (projectTitle || 'فيديو جديد').replace(/["'#]/g, '').trim();
  const cleanTranscript = (transcriptText || '').trim();

  // Detect style category based on keywords
  let styleCategory: ThumbnailStyleCategory = 'cinematic';
  const lowerContent = (cleanTitle + ' ' + cleanTranscript).toLowerCase();

  if (lowerContent.includes('ai') || lowerContent.includes('ذكاء') || lowerContent.includes('تقني') || lowerContent.includes('برمجة')) {
    styleCategory = 'technology';
  } else if (lowerContent.includes('لعبة') || lowerContent.includes('game') || lowerContent.includes('تحدي')) {
    styleCategory = 'gaming';
  } else if (lowerContent.includes('مال') || lowerContent.includes('فلوس') || lowerContent.includes('بيزنس') || lowerContent.includes('أرباح')) {
    styleCategory = 'business';
  } else if (lowerContent.includes('كيف') || lowerContent.includes('شرح') || lowerContent.includes('تعلم') || lowerContent.includes('دليل')) {
    styleCategory = 'educational';
  } else if (lowerContent.includes('صدمة') || lowerContent.includes('سر') || lowerContent.includes('حقيقة') || lowerContent.includes('كارثة')) {
    styleCategory = 'reaction';
  }

  // Derive Punchy Arabic Headline Options (2 - 4 words max)
  let headlines: string[] = [];
  if (styleCategory === 'technology') {
    headlines = ['بدأ عصر جديد!', 'قبل فوات الأوان!', 'الذكاء الخارق وصل'];
  } else if (styleCategory === 'business') {
    headlines = ['السر وراء الملايين!', 'لا تكرر هذا الخطأ!', 'فرصة لن تتكرر'];
  } else if (styleCategory === 'gaming') {
    headlines = ['مستحيل أصدق!', 'أقوى مواجهة في التاريخ!', 'النهاية الصادمة'];
  } else if (styleCategory === 'educational') {
    headlines = ['الدليل الشامل!', 'كيف تغير كل شيء؟', 'أسهل طريقة للبدء'];
  } else {
    headlines = [
      cleanTitle.length > 20 ? cleanTitle.slice(0, 18) + '!' : cleanTitle + '!',
      'الصدمة الكبرى!',
      'الحقيقة الكاملة!',
    ];
  }

  const selectedHeadline = headlines[0];
  // NEVER invent arbitrary badges like "حصري 2026". Leave secondary text empty unless directly grounded.
  const suggestedSecondary = '';
  const visualHook = cleanTranscript
    ? 'لقطة معبرة مليئة بالدهشة والترقب تعكس روح الفيديو'
    : 'عنصر بصري قوي يجذب الانتباه مع إضاءة حادة';

  // Build clean text-free image prompt for FLUX.2 Klein 4B with strict single-subject & negative space rules
  let subjectPrompt = 'single solo individual looking intensely towards the camera with dramatic facial expression';
  if (styleCategory === 'technology') {
    subjectPrompt = 'single solo futuristic visionary human looking intensely, surrounded by subtle holographic blue rim light';
  } else if (styleCategory === 'business') {
    subjectPrompt = 'single solo confident successful entrepreneur in luxury dark studio with dramatic warm rim light';
  } else if (styleCategory === 'gaming') {
    subjectPrompt = 'single solo intense gamer streamer reacting with genuine shock under dramatic neon rim lighting';
  }

  const imagePrompt = `Epic YouTube thumbnail background artwork, ${subjectPrompt}, strictly positioned on the right third of the 16:9 frame, facing slightly toward the center, intense cinematic volumetric rim lighting, deep contrast shadows, completely clean dark atmospheric empty negative space on the left 45% of the canvas with no people and no objects, 8k resolution, high contrast, clean commercial photography, photorealistic, solo single subject only, absolutely no duplicate people, no cloned faces, no twin figures, no extra person, completely text-free, no text, no words, no letters, no typography, no watermark, no logo, no subtitles`;

  const artDirection = getArtDirectionForCategory(styleCategory, selectedHeadline, suggestedSecondary);
  const concepts = generateCreativeConcepts(cleanTitle, subjectPrompt, styleCategory, headlines);

  return {
    brief: {
      mainSubject: subjectPrompt,
      videoTopic: cleanTitle,
      targetAudience: 'جمهور اليوتيوب وصناع المحتوى والمهتمين بالموضوع',
      visualHook,
      suggestedHeadline: selectedHeadline,
      suggestedSecondaryText: suggestedSecondary,
      composition: 'subject_right_text_left',
      lightingMood: 'إضاءة نيون حادة وتباين لوني درامي (Volumetric Contrast)',
      colorPalette: [artDirection.primaryColor, artDirection.accentColor, '#0A0A0C'],
      styleCategory,
      imagePrompt,
      artDirection,
      concepts,
    },
    headlines,
  };
}

export async function POST(req: NextRequest) {
  let creditGuard: SynchronousCreditGuard | null = null;
  try {
    const body = await req.json();
    const { projectId, projectTitle = '', transcriptText = '', auditFeedback } = body || {};

    if (!projectId || typeof projectId !== 'string' || !projectId.trim()) {
      return NextResponse.json({ error: 'Missing projectId' }, { status: 400 });
    }

    // 1. Authenticate caller & verify project ownership BEFORE reserving credits or calling DeepSeek
    const auth = await authenticateAndAuthorizeSyncAiRequest(req, {
      projectId,
      requireProjectId: true,
    });
    if (!auth.ok) {
      return auth.response;
    }

    const deepseekKey = process.env.DEEPSEEK_API_KEY?.trim();

    // 2. Attempt OpenAI/DeepSeek analysis if configured and context is non-empty
    if (deepseekKey && (transcriptText || projectTitle)) {
      const requiredCredits = calculateOperationCredits('thumbnail_brief');
      const guardRes = await acquireSynchronousCreditGuard({
        userId: auth.userId,
        operation: 'thumbnail_brief',
        requiredCredits,
        referenceId: auth.projectId || null,
      });
      if (!guardRes.ok) {
        return guardRes.response;
      }
      creditGuard = guardRes.guard;

      try {
        const openai = new OpenAI({
          apiKey: deepseekKey,
          baseURL: 'https://api.deepseek.com/v1',
        });

        const promptContent = `You are an elite YouTube thumbnail creative director and art director specializing in high-CTR Arabic thumbnails (like MrBeast, Vox, and top Arabic creators).
Analyze the video title and transcript below:

Project Title: "${projectTitle}"
Transcript Sample:
"${transcriptText.slice(0, 2500)}"

Determine the complete visual art direction plan and return a strictly valid JSON response with this exact structure:
{
  "mainSubject": "Short description of the primary visual subject in English",
  "videoTopic": "Brief topic summary in Arabic",
  "targetAudience": "Target audience in Arabic",
  "visualHook": "Strongest emotional or curiosity hook in Arabic",
  "suggestedHeadline": "Ultra-punchy Arabic headline (2-4 words max, high visual impact, e.g. سر النجاح الأكبر! or مستحيل أصدق!)",
  "suggestedSecondaryText": "Optional secondary hook ONLY if directly grounded in video facts (e.g. 'بدون كود' or 'في 5 دقائق'). If not strictly grounded, return empty string ''",
  "headlineOptions": ["Option 1 (Curiosity/Shock)", "Option 2 (Direct hook)", "Option 3 (Bold statement)"],
  "composition": "subject_right_text_left",
  "styleCategory": "cinematic",
  "typographyPresetId": "bold_white_black_outline",
  "primaryColor": "#FFDE00",
  "accentColor": "#FFFFFF",
  "glowColor": "rgba(0, 166, 251, 0.6)",
  "lightingMood": "Lighting description in Arabic (e.g. إضاءة سينمائية دافئة مع تباين قوي)",
  "imagePrompt": "English prompt for FLUX: describe 16:9 cinematic thumbnail artwork with a SINGLE SOLO person on the right third of the frame, intense volumetric rim lighting, completely clean dark atmospheric empty negative space on the left 45% of the frame with no people and no objects, 8k, photorealistic, solo individual only, absolutely no duplicate people, no cloned faces, no extra people, no twin, completely text-free, no text, no words, no letters, no subtitles, no watermark"
}

Strict Rules:
1. styleCategory MUST be one of: "cinematic", "technology", "gaming", "dramatic_vlog", "educational", "reaction", "business".
2. typographyPresetId MUST match the styleCategory:
   - gaming -> "heavy_gaming_title"
   - technology -> "neon_glow"
   - business -> "white_yellow_mixed"
   - reaction -> "bold_white_black_outline"
   - educational -> "yellow_dark_shadow"
   - cinematic -> "cinematic_gradient"
3. NEVER invent fake badges, arbitrary years, or words like "حصري" or "جديد" unless present in the video context. If no secondary text is justified, return "".
4. Always enforce SINGLE SOLO SUBJECT on the right side. Never allow multiple people or duplicate faces.
5. The left 45% of the canvas must be completely empty, dark, atmospheric negative space reserved for Arabic headline typography.
6. The image generator must NOT generate text (completely text-free).
7. Output raw JSON only, no markdown backticks.`;

        const completion = await openai.chat.completions.create({
          model: 'deepseek-chat',
          messages: [{ role: 'user', content: promptContent }],
          temperature: 0.7,
          response_format: { type: 'json_object' },
        });

        const raw = completion.choices[0]?.message?.content;
        if (raw) {
          const parsed = JSON.parse(raw);
          const detectedCategory: ThumbnailStyleCategory =
            (parsed.styleCategory as ThumbnailStyleCategory) || 'cinematic';
          const headline = parsed.suggestedHeadline || 'الصدمة الكبرى!';
          const secondary = parsed.suggestedSecondaryText && parsed.suggestedSecondaryText !== 'حصري 2026'
            ? parsed.suggestedSecondaryText.trim()
            : '';

          const defaultArt = getArtDirectionForCategory(detectedCategory, headline, secondary);

          const artDirection = {
            styleCategory: detectedCategory,
            headline,
            secondaryText: secondary,
            typographyPresetId: parsed.typographyPresetId || defaultArt.typographyPresetId,
            primaryColor: parsed.primaryColor || defaultArt.primaryColor,
            accentColor: parsed.accentColor || defaultArt.accentColor,
            strokeColor: '#000000',
            strokeWidth: defaultArt.strokeWidth,
            glowColor: parsed.glowColor || defaultArt.glowColor,
            lightingIntensity: defaultArt.lightingIntensity,
            composition: (parsed.composition as CompositionLayout) || 'subject_right_text_left',
            rationale: defaultArt.rationale,
          };

          const cost = calculateDeepSeekCost(completion.usage);
          await creditGuard.settleVerifiedOnce(requiredCredits, {
            billingBasis: 'fixed_operation_credits',
            model: 'deepseek-chat',
            promptTokens: completion.usage?.prompt_tokens ?? 0,
            completionTokens: completion.usage?.completion_tokens ?? 0,
            totalTokens: completion.usage?.total_tokens ?? 0,
            observedCostUsd: cost.totalCost,
          });
          void recordAIUsage({
            userId: auth.userId,
            projectId: auth.projectId,
            operation: 'thumbnail_brief',
            model: 'deepseek-chat',
            usage: completion.usage,
          });

          return NextResponse.json({
            success: true,
            creativeBrief: {
              mainSubject: parsed.mainSubject || 'Expressive subject',
              videoTopic: parsed.videoTopic || projectTitle,
              targetAudience: parsed.targetAudience || 'جمهور عام',
              visualHook: parsed.visualHook || 'عنصر تشويق قوي',
              suggestedHeadline: headline,
              suggestedSecondaryText: secondary,
              composition: (parsed.composition as CompositionLayout) || 'subject_right_text_left',
              lightingMood: parsed.lightingMood || 'إضاءة سينمائية درامية مع تباين فائق',
              colorPalette: [artDirection.primaryColor, artDirection.accentColor, '#0A0A0C'],
              styleCategory: detectedCategory,
              imagePrompt:
                parsed.imagePrompt ||
                'Cinematic YouTube thumbnail background artwork, dramatic volumetric lighting, high contrast subject on the right, clean dark negative space on the left, 8k, photorealistic, no text, no words, no letters, no watermark',
              artDirection,
              concepts: generateCreativeConcepts(
                parsed.videoTopic || projectTitle,
                parsed.mainSubject || 'single solo individual looking intensely',
                detectedCategory,
                parsed.headlineOptions || [headline, 'الصدمة الكبرى!', 'قبل فوات الأوان!']
              ),
            },
            headlineOptions: parsed.headlineOptions || [
              headline,
              'الصدمة الكبرى!',
              'قبل فوات الأوان!',
            ],
            source: 'deepseek-intelligence',
          });
        }

        // Empty completion content -> release reservation before heuristic fallback
        await creditGuard.releaseOnce('deepseek_empty_fallback_to_heuristic');
      } catch (aiErr: any) {
        if (creditGuard && !creditGuard.isFinalized()) {
          await creditGuard.releaseOnce('deepseek_error_fallback_to_heuristic');
        }
        console.warn('[ThumbnailBrief] DeepSeek API call failed or timed out, falling back to analytical extractor:', aiErr.message);
      }
    }

    // Fallback: Resilient Analytical Heuristic Engine (zero paid provider usage)
    const { brief, headlines } = generateContextualBriefFallback(projectTitle, transcriptText, auditFeedback);

    return NextResponse.json({
      success: true,
      creativeBrief: brief,
      headlineOptions: headlines,
      source: 'contextual-heuristic-engine',
    });
  } catch (err: any) {
    if (creditGuard && !creditGuard.isFinalized()) {
      await creditGuard.releaseOnce(
        req.signal?.aborted ? 'request_cancelled' : 'thumbnail_brief_failed'
      );
    }
    console.error('[ThumbnailBrief] Handler error:', err);
    return NextResponse.json({ error: err.message || 'Internal error' }, { status: 500 });
  }
}
