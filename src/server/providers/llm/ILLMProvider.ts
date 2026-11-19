export interface LLMMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LLMCompletionOptions {
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  model?: string;
  deferJsonValidation?: boolean;
  signal?: AbortSignal;
}

export interface LLMCompletionResult {
  content: string;
  usage?: any;
  model?: string;
  requestedModel?: string;
  returnedModel?: string;
  provider?: string;
  latencyMs?: number;
  finishReason?: string | null;
}

export interface ILLMProvider {
  /**
   * Generates a completion from the LLM based on messages.
   * Expects a JSON structure back if jsonMode is true.
   */
  generateCompletion(
    messages: LLMMessage[],
    jsonMode?: boolean,
    options?: LLMCompletionOptions
  ): Promise<string>;
  generateCompletionWithUsage?(
    messages: LLMMessage[],
    jsonMode?: boolean,
    options?: LLMCompletionOptions
  ): Promise<LLMCompletionResult>;
  generateStream?(messages: LLMMessage[]): Promise<AsyncIterable<any>>;
}
