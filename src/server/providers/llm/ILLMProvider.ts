export interface LLMMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LLMCompletionResult {
  content: string;
  usage?: any;
}

export interface ILLMProvider {
  /**
   * Generates a completion from the LLM based on messages.
   * Expects a JSON structure back if jsonMode is true.
   */
  generateCompletion(messages: LLMMessage[], jsonMode?: boolean): Promise<string>;
  generateCompletionWithUsage?(messages: LLMMessage[], jsonMode?: boolean): Promise<LLMCompletionResult>;
  generateStream?(messages: LLMMessage[]): Promise<AsyncIterable<any>>;
}
