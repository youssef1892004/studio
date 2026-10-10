# Muejam Studio — Prompt Architecture & Contracts

This document specifies the system prompts, role definitions, constraints, and contracts across the AI planner hierarchy.

---

## 1. Prompt Hierarchy & Principles

- **No Generic Instructions**: Avoid vague guidelines (e.g. "make it engaging"). Instead, prompts enforce measurable rules (e.g. "Hook must be within first 3 seconds; CTA must declare single direct action").
- **Strict JSON Output Contracts**: All planners enforce `response_format: { type: "json_object" }` and validate against TypeScript interface schemas.
- **Language & RTL Grounding**: For Arabic (`ar`), fonts default to Cairo/Tajawal with RTL safe zone padding. For English (`en`), fonts default to Inter with LTR alignment.

---

## 2. Planner Contracts

| Planner | Input Context | Output Artifact | Key Output Fields |
|---|---|---|---|
| `ContentAnalysis` | `transcript`, `platform`, `lang` | `contentAnalysis` | `topic`, `persona`, `intent`, `hook`, `cta`, `painPoints` |
| `ContentStrategy` | `contentAnalysis` | `contentStrategy` | `structure: { hook, problem, value, proof, cta }` |
| `CreativeBrief` | `contentAnalysis` | `creativeBrief` | `goal`, `audience`, `desiredOutcome`, `primaryCTA` |
| `CreativeStrategy` | `contentStrategy` | `creativeStrategy` | `visualStyle`, `motionStyle`, `narrativeStyle`, `emphasisStyle`|
| `VisualLanguage` | `creativeStrategy`, `lang` | `visualLanguage` | `tokens: { typography, colorTokens, safeZones, radius }` |
| `MotionPlanner` | `visualLanguage`, `transcript`| `motionPlan` | `decisions: [{ assetType, placement, animation, priority }]` |
