# Muejam AI — Audio Recommendations & Sound Design

This document details Muejam AI's sound effect intelligence, volume constraints, and anti-overediting safeguards.

---

## 1. Sound Design Principles

- **Semantic Purpose**: Sound effects must enhance emphasis, punctuation, or narrative transitions rather than adding arbitrary noise.
- **Volume Bounds**: SFX volumes are clamped within `0.10 - 0.35` to avoid overpowering spoken dialogue.
- **Anti-Overediting Rule**: Maximum of 1 SFX per 6 seconds in `balanced` density mode.

---

## 2. Supported Sound Effect Types

- `riser`: Building anticipation for key reveals or statistics.
- `impact`: Low-frequency punch for major bold claims.
- `whoosh`: Quick transitional swoosh between narrative sections.
- `notification / click`: Crisp acoustic feedback for UI interactions.
- `tension`: Subtle ambient drone for problem agitation beats.
