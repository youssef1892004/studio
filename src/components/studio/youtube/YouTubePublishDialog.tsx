'use client';

import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  CheckCircle2,
  AlertTriangle,
  Upload,
  ExternalLink,
  RotateCcw,
  Download,
  Loader2,
  Lock,
  Globe,
  EyeOff,
  LogOut,
  ShieldCheck,
  Copy,
  Check,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useLanguage } from '@/contexts/LanguageContext';
import { downloadBlob } from '../studio-page/utils/downloadBlob';
import { uploadVideoDirectToYouTube, DirectUploadError } from '@/lib/youtube/youtube-client-uploader';

export interface YouTubePublishDialogProps {
  isOpen: boolean;
  onClose: () => void;
  completedBlob: Blob | null;
  completedFileName?: string;
  projectName?: string;
  projectId?: string;
}

interface ConnectedChannel {
  id: string;
  channelId: string;
  channelTitle: string;
  thumbnailUrl?: string;
}

function YouTubeBrandIcon({ className = "w-5 h-5" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor">
      <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/>
    </svg>
  );
}

export function YouTubePublishDialog({
  isOpen,
  onClose,
  completedBlob,
  completedFileName = 'muejam_video.mp4',
  projectName = '',
  projectId,
}: YouTubePublishDialogProps) {
  const { locale } = useLanguage();
  const isAr = locale === 'ar';

  const [step, setStep] = useState<'checking' | 'not_connected' | 'form' | 'uploading' | 'success' | 'failed'>('checking');
  const [channels, setChannels] = useState<ConnectedChannel[]>([]);
  const [selectedChannel, setSelectedChannel] = useState<ConnectedChannel | null>(null);

  // Form State
  const [title, setTitle] = useState(projectName || 'فيديو استوديو معجم');
  const [description, setDescription] = useState(
    'تم إنشاء وتصدير هذا الفيديو عبر استوديو معجم للذكاء الاصطناعي.\nhttps://studio.muejam.com'
  );
  const [tags, setTags] = useState('معجم,ذكاء_اصطناعي,فيديو,studio');
  const [privacyStatus, setPrivacyStatus] = useState<'private' | 'unlisted' | 'public'>('private');

  // Upload Progress & Result State
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadedBytes, setUploadedBytes] = useState(0);
  const [totalBytes, setTotalBytes] = useState(0);
  const [publishedVideoId, setPublishedVideoId] = useState<string | null>(null);
  const [publishedVideoUrl, setPublishedVideoUrl] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isDisconnecting, setIsDisconnecting] = useState(false);
  const [hasCopied, setHasCopied] = useState(false);

  const abortControllerRef = useRef<AbortController | null>(null);

  const handleCopyLink = () => {
    if (publishedVideoUrl && typeof navigator !== 'undefined') {
      navigator.clipboard.writeText(publishedVideoUrl);
      setHasCopied(true);
      toast.success(isAr ? 'تم نسخ الرابط بنجاح!' : 'Link copied to clipboard!');
      setTimeout(() => setHasCopied(false), 2000);
    }
  };

  // Check connected channel on open
  useEffect(() => {
    if (!isOpen) return;

    if (projectName && !title) {
      setTitle(projectName);
    }

    checkConnectedChannels();
  }, [isOpen, projectName]);

  const checkConnectedChannels = async () => {
    setStep('checking');
    try {
      const res = await fetch('/api/youtube/channels');
      if (res.status === 401) {
        toast.error(isAr ? 'يرجى تسجيل الدخول أولاً' : 'Please log in first');
        setStep('not_connected');
        return;
      }
      const data = await res.json();
      if (data.channels && data.channels.length > 0) {
        setChannels(data.channels);
        setSelectedChannel(data.channels[0]);
        setStep('form');
      } else {
        setChannels([]);
        setSelectedChannel(null);
        setStep('not_connected');
      }
    } catch (err) {
      setStep('not_connected');
    }
  };

  const handleConnect = () => {
    // Top-level redirect avoiding window.opener due to strict COOP: same-origin
    const currentPath = window.location.pathname + window.location.search;
    window.location.href = `/api/youtube/auth?return_to=${encodeURIComponent(currentPath)}`;
  };

  const handleDisconnect = async () => {
    if (!selectedChannel) return;
    setIsDisconnecting(true);
    try {
      const res = await fetch('/api/youtube/disconnect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ channelId: selectedChannel.channelId }),
      });
      if (res.ok) {
        toast.success(isAr ? 'تم إلغاء ربط القناة بنجاح' : 'Channel disconnected');
        await checkConnectedChannels();
      } else {
        toast.error(isAr ? 'تعذر إلغاء الربط' : 'Failed to disconnect');
      }
    } catch {
      toast.error(isAr ? 'تعذر إلغاء الربط' : 'Failed to disconnect');
    } finally {
      setIsDisconnecting(false);
    }
  };

  const handleStartPublish = async () => {
    if (!completedBlob) {
      toast.error(isAr ? 'ملف الفيديو غير متوفر' : 'Video blob is not available');
      return;
    }

    if (!selectedChannel) {
      toast.error(isAr ? 'يرجى اختيار قناة YouTube' : 'Please select a YouTube channel');
      return;
    }

    if (!title.trim()) {
      toast.error(isAr ? 'يرجى إدخال عنوان الفيديو' : 'Please enter a video title');
      return;
    }

    setStep('uploading');
    setUploadProgress(0);
    setUploadedBytes(0);
    setTotalBytes(completedBlob.size);
    setErrorMessage(null);

    abortControllerRef.current = new AbortController();

    let jobId: string | null = null;

    try {
      // 1. Request upload session initiation from our backend
      const tagList = tags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);

      const initRes = await fetch('/api/youtube/upload-init', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channelId: selectedChannel.channelId,
          title: title.trim(),
          description: description.trim(),
          tags: tagList,
          privacyStatus,
          fileSize: completedBlob.size,
          projectId,
        }),
      });

      const initData = await initRes.json();

      if (!initRes.ok || !initData.uploadUrl) {
        if (initData.errorCode === 'QUOTA_EXCEEDED') {
          throw new DirectUploadError(
            isAr
              ? 'تم تجاوز الحصة اليومية المسموحة لـ YouTube API. يرجى إعادة المحاولة غداً أو تحديث حصة المشروع.'
              : 'YouTube API daily quota exceeded. Please try again tomorrow.',
            'QUOTA_EXCEEDED'
          );
        }
        if (initData.errorCode === 'AUTH_REVOKED') {
          throw new DirectUploadError(
            isAr
              ? 'انتهت صلاحية الربط مع YouTube. يرجى إعادة ربط القناة.'
              : 'YouTube authorization expired. Please reconnect.',
            'AUTH_REVOKED'
          );
        }
        throw new DirectUploadError(initData.error || 'Failed to initialize YouTube session', 'INIT_FAILED');
      }

      jobId = initData.jobId;
      const uploadUrl = initData.uploadUrl;
      const uploadChunkUrl = initData.uploadChunkUrl || '/api/youtube/upload-chunk';
      const sessionToken = initData.sessionToken;

      // 2. Upload blob through server-mediated resumable chunk pipeline
      const uploadResult = await uploadVideoDirectToYouTube({
        uploadUrl,
        uploadChunkUrl,
        sessionToken,
        jobId: jobId || undefined,
        blob: completedBlob,
        onProgress: (p) => {
          setUploadProgress(p.percentage);
          setUploadedBytes(p.uploadedBytes);
          setTotalBytes(p.totalBytes);
        },
        signal: abortControllerRef.current.signal,
      });

      // 3. Confirm success with backend
      const completeRes = await fetch('/api/youtube/upload-complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jobId,
          youtubeVideoId: uploadResult.youtubeVideoId,
        }),
      });

      const completeData = await completeRes.json();
      const finalUrl = completeData.videoUrl || `https://www.youtube.com/watch?v=${uploadResult.youtubeVideoId}`;

      setPublishedVideoId(uploadResult.youtubeVideoId);
      setPublishedVideoUrl(finalUrl);
      setStep('success');
      toast.success(isAr ? 'تم نشر الفيديو على YouTube بنجاح!' : 'Video successfully published to YouTube!');
    } catch (err: any) {
      console.error('[YouTube Publish] Upload error:', err);

      if (err.code === 'UPLOAD_CANCELLED') {
        toast(isAr ? 'تم إلغاء عملية الرفع' : 'Upload cancelled');
        setStep('form');
        return;
      }

      const displayError =
        err?.message || (isAr ? 'حدث خطأ أثناء رفع الفيديو إلى YouTube' : 'Upload failed');
      setErrorMessage(displayError);
      setStep('failed');

      // Inform backend of failure if job was created
      if (jobId) {
        fetch('/api/youtube/upload-failed', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            jobId,
            errorCode: err?.code || 'UPLOAD_FAILED',
            errorMessage: displayError,
          }),
        }).catch(() => {});
      }
    }
  };

  const handleCancelUpload = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
  };

  const handleDownload = () => {
    if (completedBlob) {
      downloadBlob(completedBlob, completedFileName);
    }
  };

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 sm:p-6 select-none">
        {/* Backdrop */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={() => {
            if (step !== 'uploading') onClose();
          }}
          className="absolute inset-0 bg-black/85 backdrop-blur-md"
        />

        {/* Modal Window */}
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 10 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 10 }}
          transition={{ duration: 0.2 }}
          className="relative w-full max-w-xl bg-zinc-950 border border-zinc-800 rounded-3xl shadow-2xl overflow-hidden flex flex-col z-10"
        >
          {/* Header */}
          <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-800/80 bg-zinc-900/50">
            <div className="flex items-center gap-2.5 text-zinc-100 font-bold text-sm">
              <div className="w-8 h-8 rounded-xl bg-red-600/15 border border-red-500/30 text-red-500 flex items-center justify-center shadow-sm">
                <YouTubeBrandIcon className="w-4 h-4" />
              </div>
              <span>{isAr ? 'نشر الفيديو على YouTube' : 'Publish Video to YouTube'}</span>
            </div>

            {step !== 'uploading' && (
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/80 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Body Content */}
          <div className="p-6">
            {/* 1. Checking State */}
            {step === 'checking' && (
              <div className="py-12 flex flex-col items-center justify-center space-y-4 text-center">
                <Loader2 className="w-8 h-8 text-red-500 animate-spin" />
                <p className="text-xs text-zinc-400">
                  {isAr ? 'جارٍ التحقق من حسابات YouTube المتصلة...' : 'Checking connected YouTube accounts...'}
                </p>
              </div>
            )}

            {/* 2. Not Connected State */}
            {step === 'not_connected' && (
              <div className="py-8 flex flex-col items-center justify-center text-center space-y-5">
                <div className="w-16 h-16 rounded-2xl bg-red-600/10 border border-red-500/20 text-red-500 flex items-center justify-center shadow-lg shadow-red-500/5">
                  <YouTubeBrandIcon className="w-8 h-8" />
                </div>

                <div className="space-y-1.5 max-w-md">
                  <h3 className="text-base font-bold text-zinc-100">
                    {isAr ? 'ربط قناة YouTube الخاصة بك' : 'Connect your YouTube Channel'}
                  </h3>
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    {isAr
                      ? 'قم بربط قناتك لنشر مقاطع الفيديو المُصدّرة بجودة عالية مباشرة بنقرة واحدة دون الحاجة لتحميلها وإعادة رفعها يدوياً.'
                      : 'Connect your channel to publish exported high-quality videos directly with one click.'}
                  </p>
                </div>

                <div className="bg-zinc-900/60 border border-zinc-800 rounded-xl p-3.5 max-w-md w-full text-xs text-zinc-400 space-y-2 text-right">
                  <div className="flex items-center gap-2 text-zinc-200 font-medium">
                    <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>{isAr ? 'معايير أمان موثوقة' : 'Security Standards'}</span>
                  </div>
                  <ul className="list-disc list-inside space-y-1 text-[11px] text-zinc-400">
                    <li>{isAr ? 'يتم تشفير الرموز الآمنة ولا تُكشف أبداً للمتصفح' : 'Tokens encrypted server-side'}</li>
                    <li>{isAr ? 'الافتراضي نشر خاص (Private) لحماية خصوصيتك' : 'Default privacy is Private'}</li>
                    <li>{isAr ? 'يمكنك إلغاء الربط وسحب الصلاحيات في أي وقت' : 'Revoke access anytime'}</li>
                  </ul>
                </div>

                <div className="pt-2 w-full max-w-md flex flex-col sm:flex-row gap-3">
                  <button
                    type="button"
                    onClick={handleConnect}
                    className="flex-1 py-3 px-4 rounded-xl bg-red-600 hover:bg-red-500 text-white font-bold text-xs shadow-lg shadow-red-600/20 transition-all flex items-center justify-center gap-2 cursor-pointer hover:scale-[1.01]"
                  >
                    <YouTubeBrandIcon className="w-4 h-4" />
                    <span>{isAr ? 'تسجيل الدخول وربط YouTube' : 'Sign in & Connect YouTube'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-3 rounded-xl border border-zinc-800 hover:bg-zinc-800 text-zinc-300 font-medium text-xs transition-colors"
                  >
                    {isAr ? 'إلغاء' : 'Cancel'}
                  </button>
                </div>

                <div className="text-[11px] text-zinc-500 text-center leading-relaxed max-w-md pt-1">
                  {isAr ? (
                    <>
                      بربط حسابك، فإنك توافق على{' '}
                      <a
                        href="https://www.youtube.com/t/terms"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-zinc-400 hover:text-zinc-200 underline"
                      >
                        شروط خدمة YouTube
                      </a>
                      {' '}و{' '}
                      <a
                        href="https://policies.google.com/privacy"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-zinc-400 hover:text-zinc-200 underline"
                      >
                        سياسة خصوصية Google
                      </a>
                      . راجع أيضاً{' '}
                      <a
                        href="/privacy"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-zinc-400 hover:text-zinc-200 underline"
                      >
                        سياسة الخصوصية
                      </a>
                      {' '}و{' '}
                      <a
                        href="/terms"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-zinc-400 hover:text-zinc-200 underline"
                      >
                        شروط الاستخدام
                      </a>
                      .
                    </>
                  ) : (
                    <>
                      By connecting, you agree to the{' '}
                      <a
                        href="https://www.youtube.com/t/terms"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-zinc-400 hover:text-zinc-200 underline"
                      >
                        YouTube Terms of Service
                      </a>
                      {' '}and{' '}
                      <a
                        href="https://policies.google.com/privacy"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-zinc-400 hover:text-zinc-200 underline"
                      >
                        Google Privacy Policy
                      </a>
                      . View Muejam Studio&apos;s{' '}
                      <a
                        href="/privacy"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-zinc-400 hover:text-zinc-200 underline"
                      >
                        Privacy Policy
                      </a>
                      {' '}and{' '}
                      <a
                        href="/terms"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-zinc-400 hover:text-zinc-200 underline"
                      >
                        Terms
                      </a>
                      .
                    </>
                  )}
                </div>
              </div>
            )}

            {/* 3. Form State */}
            {step === 'form' && selectedChannel && (
              <div className="space-y-4">
                {/* Connected Channel Pill */}
                <div className="bg-zinc-900/80 border border-zinc-800/90 rounded-2xl p-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    {selectedChannel.thumbnailUrl ? (
                      <img
                        src={selectedChannel.thumbnailUrl}
                        alt={selectedChannel.channelTitle}
                        className="w-10 h-10 rounded-full border border-zinc-700 object-cover shrink-0"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-full bg-red-600/20 text-red-500 flex items-center justify-center font-bold text-xs shrink-0">
                        YT
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-bold text-xs text-zinc-100 truncate block">
                          {selectedChannel.channelTitle}
                        </span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                          {isAr ? 'متصل' : 'Connected'}
                        </span>
                      </div>
                      <span className="text-[10px] text-zinc-500 block truncate font-mono">
                        {selectedChannel.channelId}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleDisconnect}
                    disabled={isDisconnecting}
                    className="px-2.5 py-1.5 rounded-lg border border-zinc-800 hover:bg-red-500/10 hover:border-red-500/30 text-zinc-400 hover:text-red-400 text-[11px] font-medium transition-colors flex items-center gap-1.5 shrink-0"
                  >
                    {isDisconnecting ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <LogOut className="w-3 h-3" />
                    )}
                    <span>{isAr ? 'إلغاء الربط' : 'Disconnect'}</span>
                  </button>
                </div>

                {/* Video Metadata Form */}
                <div className="space-y-3.5">
                  {/* Title */}
                  <div>
                    <label className="block text-[11px] font-medium text-zinc-300 mb-1 text-right">
                      {isAr ? 'عنوان الفيديو على YouTube *' : 'Video Title *'}
                    </label>
                    <input
                      type="text"
                      maxLength={100}
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder={isAr ? 'أدخل عنواناً جذاباً للفيديو...' : 'Enter video title...'}
                      className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3.5 py-2 text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-red-500/60 focus:ring-1 focus:ring-red-500/40 text-right"
                    />
                    <div className="flex justify-between text-[10px] text-zinc-500 mt-1">
                      <span>{title.length}/100</span>
                    </div>
                  </div>

                  {/* Description */}
                  <div>
                    <label className="block text-[11px] font-medium text-zinc-300 mb-1 text-right">
                      {isAr ? 'الوصف (Description)' : 'Description'}
                    </label>
                    <textarea
                      rows={3}
                      maxLength={5000}
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder={isAr ? 'وصف الفيديو وروابط التواصل...' : 'Video description...'}
                      className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3.5 py-2 text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-red-500/60 focus:ring-1 focus:ring-red-500/40 text-right resize-none"
                    />
                  </div>

                  {/* Tags & Privacy Grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {/* Tags */}
                    <div>
                      <label className="block text-[11px] font-medium text-zinc-300 mb-1 text-right">
                        {isAr ? 'الوسوم (مفصولة بفواصل)' : 'Tags (comma separated)'}
                      </label>
                      <input
                        type="text"
                        value={tags}
                        onChange={(e) => setTags(e.target.value)}
                        placeholder="معجم, فيديو, تكنولوجيا"
                        className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-red-500/60 text-right"
                      />
                    </div>

                    {/* Privacy */}
                    <div>
                      <label className="block text-[11px] font-medium text-zinc-300 mb-1 text-right">
                        {isAr ? 'حالة الخصوصية (Privacy) *' : 'Privacy Status *'}
                      </label>
                      <select
                        value={privacyStatus}
                        onChange={(e) => setPrivacyStatus(e.target.value as any)}
                        className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-zinc-100 focus:outline-none focus:border-red-500/60 text-right"
                      >
                        <option value="private">
                          {isAr ? 'خاص (Private) - موصى به للأمان' : 'Private (Recommended)'}
                        </option>
                        <option value="unlisted">
                          {isAr ? 'غير مدرج (Unlisted) - متاح بالرابط' : 'Unlisted'}
                        </option>
                        <option value="public">
                          {isAr ? 'علني (Public) - متاح للجميع' : 'Public'}
                        </option>
                      </select>
                    </div>
                  </div>

                  {/* Privacy Notice Banner */}
                  <div className="p-2.5 rounded-xl bg-zinc-900/60 border border-zinc-800/80 flex items-center gap-2 text-[11px] text-zinc-400">
                    <Lock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span>
                      {isAr
                        ? 'الوضع الافتراضي هو "خاص" لضمان معاينتك للفيديو على YouTube قبل مشاركته علناً.'
                        : 'Default is Private so you can review the video on YouTube before going public.'}
                    </span>
                  </div>
                </div>

                {/* Actions */}
                <div className="pt-3 flex items-center gap-3">
                  <button
                    type="button"
                    onClick={handleStartPublish}
                    className="flex-1 py-3 px-4 rounded-xl bg-red-600 hover:bg-red-500 text-white font-bold text-xs shadow-lg shadow-red-600/20 transition-all flex items-center justify-center gap-2 cursor-pointer hover:scale-[1.01]"
                  >
                    <Upload className="w-4 h-4" />
                    <span>{isAr ? 'بدء النشر على YouTube' : 'Start Publishing to YouTube'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-3 rounded-xl border border-zinc-800 hover:bg-zinc-800 text-zinc-300 font-medium text-xs transition-colors"
                  >
                    {isAr ? 'إلغاء' : 'Cancel'}
                  </button>
                </div>
              </div>
            )}

            {/* 4. Uploading State */}
            {step === 'uploading' && (
              <div className="py-8 flex flex-col items-center justify-center space-y-6 text-center">
                <div className="relative">
                  <div className="w-20 h-20 rounded-full border-4 border-red-500/20 border-t-red-500 animate-spin" />
                  <div className="absolute inset-0 flex items-center justify-center">
                    <span className="font-mono text-lg font-black text-white">{uploadProgress}%</span>
                  </div>
                </div>

                <div className="space-y-1.5 max-w-sm">
                  <h3 className="text-base font-bold text-zinc-100">
                    {uploadProgress < 100
                      ? isAr ? 'جارٍ رفع الفيديو مباشرة إلى YouTube...' : 'Uploading directly to YouTube...'
                      : isAr ? 'جارٍ معالجة وتأكيد الفيديو لدى YouTube...' : 'Processing video with YouTube...'}
                  </h3>
                  <p className="text-xs text-zinc-400 font-mono">
                    {uploadedBytes > 0
                      ? `${(uploadedBytes / (1024 * 1024)).toFixed(1)} MB / ${(totalBytes / (1024 * 1024)).toFixed(1)} MB`
                      : isAr ? 'جارٍ تهيئة الجلسة الآمنة...' : 'Initializing secure session...'}
                  </p>
                </div>

                {/* Linear bar */}
                <div className="w-full max-w-xs h-2 bg-zinc-900 border border-zinc-800 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-red-600 to-amber-500 transition-all duration-300 rounded-full"
                    style={{ width: `${uploadProgress}%` }}
                  />
                </div>

                <p className="text-[11px] text-zinc-500">
                  {isAr
                    ? 'يتم الرفع بشكل مشفر ومجزأ عبر خادم معجم الوسيط إلى YouTube مباشرة وبأعلى استقرار.'
                    : 'Encrypted chunk streaming directly to YouTube with server-mediated recovery.'}
                </p>

                <button
                  type="button"
                  onClick={handleCancelUpload}
                  className="px-5 py-2 rounded-xl border border-zinc-800 hover:bg-zinc-800 text-zinc-300 text-xs font-medium transition-colors"
                >
                  {isAr ? 'إلغاء الرفع' : 'Cancel Upload'}
                </button>
              </div>
            )}

            {/* 5. Success State */}
            {step === 'success' && (
              <div className="py-6 flex flex-col items-center justify-center space-y-5 text-center">
                <div className="w-16 h-16 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex items-center justify-center shadow-lg shadow-emerald-500/10">
                  <CheckCircle2 className="w-9 h-9 stroke-[2.2]" />
                </div>

                <div className="space-y-1 max-w-md">
                  <h3 className="text-lg font-bold text-zinc-100">
                    {isAr ? 'تم نشر الفيديو على YouTube بنجاح!' : 'Published Successfully to YouTube!'}
                  </h3>
                  <p className="text-xs text-zinc-400">
                    {isAr
                      ? 'تم تأكيد استلام الفيديو في قناتك، وهو متاح الآن بالرابط أدناه وفقاً لإعدادات الخصوصية المحددة.'
                      : 'Video received by YouTube and available according to privacy settings.'}
                  </p>
                </div>

                {/* Video Link Card */}
                {publishedVideoUrl && (
                  <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-3.5 max-w-md w-full flex items-center justify-between gap-3 text-left">
                    <div className="min-w-0 flex-1">
                      <span className="text-[10px] text-zinc-500 block mb-0.5">
                        {isAr ? 'رابط الفيديو' : 'Video URL'}
                      </span>
                      <a
                        href={publishedVideoUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs font-mono text-red-400 hover:text-red-300 hover:underline truncate block"
                      >
                        {publishedVideoUrl}
                      </a>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={handleCopyLink}
                        className="p-2.5 rounded-xl border border-zinc-800 hover:bg-zinc-800 text-zinc-300 hover:text-white transition-colors"
                        title={isAr ? 'نسخ الرابط' : 'Copy link'}
                      >
                        {hasCopied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                      </button>

                      <a
                        href={publishedVideoUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="p-2.5 rounded-xl bg-red-600/15 hover:bg-red-600/25 border border-red-500/30 text-red-400 hover:text-red-300 transition-colors"
                        title={isAr ? 'فتح على YouTube' : 'Open in YouTube'}
                      >
                        <ExternalLink className="w-4 h-4" />
                      </a>
                    </div>
                  </div>
                )}

                {/* Actions */}
                <div className="pt-2 w-full max-w-md flex flex-col sm:flex-row gap-2.5">
                  {publishedVideoUrl && (
                    <a
                      href={publishedVideoUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-1 py-3 px-4 rounded-xl bg-red-600 hover:bg-red-500 text-white font-bold text-xs shadow-lg shadow-red-600/20 transition-all flex items-center justify-center gap-2"
                    >
                      <ExternalLink className="w-4 h-4" />
                      <span>{isAr ? 'مشاهدة على YouTube' : 'View on YouTube'}</span>
                    </a>
                  )}

                  <button
                    type="button"
                    onClick={handleDownload}
                    className="py-3 px-4 rounded-xl border border-zinc-800 hover:bg-zinc-800 text-zinc-200 font-medium text-xs transition-colors flex items-center justify-center gap-2"
                  >
                    <Download className="w-4 h-4" />
                    <span>{isAr ? 'تحميل نسخة MP4' : 'Download MP4'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={onClose}
                    className="py-3 px-5 rounded-xl border border-zinc-800 hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 text-xs font-medium transition-colors"
                  >
                    {isAr ? 'تم' : 'Done'}
                  </button>
                </div>
              </div>
            )}

            {/* 6. Error State */}
            {step === 'failed' && (
              <div className="py-6 flex flex-col items-center justify-center space-y-5 text-center">
                <div className="w-16 h-16 rounded-2xl bg-red-500/15 border border-red-500/30 text-red-400 flex items-center justify-center shadow-lg shadow-red-500/10">
                  <AlertTriangle className="w-9 h-9 stroke-[2.2]" />
                </div>

                <div className="space-y-1 max-w-md">
                  <h3 className="text-lg font-bold text-zinc-100">
                    {isAr ? 'تعذر إتمام النشر على YouTube' : 'Failed to publish to YouTube'}
                  </h3>
                  <p className="text-xs text-zinc-400">
                    {isAr
                      ? 'حدث خطأ أثناء الاتصال أو الرفع. يمكنك مراجعة السبب وإعادة المحاولة، مع الاحتفاظ بإمكانية تحميل الفيديو محلياً.'
                      : 'An error occurred during upload. You can retry, or download the video directly.'}
                  </p>
                </div>

                {errorMessage && (
                  <div className="bg-red-950/30 border border-red-800/40 rounded-xl p-3.5 text-xs text-red-300 max-w-md w-full text-right font-mono break-words">
                    {errorMessage}
                  </div>
                )}

                <div className="pt-2 w-full max-w-md flex flex-col sm:flex-row gap-2.5">
                  <button
                    type="button"
                    onClick={() => setStep('form')}
                    className="flex-1 py-3 px-4 rounded-xl bg-red-600 hover:bg-red-500 text-white font-bold text-xs shadow-lg shadow-red-600/20 transition-all flex items-center justify-center gap-2"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>{isAr ? 'إعادة المحاولة' : 'Try Again'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleDownload}
                    className="py-3 px-4 rounded-xl border border-zinc-800 hover:bg-zinc-800 text-zinc-200 font-medium text-xs transition-colors flex items-center justify-center gap-2"
                  >
                    <Download className="w-4 h-4" />
                    <span>{isAr ? 'تحميل الفيديو محلياً' : 'Download Video'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={onClose}
                    className="py-3 px-4 rounded-xl border border-zinc-800 hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 text-xs font-medium transition-colors"
                  >
                    {isAr ? 'إغلاق' : 'Close'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
