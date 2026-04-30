# 📘 دليل المطور الشامل (The Studo Master Guide)

هذا الملف هو المرجع الأساسي (The Bible) لأي مطور يعمل على مشروع **Studo**. يحتوي على كل شيء بداية من الهيكلية والكود، وصولاً إلى طريقة العمل وقواعد الفريق.

---

## 🏗️ 1. منهجية العمل (Work Methodology) 🚀
نحن نتبع نظام **Agile** مع هيكلة دقيقة تعتمد على الـ **Phases** (المراحل).

### 🔄 نظام المراحل (Phased Approach)
المشروع لا يُبنى دفعة واحدة، بل يقسم إلى مهام صغيرة (Tasks) ومراحل (Phases).
*   **Phase 1**: التأسيس والبنية التحتية.
*   **Phase 2**: الوظائف الأساسية (MVP).
*   **Phase 3**: التحسينات والـ Polish.
*   **Phase n**: كل ميزة جديدة تعتبر Phase مستقلة.

### 📝 التوثيق الإلزامي (Documentation First)
*   **لا كود بدون توثيق**: قبل كتابة أي سطر كود لميزة جديدة، يجب فهمها وتوثيق طريقة عملها المتوقعة.
*   **Artifacts**: نستخدم ملفات Markdown لتسجيل خطط التنفيذ (`implementation_plan.md`) وسجل المهام (`task.md`).
*   **شرح الحل**: عند الانتهاء من ميزة معقدة، يجب شرح "كيف تم حلها" في هذا الملف أو ملف منفصل إذا لزم الأمر.

### 🐛 تسجيل الأخطاء (Error Logging)
*   نحن لا نتجاهل الأخطاء. أي خطأ جوهري (Crash, Data Loss) يجب تسجيله.
*   **ملفات الـ Log**: نستخدم ملفات مثل `DB_CRASH_REPORT.txt` لتسجيل تفاصيل المشكلة، وقت حدوثها، والحل الذي تم تطبيقه. هذا يبني "ذاكرة للمشروع" تمنع تكرار الأخطاء.

---

## 🌍 2. نظرة عامة والتقنيات (Overview & Stack)

**المشروع**: استوديو صناعة محتوى بالذكاء الاصطناعي (AI Content Studio).
**الهدف**: تمكين المستخدم من دمج خيارات الـ TTS (تحويل النص لصوت) مع الصور والفيديوهات في Timeline احترافي.

**التقنيات المستخدمة (Tech Stack):**
*   **Framework**: Next.js 14 (App Router)
*   **Language**: TypeScript
*   **Styling**: Tailwind CSS
*   **State**: React Context (PerformanceContext) + Local State
*   **Backend**: Next.js API Routes + Hasura (GraphQL)
*   **Database**: PostgreSQL
*   **Video Processing**: FFmpeg WASM (See `FFMPEG_OPTIMIZATION.md`)

---

## 🗺️ 3. خريطة المشروع (Architecture Map)

### 📂 هيكلية المجلدات (Folder Structure)
*   **`src/app/`**: المسارات والصفحات (Routes).
*   **`src/components/studio/`**: مكونات الاستوديو (القلب النابض للمشروع).
*   **`src/lib/`**: دوال مساعدة، تعريفات الأنواع (Types)، وربط الخدمات الخارجية.

### 📍 خريطة المسارات (Sitemap) (تفصيل الـ `src/app`)
*   **القسم العام (Public)**:
    *   `/`: الصفحة الرئيسية (Landing).
    *   `/login`, `/signup`: المصادقة.
    *   `/products/*`: صفحات الـ SEO للمنتجات.
*   **القسم الخاص (App)**:
    *   `/dashboard`: لوحة تحكم المستخدم.
    *   `/studio/[id]`: **صفحة الاستوديو**. هنا يحدث السحر.

---

## 🎨 4. تشريح الاستوديو (Studio Interior)

الاستوديو هو تطبيق كامل (SPA) يعيش داخل `src/app/studio/[id]/page.tsx`.

### 🧠 المكونات الرئيسية (Core Components)

#### 1. `StudioPageClient.tsx` (The Orchestrator)
المايسترو الذي يدير كل شيء.
*   **المسؤوليات**: تحميل البيانات، الحفظ التلقائي، إدارة الـ Context Menu، والربط بين الـ Timeline والـ Player.
*   **أهم المتغيرات**:
    *   `project`: بيانات المشروع.
    *   `cards`: البلوكات الصوتية (Voice Track).
    *   `videoTrackItems`: العناصر البصرية (Visual Track).
    *   `activeVisualLayers`: العناصر المعروضة حالياً على الشاشة.

#### 2. `PreviewPlayer.tsx` (The Engine)
محرك العرض (Rendering Engine).
*   **نظام الإحداثيات الجديد (The 50/50 System)**:
    *   نستخدم نظام **Percentage Based**.
    *   `x: 50, y: 50` هي نقطة المنتصف.
    *   يتم استخدام `translate(-50%, -50%)` لضمان التمركز.
*   **وظائف هامة**:
    *   `normalizeTransform(t)`: دالة تقوم بتحويل أي بيانات قديمة (`0,0`) للنظام الجديد (`50,50`) لضمان عدم وجود أخطاء في العرض.

#### 3. `Timeline.tsx` (The Timekeeper)
*   مسؤول عن ترتيب العناصر زمنياً.
*   يدير عمليات الـ Drag & Drop (وظيفة `handleDrop`).
*   يوفر أدوات القص (Razor) والتحريك.

---

## 💾 5. تدفق البيانات (Data Flow)

1.  **التحميل (Load)**:
    *   `StudioPageClient` يطلب البيانات من Hasura.
    *   يتم استخدام `Data Migration Logic` أثناء التحميل لإصلاح أي بيانات قديمة (مثلاً تحويل الإحداثيات).
2.  **التعديل (Edit)**:
    *   المستخدم يعدل (يضيف صورة، يغير نص).
    *   يتم تحديث الـ React State (`setVideoTrackItems`).
    *   يتم تسجيل الخطوة في الـ `History` (Undo/Redo).
3.  **الحفظ (Save)**:
    *   دالة `saveTimeline` تعمل بشكل تلقائي (Auto-save) بعد توقف المستخدم عن التعديل لثوانٍ.
    *   تقوم بضغط البيانات وإرسالها للـ Backend.

---

## ✨ 6. قواعد الكود النظيف (Clean Code Standards)

للحفاظ على المشروع "نظيفاً" وقابلاً للقراءة، نلتزم بالآتي:

### التسمية (Naming)
*   **Is/Has**: للمتغيرات المنطقية (`isPlaying`, `hasError`).
*   **Handle/On**: للـ Events (`handleClick`, `onClick`).
*   **PascalCase**: للمكونات (`TimelineItem`).
*   **camelCase**: للدوال والمتغيرات.

### الهيكلية (Structure)
*   **Imports**: المكتبات أولاً، ثم ملفات المشروع.
*   **No Magic Numbers**: لا تكتب `1920` فجأة في الكود، عرفها كـ `CONSTANT`.
*   **Early Return**: استخدم `if (!x) return` بدلاً من الـ `else` الكبيرة لتقليل التعقيد.

### أفضل الممارسات (Best Practices)
*   **Separation of Concerns**: لا تضع منطق حسابي معقد داخل الـ JSX. افصله في دالة أو Hook.
*   **Consistency**: التزم بنمط الكود الموجود. لو المشروع بيستخدم `interface` للـ Types، متستخدمش `type` إلا لسبب وجيه.

---
تم التحديث: 📅 2026/01/01
الإصدار: v3.0 (Methodology Included)
