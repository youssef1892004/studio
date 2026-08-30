# Muejam Studio — AI Failure Modes & Mitigation

This document details known failure modes, adversarial inputs, edge cases, and automated recovery behaviors.

---

## 1. Adversarial & Edge Case Matrix

| Edge Case / Failure Mode | Risk | Mitigation / Handling |
|---|---|---|
| **Empty or Minimal Transcript (< 10 words)** | LLM generates empty JSON or fails | Fallback to default introductory video structure with standard hook. |
| **Very Long Transcript (> 50,000 chars)** | Token limit exhaustion | Transcript chunking / summarization before planner ingestion. |
| **Mixed Arabic / English Technical Terms** | Layout distortion / bi-directional text clashing | Enforces Unicode bidirectional isolation (`dir="auto"`) and Cairo/Inter font stack. |
| **Track Collisions (2 elements at same timestamp)** | Overlapping visual elements | [`LayoutEngine.ts`](../../src/server/ai/timeline/LayoutEngine.ts) detects collision and moves lower-priority item to `_Secondary` layer. |
| **Content With No Obvious Hook** | Weak opening | `ContentAnalysisPlanner` formulates an engaging question based on keywords. |
| **Provider API Timeout (DeepSeek 504)** | Hanging request | Pre-flight credit reservation is automatically released in route `catch` block. |
