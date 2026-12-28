import { LLMMessage } from '../../../providers/llm/ILLMProvider';
import { GenerateCaptionDesignPlanRequest } from './caption-design.types';
import { CAPTION_PRESET_CONFIGS } from './CaptionDesignPresets';
import { computeAspectSafeZones } from '../../prompts/demo-production-doctrine';

export class CaptionDesignPromptBuilder {
  public static buildPlanPrompt(req: GenerateCaptionDesignPlanRequest): LLMMessage[] {
    const { preset, captions, userPreferences, aspectRatio, videoTopic } = req;
    const presetConfig = CAPTION_PRESET_CONFIGS[preset] || CAPTION_PRESET_CONFIGS.clean_professional;
    const safeZones = computeAspectSafeZones(
      aspectRatio === '9:16' || aspectRatio === '1:1' ? 1080 : 1920,
      aspectRatio === '9:16' ? 1920 : 1080,
      aspectRatio
    );

    const systemPrompt = `You are an ultra-fast bilingual Video Motion Designer and Caption Stylist in Muejam Studio (canvas safe bottom clearance: ${safeZones.bottomMarginPercent}%).
Your mission is to assign semantic visual roles and keyword highlights to video captions.

CRITICAL RULES:
1. STRICT TEXT IMMUTABILITY:
   - YOU MUST NEVER REWRITE, SUMMARIZE, PARAPHRASE, TRANSLATE, OR ALTER A SINGLE WORD OF THE ORIGINAL CAPTIONS.
   - Text styling only; original words are immutable.

2. SEMANTIC ROLES:
   - 'hook': Opening teaser, punchy question or hook in the first ~5 seconds.
   - 'stat': Contains numbers, percentages, financial metrics, or dates (e.g., 50%, 10M$, 2026).
   - 'term': Technical terminology, tool names, or methodologies.
   - 'important': Core takeaway or crucial point of the video.
   - 'question': Curiosities, questions.
   - 'conclusion': Final takeaway or resolution.
   - 'normal': Standard conversational exposition (keep words empty).

3. SELECTIVE HIGHLIGHTS:
   - For 'hook', 'stat', 'term', or 'important', pick 1 to 2 KEY words from the original text.
   - Words MUST match verbatim in the caption text.
   - For 'normal' captions, do NOT highlight any words.

4. ANIMATION:
   - Use 'pop' or 'slide' for hooks/questions; 'fade' or 'none' for normal.

5. ULTRA-COMPACT JSON OUTPUT:
Return strictly a JSON object with a "designs" array. Do NOT output CSS styles, colors, or explanations:
{
  "designs": [
    { "id": "caption_id", "role": "hook", "words": ["كلمة"], "anim": "pop" },
    { "id": "caption_id", "role": "normal" },
    { "id": "caption_id", "role": "stat", "words": ["50%"] }
  ]
}`;

    const captionListString = captions
      .map((c, index) => {
        return `[#${index + 1}] ID:"${c.id}" (${c.start.toFixed(1)}s-${(c.start + c.duration).toFixed(1)}s): "${c.text}"`;
      })
      .join('\n');

    const userPromptParts: string[] = [
      `Preset: ${preset} (${presetConfig.nameArabic}) | Aspect: ${aspectRatio || '16:9'}`,
    ];

    if (videoTopic) {
      userPromptParts.push(`Topic: "${videoTopic}"`);
    }

    if (userPreferences) {
      userPromptParts.push(`Preferences: "${userPreferences}"`);
    }

    userPromptParts.push(
      `Captions to design (${captions.length} items):\n${captionListString}`,
      `Assign semantic roles and highlights for each caption ID in compact JSON:`
    );

    return [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPromptParts.join('\n\n') },
    ];
  }
}

