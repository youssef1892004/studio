import OpenAI from 'openai';
import { ILLMProvider, LLMMessage } from './ILLMProvider';

export class DeepSeekProvider implements ILLMProvider {
  private openai: OpenAI;
  private model: string;

  constructor() {
    const rawKey = process.env.GHAYMAH_GENAI_API_KEY || '';
    // Ensure the key starts with 'Bearer ' for the custom endpoint
    const authHeader = rawKey.startsWith('Bearer ') ? rawKey : `Bearer ${rawKey}`;
    
    this.openai = new OpenAI({
      apiKey: rawKey,
      baseURL: "https://genai.ghaymah.systems/v1", // Standard OpenAI path
      defaultHeaders: {
        Authorization: authHeader
      }
    });
    this.model = process.env.GHAYMAH_GENAI_MODEL || 'DeepSeek-V3-0324';
  }

  async generateCompletion(messages: LLMMessage[], jsonMode: boolean = false): Promise<string> {
    const attemptCompletion = async (): Promise<string> => {
      const response = await this.openai.chat.completions.create({
        model: this.model,
        messages: messages.map(m => ({
          role: m.role,
          content: m.content
        })),
        response_format: jsonMode ? { type: "json_object" } : undefined,
        temperature: 0.3,
      });

      return response.choices[0]?.message?.content || '';
    };

    try {
      const result = await attemptCompletion();
      
      // If JSON mode, try parsing to ensure it's valid JSON.
      // If it fails, throw an error to trigger the retry.
      if (jsonMode) {
        JSON.parse(result);
      }
      return result;
      
    } catch (error) {
      console.error("[DeepSeekProvider] First attempt failed:", error);
      console.log("[DeepSeekProvider] Retrying once...");
      
      try {
        // One-time retry
        const result = await attemptCompletion();
        if (jsonMode) {
          JSON.parse(result);
        }
        return result;
      } catch (retryError) {
        console.error("[DeepSeekProvider] Retry failed:", retryError);
        throw new Error("Failed to generate valid LLM completion after retry.");
      }
    }
  }
}
