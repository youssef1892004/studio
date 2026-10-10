# Muejam AI — Timeline Decisions & Action Contracts

This document specifies the structure of timeline editorial recommendations and their execution mapping.

---

## 1. Editorial Decision Contract

```typescript
interface EditorialDecision {
  sourceSegmentId: string;
  timestamp: number;
  duration: number;
  triggerPhrase: string;
  transcriptEvidence: string;
  semanticReason: string;
  visual?: VisualSuggestion;
  audio?: AudioSuggestion;
  motion?: MotionSuggestion;
  textOverlay?: TextOverlaySuggestion;
  expectedImpact: 'clarity' | 'retention' | 'emphasis' | 'proof';
  confidence: number;
}
```

---

## 2. Density Modes

- `minimal`: Highlights only the 2-3 most critical takeaway moments.
- `balanced` (Default): Paces editorial decisions every 8-15 seconds where semantic reinforcement is strongest.
- `dynamic`: High-density visual pacing suitable for fast-cut social shorts (TikTok/Reels).
