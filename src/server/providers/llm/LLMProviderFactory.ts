import { ILLMProvider } from './ILLMProvider';
import { DeepSeekProvider } from './DeepSeekProvider';

export class LLMProviderFactory {
  static getProvider(): ILLMProvider {
    // In the future, we can switch providers based on env vars
    return new DeepSeekProvider();
  }
}
