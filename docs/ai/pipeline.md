# Muejam Studio — AI Pipeline Architecture

This document describes the multi-stage AI Director pipeline that transforms raw audio/video transcripts into rich, animated video projects.

---

## 1. End-to-End Pipeline Dataflow

```mermaid
graph TD
    A[User Input & Project Media] --> B[AudioExtractor / FFmpeg]
    B --> C[Whisper / RunPod / Kimi]
    C --> D[Timestamped Transcript & Knowledge Graph]
    D --> E[1. ContentAnalysisPlanner]
    E --> F[2. ContentStrategyPlanner]
    F --> G[3. CreativeBriefPlanner]
    G --> H[4. CreativeStrategyPlanner]
    H --> I[5. VisualLanguagePlanner]
    I --> J[6. MotionPlanner]
    J --> K[ExecutionEngine]
    K --> L[LayoutEngine & Collision Resolution]
    L --> M[TimelineMaterializer]
    M --> N[Final Materialized Studio UI & Video Player]
```

---

## 2. Planner Responsibilities

1. **ContentAnalysisPlanner**: Extracts semantic topic, target persona, intent (`educational`, `promotional`, `storytelling`), emotion, pain points, hook, and CTA.
2. **ContentStrategyPlanner**: Structures the video into narrative beats (Hook → Problem → Value → Proof → CTA).
3. **CreativeBriefPlanner**: Establishes project objectives, audience, and risk boundaries.
4. **CreativeStrategyPlanner**: Selects overarching visual style, motion pace, and emphasis tactics.
5. **VisualLanguagePlanner**: Grounded in [`src/server/ai/design-tokens.ts`](../../src/server/ai/design-tokens.ts), maps styles to concrete typography sizes, color tokens, and safe margin reservations.
6. **MotionPlanner & LayoutEngine**: Plans exact timeline placements, checks safe zone boundaries, and resolves track/layer collisions.
