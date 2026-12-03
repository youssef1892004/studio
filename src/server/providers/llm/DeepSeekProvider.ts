import OpenAI from 'openai';
import { ILLMProvider, LLMMessage, LLMCompletionResult, LLMCompletionOptions } from './ILLMProvider';

export class DeepSeekProvider implements ILLMProvider {
  private openai: OpenAI;
  private model: string;

  constructor() {
    const rawKey = process.env.DEEPSEEK_API_KEY || '';

    this.openai = new OpenAI({
      apiKey: rawKey,
      baseURL: "https://api.deepseek.com/v1", // Official OpenAI-compatible DeepSeek endpoint
      timeout: 25000, // Default 25s safety timeout for standard routes (overridable via options.timeoutMs)
      maxRetries: 0,
    });
    const configuredModel = process.env.DEEPSEEK_MODEL || 'deepseek-chat';
    this.model = configuredModel === 'deepseek-v4-pro' ? 'deepseek-chat' : configuredModel;
  }

  public getConfiguredModel(): string {
    return this.model;
  }

  async generateCompletionWithUsage(
    messages: LLMMessage[],
    jsonMode: boolean = false,
    options?: LLMCompletionOptions
  ): Promise<LLMCompletionResult> {
    if (options?.signal?.aborted) {
      const abortErr = new Error('JOB_CANCELLED');
      abortErr.name = 'AbortError';
      throw abortErr;
    }

    const rawKey = this.openai.apiKey || '';
    if (!rawKey || !rawKey.startsWith('sk-') || rawKey === 'dummy') {
      throw new Error('DEEPSEEK_API_KEY not configured or invalid.');
    }

    const activeModel = options?.model || this.model;
    const temperature = typeof options?.temperature === 'number' ? options.temperature : 0.3;

    const attemptCompletion = async (): Promise<LLMCompletionResult> => {
      if (options?.signal?.aborted) {
        const abortErr = new Error('JOB_CANCELLED');
        abortErr.name = 'AbortError';
        throw abortErr;
      }
      const startedAt = Date.now();
      const response = await this.openai.chat.completions.create(
        {
          model: activeModel,
          messages: messages.map((m) => ({
            role: m.role,
            content: m.content,
          })),
          response_format: jsonMode ? { type: "json_object" } : undefined,
          temperature,
          ...(typeof options?.maxTokens === 'number' ? { max_tokens: options.maxTokens } : {}),
        },
        options?.timeoutMs || options?.signal
          ? {
              ...(options?.timeoutMs ? { timeout: options.timeoutMs } : {}),
              ...(options?.signal ? { signal: options.signal } : {}),
            }
          : undefined
      );

      return {
        content: response.choices[0]?.message?.content || '',
        usage: response.usage,
        model: response.model || activeModel,
        requestedModel: activeModel,
        returnedModel: response.model || undefined,
        provider: 'deepseek',
        latencyMs: Date.now() - startedAt,
        finishReason: response.choices[0]?.finish_reason || null,
      };
    };

    if (options?.deferJsonValidation) {
      return await attemptCompletion();
    }

    try {
      const result = await attemptCompletion();
      if (jsonMode) {
        JSON.parse(result.content);
      }
      return result;
    } catch (error: any) {
      if (
        options?.signal?.aborted ||
        error?.name === 'AbortError' ||
        error?.name === 'APIUserAbortError' ||
        error?.message === 'JOB_CANCELLED'
      ) {
        throw error;
      }
      console.error("[DeepSeekProvider] First attempt failed:", error);
      console.log("[DeepSeekProvider] Retrying once...");

      try {
        const result = await attemptCompletion();
        if (jsonMode) {
          JSON.parse(result.content);
        }
        return result;
      } catch (retryError: any) {
        if (
          options?.signal?.aborted ||
          retryError?.name === 'AbortError' ||
          retryError?.name === 'APIUserAbortError' ||
          retryError?.message === 'JOB_CANCELLED'
        ) {
          throw retryError;
        }
        console.error("[DeepSeekProvider] Retry failed:", retryError);
        const detail = retryError instanceof Error ? retryError.message : String(retryError);
        throw new Error(`Failed to generate valid LLM completion after retry: ${detail}`);
      }
    }
  }

  async generateCompletion(
    messages: LLMMessage[],
    jsonMode: boolean = false,
    options?: LLMCompletionOptions
  ): Promise<string> {
    const result = await this.generateCompletionWithUsage(messages, jsonMode, options);
    return result.content;
  }

  async generateStream(messages: LLMMessage[]): Promise<AsyncIterable<any>> {
    const stream = await this.openai.chat.completions.create({
      model: this.model,
      messages: messages.map((m) => ({
        role: m.role,
        content: m.content,
      })),
      temperature: 0.3,
      stream: true,
    });
    return stream;
  }
}
