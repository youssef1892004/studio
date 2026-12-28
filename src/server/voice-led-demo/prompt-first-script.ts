import type { ILLMProvider, LLMCompletionResult, LLMMessage } from '@/server/providers/llm/ILLMProvider';
import {
  formatProductProfileFacts,
  type ProductProfile,
} from '@/lib/voice-led-demo/products';
import {
  calculateDeepSeekCostUsdFromUsage,
  parsePromptFirstScriptCompletion,
  roundPromptFirstUsd,
  tryParseTolerantJsonObject,
  type ParsedPromptFirstScriptResult,
  type PromptFirstParsePath,
  type PromptFirstTargetLengthSec,
  type PromptFirstTone,
} from '@/lib/voice-led-demo/prompt-first';

export const PROMPT_FIRST_INITIAL_MAX_TOKENS = 2000;
export const PROMPT_FIRST_RETRY_MAX_TOKENS = PROMPT_FIRST_INITIAL_MAX_TOKENS * 2;

const PROMPT_FIRST_JSON_SCHEMA = `{
  "detectedLanguage": "ar" | "en",
  "detectedTone": "commercial_energetic" | "tech_saas" | "conversational" | "documentary_calm" | "corporate_authoritative",
  "suggestedTitle": "<3-6 word concise title>",
  "sentenceCount": <integer>,
  "unsupportedNotice": "<empty string or one concise line>",
  "scriptLines": ["<spoken sentence 1>", "<spoken sentence 2>", "..."]
}`;

export function buildPromptFirstScriptMessages(params: {
  readonly brief: string;
  readonly targetDurationSec: PromptFirstTargetLengthSec;
  readonly aspectRatio: '9:16' | '16:9' | '1:1';
  readonly language: 'ar' | 'en';
  readonly minWords: number;
  readonly maxWords: number;
  readonly targetSentences: number;
  readonly screenshotCount: number;
  readonly screenshotEvidenceText: string;
  readonly productProfile?: ProductProfile;
}): LLMMessage[] {
  const isZeroScreenshot = params.screenshotCount === 0;
  const productFactsBlock =
    params.productProfile && params.productProfile.source !== 'none'
      ? `\n\n${formatProductProfileFacts(params.productProfile)}`
      : `\n\nMODE: general_topic (no specific product profile detected — write a grounded general/awareness/educational script based ONLY on the user's brief and what is visibly described in the uploaded images. Do NOT invent any company, product name, price, plan, or UI button.)`;
  const systemPrompt = isZeroScreenshot
    ? `You are a grounded Commercial Video Scriptwriter inside Muejam Studio.
Your job is to write a crisp, engaging spoken voiceover script for a ${params.targetDurationSec}-second animated motion-graphics video directly from the user's creative brief.

RULES:
1. Write strictly in the brief's language (${params.language === 'ar' ? 'Arabic' : 'English'}) and match its tone (and dialect if Egyptian/Gulf Arabic is used in the brief).
2. Because no screenshots were uploaded, the video will be rendered as fully animated procedural motion-graphics scenes (kinetic typography, floating cards, animated gradients & particles). Do not reference "the screenshot" or fabricate fake UI buttons you cannot see.
3. Word & sentence budget for ${params.targetDurationSec} seconds at natural 1.0x narration pace:
   - Target ${params.minWords} to ${params.maxWords} total spoken words.
   - Produce ${params.targetSentences} concise, punchy spoken sentences in the "scriptLines" array (each sentence ends cleanly with punctuation).
   - Pure spoken narration text ONLY: NO scene labels, NO "---" dividers, NO [brackets], NO timestamps, NO speaker tags, NO markdown.
4. Classify "detectedTone" as exactly one of:
   ["commercial_energetic", "tech_saas", "conversational", "documentary_calm", "corporate_authoritative"].
5. Leave "unsupportedNotice" as "".

OUTPUT FORMAT (CRITICAL — return valid json only):
Respond with a single valid json object matching this exact schema (no markdown fences, no commentary outside json):
${PROMPT_FIRST_JSON_SCHEMA}`
    : `You are a grounded Commercial Video Scriptwriter inside Muejam Studio.
Your job is to inspect the user's creative brief AND the verified visual/OCR evidence from the uploaded screenshots, then produce a crisp spoken voiceover script for a ${params.targetDurationSec}-second video.

NON-NEGOTIABLE GROUNDING RULES:
1. NEVER invent product features, metrics, buttons, workflows, integrations, prices, or claims that are NOT visibly present in the uploaded screenshots' description, OCR text, or detected UI regions.
2. If the user's brief asks to show or claim something that NONE of the uploaded screenshots show, do NOT fabricate it in the script. Instead, write ONE short, honest sentence in "unsupportedNotice" (in the brief's language) stating clearly what the screenshots do not show and that the script covers what is visible. If everything requested is supported or general enough to fit the screenshots, return "".
3. Write the narration strictly in the brief's language (${params.language === 'ar' ? 'Arabic' : 'English'}) and match its tone (and dialect if Egyptian/Gulf Arabic is used in the brief).
4. Word & sentence budget for ${params.targetDurationSec} seconds at natural 1.0x narration pace:
   - Target ${params.minWords} to ${params.maxWords} total spoken words.
   - Produce ${params.targetSentences} concise, punchy spoken sentences in the "scriptLines" array (each sentence ends cleanly with punctuation).
   - Pure spoken narration text ONLY: NO scene labels, NO "---" dividers, NO [brackets], NO timestamps, NO speaker tags, NO markdown.
5. Classify "detectedTone" as exactly one of:
   ["commercial_energetic", "tech_saas", "conversational", "documentary_calm", "corporate_authoritative"].

OUTPUT FORMAT (CRITICAL — return valid json only):
Respond with a single valid json object matching this exact schema (no markdown fences, no commentary outside json):
${PROMPT_FIRST_JSON_SCHEMA}`;

  const userPrompt = `USER BRIEF (${params.targetDurationSec}s, aspect ${params.aspectRatio}):
"""
${params.brief}
"""

UPLOADED SCREENSHOTS (${params.screenshotCount}):
${params.screenshotEvidenceText}${productFactsBlock}

Return the json object only.`;

  return [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt },
  ];
}

export interface PromptFirstScriptGenerationResult {
  readonly parsed: ParsedPromptFirstScriptResult;
  readonly parsePath: PromptFirstParsePath;
  readonly attempts: number;
  readonly maxTokensPerAttempt: number[];
  readonly finishReason: string | null;
  readonly usage: {
    readonly calls: number;
    readonly promptTokens: number;
    readonly completionTokens: number;
    readonly cacheHitTokens: number;
    readonly costUsd: number;
    readonly model: string;
  };
}

/**
 * Invokes the LLM in strict JSON mode (response_format: { type: "json_object" }) with
 * deferJsonValidation=true so retries are controlled here:
 *   1. Direct / fenced / first-{-to-last-} JSON parse.
 *   2. On finish_reason === 'length', retry once with double max_tokens.
 *   3. On invalid JSON, perform ONE repair call ("Convert this to valid JSON matching the schema. Output JSON only.").
 *   4. Only if repair fails, fall back to cleaned raw text (logging the first 500 chars).
 */
export async function generatePromptFirstScriptWithRetry(params: {
  readonly llm: ILLMProvider;
  readonly messages: LLMMessage[];
  readonly brief: string;
  readonly heuristicLanguage: 'ar' | 'en';
  readonly heuristicTone: PromptFirstTone;
  readonly initialMaxTokens?: number;
}): Promise<PromptFirstScriptGenerationResult> {
  const firstBudget = Math.max(1500, params.initialMaxTokens ?? PROMPT_FIRST_INITIAL_MAX_TOKENS);
  const maxTokensPerAttempt: number[] = [];

  const invoke = async (
    msgs: LLMMessage[],
    maxTokens: number,
    timeoutMs: number
  ): Promise<LLMCompletionResult> => {
    maxTokensPerAttempt.push(maxTokens);
    if (params.llm.generateCompletionWithUsage) {
      return params.llm.generateCompletionWithUsage(msgs, true, {
        temperature: 0.35,
        maxTokens,
        timeoutMs,
        deferJsonValidation: true,
      });
    }
    const content = await params.llm.generateCompletion(msgs, true, {
      temperature: 0.35,
      maxTokens,
      timeoutMs,
      deferJsonValidation: true,
    });
    return {
      content,
      usage: null,
      model: process.env.DEEPSEEK_MODEL || 'deepseek-chat',
      finishReason: null,
    };
  };

  let totalPromptTokens = 0;
  let totalCompletionTokens = 0;
  let totalCacheHitTokens = 0;
  let totalCostUsd = 0;
  let calls = 0;

  const recordUsage = (res: LLMCompletionResult) => {
    calls += 1;
    totalPromptTokens += Number(res.usage?.prompt_tokens || 0);
    totalCompletionTokens += Number(res.usage?.completion_tokens || 0);
    totalCacheHitTokens += Number(res.usage?.prompt_cache_hit_tokens || 0);
    totalCostUsd = roundPromptFirstUsd(totalCostUsd + calculateDeepSeekCostUsdFromUsage(res.usage));
  };

  let completion = await invoke(params.messages, firstBudget, 45_000);
  recordUsage(completion);

  if (completion.finishReason === 'length') {
    const doubledBudget = firstBudget * 2;
    console.warn(
      `[prompt-first/prepare] LLM output hit finish_reason="length" at maxTokens=${firstBudget}; retrying once with maxTokens=${doubledBudget}.`
    );
    const retryCompletion = await invoke(params.messages, doubledBudget, 60_000);
    recordUsage(retryCompletion);
    if (
      String(retryCompletion.content || '').trim().length >= String(completion.content || '').trim().length ||
      retryCompletion.finishReason !== 'length'
    ) {
      if (String(retryCompletion.content || '').trim()) {
        completion = retryCompletion;
      }
    }
  }

  let parsed = parsePromptFirstScriptCompletion({
    rawContent: completion.content,
    finishReason: completion.finishReason ?? null,
    heuristicLanguage: params.heuristicLanguage,
    heuristicTone: params.heuristicTone,
    brief: params.brief,
  });
  let parsePath: PromptFirstParsePath = parsed.parsePath || 'raw_fallback';

  // If tolerant JSON parse failed, run ONE explicit JSON repair call before falling back to raw text
  if (parsePath === 'raw_fallback' || (parsed.degraded && parsePath !== 'meta_delimited')) {
    const tolerantCheck = tryParseTolerantJsonObject(completion.content);
    if (!tolerantCheck.parsed) {
      console.warn(
        `[prompt-first/prepare] Initial JSON parse failed (path=${parsePath}, finishReason=${completion.finishReason ?? 'null'}). Raw first 500 chars:`,
        String(completion.content || '').slice(0, 500)
      );
      try {
        const repairMessages: LLMMessage[] = [
          {
            role: 'system',
            content: `Convert this to valid JSON matching the schema. Output JSON only.\n\nSchema:\n${PROMPT_FIRST_JSON_SCHEMA}`,
          },
          {
            role: 'user',
            content: String(completion.content || ''),
          },
        ];
        const repairCompletion = await invoke(repairMessages, Math.max(firstBudget, 2000), 45_000);
        recordUsage(repairCompletion);
        const repairTolerant = tryParseTolerantJsonObject(repairCompletion.content);
        if (repairTolerant.parsed) {
          const repairParsed = parsePromptFirstScriptCompletion({
            rawContent: JSON.stringify(repairTolerant.parsed),
            finishReason: repairCompletion.finishReason ?? null,
            heuristicLanguage: params.heuristicLanguage,
            heuristicTone: params.heuristicTone,
            brief: params.brief,
          });
          if (repairParsed.scriptText) {
            parsed = { ...repairParsed, parsePath: 'repair_json', degraded: false, parseWarning: '' };
            parsePath = 'repair_json';
            completion = repairCompletion;
          }
        } else {
          console.error(
            `[prompt-first/prepare] Repair JSON call also failed (finishReason=${repairCompletion.finishReason ?? 'null'}). Repair raw first 500 chars:`,
            String(repairCompletion.content || '').slice(0, 500)
          );
        }
      } catch (repairErr: unknown) {
        const msg = repairErr instanceof Error ? repairErr.message : String(repairErr);
        console.error('[prompt-first/prepare] Repair JSON call threw:', msg);
      }
    }
  }

  console.log(
    `[prompt-first/prepare] Script parsePath=${parsePath} attempts=${calls} finishReason=${completion.finishReason ?? 'null'} sentences=${parsed.sentenceCount} degraded=${parsed.degraded}`
  );
  if (parsePath === 'raw_fallback') {
    console.warn(
      '[prompt-first/prepare] Falling back to raw editable script. First 500 chars:',
      String(completion.content || '').slice(0, 500)
    );
  }

  if (!parsed.scriptText) {
    throw new Error('LLM returned an empty narration script.');
  }

  return {
    parsed,
    parsePath,
    attempts: calls,
    maxTokensPerAttempt,
    finishReason: completion.finishReason ?? null,
    usage: {
      calls,
      promptTokens: totalPromptTokens,
      completionTokens: totalCompletionTokens,
      cacheHitTokens: totalCacheHitTokens,
      costUsd: totalCostUsd,
      model: completion.returnedModel || completion.model || 'deepseek-chat',
    },
  };
}
