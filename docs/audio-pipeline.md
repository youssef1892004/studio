# Muejam Audio Pipeline (Export Flow)

هذا المستند يوضح مسار رحلة الملفات الصوتية بدءاً من وضعها في الـ Timeline وحتى تصديرها كملف فيديو نهائي. هذا المخطط مصمم لتوفير الوقت وتجنب الـ "Data Orphans" وأخطاء الـ Routing المستقبلية.

## The Journey of an Audio Clip

```mermaid
graph TD
    A[Timeline State] -->|videoTrackItems| B(StudioPageClient)
    B -->|Filter: music, voice, audio| C{Export Routing}
    C -->|visualItemsForExport| D[Visual Pipeline]
    C -->|allAudioItems| E[Audio Pipeline]
    
    E --> F[ffmpeg-video.ts: renderTimelineToVideo]
    F --> G[Extract & Download URLs]
    G --> H[FFmpeg Virtual FS]
    
    H --> I[buildAudioFilterComplex]
    I --> J[atrim: Crop Audio]
    J --> K[atempo: Speed]
    K --> L[volume & afade]
    L --> M[adelay: Timeline Positioning]
    M --> N[amix: Mix all tracks]
    
    N --> O[Final Mux]
    D --> O
    O --> P[Output MP4]
```

### 1. Timeline State
جميع العناصر (فيديو، نصوص، وصوت) تعيش معاً داخل الـ `videoTrackItems`. يتم تمييز العناصر الصوتية عن طريق خاصية الـ `type` (`music`, `voice`, `audio`).

### 2. Export Routing (`StudioPageClient.tsx`)
عند طلب التصدير، تقوم الواجهة بفصل العناصر إلى مسارين:
- **`visualItemsForExport`**: وتتضمن فقط العناصر المرئية (يتم استثناء `music`, `voice`, و `audio` صراحةً لكي لا تفشل الـ Visual Pipeline).
- **`allAudioItems`**: مصفوفة تجمع كل العناصر الصوتية لإرسالها للـ Audio Pipeline.

### 3. FFmpeg Download & Preparation (`ffmpeg-video.ts`)
عندما تستلم الدالة `renderTimelineToVideo` مصفوفة `audioItems`، تقوم بما يلي:
1. استخراج الرابط الصحيح (سواء كان في `audioUrl` للـ Legacy أو `url` للأصوات الجديدة).
2. إذا كان الرابط خارجياً (مثال: Wasabi S3)، يتم تمريره عبر `api/asset-proxy` لتجاوز مشكلة الـ CORS.
3. تحميل الملف الصوتي كـ `Blob`.
4. كتابته في نظام الملفات الوهمي (Virtual FS) الخاص بـ FFmpeg بصيغة `ext_aud_*.bin` (استخدام الامتداد bin يمنع أخطاء الـ Probe في بعض النسخ).

### 4. Filter Complex (`buildAudioFilterComplex`)
هذا هو "المحرك" الرئيسي لعمليات الصوت. يتم بناء سلسلة أوامر (Filter Chain) لكل ملف صوتي:
1. `atrim`: قص الملف إذا قام المستخدم بعمل Trim.
2. `atempo`: ضبط سرعة التشغيل.
3. `volume` و `afade`: ضبط التلاشي (Fade In/Out) ومستوى الصوت.
4. `adelay`: **الخطوة الأهم**، وهي تأخير بدء المقطع الصوتي ليطابق وقت الـ `start` الخاص به على الـ Timeline.
5. `amix`: دمج (Mix) جميع المسارات الصوتية (Outs) لتصبح مساراً واحداً متجانساً.

### 5. Final Mux
يتم أخذ مخرجات الـ Visual Pipeline ومخرجات الـ `amix` من الـ Audio Pipeline ويتم دمجهم معاً (Muxing) في ملف `output.mp4` النهائي.

---
**Troubleshooting Tip:**
إذا كان الصوت موجوداً في الـ Timeline ولكنه يختفي في التصدير، تحقق دائماً من:
1. هل يتم تضمينه في `allAudioItems` داخل `StudioPageClient`؟
2. هل يتم استخراج الـ `url` الخاص به بنجاح داخل الـ `for loop` في `ffmpeg-video.ts`؟ (عدم وجود مسار صحيح يجعل الدالة تتخطى الملف بصمت `Skipping audio item`).
