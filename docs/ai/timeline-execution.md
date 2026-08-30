# Timeline Execution & Transactional Materialization

---

## 1. Supported Timeline Primitives

The AI Content Director 4.2 strictly limits its materialization to verified Muejam timeline primitives:
1. `add_chart`: Materializes bar, comparison, and metric growth visualizations.
2. `add_broll`: Inserts contextual b-roll layer over talking-head segments.
3. `add_image`: Inserts diagrams, product screenshots, or visual evidence.
4. `add_text_overlay`: Emphasizes key phrases or numbers in the center safe area.
5. `add_sfx`: Adds subtle acoustic feedback (volume clamped between `0.10` and `0.35`).
6. `add_motion`: Applies smooth number pops or kinetic entry transitions.
7. `highlight_text`: Highlights key words inside captions.

---

## 2. Transactional Execution Contract

Every execution follows the transactional model:
```ts
const snapshot = createSnapshot(project);
try {
  materializeLayers(project, decision);
  const verification = verifyExecution(project, decision);
  if (verification.status === 'FAILED') {
    rollback(project, snapshot);
  }
} catch (e) {
  rollback(project, snapshot);
}
```
