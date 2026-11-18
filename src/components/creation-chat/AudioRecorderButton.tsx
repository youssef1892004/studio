'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Mic, Square } from 'lucide-react';
import toast from 'react-hot-toast';

export interface AudioRecorderButtonProps {
  uiLocale: 'ar' | 'en';
  disabled?: boolean;
  onRecorded: (file: File) => void;
}

export const AudioRecorderButton: React.FC<AudioRecorderButtonProps> = ({
  uiLocale,
  disabled = false,
  onRecorded,
}) => {
  const isAr = uiLocale === 'ar';
  const [isRecording, setIsRecording] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((tr) => tr.stop());
      }
    };
  }, []);

  const stopRecording = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    setIsRecording(false);
  };

  const startRecording = async () => {
    if (disabled || isRecording) return;
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      toast.error(
        isAr
          ? 'تسجيل الميكروفون غير مدعوم في هذا المتصفح. يمكنك رفع ملف صوتي بدلاً منه.'
          : 'Microphone recording is unavailable in this browser. You can upload an audio file instead.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];
      const mimeType = MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : MediaRecorder.isTypeSupported('audio/mp4')
          ? 'audio/mp4'
          : '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const finalType = recorder.mimeType || 'audio/webm';
        const ext = finalType.includes('mp4') ? 'm4a' : finalType.includes('ogg') ? 'ogg' : 'webm';
        const blob = new Blob(chunksRef.current, { type: finalType });
        if (blob.size > 0) {
          const file = new File([blob], `voice-note-${Date.now()}.${ext}`, { type: finalType });
          onRecorded(file);
        }
        stream.getTracks().forEach((tr) => tr.stop());
        streamRef.current = null;
      };

      recorder.start();
      setElapsedSec(0);
      setIsRecording(true);
      timerRef.current = setInterval(() => {
        setElapsedSec((prev) => prev + 1);
      }, 1000);
    } catch {
      toast.error(
        isAr
          ? 'تعذّر الوصول للميكروفون. تأكد من منح الإذن أو ارفع ملفاً صوتياً.'
          : 'Could not access microphone. Please grant permission or upload an audio file.'
      );
    }
  };

  return isRecording ? (
    <button
      type="button"
      onClick={stopRecording}
      className="px-2.5 py-1.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/50 text-rose-200 text-xs font-semibold flex items-center gap-1.5 transition-colors"
    >
      <Square className="w-3.5 h-3.5 fill-current animate-pulse" />
      <span>{isAr ? `إيقاف (${elapsedSec}ث)` : `Stop (${elapsedSec}s)`}</span>
    </button>
  ) : (
    <button
      type="button"
      onClick={startRecording}
      disabled={disabled}
      title={isAr ? 'تسجيل ملاحظة صوتية أو تعليق صوتي' : 'Record voice note or audio clip'}
      className="px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 hover:text-white text-xs font-medium flex items-center gap-1.5 transition-colors disabled:opacity-40"
    >
      <Mic className="w-3.5 h-3.5 text-cyan-400" />
      <span>{isAr ? 'تسجيل صوت' : 'Record Voice'}</span>
    </button>
  );
};
