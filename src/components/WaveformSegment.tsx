// src/components/WaveformSegment.tsx
'use client';
import React, { useEffect, useRef, useState, useCallback } from 'react';
import { useAssetBuffer } from './studio/hooks/useAssetBuffer';
import { Scissors, Trash2, Check, X } from 'lucide-react';

interface WaveformSegmentProps {
  audioUrl: string;
  duration: number;
  isPlaying: boolean;
  color: string;
  progressColor: string;
  zoomLevel: number;
  playbackTime: number;
  onSeek: (time: number) => void;
  onTrim?: (segmentId: string, startTime: number, endTime: number) => void;
  onDelete?: (segmentId: string) => void;
  segmentId?: string;
  onClick?: (e: React.MouseEvent) => void;
  onDurationLoaded?: (duration: number) => void;
  quality?: 'low' | 'high';
}

// Global cache to prevent re-fetching and re-decoding when virtualized
const waveformCache = new Map<string, { peaks: number[], duration: number }>();

const WaveformSegment: React.FC<WaveformSegmentProps> = React.memo(({
  audioUrl,
  duration,
  isPlaying,
  color,
  progressColor,
  playbackTime,
  onSeek,
  onTrim,
  onDelete,
  segmentId,
  onClick,
  onDurationLoaded,
  quality = 'high'
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const audioContextRef = useRef<AudioContext | null>(null);

  const [waveformData, setWaveformData] = useState<number[]>([]);
  const [isLoaded, setIsLoaded] = useState(false);
  const [isSelecting, setIsSelecting] = useState(false);
  const [selectedRegion, setSelectedRegion] = useState<{ start: number; end: number } | null>(null);
  const [isDragging, setIsDragging] = useState<'start' | 'end' | 'middle' | null>(null);

  const bufferedUrl = useAssetBuffer(audioUrl);

  // توليد موجة حقيقية من الصوت
  useEffect(() => {
    let mounted = true;

    const loadAndGenerateWaveform = async () => {
      try {
        console.log("🎵 بدء تحميل الموجة لـ:", audioUrl);

        if (!audioUrl || typeof audioUrl !== "string" || audioUrl.trim() === "") {
          setIsLoaded(true);
          return;
        }

        // Check Cache First
        if (waveformCache.has(audioUrl)) {
          const cached = waveformCache.get(audioUrl)!;
          console.log("⚡ استرجاع الموجة من الكاش:", audioUrl);
          setWaveformData(cached.peaks);
          if (onDurationLoaded) {
            setTimeout(() => onDurationLoaded(cached.duration), 0);
          }
          setIsLoaded(true);
          return;
        }

        let arrayBuffer: ArrayBuffer | null = null;

        // 1. Fetch Audio Bytes (Handle Blob vs Remote)
        if (audioUrl.startsWith("blob:") || audioUrl.startsWith("/")) {
          console.log("📦 جارٍ قراءة blob أو مسار داخلي مباشرة...");
          const response = await fetch(audioUrl);
          if (!response.ok) throw new Error(`فشل قراءة الملف: ${response.status}`);
          arrayBuffer = await response.arrayBuffer();
        } else {
          // 🔗 روابط Wasabi أو سيرفر - نستخدم البروكسي لتجاوز مشاكل CORS/403
          console.log("🌐 جارٍ تحميل من الخادم عبر البروكسي...");
          if (!bufferedUrl) return;
          const response = await fetch(bufferedUrl);
          if (!response.ok) throw new Error(`فشل تحميل الصوت: ${response.status}`);
          arrayBuffer = await response.arrayBuffer();
        }

        if (!arrayBuffer || arrayBuffer.byteLength === 0) {
          throw new Error("ملف الصوت فارغ أو تالف");
        }

        // --- Calculate Duration ---
        let audioDuration = 0;
        try {
          const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
          // Decode a copy of the buffer to allow reused for waveform generation
          const decodedBuffer = await audioCtx.decodeAudioData(arrayBuffer.slice(0));
          audioDuration = decodedBuffer.duration;
          if (onDurationLoaded) {
            // Call with a small delay to avoid state update overlaps or ensure parent is ready
            setTimeout(() => onDurationLoaded(audioDuration), 0);
          }
        } catch (durErr) {
          console.warn("فشل حساب مدة الصوت:", durErr);
        }
        // ---------------------------

        // 2. Try Rust Wasm Engine First
        try {
          // Skip WASM for low quality mode to save overhead/memory if native is faster for low sample count
          // Actually WASM is usually faster for large data, but for low quality we might just want quick decimation.
          // Let's keep using WASM if available but maybe pass a 'quality' param later. 
          // For now, let's stick to the existing logic but respect 'samples'.
          // The WASM function `generateWaveform` accepts samples count according to line 99.
          const targetSamples = quality === 'low' ? 50 : 300;

          console.log("🦀 استخدام WebAssembly Waveform Engine...");
          // Dynamic import to avoid SSR issues if any
          const { generateWaveform } = await import('@/lib/wasm-loader');
          const peaks = await generateWaveform(new Uint8Array(arrayBuffer), targetSamples);

          if (peaks && peaks.length > 0) {
            console.log("✅ تم توليد الموجة بواسطة Wasm:", peaks.length);
            const peaksArray = Array.from(peaks as Float32Array) as number[];
            waveformCache.set(audioUrl, { peaks: peaksArray, duration: audioDuration }); // Cache
            setWaveformData(peaksArray); // Convert Float32Array to number[]
            setIsLoaded(true);
            return;
          }
        } catch (wasmErr) {
          console.warn("⚠️ فشل Wasm Engine، العودة للطريقة التقليدية:", wasmErr);
        }

        // 3. Fallback to AudioContext (Browser Native)
        console.log("🔄 استخدام Web Audio API (Client-side)...");


        // ✅ التحقق من وجود بيانات
        if (!arrayBuffer || arrayBuffer.byteLength === 0) {
          throw new Error("ملف الصوت فارغ أو تالف");
        }

        // 🎧 إنشاء AudioContext
        if (!audioContextRef.current) {
          audioContextRef.current = new (window.AudioContext ||
            (window as any).webkitAudioContext)();
        }

        // 🔍 فك تشفير الصوت
        const audioBuffer = await audioContextRef.current.decodeAudioData(arrayBuffer);

        if (!mounted) return;

        // 🎨 توليد الموجة
        const rawData = audioBuffer.getChannelData(0);
        const samples = quality === 'low' ? 50 : 300;
        const blockSize = Math.floor(rawData.length / samples);
        const filteredData: number[] = [];

        for (let i = 0; i < samples; i++) {
          let sum = 0;
          for (let j = 0; j < blockSize; j++) {
            const index = i * blockSize + j;
            if (index < rawData.length) sum += Math.abs(rawData[index]);
          }
          filteredData.push(sum / blockSize);
        }

        const maxAmplitude = Math.max(...filteredData, 0.0001);
        const normalized = filteredData.map((n) => Math.min(n / maxAmplitude, 1));

        waveformCache.set(audioUrl, { peaks: normalized, duration: audioBuffer.duration }); // Cache
        setWaveformData(normalized);
        setIsLoaded(true);
      } catch (error) {
        console.error("❌ خطأ في توليد الموجة:", error);

        // ✅ تحديد نوع الخطأ وإظهار رسالة مناسبة
        let errorMessage = "خطأ غير معروف";
        if (error instanceof Error) {
          if (error.message.includes("Failed to fetch") || error.message.includes("فشل تحميل")) {
            errorMessage = "فشل في تحميل الملف الصوتي - تحقق من الاتصال بالإنترنت";
          } else if (error.message.includes("decode")) {
            errorMessage = "تنسيق الملف الصوتي غير مدعوم";
          } else if (error.message.includes("فارغ") || error.message.includes("تالف")) {
            errorMessage = "الملف الصوتي تالف أو فارغ";
          } else {
            errorMessage = error.message;
          }
        }

        console.warn("🔄 استخدام موجة احتياطية بسبب:", errorMessage);

        // 🎛️ موجة احتياطية عشوائية
        const fallbackData = Array.from({ length: 300 }, (_, i) => {
          const base = Math.sin(i / 10) * 0.5 + 0.5;
          const noise = Math.random() * 0.3;
          return Math.max(0.1, Math.min(1, base + noise));
        });

        setWaveformData(fallbackData);
        setIsLoaded(true);
      }
    };



    loadAndGenerateWaveform();

    return () => {
      mounted = false;
    };
  }, [audioUrl]);

  // رسم الموجة على Canvas
  const drawWaveform = useCallback(() => {
    if (!canvasRef.current || waveformData.length === 0) return;

    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();

    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;

    ctx.scale(dpr, dpr);

    const width = rect.width;
    const height = rect.height;
    const progress = duration > 0 ? Math.min(playbackTime / duration, 1) : 0;

    // مسح Canvas
    ctx.clearRect(0, 0, width, height);

    // رسم الموجة بشكل عصري (Rounded Bars)
    const barWidth = width / waveformData.length;
    const centerY = height / 2;

    // حساب الفراغات وعرض العمود ودوران الحواف ديناميكياً
    const gap = barWidth > 4 ? 2 : barWidth > 2 ? 1 : 0.5;
    const actualBarWidth = Math.max(barWidth - gap, 1.5);
    const radius = Math.min(actualBarWidth / 2, 4);

    waveformData.forEach((amplitude, index) => {
      // إعطاء أقل ارتفاع للبارات حتى في أوقات الصمت ليعطي شكلاً جمالياً متصلاً
      const minHeight = 4;
      const barHeight = Math.max(amplitude * height * 0.85, minHeight);
      const x = index * barWidth;
      const y = centerY - barHeight / 2;

      const barProgress = index / waveformData.length;

      // لون البار حسب التقدم مع تدرج شفافية عصري
      if (barProgress < progress) {
        ctx.fillStyle = progressColor;
      } else {
        // استخدام اللون الأساسي مع شفافية 60% للأجزاء التي لم يتم تشغيلها
        ctx.fillStyle = color;
        ctx.globalAlpha = 0.6;
      }

      ctx.beginPath();
      if (ctx.roundRect) {
        ctx.roundRect(x + (gap / 2), y, actualBarWidth, barHeight, radius);
      } else {
        ctx.rect(x + (gap / 2), y, actualBarWidth, barHeight);
      }
      ctx.fill();
      ctx.globalAlpha = 1.0; // إعادة الشفافية للحالة الأصلية
    });

    // رسم المنطقة المحددة
    if (selectedRegion && isSelecting) {
      const startX = (selectedRegion.start / duration) * width;
      const endX = (selectedRegion.end / duration) * width;
      const regionWidth = endX - startX;

      // خلفية شفافة
      ctx.fillStyle = 'rgba(59, 130, 246, 0.2)';
      ctx.fillRect(startX, 0, regionWidth, height);

      // إطار المنطقة
      ctx.strokeStyle = '#3B82F6';
      ctx.lineWidth = 3;
      ctx.strokeRect(startX, 0, regionWidth, height);

      // مقابض السحب
      const handleWidth = 10;
      const handleHeight = height;

      // مقبض البداية (أحمر)
      ctx.fillStyle = '#EF4444';
      ctx.fillRect(startX - handleWidth / 2, 0, handleWidth, handleHeight);

      // مقبض النهاية (أحمر)
      ctx.fillStyle = '#EF4444';
      ctx.fillRect(endX - handleWidth / 2, 0, handleWidth, handleHeight);

      // خط منتصف للسحب
      ctx.strokeStyle = '#3B82F6';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.moveTo(startX + regionWidth / 2, 0);
      ctx.lineTo(startX + regionWidth / 2, height);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }, [waveformData, duration, playbackTime, color, progressColor, selectedRegion, isSelecting]);

  // رسم الموجة عند التغيير
  useEffect(() => {
    drawWaveform();
  }, [drawWaveform]);

  // معالجة النقر
  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!canvasRef.current) return;

    const rect = canvasRef.current.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const clickedTime = (x / rect.width) * duration;

    if (!isSelecting) {
      // النقر العادي للانتقال
      console.log('🎯 النقر على الموجة:', clickedTime.toFixed(2), 'ثانية');
      onSeek(clickedTime);
      onClick?.(e);
    }
  };

  // معالجة بداية السحب
  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!isSelecting || !selectedRegion || !canvasRef.current) return;

    const rect = canvasRef.current.getBoundingClientRect();
    const x = e.clientX - rect.left;

    const startX = (selectedRegion.start / duration) * rect.width;
    const endX = (selectedRegion.end / duration) * rect.width;
    const middleX = (startX + endX) / 2;

    // تحديد نوع السحب
    if (Math.abs(x - startX) < 15) {
      setIsDragging('start');
      console.log('🔴 بدء سحب البداية');
    } else if (Math.abs(x - endX) < 15) {
      setIsDragging('end');
      console.log('🔴 بدء سحب النهاية');
    } else if (x > startX && x < endX) {
      setIsDragging('middle');
      console.log('🔵 بدء سحب المنتصف');
    }
  };

  // معالجة السحب
  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!isDragging || !selectedRegion || !canvasRef.current) return;

    const rect = canvasRef.current.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const currentTime = (x / rect.width) * duration;

    let newStart = selectedRegion.start;
    let newEnd = selectedRegion.end;
    const minDuration = 0.1; // الحد الأدنى للمدة

    if (isDragging === 'start') {
      newStart = Math.max(0, Math.min(currentTime, selectedRegion.end - minDuration));
    } else if (isDragging === 'end') {
      newEnd = Math.max(selectedRegion.start + minDuration, Math.min(currentTime, duration));
    } else if (isDragging === 'middle') {
      const regionDuration = selectedRegion.end - selectedRegion.start;
      const centerTime = currentTime;
      newStart = Math.max(0, centerTime - regionDuration / 2);
      newEnd = Math.min(duration, newStart + regionDuration);

      // تعديل إذا وصلنا للنهاية
      if (newEnd >= duration) {
        newEnd = duration;
        newStart = duration - regionDuration;
      }
    }

    setSelectedRegion({ start: newStart, end: newEnd });
  };

  // إيقاف السحب
  const handleMouseUp = () => {
    if (isDragging) {
      console.log('✋ انتهى السحب');
      setIsDragging(null);
    }
  };

  // بدء التحديد
  const startSelection = (e: React.MouseEvent) => {
    e.stopPropagation();
    console.log('✂️ بدء وضع التحديد');
    setIsSelecting(true);
    setSelectedRegion({
      start: duration * 0.2,
      end: duration * 0.8
    });
  };

  // تطبيق القص
  const applyTrim = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (selectedRegion && onTrim && segmentId) {
      console.log('✅ تطبيق القص:', selectedRegion);
      onTrim(segmentId, selectedRegion.start, selectedRegion.end);
      setSelectedRegion(null);
      setIsSelecting(false);
    }
  };

  // إلغاء التحديد
  const cancelSelection = (e: React.MouseEvent) => {
    e.stopPropagation();
    console.log('❌ إلغاء التحديد');
    setSelectedRegion(null);
    setIsSelecting(false);
  };

  // حذف المقطع
  const handleDelete = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (onDelete && segmentId) {
      if (confirm('🗑️ هل تريد حذف هذا المقطع نهائياً؟')) {
        console.log('🗑️ حذف المقطع:', segmentId);
        onDelete(segmentId);
      }
    }
  };

  return (
    <div ref={containerRef} className="relative w-full h-full group">
      {/* Canvas للموجة */}
      <canvas
        ref={canvasRef}
        className="w-full h-full cursor-pointer"
        onClick={handleCanvasClick}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        style={{
          display: 'block',
          cursor: isDragging ? 'grabbing' : isSelecting ? 'crosshair' : 'pointer'
        }}
      />

      {/* شاشة التحميل */}
      {!isLoaded && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/60 backdrop-blur-[2px]">
          <div className="flex flex-col items-center gap-3">
            <div className="w-8 h-8 border-4 border-primary/30 border-t-primary rounded-full animate-spin"></div>
            {/* Optional: Text removed for cleaner look or styled to match */}
            {/* <span className="text-xs text-white/80 font-medium tracking-wide">جارٍ التحميل...</span> */}
          </div>
        </div>
      )}





    </div>
  );
});

export default WaveformSegment;