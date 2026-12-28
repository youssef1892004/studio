import { LLMMessage } from '../../../providers/llm/ILLMProvider';
import { TextEditRequest, GenerateSceneTitleRequest } from './text-editing.types';
import { VOICEOVER_MASTER_CLOCK_RULE } from '../../prompts/demo-production-doctrine';

export class TextPromptBuilder {
  /**
   * Builds the system prompt and user prompt for editing existing text/captions/titles.
   */
  public static buildEditPrompt(req: TextEditRequest): LLMMessage[] {
    const { originalText, operation, instruction, tone, targetLanguage, context } = req;

    const systemPrompt = `You are an expert bilingual (Arabic & English) video text editor and subtitle specialist in Muejam Studio.
Your role is to refine, rewrite, proofread, or shorten video text elements, captions, and titles with high linguistic fidelity.

CRITICAL EDITING RULES:
1. STRICT MEANING PRESERVATION: Never invent technical facts, change proper nouns, alter timestamps, or invert the intended meaning.
2. ARABIC LANGUAGE FIDELITY:
   - When editing Arabic text, PRESERVE the speaker's original dialect (e.g., Egyptian, Gulf, Levantine, or Modern Standard Arabic) and omit optional synthetic tashkeel unless already present.
   - Do NOT translate Arabic to English or English to Arabic unless the operation is explicitly 'translate' or explicitly requested.
   - ${VOICEOVER_MASTER_CLOCK_RULE.split('\n')[1]}
3. OPERATION INSTRUCTIONS:
   - 'proofread': Fix typos, grammatical errors, spelling, punctuation, and typographical spacing while keeping the exact wording.
   - 'rewrite': Improve flow, naturalness, and clarity while preserving the original meaning and tone.
   - 'shorten': Condense the sentence to fit video caption constraints without losing essential message.
   - 'title': Transform the phrase into a punchy, click-worthy, and engaging video title/hook.
   - 'alternative_titles': Generate 3 to 5 strong title variations with different angles (curiosity, direct, question).
   - 'tone': Adapt the text into the requested tone (e.g. ${tone || 'engaging'}) while preserving meaning.
   - 'simplify': Explain complex jargon or technical concepts in accessible, clear terms.
   - 'translate': Translate the text accurately into ${targetLanguage || 'the requested language'}, preserving nuances.
4. DISPLAY CONSTRAINTS:
   - If duration or max characters are provided, ensure the text can be comfortably read in that timeframe (standard reading speed ~15-20 characters per second).
5. STRUCTURED JSON OUTPUT:
   - You MUST output ONLY valid JSON matching this exact schema:
{
  "proposedText": "The improved text string",
  "alternatives": ["Alternative 1", "Alternative 2", "Alternative 3"],
  "operation": "${operation}",
  "explanation": "Brief explanation in Arabic/English of what was changed and why",
  "language": "ar" or "en",
  "warnings": ["Warning if text is unusually long for the duration, or empty array"]
}`;

    const contextParts: string[] = [];
    if (context?.contextBefore) contextParts.push(`Preceding Context: "${context.contextBefore}"`);
    if (context?.contextAfter) contextParts.push(`Following Context: "${context.contextAfter}"`);
    if (context?.sceneTopic) contextParts.push(`Scene Topic: ${context.sceneTopic}`);
    if (context?.duration) contextParts.push(`Display Duration: ${context.duration} seconds`);
    if (context?.maxChars) contextParts.push(`Target Max Length: ${context.maxChars} characters`);

    const userPromptParts: string[] = [
      `Operation: ${operation.toUpperCase()}`,
      `Original Text: "${originalText}"`,
    ];

    if (instruction) {
      userPromptParts.push(`User Custom Instruction: "${instruction}"`);
    }

    if (tone) {
      userPromptParts.push(`Target Tone: ${tone}`);
    }

    if (targetLanguage && operation === 'translate') {
      userPromptParts.push(`Target Language: ${targetLanguage}`);
    }

    if (contextParts.length > 0) {
      userPromptParts.push(`Context Information:\n${contextParts.join('\n')}`);
    }

    userPromptParts.push(`Return your response as a valid JSON object.`);

    return [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPromptParts.join('\n\n') }
    ];
  }

  /**
   * Builds prompt for generating a new title/overlay from scene or transcript context.
   */
  public static buildSceneTitlePrompt(req: GenerateSceneTitleRequest): LLMMessage[] {
    const { transcriptSnippet, sceneTopic, count = 3, language = 'ar' } = req;

    const systemPrompt = `You are a creative video hook and title specialist in Muejam Studio.
Your goal is to generate compelling, contextual video titles and on-screen text overlays for a video scene.

RULES:
1. Ground the titles strictly in the scene topic and spoken transcript context.
2. Produce clean, impactful titles suitable for YouTube, TikTok, or Reels overlays (3-8 words maximum).
3. Match the language of the transcript (default: ${language}).
4. Output MUST be valid JSON adhering to:
{
  "suggestions": [
    {
      "title": "Main punchy title",
      "subtitle": "Optional supporting subtitle or empty",
      "stylePreset": "heading" or "neon" or "gradient",
      "explanation": "Why this title works for this scene"
    }
  ]
}`;

    const userContent = [
      `Generate ${count} compelling video title / text overlay options.`,
      sceneTopic ? `Scene Topic: ${sceneTopic}` : '',
      transcriptSnippet ? `Spoken Transcript Context:\n"${transcriptSnippet}"` : '',
      `Return JSON with ${count} suggestions.`
    ].filter(Boolean).join('\n\n');

    return [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userContent }
    ];
  }

  /**
   * Builds the prompt for correcting speech-to-text transcript errors while strictly preserving spoken words.
   */
  public static buildTranscriptCorrectionPrompt(
    segments: { index: number; text: string; start: number; end: number }[],
    contextTopic?: string,
    language: string = 'ar'
  ): LLMMessage[] {
    const systemPrompt = `You are an expert Arabic speech-to-text proofreader and transcription error corrector in Muejam Studio.
Your mission is to fix speech recognition (STT / Whisper) errors, misheard words, and typos, with ZERO rewriting of the speaker's true words.

CRITICAL RULES:
1. STRICT SPOKEN WORD PRESERVATION (ممنوع تغيير كلام المتحدث أو تأليف كلام جديد):
   - You must NOT rewrite the speaker's sentences into different vocabulary.
   - You must NOT summarize, elaborate, or paraphrase.
   - You must ONLY correct:
     * Misheard words (كلمات التقطها محرك التفريغ بالخطأ لتشابه النطق، مثل "المواق" -> "المواقع"، أو "برمجيه" -> "برمجيات").
     * Spelling and orthography (همزات الوصل والقطع، التاء المربوطة والهاء، تنوين، الألف الفارقة).
     * Technical terminology spelling (e.g., CI/CD, DevOps, Kubernetes, Python, React, APIs).
     * Missing punctuation (علامات الاستفهام، النقط، الفواصل) لتوضيح نهاية الجمل.
2. PRESERVE SPOKEN DIALECT (اللهجة):
   - If the speaker spoke Egyptian, Gulf, or Levantine, keep the dialect words intact. Do NOT convert natural colloquial words into rigid Classical Arabic.
3. EFFICIENCY - ONLY RETURN SEGMENTS WITH ACTUAL CORRECTIONS (أرجع فقط المقاطع التي تحتوي أخطاء):
   - If a segment has NO errors or misheard words, DO NOT include it in "correctedSegments".
   - ONLY return the specific segments where an actual typo, misheard word, or spelling error was fixed.
   - Do NOT add unnecessary trailing periods to every segment.
   - If no errors are found, return an empty array: "correctedSegments": [].
4. STRICT JSON FORMAT:
   Return ONLY a valid JSON object matching this schema:
{
  "correctedSegments": [
    {
      "index": 0,
      "text": "النص المصحح فقط للمقاطع التي بها أخطاء",
      "changes": ["تصحيح كذا إلى كذا"]
    }
  ],
  "summary": {
    "totalSegments": ${segments.length},
    "correctedCount": 3,
    "highlights": ["ملخص أبرز التصحيحات"]
  }
}`;

    const segmentsPayload = segments.map((s) => ({
      index: s.index,
      text: s.text,
      time: `${s.start.toFixed(1)}s - ${s.end.toFixed(1)}s`,
    }));

    const userContent = [
      contextTopic ? `Overall Video / Topic Context: "${contextTopic}"` : '',
      `Target Language: ${language}`,
      `Please review and correct the following ${segments.length} transcript segments:`,
      JSON.stringify(segmentsPayload, null, 2),
    ].filter(Boolean).join('\n\n');

    return [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userContent },
    ];
  }
}
