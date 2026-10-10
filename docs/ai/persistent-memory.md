# Muejam AI — Persistent Project Memory

This document describes the structured, project-scoped memory store that enables Muejam AI to retain long-term intelligence across multiple video edits.

---

## 1. Memory Item Schema (`ProjectAIMemoryItem`)

```typescript
interface ProjectAIMemoryItem {
  id: string;
  projectId: string;
  category: MemoryCategory;
  key: string;
  value: any;
  source: 'creator_explicit' | 'creator_accepted_decision' | 'creator_rejected_decision' | 'repeated_feedback' | 'ai_inference';
  confidence: number; // 0.0 - 1.0
  evidence: string;
  createdAt: string;
  updatedAt: string;
  lastUsedAt?: string;
  supersedes?: string;
  status: 'active' | 'deprecated' | 'rejected' | 'superseded';
}
```

---

## 2. Memory Categories

- `project_identity`: Core thematic focus and brand voice.
- `dialect`: Confirmed speaker dialect (e.g. `egyptian`).
- `audience`: Target viewer knowledge level and jargon tolerance.
- `forbidden_pattern`: Repeatedly rejected effects (e.g. excessive whoosh transitions).
- `successful_pattern`: Regularly accepted edits (e.g. animated charts for statistics).
- `cta_preference`: High-converting call-to-action styles.
