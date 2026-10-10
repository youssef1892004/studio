# Muejam AI Content Director 3.0 — Documentation Index

Welcome to the comprehensive technical documentation for **Muejam AI Content Director 3.0**: Context-Aware, Persistent, Timeline-Aware Video Intelligence.

---

## 1. System Architecture & Context

- [**AI Director Pipeline**](pipeline.md): Complete dataflow from raw video to persistent memory and timeline actions.
- [**Prompt Architecture & Contracts**](prompt-architecture.md): Hierarchical prompt design, strict JSON contracts, and non-negotiable invariants.
- [**Project Context Model**](project-context.md): Structure of project identity, creator profile, goals, and editorial density.
- [**Persistent AI Memory**](persistent-memory.md): Project-scoped memory storage, category taxonomy, and memory safety.
- [**Memory Lifecycle & Feedback Loop**](memory-lifecycle.md): Confidence accumulation, creator feedback loops, and superseding mechanics.

---

## 2. Creative Intelligence & Editorial Engine

- [**Dialect Detection & Preservation**](dialect-detection.md): Evidence-based dialect classification (Egyptian, Saudi, MSA, English, Mixed) and dialect preservation rules.
- [**Audience Understanding**](audience-analysis.md): Knowledge levels, jargon tolerance, and viewer comprehension scoring.
- [**Hook Analysis & Scoring Rubric**](hook-analysis.md): 5-part explainable rubric (Clarity, Curiosity, Relevance, Speed to Value, Naturalness).
- [**Visual Recommendations**](visual-recommendations.md): Semantic visual triggers (charts, diagrams, B-roll) grounded in Muejam primitives.
- [**Audio Recommendations**](audio-recommendations.md): Sound design, SFX volume bounds, and anti-overediting rules.
- [**Timeline Decisions & Action Contracts**](timeline-decisions.md): Exact segment mapping, editorial action contracts, and density modes.
- [**Dialect-Preserving Script Rewrite**](rewrite-engine.md): 4 rewrite modes (Improve, Aggressive, Hook Only, CTA Only) with zero MSA flattening.

---

## 3. Reliability, Validation & Audit

- [**Output Validation & Schema Clamping**](output-validation.md): Deterministic boundary validation and fallback normalization.
- [**End-to-End Decision Trace**](decision-trace.md): Complete audit trail from transcript to final editorial action.
- [**Failure Modes & Resilience**](failure-modes.md): Edge cases, missing timestamps, and graceful error handling.
- [**Formal AI Quality Audit Report**](audit-report.md): Executive summary, test results, and final production recommendation.

---

## 4. Master Verification Commands

```bash
# Type safety check
npx tsc --noEmit

# Master AI Director 3.0 Quality Suite
npx tsx scripts/test-ai-analysis-quality.ts

# Motion Planner Verification
npx tsx scripts/test-motion.ts

# Cost & Telemetry Verification
npx tsx scripts/test-ai-usage-cost.ts
npx tsx scripts/test-real-ai-usage.ts
```
