# Muejam AI — Dialect Detection & Preservation

This document details Muejam's evidence-based dialect classifier and the non-negotiable dialect preservation invariant.

---

## 1. Supported Dialects & Evidence Extraction

| Dialect | Typical Lexical Markers / Evidence |
|---|---|
| **Egyptian (`egyptian`)** | "بص يا معلم", "خلينا نشوف", "الموضوع ده", "علشان", "إيه ده" |
| **Saudi (`saudi`)** | "شوف يا طويل العمر", "إذا ودك", "ترى هذا", "يعطيك العافية", "شلون" |
| **Gulf (`gulf`)** | "يا هلا فيكم", "وايد زين", "شنو هذا", "ما قصرت" |
| **Levantine (`levantine`)** | "شو رأيك", "هيك تمام", "عم نحكي", "كتير منيح" |
| **Maghrebi (`maghrebi`)** | "راك فاهم", "بزاف", "كيفاش", "مزيان" |
| **Modern Standard Arabic (`msa`)** | "وفقاً لما ورد", "لذلك ينبغي", "حيث أن", "مما لا شك فيه" |
| **English (`english`)** | "Stop wasting time", "Here is what to do", "In this tutorial" |
| **Mixed (`mixed`)** | Natural Arabic dialect with technical English code-switching ("هتعمل Deploy للـ backend") |

---

## 2. Hard Preservation Invariant

> [!CAUTION]
> **NEVER Flatten Spoken Dialect into MSA**:
> Spoken Egyptian, Saudi, or Levantine Arabic must remain in its original dialect throughout all script rewrites, hook alternatives, and call-to-action suggestions.
