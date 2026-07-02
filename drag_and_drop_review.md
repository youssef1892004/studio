# مراجعة كود السحب والإفلات (Drag & Drop)

بناءً على طلبك، إليك الكود المسؤول عن عملية السحب من واجهة الـ Assets والإفلات داخل شريط الوقت (Timeline). يمكنك مراجعته بالكامل هنا.

## 1. كود السحب (Drag Source) - `GenericGridPanel.tsx`
هذا الكود مسؤول عن التقاط حركة الماوس وتجهيز بيانات الفيديو (مثل الرابط والاسم والنوع) وإرسالها للمتصفح.

```tsx
<div
    key={item.id || i}
    draggable={!!item.url} // يجب أن يكون الرابط موجوداً للسماح بالسحب
    onDragStart={(e) => {
        // جهاز الاستشعار الذي يؤكد بدء السحب
        console.log('[GenericGridPanel] DRAG START INITIATED', { id: item.id, url: item.url, type: item.type });
        
        if (!item.url) {
            console.warn('[GenericGridPanel] Drag blocked because item.url is empty', item);
            e.preventDefault();
            return;
        }

        // تحضير البيانات التي سيتم إرسالها إلى الـ Timeline
        const payload = JSON.stringify({
            action: 'add',
            id: item.id,
            name: item.name,
            type: item.type,
            url: item.url
        });

        // إرفاق البيانات بحدث السحب الخاص بالمتصفح
        e.dataTransfer.setData('application/json', payload);
        e.dataTransfer.setData('text/plain', payload); // كاحتياطي للمتصفحات القديمة
        e.dataTransfer.effectAllowed = 'copy'; // إخبار المتصفح أن هذه عملية "نسخ" وليس "نقل"
    }}
    className="group relative aspect-square bg-[studio-panel] rounded-xl border border-[studio-border]/30 overflow-hidden hover:border-[studio-border] transition-all cursor-move focus:outline-none focus:ring-2 focus:ring-[studio-border]"
>
    {/* تم إضافة pointer-events-none للصور لمنعها من التشويش على السحب */}
    {item.type === 'video' && item.url ? (
        <GridVideoThumbnail url={item.url} name={item.name} />
    ) : ...}
</div>
```

---

## 2. كود الاستقبال والمرور (Drag Over) - `useTimelineDrag.ts`
عندما يمر الماوس فوق الـ Timeline، يجب أن نخبر المتصفح أن هذا المكان يسمح بالإفلات عبر استدعاء `e.preventDefault()`. إذا لم نفعل ذلك، سيظهر لك علامة 🚫 وسيرفض المتصفح العملية.

*(ملحوظة: لقد قمت للتو بإضافة `dropEffect = 'copy'` لأن بعض المتصفحات ترفض الإفلات بدونه)*

```tsx
const handleDragOver = useCallback((e: React.DragEvent, trackType?: TrackType) => {
    // جهاز استشعار لمعرفة إذا كان الماوس فوق الـ Timeline
    if (Math.random() < 0.05) console.log('[useTimelineDrag] handleDragOver', { trackType });

    if (e.dataTransfer.types.includes('application/layer-index')) {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        setSnapLineTime(null);
        return;
    }

    e.preventDefault(); // <-- السطر الأهم: يُجبر المتصفح على قبول الإفلات
    e.dataTransfer.dropEffect = draggingItemId ? 'move' : 'copy'; // إظهار علامة [+] للنسخ

    // التأكد من أن العنصر المسحوب مدعوم
    const isInternalMove = !!draggingItemId || e.dataTransfer.types.includes('application/x-studo-internal-move');
    const isExternalAdd = !isInternalMove && (
        e.dataTransfer.types.includes('application/json') ||
        e.dataTransfer.types.includes('Files') ||
        e.dataTransfer.types.includes('text/plain')
    );

    if (!isInternalMove && !isExternalAdd) {
        setSnapLineTime(null);
        return;
    }
    
    // ... (حساب مكان الإفلات في التايم لاين)
}, []);
```

---

## 3. كود الإفلات النهائي (Drop Handler) - `Timeline.tsx`
عندما تقوم بترك زر الماوس للإفلات، يتم استلام البيانات `dataStr`، ونقوم بمعالجتها لإضافة الفيديو في الـ Timeline.

```tsx
const handleValidDrop = async (dataStr: string, files: FileList | null, dropTime: number, trackType?: TrackType, trackId?: string) => {
    console.log('[Timeline] handleValidDrop TRIGGERED', { dataStr, hasFiles: files?.length, dropTime });
    
    // ... (معالجة الملفات المرفوعة من الويندوز مباشرة - تجاهلتها للاختصار)

    if (!dataStr) {
        console.warn('[Timeline] No JSON/Text data in drop');
        return;
    }

    let data: any = {};
    try {
        data = JSON.parse(dataStr);
        if (data.payload) data = { ...data, ...data.payload };
    } catch (err) {
        console.error('Failed to parse drop data', err);
        return;
    }

    // تنظيف الرابط (لقد أضفت الآن دعم للروابط النسبية Relative URLs)
    const sanitizeExternalUrl = (url: unknown): string => {
        if (typeof url !== 'string' || !url) return '';
        if (url.startsWith('/')) return url; // السماح للروابط المحلية
        try {
            const { protocol } = new URL(url);
            if (!['http:', 'https:', 'blob:'].includes(protocol)) return '';
            return url;
        } catch {
            return '';
        }
    };
    if (data.url) data.url = sanitizeExternalUrl(data.url);

    // إذا كانت العملية إضافة فيديو من الـ Assets
    const isInternalMove = data.type === 'move-video' || data.type === 'reorder';
    if (!isInternalMove && isAddOperation(data)) {
        const isVideo = data.type === 'video' || data.type?.startsWith('video/');
        
        // بناء عنصر جديد لإضافته للـ Timeline
        if (isVideo && onVideoTrackUpdate) {
            const newItem: TimelineItem = {
                id: uuidv4(),
                start: dropTime,
                duration: 5,
                type: 'video',
                layerIndex: targetLayer,
                mediaStartOffset: 0,
                audioUrl: data.url, // الرابط الذي أتى من الـ Assets
                content: data.name || 'New Item',
                // ...
            };

            // تحديث الـ State الخاص بالتايم لاين لكي يظهر للمستخدم
            onVideoTrackUpdate(prev => [...prev, newItem]);
        }
    }
};
```

---

### ملخص التعديلات التي قمت بها مؤخراً لتأمين هذه العملية:
1. إجبار الصور `<img>` على التجاهل عبر `pointer-events-none` حتى لا تتشابك مع المتصفح.
2. إضافة `e.dataTransfer.dropEffect = 'copy'` لأن بعض المتصفحات الحديثة ترفض العملية إذا لم تتطابق مع `effectAllowed`.
3. تعديل `sanitizeExternalUrl` ليسمح بالروابط التي تبدأ بـ `/` لكي لا يُدمر مسار الفيديوهات المحلية بالخطأ.
4. إحاطة دالة الإفلات بـ `try...catch` لكي لا ينهار التطبيق بصمت.
