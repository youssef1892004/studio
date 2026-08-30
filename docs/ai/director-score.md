# Director Score & Holistic Video Evaluation

---

## 1. Score Dimensions

The `DirectorScore` is an explainable 8-dimensional evaluation grounded in transcript evidence:
1. **Hook**: Curiosity, clarity, relevance, speed-to-value.
2. **Clarity**: Viewer cognitive load and absence of unexplained jargon.
3. **Pacing**: Delivery rhythm and avoidance of dead air or rush.
4. **Value**: Density of practical insights and solutions.
5. **Retention**: Estimated viewer survival curve.
6. **Narrative Continuity**: Hook-to-Payoff fulfillment (`full`, `partial`, `unfulfilled`).
7. **CTA**: Alignment with content goals and friction-free action.
8. **Production Quality**: Overall aesthetic balance, sound restraint, and visual relevance.

---

## 2. Interface Contract

```typescript
export interface DirectorScore {
  hook: number;
  clarity: number;
  pacing: number;
  value: number;
  retention: number;
  narrativeContinuity: number;
  cta: number;
  productionQuality: number;
  overall: number;
}
```
