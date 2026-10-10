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
  | 'WorkflowCancelled'
  | 'MotionAssetsGenerationStarted'
  | 'MotionAssetResolved'
  | 'MotionAssetFallbackUsed'
  | 'MotionAssetsGenerated'
  | 'MotionAssetsFailed'
  | 'TimelinePlanningStarted'
  | 'TimelineItemPlanned'
  | 'TimelineConflictDetected'
  | 'TimelinePlanningCompleted'
  | 'TimelinePlanningFailed'
  | 'TimelineMaterializationStarted'
  | 'TimelineTrackCreated'
  | 'TimelineItemCreated'
  | 'TimelineMaterializationCompleted'
  | 'TimelineMaterializationFailed';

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
  private static instance: EventBus;
  private handlers: Map<DomainEventType, EventHandler[]> = new Map();

  public static getInstance(): EventBus {
    if (!EventBus.instance) {
      EventBus.instance = new EventBus();
    }
    return EventBus.instance;
  }

  public subscribe(type: DomainEventType, handler: EventHandler) {
    if (!this.handlers.has(type)) {
      this.handlers.set(type, []);
    }
    this.handlers.get(type)!.push(handler);
  }

  public async emit(typeOrEvent: DomainEventType | { type: DomainEventType; projectId: string; payload: any; timestamp?: string }, projectId?: string, payload?: any) {
    let type: DomainEventType;
    let projId: string;
    let eventPayload: any;

    if (typeof typeOrEvent === 'object') {
      type = typeOrEvent.type;
      projId = typeOrEvent.projectId;
      eventPayload = typeOrEvent.payload;
    } else {
      type = typeOrEvent;
      projId = projectId!;
      eventPayload = payload;
    }

    const event: DomainEvent = {
      id: crypto.randomUUID(),
      type,
      timestamp: new Date().toISOString(),
      projectId: projId,
      payload: eventPayload
    };

    const typeHandlers = this.handlers.get(type) || [];
    await Promise.all(typeHandlers.map(handler => handler(event)));
    console.log(`[EventBus] Emitted ${type} for Project ${projId}`);
  }
}
