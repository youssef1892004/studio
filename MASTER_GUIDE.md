# 📕 Studo – Master Developer Guide (Official)

**"One Guide to Rule Them All"**

هذا الملف هو المرجع التقني والبروتوكولي الوحيد المعتمد للمشروع. يجمع كل التوثيقات السابقة (`Report`, `Onboarding`, `History`).

---

## 0️⃣ اقرأ هذا أولاً (MANDATORY) ⚠️

### 🛑 هذا ليس موقع ويب (This is an Editor)
**مشروع Studo هو تطبيق تحرير (Video/Audio Editor) يعمل داخل المتصفح.**
*   لا تعامله معاملة صفحة ويب عادية (Stateless).
*   أي تغيير في "الحالة" (State) يؤثر على "تاريخ المشروع" (Undo/Redo) و "الحفظ" (Auto-save).
*   **Performance is Key**: أي تهاون في الـ Rendering Loop = تطبيق بطيء وغير قابل للاستخدام.

### 💣 مناطق الخطر (Red Zones)
المكونات التالية هي "قلب المشروع". **ممنوع التعديل فيها بدون فهم كامل (100%)**:
1.  `src/components/studio/PreviewPlayer.tsx` (The Engine)
2.  `src/components/Timeline.tsx` (The Brain)
3.  `src/components/studio/StudioPageClient.tsx` (The Orchestrator)

---

## 1️⃣ How We Work (Rules of Engagement) 🤝

### 📜 قواعد لا تُكسر (Golden Rules)
1.  **لا كود بدون Documentation**: قبل أن تكتب حرفاً، يجب أن توثق المنطق في `implementation_plan.md`.
2.  **لا تعديل بدون فهم Phase**: اسأل: "أنا في أي مرحلة؟ هل هذا MVP أم Polish؟".
3.  **لا Guessing**: لا تجرب وتخمن. إذا لم تفهم لماذا يعمل الكود هكذا، **لا تلمسه**.
4.  **لا Quick Fix**: الحل السريع ("لزقة") ممنوع في الكود الأساسي (Core).

### 🤔 متى تسأل؟ (When to ask)
توقف عن العمل فوراً واسأل الـ Senior/Team Lead إذا كنت ستعدل في:
*   📍 **نظام الإحداثيات (Transform Logic)** في `PreviewPlayer`.
*   ⏱️ **حسابات الوقت (Duration/Start)** في `Timeline`.
*   💾 **هيكل البيانات (Data Model)** في `types.ts` أو الداتابيز.

### 🔄 Contribution Workflow
1.  **Branch Naming**:
    *   `feature/add-zoom-tool`
    *   `fix/image-drag-bug`
    *   `refactor/optimize-render-loop`
2.  **Pull Request Checklist**:
    *   ✅ Tested Play/Pause (هل الفيديو بيقف ويشتغل صح؟).
    *   ✅ Reload Safe (هل لو عملت Refresh، التعديل لسه موجود؟).
    *   ✅ No Console Errors (الكونسول لازم يكون نضيف).
    *   ✅ No Magic Numbers (كل الأرقام في `constants.ts`).

---

## 2️⃣ Project Overview

**Studo** هو منصة لإنشاء محتوى الفيديو باستخدام الذكاء الاصطناعي (AI-First Video Editor).
*   **الهدف**: تمكين المستخدم من كتابة نص -> تحويله لصوت (TTS) -> تركيب صور وفيديو -> Export.
*   **المستخدم**: صناع المحتوى (Content Creators) والمسوقين.

---

## 3️⃣ Architecture Map

### 📂 File Structure (الهيكل الفعلي)
```
src/
├── app/                  # (Next.js App Router)
│   ├── studio/[id]/      # 🛑 The Editor Page (SPA)
│   ├── dashboard/        # User Dashboard
│   └── api/              # Backend Routes (Proxy, Paymob, TTS)
├── components/studio/    # 🛠️ Editor Components
│   ├── StudioPageClient  # Main Controller
│   ├── PreviewPlayer     # 📺 The Screen
│   └── Timeline          # 🎞️ The Sequencer
└── lib/
    ├── types.ts          # 🧬 The DNA (Data Models)
    └── studio-utils.ts   # Helper Functions
```

---

## 4️⃣ Studio Core (⚠️ Critical)

### 4.1 PreviewPlayer.tsx (DO NOT TOUCH) 🚫
هذا الملف هو المسؤول عن عرض كل بكسل.
*   **Coordinate System**: نستخدم نظام **50/50 Center**.
    *   `x: 50, y: 50` = منتصف الشاشة.
    *   أي عنصر بياناته `0,0` يجب أن يمر بـ `normalizeTransform()` ليصبح `50,50`.
*   **Transform Pipeline**:
    *   `translate(-50%, -50%)` -> `rotate(...)` -> `scale(...)`.
    *   **ممنوع**: تغيير ترتيب الـ Transform Chain.
    *   **ممنوع**: استخدام `px` للتموضع (يجب استخدام `%` لضمان الـ Responsiveness).
*   **Interaction Logic**:
    *   نستعمل `react-moveable`.
    *   الصور الداخلية (`img`, `video`) تأخذ `pointer-events: none` (لتجنب الـ Ghost Drag).
    *   الحاوية (`div`) تأخذ `pointer-events: auto`.

### 4.2 Timeline.tsx
هو "مصدر الحقيقة الزمني" (Temporal Source of Truth).
*   **Time Units**: نتعامل بالـ **Seconds** (Float).
*   **Layering**: `layerIndex` يحدد من يغطي من (Z-Index).

---

## 5️⃣ Data Flow

1.  **Load**: `StudioPageClient` fetches JSON -> `normalizeTransform` fixes legacy data -> State Hydration.
2.  **Edit**: User Interaction -> React State Update -> Optimistic UI Update.
3.  **Save**: Auto-save (Debounced 2s) -> Serialize JSON -> Send to Hasura.

---

## 6️⃣ APIs & Services

| Service | Purpose | Key Endpoint |
| :--- | :--- | :--- |
| **Hasura** | Database & GraphQL | `/v1/graphql` |
| **Paymob** | Payments | `/api/payments/paymob` |
| **AWS/Wasabi** | Asset Storage | `/api/project/upload-audio` |
| **Asset Proxy** | CORS Bypass | `/api/asset-proxy?url=...` |

---

## 7️⃣ Environment & Config

تأكد من وجود ملف `.env.local` يحتوي على:
*   `NEXT_PUBLIC_HASURA_GRAPHQL_URL`
*   `PAYMOB_API_KEY`
*   `AWS_ACCESS_KEY_ID`

---

## 8️⃣ Common Pitfalls (🔥 مهم - مشاكل واجهتنا)

### 📉 Why center jumps to corner?
*   **السبب**: العنصر لديه بيانات قديمة `x:0, y:0`.
*   **الحل**: تأكد أن `normalizeTransform` تعمل في `PreviewPlayer` و `StudioPageClient`.

### ⬛ Why video goes black?
*   **السبب**: `Media Hold` behavior. الفيديو انتهى وقته والـ Player يحاول تشغيل فريم غير موجود.
*   **الحل**: تم تطبيق Clamp logic في `MediaLayer` لتجميد آخر فريم (`rawTargetTime` capped at `sourceDuration`).

### 🔇 Why audio doesn’t play?
*   **السبب**: Safari Auto-play Policy يمنع تشغيل الفيديو/الصوت غير المكتم (Unmuted) بدون تفاعل.
*   **الحل**: نستخدم `muted={!isPlaying}` كخدعة (Hack) لإرضاء المتصفح.

### 👻 Why Moveable behaves weird?
*   **السبب**: المتصفح بيعمل Drag للصورة نفسها (Native behavior).
*   **الحل**: `pointer-events: none` على الـ `img`.

---

## 🔚 Appendix

### Database Schema
*   `Voice_Studio_projects`: id, blocks_json (JSONB), user_id.
*   `Voice_Studio_blocks`: id, content, voice_id.

### Legacy Notes
*   كان هناك نظام `VIEW_MODES` (أبعاد ثابتة) وتم استبداله بـ `aspectRatio` ديناميكي.
*   كان هناك `VideoLayer` منفصل وتم دمجه في `MediaLayer`.

---
*Last Updated: 2026-01-01 - v4.0 Official Master Guide*
