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
  waveformStyle?: 'bars' | 'smooth' | 'cyber';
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
  quality = 'high',
  waveformStyle = 'bars'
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
          const targetSamples = 1600;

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

        // 🎨 توليد الموجة بدقة عالية مع الحفاظ على القمم الحقيقية (Transients & Peaks)
        const rawData = audioBuffer.getChannelData(0);
        const samples = 1600;
        const blockSize = Math.max(1, Math.floor(rawData.length / samples));
        const filteredData: number[] = [];

        for (let i = 0; i < samples; i++) {
          let peak = 0;
          for (let j = 0; j < blockSize; j++) {
            const index = i * blockSize + j;
            if (index < rawData.length) {
              const absVal = Math.abs(rawData[index]);
              if (absVal > peak) peak = absVal;
            }
          }
          filteredData.push(peak);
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

        // 🎛️ موجة صوتية غنية وواقعية تحاكي ترددات الصوت الحقيقية بدقة 1600 نقطة
        const fallbackData = Array.from({ length: 1600 }, (_, i) => {
          const envelope = Math.sin((i / 1600) * Math.PI);
          const baseFreq = Math.sin(i / 18) * 0.45 + 0.4;
          const harmonic = Math.sin(i / 5) * 0.25;
          const noise = (Math.random() - 0.5) * 0.2;
          const raw = (baseFreq + harmonic + noise) * envelope;
          return Math.max(0.08, Math.min(1, Math.abs(raw)));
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

  // رسم الموجة على Canvas بدقة متناهية مع دعم أنماط متعددة (Bars / Smooth / Cyber)
  const drawWaveform = useCallback(() => {
    if (!canvasRef.current || waveformData.length === 0) return;

    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;

    ctx.scale(dpr, dpr);

    const width = rect.width;
    const height = rect.height;
    const centerY = height / 2;
    const progress = duration > 0 ? Math.min(Math.max(0, playbackTime / duration), 1) : 0;

    // مسح Canvas
    ctx.clearRect(0, 0, width, height);

    // =========================================================================
    // STYLE 1: 'bars' (High-Density DAW Mirrored Spectrum - استوديو متقدم عالي الدقة)
    // =========================================================================
    if (waveformStyle === 'bars') {
      const step = 2.6; // 1.6px bar + 1.0px gap
      const numBars = Math.max(12, Math.floor(width / step));
      const gap = 0.9;
      const actualBarWidth = Math.max(1.1, (width - (numBars - 1) * gap) / numBars);

      // خط المنتصف التفاعلي Luminous Baseline
      ctx.strokeStyle = 'rgba(0, 229, 255, 0.22)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, centerY);
      ctx.lineTo(width, centerY);
      ctx.stroke();

      for (let b = 0; b < numBars; b++) {
        const x = b * (actualBarWidth + gap);
        const startIdx = Math.floor((b / numBars) * waveformData.length);
        const endIdx = Math.max(startIdx + 1, Math.floor(((b + 1) / numBars) * waveformData.length));
        let amp = 0;
        for (let s = startIdx; s < endIdx; s++) {
          if (waveformData[s] > amp) amp = waveformData[s];
        }

        const perceptualAmp = Math.pow(amp, 0.85);
        const barHeight = Math.max(perceptualAmp * (height * 0.84), 2.5);
        const halfH = barHeight / 2;
        const y = centerY - halfH;

        const isPlayed = (x / width) <= progress;

        if (isPlayed) {
          // الجزء المشغل: تدرج سيان نيون مشع مع توهج
          const grad = ctx.createLinearGradient(0, y, 0, y + barHeight);
          grad.addColorStop(0, '#00F0FF');
          grad.addColorStop(0.5, '#00A6FB');
          grad.addColorStop(1, '#00F0FF');
          ctx.fillStyle = grad;
        } else {
          // الجزء القادم: تدرج معدني كحلي/سماوي أنيق
          const grad = ctx.createLinearGradient(0, y, 0, y + barHeight);
          grad.addColorStop(0, '#38BDF8');
          grad.addColorStop(0.5, '#0284C7');
          grad.addColorStop(1, '#38BDF8');
          ctx.fillStyle = grad;
          ctx.globalAlpha = 0.55;
        }

        ctx.beginPath();
        if (ctx.roundRect) {
          ctx.roundRect(x, y, actualBarWidth, barHeight, Math.min(actualBarWidth / 2, 1.2));
        } else {
          ctx.rect(x, y, actualBarWidth, barHeight);
        }
        ctx.fill();
        ctx.globalAlpha = 1.0;
      }
    }

    // =========================================================================
    // STYLE 2: 'smooth' (Fluid Sound Wave Envelope - موجة ناعمة متصلة وممتلئة بتدرج نيون)
    // =========================================================================
    else if (waveformStyle === 'smooth') {
      const numPoints = Math.max(20, Math.floor(width / 3.5));
      const points: { x: number; top: number; bottom: number }[] = [];

      for (let i = 0; i <= numPoints; i++) {
        const x = (i / numPoints) * width;
        const startIdx = Math.floor((i / numPoints) * waveformData.length);
        const endIdx = Math.max(startIdx + 1, Math.floor(((i + 1) / numPoints) * waveformData.length));
        let amp = 0;
        for (let s = startIdx; s < endIdx; s++) {
          if (waveformData[s] > amp) amp = waveformData[s];
        }
        const perceptualAmp = Math.pow(amp, 0.85);
        const halfH = Math.max(perceptualAmp * (height * 0.42), 2.5);
        points.push({ x, top: centerY - halfH, bottom: centerY + halfH });
      }

      // 1. رسم المساحة المظللة بين القمم العلوية والسفلية
      ctx.beginPath();
      ctx.moveTo(points[0].x, points[0].top);
      for (let i = 1; i < points.length; i++) {
        const prev = points[i - 1];
        const curr = points[i];
        const xc = (prev.x + curr.x) / 2;
        const yc = (prev.top + curr.top) / 2;
        ctx.quadraticCurveTo(prev.x, prev.top, xc, yc);
      }
      ctx.lineTo(points[points.length - 1].x, points[points.length - 1].bottom);
      for (let i = points.length - 2; i >= 0; i--) {
        const next = points[i + 1];
        const curr = points[i];
        const xc = (next.x + curr.x) / 2;
        const yc = (next.bottom + curr.bottom) / 2;
        ctx.quadraticCurveTo(next.x, next.bottom, xc, yc);
      }
      ctx.closePath();

      const fillGrad = ctx.createLinearGradient(0, 0, 0, height);
      fillGrad.addColorStop(0, 'rgba(0, 240, 255, 0.40)');
      fillGrad.addColorStop(0.5, 'rgba(0, 166, 251, 0.08)');
      fillGrad.addColorStop(1, 'rgba(0, 240, 255, 0.40)');
      ctx.fillStyle = fillGrad;
      ctx.fill();

      // 2. رسم خط الحواف العلوية النيون
      ctx.strokeStyle = '#00F0FF';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(points[0].x, points[0].top);
      for (let i = 1; i < points.length; i++) {
        const prev = points[i - 1];
        const curr = points[i];
        const xc = (prev.x + curr.x) / 2;
        const yc = (prev.top + curr.top) / 2;
        ctx.quadraticCurveTo(prev.x, prev.top, xc, yc);
      }
      ctx.stroke();

      // 3. رسم خط الحواف السفلية النيون
      ctx.beginPath();
      ctx.moveTo(points[0].x, points[0].bottom);
      for (let i = 1; i < points.length; i++) {
        const prev = points[i - 1];
        const curr = points[i];
        const xc = (prev.x + curr.x) / 2;
        const yc = (prev.bottom + curr.bottom) / 2;
        ctx.quadraticCurveTo(prev.x, prev.bottom, xc, yc);
      }
      ctx.stroke();

      // تغطية الجزء المشغل بتوهج مشرق
      if (progress > 0) {
        const progressX = progress * width;
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, progressX, height);
        ctx.clip();
        ctx.fillStyle = 'rgba(0, 240, 255, 0.25)';
        ctx.fillRect(0, 0, progressX, height);
        ctx.restore();
      }
    }

    // =========================================================================
    // STYLE 3: 'cyber' (3D Acoustic Mesh Wireframe - شبكة سايبر مستقبلية وموجات متداخلة)
    // =========================================================================
    else if (waveformStyle === 'cyber') {
      const numSlices = Math.max(16, Math.floor(width / 5.5));

      // خطوط الشبكة العمودية (Wireframe Ribs)
      ctx.strokeStyle = 'rgba(0, 229, 255, 0.20)';
      ctx.lineWidth = 0.8;
      for (let i = 0; i <= numSlices; i++) {
        const x = (i / numSlices) * width;
        const sampleIdx = Math.floor((i / numSlices) * waveformData.length);
        const amp = waveformData[sampleIdx] || 0.1;
        const halfH = Math.max(amp * (height * 0.44), 3);
        ctx.beginPath();
        ctx.moveTo(x, centerY - halfH);
        ctx.lineTo(x, centerY + halfH);
        ctx.stroke();
      }

      // تموجات الساين المتداخلة المتأثرة بقوة الصوت
      for (let layer = 0; layer < 3; layer++) {
        const phase = layer * 1.6;
        const isLead = layer === 0;
        ctx.beginPath();
        for (let x = 0; x <= width; x += 3) {
          const normX = x / width;
          const sampleIdx = Math.floor(normX * waveformData.length);
          const amp = waveformData[sampleIdx] || 0.15;
          const wave = Math.sin(normX * 16 + phase) * (amp * height * 0.38);
          const y = centerY + wave;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = isLead ? '#00F0FF' : 'rgba(56, 189, 248, 0.45)';
        ctx.lineWidth = isLead ? 1.8 : 1.0;
        ctx.stroke();
      }

      // تغطية تشغيل إلكترونية
      if (progress > 0) {
        ctx.fillStyle = 'rgba(0, 240, 255, 0.15)';
        ctx.fillRect(0, 0, progress * width, height);
      }
    }

    // رسم المنطقة المحددة للقص (Trim Selection Overlay)
    if (selectedRegion && isSelecting) {
      const startX = (selectedRegion.start / duration) * width;
      const endX = (selectedRegion.end / duration) * width;
      const regionWidth = endX - startX;

      ctx.fillStyle = 'rgba(59, 130, 246, 0.2)';
      ctx.fillRect(startX, 0, regionWidth, height);

      ctx.strokeStyle = '#3B82F6';
      ctx.lineWidth = 2;
      ctx.strokeRect(startX, 0, regionWidth, height);

      const handleWidth = 8;
      const handleHeight = height;

      ctx.fillStyle = '#EF4444';
      ctx.fillRect(startX - handleWidth / 2, 0, handleWidth, handleHeight);
      ctx.fillRect(endX - handleWidth / 2, 0, handleWidth, handleHeight);
    }
  }, [waveformData, duration, playbackTime, color, progressColor, selectedRegion, isSelecting, waveformStyle]);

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