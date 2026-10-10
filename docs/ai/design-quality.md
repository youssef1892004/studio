# Muejam Studio — Design Quality & Token Constraints

This document specifies the design constraints, typography scales, contrast ratios, and safe area margins governing all AI video generation.

---

## 1. Safe Area Margins & Subtitle Clearance

To ensure that motion elements, cards, and titles never obscure subtitles or fall off-screen on mobile devices:

```mermaid
graph TD
    Screen[Video Viewport 100% x 100%]
    Top[Top Title Safe Margin: 10-14%]
    Center[Content & Motion Graphic Safe Area: 10% to 78%]
    Bottom[Subtitle & Control Reservation Area: 22-28%]
```

- **Landscape (16:9)**: Top margin 10%, Bottom subtitle reservation 22%, Horizontal margins 8%.
- **Portrait (9:16 - TikTok/Reels)**: Top margin 14%, Bottom subtitle reservation 28%, Horizontal margins 10%.
- **Square (1:1)**: Top margin 12%, Bottom subtitle reservation 24%, Horizontal margins 8%.

---

## 2. Typography & Contrast Scales

- **Title Text**: 28px - 64px (Bold / 700).
- **Body Text**: 14px - 20px (Regular / 400).
- **Subtitles**: 18px - 28px (Bold, high-contrast background box or text shadow).
- **Contrast**: WCAG AAA standard compliant (> 4.5:1 text-to-background contrast).

---

## 3. Motion Timing Rules

- **Maximum Motion Graphic Duration**: 3.5 seconds per card/badge to prevent visual fatigue.
- **Entry & Exit Easing**: 300ms cubic-bezier transition curves (`pop`, `slide_in_up`, `fade_in`).
