/**
 * AI Core OS: Event Bus
 */

export type DomainEventType = 
  | 'PlannerStarted'
  | 'PlannerFinished'
  | 'PlannerFailed'
  | 'PlannerCancelled'
  | 'ArtifactCreated'
  | 'ArtifactApproved'
  | 'ArtifactRejected'
  | 'WorkflowStarted'
  | 'WorkflowFinished'
  | 'WorkflowCancelled';

export type DomainEvent = Readonly<{
  id: string;
  type: DomainEventType;
  timestamp: string;
  projectId: string;
  payload: Readonly<any>;
}>;

type EventHandler = (event: DomainEvent) => void | Promise<void>;

/**
 * Event Bus acting as the nervous system for AI Domain Events.
 * Event Sourcing pattern implies we can later replay these events.
 */
export class EventBus {
  private handlers: Map<DomainEventType, EventHandler[]> = new Map();

  public subscribe(type: DomainEventType, handler: EventHandler) {
    if (!this.handlers.has(type)) {
      this.handlers.set(type, []);
    }
    this.handlers.get(type)!.push(handler);
  }

  public async emit(type: DomainEventType, projectId: string, payload: any) {
    const event: DomainEvent = {
      id: crypto.randomUUID(),
      type,
      timestamp: new Date().toISOString(),
      projectId,
      payload
    };

    const typeHandlers = this.handlers.get(type) || [];
    
    // In a real production system, this could push to Kafka/Redis.
    // For now, it executes locally.
    await Promise.all(typeHandlers.map(handler => handler(event)));
    
    // Optional: Log every domain event
    console.log(`[EventBus] Emitted ${type} for Project ${projectId}`);
  }
}
