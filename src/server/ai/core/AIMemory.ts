/**
 * AI Core OS: AI Memory
 */

export type MemoryNamespace = 
  | 'Brand'
  | 'Creator'
  | 'Motion'
  | 'Review'
  | 'Learning'
  | 'Writing'
  | 'Voice';

export type MemoryScope = 'Persistent' | 'Project' | 'Session';

export interface MemoryRecord {
  id: string;
  namespace: MemoryNamespace;
  scope: MemoryScope;
  key: string;
  value: any;
  createdAt: string;
}

/**
 * AI Memory System.
 * Planners never read databases directly; they query memory namespaces.
 */
export class AIMemory {
  // In a real system, this would abstract over Redis/Postgres/Project State
  private records: MemoryRecord[] = [];

  public async getMemory(namespace: MemoryNamespace, scope: MemoryScope): Promise<MemoryRecord[]> {
    return this.records.filter(r => r.namespace === namespace && r.scope === scope);
  }

  public async setMemory(namespace: MemoryNamespace, scope: MemoryScope, key: string, value: any): Promise<void> {
    const record: MemoryRecord = {
      id: crypto.randomUUID(),
      namespace,
      scope,
      key,
      value,
      createdAt: new Date().toISOString()
    };
    
    // Replace existing key if it exists
    this.records = this.records.filter(r => !(r.namespace === namespace && r.scope === scope && r.key === key));
    this.records.push(record);
  }

  /**
   * 'Learning' namespace analyzes 'Review' history to deduce preferences.
   * This is a stub for future Phase E (Smart Learning).
   */
  public async extractLearnedPreferences(projectId: string): Promise<any> {
    // Stub
    return {};
  }
}
