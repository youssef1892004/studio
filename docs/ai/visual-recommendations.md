# Muejam AI — Visual Recommendations & Semantic Triggers

This document describes how Muejam AI identifies semantic visual moments without relying solely on simple keyword triggers.

---

## 1. Semantic Reasoning vs Keyword Matching

- **Blind Keyword Trigger (Anti-Pattern)**: Inserting a chart whenever the word "زاد" appears.
- **Semantic Reasoning (Muejam Standard)**: Analyzing whether the spoken statement contains a quantifiable claim, trend, or comparison (e.g. `"زاد من 10 آلاف لـ 50 ألف"`) that benefits viewer comprehension through visual reinforcement.

---

## 2. Supported Visual Primitives

- `add_chart`: Bar, line, or metric comparison charts for statistical claims.
- `add_broll`: Contextual background footage for narrative depth.
- `add_image`: Technical screenshots or asset illustrations.
- `add_text_overlay`: Key takeaway badges or terminology highlights.
- `highlight_text`: Kinetic text emphasis.
