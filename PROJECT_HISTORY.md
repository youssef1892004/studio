# 📜 سجل التحديات والحلول (Project Technical History)

هذا الملف يوثق العقبات التقنية التي واجهتنا أثناء التطوير وكيف تم حلها، ليكون مرجعاً للمستقبل (Lessons Learned).

---

## 📅 2025-12-29: Refactoring the Preview Player

### 1. مشكلة الإحداثيات (The Coordinate System Migration) 📐
*   **المشكلة**: العناصر القديمة في قاعدة البيانات كانت تستخدم `x: 0, y: 0` كـ "توب-ليفت"، بينما النظام الجديد يعتمد على `x: 50, y: 50` كـ "سنتر". النتيجة: العناصر كانت تظهر في زاوية الشاشة أو تختفي.
*   **الحل**:
    *   إنشاء دالة `normalizeTransform` في `PreviewPlayer.tsx`.
    *   تطبيق **Data Migration** أثناء فتح المشروع (`StudioPageClient.tsx`) لتحويل أي داتا قديمة `0,0` إلى `50,50` بشكل دائم.

### 2. مشكلة سحب الصور (Image Dragging Bug) 🖱️
*   **المشكلة**: المستخدم لم يكن قادراً على سحب الصور، بينما الفيديو يعمل. تبين أن المتصفح يحاول عمل "Native Image Drag" ويمنع مكتبة `react-moveable` من استلام الحدث.
*   **الحل**:
    *   إلغاء التفاعل مع عنصر الصورة نفسه: `pointer-events: none`.
    *   نقل التفاعل للحاوية (`div container`): `pointer-events: auto`.
    *   إزالة `e.stopPropagation()` الخاطئة من `onMouseDown`.

### 3. مشكلة الـ Blob URLs والبروكسي 🌐
*   **المشكلة**: الـ `PreviewPlayer` كان يحاول إرسال روابط `blob:` المحلية إلى الـ Proxy (`/api/asset-proxy`)، مما يسبب فشل التحميل لأن السيرفر لا يرى ملفات المستخدم المحلية.
*   **الحل**:
    *   إضافة شرط: `if (src.startsWith('blob:')) useDirectUrl();`
    *   البروكسي يستخدم فقط للروابط الخارجية (S3, HTTP).

---

## 📅 2025-12-20: Database & Backend

### 1. توقف قاعدة البيانات (Database Crash) 🗄️
*   **المشكلة**: توقف مفاجئ لقاعدة البيانات أثناء عمليات الكتابة الكثيفة.
*   **التشخيص**: تضارب في الـ Connection Pool Limits.
*   **الحل**: (مسجل بالتفصيل في `DB_CRASH_REPORT.txt`).
    *   ضبط إعدادات Hasura Connection Pool.
    *   تحسين الـ Auto-save logic ليعمل بـ Debounce (تقليل الطلبات).

---

## 🏗️ القرارات المعمارية (Architectural Decisions)

### 1. استخدام `react-moveable`
*   بدلاً من بناء نظام Drag & Drop يدوي، اعتمدنا على هذه المكتبة لدعم التدوير (Rotation) والتحجيم (Scaling) بدقة.

### 2. فصل `Timeline` عن `Player`
*   جعلنا الـ `PreviewPlayer` مكون "غبي" (Dumb Component) يستقبل البيانات فقط (`props`) ولا يعرف شيئاً عن منطق التايم لاين، مما سهل إعادة استخدامه في أماكن أخرى.

---

تم التحديث: 📅 2026/01/01
