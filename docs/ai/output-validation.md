# Muejam Studio — AI Output Validation & Normalization

This document details the boundary validation and deterministic normalization applied to all LLM responses before execution.

---

## 1. Boundary Pipeline

```mermaid
graph LR
    LLM[Raw LLM JSON String] --> Parser[JSON.parse() Safe Wrapper]
    Parser --> Validator[Schema Validator validate()]
    Validator --> Normalizer[Deterministic Normalizer normalize()]
    Normalizer --> Engine[ExecutionEngine & LayoutEngine]
```

---

## 2. Normalization & Fallback Rules

- **Malformed JSON**: Caught in try/catch block with fallback to deterministic domain object (e.g. standard educational structure).
- **Invalid Enum Values**: If LLM returns an unsupported intent (e.g. `'funny'`), it is normalized to the closest canonical value (`'entertainment'` or `'educational'`).
- **Coordinate Clamping**: Coordinates outside `[0, 100]` are automatically clamped within the respective `DESIGN_SAFE_ZONES`.
- **Negative / Zero Durations**: Automatically clamped to a minimum duration of 1.0 second.
