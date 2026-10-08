import OpenAI from 'openai';
import { ILLMProvider, LLMMessage, LLMCompletionResult } from './ILLMProvider';

export class DeepSeekProvider implements ILLMProvider {
  private openai: OpenAI;
  private model: string;

  constructor() {
    const rawKey = process.env.DEEPSEEK_API_KEY || '';
    
    this.openai = new OpenAI({
      apiKey: rawKey,
      baseURL: "https://api.deepseek.com/v1" // Official OpenAI-compatible DeepSeek endpoint
    });
    this.model = process.env.DEEPSEEK_MODEL || 'deepseek-v4-pro';
  }

  async generateCompletionWithUsage(messages: LLMMessage[], jsonMode: boolean = false): Promise<LLMCompletionResult> {
    const rawKey = this.openai.apiKey || '';
    if (!rawKey || !rawKey.startsWith('sk-') || rawKey === 'dummy') {
      throw new Error('DEEPSEEK_API_KEY not configured or invalid.');
    }

    const attemptCompletion = async (): Promise<LLMCompletionResult> => {
      const response = await this.openai.chat.completions.create({
        model: this.model,
        messages: messages.map(m => ({
          role: m.role,
          content: m.content
        })),
        response_format: jsonMode ? { type: "json_object" } : undefined,
        temperature: 0.3,
      });

      return {
        content: response.choices[0]?.message?.content || '',
        usage: response.usage,
      };
    };

    try {
      const result = await attemptCompletion();
      if (jsonMode) {
        JSON.parse(result.content);
      }
      return result;
    } catch (error) {
      console.error("[DeepSeekProvider] First attempt failed:", error);
      console.log("[DeepSeekProvider] Retrying once...");
      
      try {
        const result = await attemptCompletion();
        if (jsonMode) {
          JSON.parse(result.content);
        }
        return result;
      } catch (retryError) {
        console.error("[DeepSeekProvider] Retry failed:", retryError);
        throw new Error("Failed to generate valid LLM completion after retry.");
      }
    }
  }

  async generateCompletion(messages: LLMMessage[], jsonMode: boolean = false): Promise<string> {
    const result = await this.generateCompletionWithUsage(messages, jsonMode);
    return result.content;
  }

  async generateStream(messages: LLMMessage[]): Promise<AsyncIterable<any>> {
    const stream = await this.openai.chat.completions.create({
      model: this.model,
      messages: messages.map(m => ({
        role: m.role,
        content: m.content
      })),
      temperature: 0.3,
      stream: true,
    });
    return stream;
  }
}
