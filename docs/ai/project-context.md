# Muejam AI — Project Context Model

This document specifies the structured identity and creative profile maintained for each project in **Muejam Studio**.

---

## 1. Context Hierarchy

```mermaid
graph TD
    P[Project: Name & Description] --> C[ProjectAIContext]
    C --> CR[Creator Profile: Language, Dialect, Tone]
    C --> AU[Audience Profile: Knowledge Level, Jargon Tolerance]
    C --> ED[Editorial Preferences: Pacing, Density]
    C --> VL[Visual Language: Colors, Typography, Safe Zones]
    C --> AM[Active Project Memories]
```

---

## 2. Inferred vs Explicit Context

- **Inferred Context**: Context derived from project descriptions (e.g. "DevOps for beginners") is initially assigned confidence `0.55 - 0.70`.
- **Explicit Creator Choices**: Direct creator selections (e.g. setting dialect to Egyptian or applying a specific recommendation) are upgraded to confidence `0.85 - 1.0` and supersede older inferences.
