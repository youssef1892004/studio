# Muejam Audio Types Architecture

في مشروع Muejam، نتعامل مع ثلاثة أنواع رئيسية من الملفات الصوتية داخل الـ `TimelineItem`. هذا التوثيق يشرح الفرق بينها ووظيفة كل منها لضمان عدم تداخل الخصائص أو معالجات التصدير (Export Pipeline) مستقبلاً.

## 1. Music (`type === "music"`)
**الوظيفة:** موسيقى الخلفية (Background Music).
**الخصائص:**
- تمتلك مساراً خاصاً بها (Dedicated Track) في الـ Timeline، وعادة لا تتبع ترتيب الطبقات (Layer Index) المعتاد الخاص بالمرئيات.
- يتم خفض صوتها (Ducking) برمجياً عند وجود تعليق صوتي أو يتم ضبط مستوى الصوت (Volume) الخاص بها بشكل منفصل.
- عند التصدير، لا يتم دمجها مع المرئيات (`visualItems`)، بل تمر عبر الـ Audio Pipeline.
- تُضاف عادةً من مكتبة الـ Templates أو الـ Audio Library.

## 2. Voice (`type === "voice"`)
**الوظيفة:** التعليق الصوتي (Voiceover) وأصوات الـ Text-to-Speech (TTS) المُولدة بالذكاء الاصطناعي (AI Generations).
**الخصائص:**
- تُرتبط ارتباطاً وثيقاً بـ `Voice_Studio_voice_generations` وتحتوي على خصائص إضافية مثل `voice` (اسم المؤدي) و `generationId`.
- يجب أن يكون لها الأولوية في الـ Mix (الصوت الرئيسي).
- يتم إدارتها وإضافتها للـ Timeline حصرياً عن طريق الـ `VoiceStudioPanel` ومكتبة الأصوات المولدة.
- تمر عبر الـ Audio Pipeline أثناء التصدير ويجب ألا يتم استبعادها في الـ Filters بالخطأ.

## 3. Audio (`type === "audio"`)
**الوظيفة:** الملفات الصوتية العامة والمؤثرات الصوتية (Generic Imported Audio & Sound Effects).
**الخصائص:**
- تُمثل أي ملف MP3/WAV يتم رفعه من قبل المستخدم بشكل مباشر من خلال تبويب الـ Uploads.
- يمكن أن تعمل كمؤثرات صوتية (SFX) قصيرة.
- تختلف عن `voice` في أنها لا تملك `generationId` ولا ترتبط بجدول توليد الأصوات في قاعدة البيانات.

---

### ملاحظة هامة جداً للمطورين
عند تصفية العناصر (Filtering) قبل إرسالها إلى `ffmpeg-video.ts` أو `FFmpegRenderer`:
- **مصفوفة المرئيات (Visual Items):** يجب أن تُستثنى منها الثلاثة أنواع: `type !== "music" && type !== "voice" && type !== "audio"`.
- **مصفوفة الصوتيات (Audio Items):** يجب أن تتضمن الثلاثة أنواع لتتم معالجتها في الـ `buildAudioFilterComplex`.
