# Muejam AI — Memory Lifecycle & Feedback Learning Loop

This document specifies how creator actions (`Apply`, `Ignore`, `Reject`, `Edit`) adapt persistent AI memory with confidence accumulation.

---

## 1. Feedback Loop Architecture

```mermaid
graph TD
    Audit[Content Audit 3.0] --> Rec[Editorial Recommendation Card]
    Rec --> UserChoice{Creator Feedback}
    UserChoice -->|Apply| S[successful_pattern: Confidence +0.10]
    UserChoice -->|Reject / Ignore| F[forbidden_pattern: Confidence +0.15]
    UserChoice -->|Edit| E[creator_preference: Supersedes Old Rule]
    S --> Mem[(Persistent Project AI Memory)]
    F --> Mem
    E --> Mem
    Mem --> NextAudit[Next Video Audit: Loads Filtered Memory]
```

---

## 2. Confidence Accumulation Model

- **Initial Rejection**: `confidence = 0.65`.
- **Second Rejection of Same Pattern**: `confidence = 0.80`.
- **Third Rejection**: `confidence = 0.95` (Pattern actively excluded from future prompts).
- **Explicit Preference Selection**: `confidence = 1.0` (Hard priority).
