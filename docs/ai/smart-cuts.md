# Smart Cut Intelligence & Pacing Restraint

---

## 1. Core Principles

Smart Cut Intelligence in Muejam AI Content Director 4.2 does **not** blindly strip out all silences.
It distinguishes between:
- **Destructive Pauses**: Dead air, hesitation, verbal clutter (`filler_words`, `repeated_phrase`, `false_start`).
- **Constructive Pauses**: Emotional pauses, dramatic pauses, audience absorption moments, emphasis timing.

---

## 2. Decision Contract

```typescript
export interface SmartCutDecision {
  sourceSegmentId: string;
  startTime: number;
  endTime: number;
  decision: 'CUT' | 'KEEP' | 'SHORTEN' | 'NO_EDIT_REQUIRED';
  transcriptEvidence: string;
  cutReason: 'filler_words' | 'repeated_phrase' | 'false_start' | 'dead_air' | 'verbal_clutter';
  durationSaved: number;
  riskLevel: 'low' | 'medium' | 'high';
  confidence: number;
}
```
