'use client';

import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import Image from 'next/image';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  ExternalLink,
  Film,
  Globe,
  Home,
  Folder,
  FolderOpen,
  LayoutTemplate,
  Loader2,
  Lock,
  Menu,
  Plus,
  RefreshCw,
  Shield,
  ShieldCheck,
  Tv,
  Unlink,
  Upload,
  Video,
  Wand2,
  X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import type { SafeYouTubeChannel, YouTubePublishJob } from '@/lib/youtube/youtube-db';

interface StudioProjectItem {
  id: string;
  name: string;
  updated_at?: string;
}

function YouTubeBrandIcon({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
    </svg>
  );
}

function formatDateEn(value: string | number | undefined): string {
  if (!value) return '-';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export default function YouTubeManagementClient() {
  const authContext = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const { locale } = useLanguage();
  const isAr = locale === 'ar';

  const [channels, setChannels] = useState<SafeYouTubeChannel[]>([]);
  const [jobs, setJobs] = useState<YouTubePublishJob[]>([]);
  const [projects, setProjects] = useState<StudioProjectItem[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string>('');
  const [draftTitle, setDraftTitle] = useState('');
  const [draftDescription, setDraftDescription] = useState('');
  const [draftTags, setDraftTags] = useState('');
  const [draftPrivacy, setDraftPrivacy] = useState<'private' | 'unlisted' | 'public'>('private');

  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [channelToDisconnect, setChannelToDisconnect] = useState<SafeYouTubeChannel | null>(null);
  const [isDisconnecting, setIsDisconnecting] = useState(false);

  useEffect(() => {
    if (!authContext.isLoading && !authContext.user) {
      router.push(`/${locale}/login`);
    }
  }, [authContext.isLoading, authContext.user, router, locale]);

  const loadData = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setIsRefreshing(true);
      else setIsLoading(true);
      try {
        const [channelsRes, jobsRes, projectsRes] = await Promise.all([
          fetch('/api/youtube/channels', { cache: 'no-store' }),
          fetch('/api/youtube/jobs?limit=30', { cache: 'no-store' }),
          fetch('/api/projects', { cache: 'no-store' }),
        ]);

        if (channelsRes.ok) {
          const data = await channelsRes.json().catch(() => ({}));
          setChannels(Array.isArray(data?.channels) ? data.channels : []);
        }
        if (jobsRes.ok) {
          const data = await jobsRes.json().catch(() => ({}));
          setJobs(Array.isArray(data?.jobs) ? data.jobs : []);
        }
        if (projectsRes.ok) {
          const data = await projectsRes.json().catch(() => ({}));
          const list = Array.isArray(data?.projects) ? data.projects : Array.isArray(data) ? data : [];
          setProjects(list.map((p: any) => ({ id: String(p.id), name: String(p.name || 'Untitled Project'), updated_at: p.updated_at })));
          if (list.length > 0 && !selectedProjectId) {
            setSelectedProjectId(String(list[0].id));
            setDraftTitle(String(list[0].name || ''));
          }
        }
      } catch (err) {
        console.error('[YouTubeManagement] Load error:', err);
        toast.error(isAr ? 'تعذر تحميل بيانات YouTube' : 'Failed to load YouTube data');
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [isAr, selectedProjectId]
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('youtube_connected') === 'true') {
      const channelTitle = params.get('channel_title');
      toast.success(
        channelTitle
          ? isAr
            ? `تم ربط قناة YouTube (${channelTitle}) بنجاح!`
            : `YouTube channel "${channelTitle}" connected!`
          : isAr
            ? 'تم ربط قناة YouTube بنجاح!'
            : 'YouTube channel connected!'
      );
      params.delete('youtube_connected');
      params.delete('channel_id');
      params.delete('channel_title');
      window.history.replaceState(null, '', `${window.location.pathname}${params.toString() ? `?${params}` : ''}`);
      void loadData();
    } else if (params.get('youtube_error')) {
      const err = params.get('youtube_error');
      toast.error(
        err === 'cancelled' || err === 'access_denied'
          ? isAr
            ? 'تم إلغاء الربط أو رفض الصلاحيات.'
            : 'YouTube connection was cancelled or denied.'
          : isAr
            ? 'تعذر إتمام ربط حساب YouTube.'
            : 'Failed to connect YouTube account.'
      );
      params.delete('youtube_error');
      window.history.replaceState(null, '', `${window.location.pathname}${params.toString() ? `?${params}` : ''}`);
    }
  }, [isAr, loadData]);

  useEffect(() => {
    if (authContext.user?.id) {
      void loadData();
    }
  }, [authContext.user?.id, loadData]);

  const handleConnect = () => {
    const returnTo = pathname || `/${locale}/youtube`;
    window.location.href = `/api/youtube/auth?return_to=${encodeURIComponent(returnTo)}`;
  };

  const confirmDisconnect = async () => {
    if (!channelToDisconnect) return;
    setIsDisconnecting(true);
    try {
      const res = await fetch('/api/youtube/disconnect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ channelId: channelToDisconnect.channelId }),
      });
      if (res.ok) {
        toast.success(
          isAr
            ? `تم إلغاء ربط القناة "${channelToDisconnect.channelTitle}" بنجاح.`
            : `Disconnected "${channelToDisconnect.channelTitle}".`
        );
        setChannelToDisconnect(null);
        await loadData();
      } else {
        const errData = await res.json().catch(() => ({}));
        toast.error(errData.error || (isAr ? 'فشل إلغاء الربط' : 'Failed to disconnect'));
      }
    } catch (err: any) {
      toast.error(err?.message || (isAr ? 'حدث خطأ غير متوقع' : 'Unexpected error'));
    } finally {
      setIsDisconnecting(false);
    }
  };

  const switchLanguage = () => {
    const nextLocale = locale === 'ar' ? 'en' : 'ar';
    const segments = pathname.split('/');
    if (segments[1] === 'ar' || segments[1] === 'en') {
      segments[1] = nextLocale;
      router.push(segments.join('/'));
    } else {
      router.push(`/${nextLocale}${pathname}`);
    }
  };

  const activeChannel = channels[0] || null;
  const stats = useMemo(() => {
    const published = jobs.filter((j) => j.status === 'published').length;
    const processing = jobs.filter((j) => j.status === 'uploading' || j.status === 'processing').length;
    const failed = jobs.filter((j) => j.status === 'failed').length;
    return { total: jobs.length, published, processing, failed };
  }, [jobs]);

  const navLinks = [
    { href: `/${locale}/projects`, label: isAr ? 'الرئيسية' : 'Home', icon: Home, active: false },
    { href: `/${locale}/projects`, label: isAr ? 'المشاريع' : 'Projects', icon: Folder, active: false },
    { href: `/${locale}/demo`, label: isAr ? 'استوديو الفيديو' : 'Video Studio', icon: Film, active: false },
    { href: `/${locale}/tools`, label: isAr ? 'أدوات الذكاء' : 'AI Tools', icon: Wand2, active: false },
    { href: `/${locale}/subscription`, label: isAr ? 'الاشتراك والمحفظة' : 'Billing & Wallet', icon: LayoutTemplate, active: false },
    { href: `/${locale}/youtube`, label: isAr ? 'قناة يوتيوب' : 'YouTube Channel', icon: Tv, active: true },
  ];

  return (
    <div dir={isAr ? 'rtl' : 'ltr'} className="min-h-screen bg-[#040C1A] text-white flex font-sans">
      {/* Mobile Sidebar Backdrop */}
      {isMobileMenuOpen && (
        <div
          onClick={() => setIsMobileMenuOpen(false)}
          className="fixed inset-0 z-40 bg-black/70 backdrop-blur-sm lg:hidden"
        />
      )}

      {/* Unified V2 Sidebar */}
      <aside
        className={`fixed inset-y-0 ${isAr ? 'right-0 border-l' : 'left-0 border-r'} z-50 w-[248px] shrink-0 border-sky-400/15 bg-[#061224] flex flex-col transition-transform duration-300 lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${
          isMobileMenuOpen ? 'translate-x-0' : isAr ? 'translate-x-full' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between px-4 py-4 border-b border-sky-400/10">
          <Link href={`/${locale}/projects`} className="flex items-center gap-2.5 min-w-0">
            <Image src="/logo-full.png" alt="Muejam Studio" width={36} height={36} className="h-7 w-7 object-contain" />
            <span className="text-[15px] font-bold text-white truncate">
              {isAr ? 'معجم ستوديو' : 'Muejam Studio'}
            </span>
          </Link>
          <button
            type="button"
            onClick={() => setIsMobileMenuOpen(false)}
            className="lg:hidden text-slate-400 hover:text-white p-1"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {navLinks.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.label}
                href={item.href}
                onClick={() => setIsMobileMenuOpen(false)}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-[13px] font-medium transition-all ${
                  item.active
                    ? 'bg-gradient-to-r from-[#0E5EA3]/90 to-[#0B2D52]/85 text-white border border-sky-400/35 shadow-[0_0_20px_rgba(14,165,233,0.18)]'
                    : 'text-slate-300/85 hover:text-white hover:bg-[#0D213B]/80 border border-transparent'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${item.active ? 'text-cyan-300' : 'text-slate-400'}`} />
                <span className="truncate">{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="p-3 border-t border-sky-400/10">
          <div className="rounded-xl border border-sky-400/15 bg-[#0A1A30]/80 p-3 text-xs space-y-1">
            <div className="flex items-center gap-2 text-cyan-300 font-semibold">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>{isAr ? 'حماية OAuth مشفّرة' : 'Encrypted OAuth'}</span>
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              {isAr
                ? 'رموز الوصول تُشفّر بـ AES-256-GCM على الخادم ولا تصل للمتصفح.'
                : 'Tokens are encrypted with AES-256-GCM server-side only.'}
            </p>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 h-16 px-4 sm:px-6 border-b border-sky-400/12 bg-[#061224]/85 backdrop-blur-xl flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setIsMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-sky-400/20 text-slate-300"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="h-9 w-9 rounded-xl bg-red-500/15 border border-red-400/30 flex items-center justify-center text-red-400 shrink-0">
                <YouTubeBrandIcon className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h1 className="text-sm sm:text-base font-bold text-white truncate">
                  {isAr ? 'مساحة عمل قناة YouTube' : 'YouTube Creator Workspace'}
                </h1>
                <p className="text-[11px] text-slate-400 truncate hidden sm:block">
                  {isAr
                    ? 'إدارة الربط، تجهيز النشر، ومتابعة حالة رفع الفيديوهات'
                    : 'Manage channel OAuth, publishing workflow, and upload history'}
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={switchLanguage}
              className="px-2.5 py-1.5 rounded-lg border border-sky-400/20 bg-[#0A1A30] text-xs font-bold text-sky-200 hover:bg-[#102746]"
            >
              {isAr ? 'EN' : 'AR'}
            </button>
            <button
              type="button"
              onClick={() => void loadData(true)}
              disabled={isRefreshing || isLoading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-sky-400/20 bg-[#0A1A30] hover:bg-[#102746] text-xs font-semibold text-slate-200 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-cyan-300' : ''}`} />
              <span className="hidden sm:inline">{isAr ? 'تحديث' : 'Refresh'}</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-6xl w-full mx-auto space-y-6">
          {/* Status KPI Row (Real counts only — English digits) */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              {
                label: isAr ? 'حالة القناة' : 'Channel Status',
                value: activeChannel ? (isAr ? 'متصلة' : 'Connected') : isAr ? 'غير متصلة' : 'Disconnected',
                accent: activeChannel ? 'text-emerald-300' : 'text-slate-300',
              },
              {
                label: isAr ? 'إجمالي عمليات النشر' : 'Total Jobs',
                value: String(stats.total),
                accent: 'text-white font-mono tabular-nums',
              },
              {
                label: isAr ? 'تم نشرها بنجاح' : 'Published',
                value: String(stats.published),
                accent: 'text-cyan-300 font-mono tabular-nums',
              },
              {
                label: isAr ? 'فشلت / قيد الرفع' : 'Failed / Active',
                value: `${stats.failed} / ${stats.processing}`,
                accent: stats.failed > 0 ? 'text-amber-300 font-mono tabular-nums' : 'text-slate-200 font-mono tabular-nums',
              },
            ].map((card) => (
              <div
                key={card.label}
                className="rounded-2xl border border-sky-400/15 bg-[#08172B]/90 px-4 py-3.5 space-y-1"
              >
                <span className="text-[11px] font-medium text-slate-400 block">{card.label}</span>
                <span className={`text-lg font-extrabold block ${card.accent}`}>{card.value}</span>
              </div>
            ))}
          </div>

          {isLoading ? (
            <div className="rounded-2xl border border-sky-400/15 bg-[#08172B]/80 py-20 flex flex-col items-center justify-center gap-3">
              <Loader2 className="w-8 h-8 text-cyan-400 animate-spin" />
              <p className="text-xs text-slate-400">
                {isAr ? 'جارٍ التحقق من حالة ربط القناة...' : 'Checking real YouTube connection status...'}
              </p>
            </div>
          ) : !activeChannel ? (
            /* DISCONNECTED STATE */
            <div className="rounded-2xl border border-sky-400/20 bg-gradient-to-br from-[#0A1D36] to-[#061224] p-6 sm:p-10 space-y-6">
              <div className="max-w-2xl space-y-3">
                <span className="inline-flex items-center gap-2 rounded-full border border-red-400/30 bg-red-500/10 px-3 py-1 text-xs font-bold text-red-300">
                  <YouTubeBrandIcon className="w-3.5 h-3.5" />
                  <span>{isAr ? 'غير متصل حالياً' : 'Not Connected'}</span>
                </span>
                <h2 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
                  {isAr ? 'اربط قناتك على YouTube للنشر المباشر' : 'Connect your YouTube channel for direct publishing'}
                </h2>
                <p className="text-sm text-slate-300 leading-relaxed">
                  {isAr
                    ? 'انشر فيديوهاتك المصدّرة من معجم ستوديو مباشرةً إلى قناتك بصيغة خاصة أو غير مدرجة أو علنية، مع حفظ كامل سجل الرفع والتحقق الفعلي من YouTube.'
                    : 'Upload exported videos directly from Muejam Studio as Private, Unlisted, or Public, with persistent history and verified YouTube upload confirmation.'}
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {[
                  {
                    icon: Upload,
                    title: isAr ? 'رفع قابل للاستئناف' : 'Resumable Upload',
                    desc: isAr
                      ? 'رفع مجزّأ مستقر يحمي الفيديوهات الكبيرة من انقطاع الاتصال.'
                      : 'Chunked resumable sessions protect large HD exports.',
                  },
                  {
                    icon: Shield,
                    title: isAr ? 'أقل صلاحيات ممكنة' : 'Minimal OAuth Scopes',
                    desc: isAr
                      ? 'نطلب فقط youtube.upload و youtube.readonly لقراءة اسم القناة والرفع.'
                      : 'Requests only youtube.upload and youtube.readonly.',
                  },
                  {
                    icon: Lock,
                    title: isAr ? 'تحكم كامل بالخصوصية' : 'Privacy Controls',
                    desc: isAr
                      ? 'اختر خاص للمراجعة أو غير مدرج أو علني قبل أي نشر.'
                      : 'Review uploads safely as Private or Unlisted before publishing.',
                  },
                ].map((f) => {
                  const Icon = f.icon;
                  return (
                    <div key={f.title} className="rounded-xl border border-sky-400/15 bg-[#061326] p-4 space-y-1.5">
                      <Icon className="w-4 h-4 text-cyan-400" />
                      <div className="text-xs font-bold text-white">{f.title}</div>
                      <p className="text-[11px] text-slate-400 leading-relaxed">{f.desc}</p>
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={handleConnect}
                  className="inline-flex items-center gap-2.5 rounded-xl bg-gradient-to-r from-[#0EA5E9] to-[#2563EB] hover:from-[#38BDF8] hover:to-[#3B82F6] px-6 py-3 text-sm font-bold text-white shadow-[0_0_24px_rgba(14,165,233,0.3)] transition"
                >
                  <YouTubeBrandIcon className="w-4 h-4" />
                  <span>{isAr ? 'ربط قناة YouTube' : 'Connect YouTube Channel'}</span>
                </button>
                <span className="text-[11px] text-slate-400">
                  {isAr
                    ? 'لن يُعرض أي بيانات قناة وهمية قبل إتمام الربط الرسمي.'
                    : 'No placeholder channel metrics are shown before connecting.'}
                </span>
              </div>
            </div>
          ) : (
            /* CONNECTED STATE */
            <div className="space-y-6">
              {/* Connection Status Card */}
              <section className="rounded-2xl border border-sky-400/20 bg-[#08172B]/90 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
                <div className="flex items-center gap-4 min-w-0">
                  {activeChannel.thumbnailUrl ? (
                    <img
                      src={activeChannel.thumbnailUrl}
                      alt={activeChannel.channelTitle}
                      className="h-16 w-16 rounded-2xl object-cover border border-sky-400/35 shrink-0"
                    />
                  ) : (
                    <div className="h-16 w-16 rounded-2xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center text-cyan-300 font-bold text-xl shrink-0">
                      {activeChannel.channelTitle?.[0]?.toUpperCase() || 'YT'}
                    </div>
                  )}
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="text-lg font-extrabold text-white truncate">
                        {activeChannel.channelTitle}
                      </h2>
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/35 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                        {isAr ? 'متصلة' : 'Connected'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 text-xs text-slate-400 font-mono flex-wrap">
                      <span>{activeChannel.channelId}</span>
                      <span>•</span>
                      <span>{formatDateEn(activeChannel.createdAt)}</span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <a
                    href={`https://www.youtube.com/channel/${activeChannel.channelId}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-xl border border-sky-400/25 bg-[#0A1F3A] hover:bg-[#102B4F] px-3.5 py-2 text-xs font-semibold text-sky-100"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>{isAr ? 'زيارة القناة' : 'View Channel'}</span>
                  </a>
                  <button
                    type="button"
                    onClick={handleConnect}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-sky-400/25 bg-[#0A1F3A] hover:bg-[#102B4F] px-3.5 py-2 text-xs font-semibold text-sky-100"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>{isAr ? 'إعادة الربط' : 'Reconnect'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setChannelToDisconnect(activeChannel)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 px-3.5 py-2 text-xs font-semibold text-rose-300"
                  >
                    <Unlink className="w-3.5 h-3.5" />
                    <span>{isAr ? 'فصل' : 'Disconnect'}</span>
                  </button>
                </div>
              </section>

              {/* Publishing Workspace Card */}
              <section className="rounded-2xl border border-sky-400/20 bg-[#08172B]/90 p-5 sm:p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-sky-400/12 pb-3">
                  <div>
                    <h3 className="text-base font-bold text-white">
                      {isAr ? 'تجهيز فيديو للنشر' : 'Video Publishing Workspace'}
                    </h3>
                    <p className="text-xs text-slate-400">
                      {isAr
                        ? 'اختر مشروعاً من استوديو معجم وجهّز بيانات الفيديو قبل فتح نافذة التصدير والرفع.'
                        : 'Select a Muejam project and prepare metadata before opening the verified uploader.'}
                    </p>
                  </div>
                  <span className="text-[11px] font-mono text-cyan-300">
                    {projects.length} {isAr ? 'مشروع' : 'projects'}
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <label className="block space-y-1.5">
                    <span className="text-xs font-bold text-slate-200">{isAr ? 'المشروع' : 'Project'}</span>
                    <select
                      value={selectedProjectId}
                      onChange={(e) => {
                        setSelectedProjectId(e.target.value);
                        const match = projects.find((p) => p.id === e.target.value);
                        if (match) setDraftTitle(match.name);
                      }}
                      className="w-full rounded-xl border border-sky-400/20 bg-[#061326] px-3 py-2.5 text-xs sm:text-sm text-white focus:border-cyan-400/70 focus:outline-none"
                    >
                      {projects.length === 0 && <option value="">{isAr ? 'لا توجد مشاريع بعد' : 'No projects yet'}</option>}
                      {projects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block space-y-1.5">
                    <span className="text-xs font-bold text-slate-200">{isAr ? 'الخصوصية الافتراضية' : 'Privacy Status'}</span>
                    <select
                      value={draftPrivacy}
                      onChange={(e) => setDraftPrivacy(e.target.value as 'private' | 'unlisted' | 'public')}
                      className="w-full rounded-xl border border-sky-400/20 bg-[#061326] px-3 py-2.5 text-xs sm:text-sm text-white focus:border-cyan-400/70 focus:outline-none"
                    >
                      <option value="private">{isAr ? 'خاص (Private — موصى به للاختبار)' : 'Private (Recommended)'}</option>
                      <option value="unlisted">{isAr ? 'غير مدرج (Unlisted)' : 'Unlisted'}</option>
                      <option value="public">{isAr ? 'علني (Public)' : 'Public'}</option>
                    </select>
                  </label>

                  <label className="block space-y-1.5 md:col-span-2">
                    <span className="text-xs font-bold text-slate-200">{isAr ? 'عنوان الفيديو' : 'Video Title'}</span>
                    <input
                      type="text"
                      value={draftTitle}
                      onChange={(e) => setDraftTitle(e.target.value)}
                      placeholder={isAr ? 'أدخل عنواناً جذاباً للفيديو...' : 'Enter a clear YouTube title...'}
                      className="w-full rounded-xl border border-sky-400/20 bg-[#061326] px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-cyan-400/70 focus:outline-none"
                    />
                  </label>

                  <label className="block space-y-1.5 md:col-span-2">
                    <span className="text-xs font-bold text-slate-200">{isAr ? 'الوصف' : 'Description'}</span>
                    <textarea
                      rows={3}
                      value={draftDescription}
                      onChange={(e) => setDraftDescription(e.target.value)}
                      placeholder={isAr ? 'اكتب وصف الفيديو والروابط الهامة...' : 'Write video description and links...'}
                      className="w-full rounded-xl border border-sky-400/20 bg-[#061326] px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-cyan-400/70 focus:outline-none"
                    />
                  </label>

                  <label className="block space-y-1.5 md:col-span-2">
                    <span className="text-xs font-bold text-slate-200">{isAr ? 'الوسوم (Tags مفصولة بفاصلة)' : 'Tags (comma separated)'}</span>
                    <input
                      type="text"
                      value={draftTags}
                      onChange={(e) => setDraftTags(e.target.value)}
                      placeholder="muejam, ai video, arabic creator"
                      className="w-full rounded-xl border border-sky-400/20 bg-[#061326] px-3.5 py-2.5 text-xs text-white placeholder:text-slate-500 focus:border-cyan-400/70 focus:outline-none"
                    />
                  </label>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  <p className="text-[11px] text-slate-400">
                    {isAr
                      ? 'الرفع الفعلي يتم داخل الاستوديو بعد تصدير ملف MP4 والتحقق من تأكيد YouTube.'
                      : 'Actual upload runs inside Studio after MP4 export with verified YouTube confirmation.'}
                  </p>
                  <button
                    type="button"
                    disabled={!selectedProjectId}
                    onClick={() => router.push(`/${locale}/studio/${selectedProjectId}`)}
                    className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#0EA5E9] to-[#2563EB] hover:from-[#38BDF8] hover:to-[#3B82F6] disabled:opacity-40 px-5 py-2.5 text-xs font-bold text-white"
                  >
                    <Upload className="w-4 h-4" />
                    <span>{isAr ? 'فتح المشروع للتصدير والنشر' : 'Open Project to Export & Publish'}</span>
                    <ArrowRight className={`w-3.5 h-3.5 ${isAr ? 'rotate-180' : ''}`} />
                  </button>
                </div>
              </section>
            </div>
          )}

          {/* Publishing History (Visible always when jobs exist or connected) */}
          <section className="rounded-2xl border border-sky-400/15 bg-[#08172B]/80 p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-white">
                  {isAr ? 'سجل النشر والرفع' : 'Publishing History'}
                </h3>
                <p className="text-xs text-slate-400">
                  {isAr
                    ? 'سجل دائم لكل عملية نشر مع حالة التحقق وسبب الفشل إن وجد.'
                    : 'Persistent record of every upload with verified status and failure reasons.'}
                </p>
              </div>
              <span className="font-mono text-xs text-cyan-300">{jobs.length}</span>
            </div>

            {jobs.length === 0 ? (
              <div className="rounded-xl border border-dashed border-sky-400/20 bg-[#061326] py-12 text-center space-y-2">
                <Video className="w-9 h-9 text-slate-600 mx-auto" />
                <p className="text-sm font-semibold text-slate-300">
                  {isAr ? 'لا توجد عمليات نشر مسجّلة بعد' : 'No publishing jobs recorded yet'}
                </p>
                <p className="text-xs text-slate-500">
                  {isAr
                    ? 'صدّر أي فيديو من الاستوديو واختر النشر على YouTube ليظهر هنا.'
                    : 'Export any Studio project and publish to YouTube to track it here.'}
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {jobs.map((job) => {
                  const isPublished = job.status === 'published';
                  const isFailed = job.status === 'failed';
                  const isActive = job.status === 'uploading' || job.status === 'processing';
                  const ytUrl = job.youtubeVideoId
                    ? `https://www.youtube.com/watch?v=${job.youtubeVideoId}`
                    : null;

                  return (
                    <div
                      key={job.id}
                      className="rounded-xl border border-sky-400/15 bg-[#061326] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                    >
                      <div className="min-w-0 space-y-1">
                        <h4 className="text-sm font-bold text-white truncate">{job.title}</h4>
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                          <span className="inline-flex items-center gap-1 rounded bg-[#0A1E3A] border border-sky-400/15 px-2 py-0.5 text-slate-200">
                            {job.privacyStatus === 'private' ? (
                              <Lock className="w-3 h-3" />
                            ) : (
                              <Globe className="w-3 h-3 text-cyan-400" />
                            )}
                            <span>{job.privacyStatus}</span>
                          </span>
                          <span className="font-mono">{formatDateEn(job.createdAt)}</span>
                          {job.youtubeVideoId && (
                            <span className="font-mono text-cyan-300">ID: {job.youtubeVideoId}</span>
                          )}
                        </div>
                        {isFailed && job.errorMessage && (
                          <p className="text-[11px] text-rose-300">{job.errorMessage}</p>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {isPublished && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 border border-emerald-400/30 px-2.5 py-1 text-xs font-bold text-emerald-300">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            {isAr ? 'تم النشر' : 'Published'}
                          </span>
                        )}
                        {isActive && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/10 border border-sky-400/30 px-2.5 py-1 text-xs font-bold text-cyan-300 font-mono">
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            {job.uploadProgress}%
                          </span>
                        )}
                        {isFailed && (
                          <>
                            <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/10 border border-rose-400/30 px-2.5 py-1 text-xs font-bold text-rose-300">
                              <AlertTriangle className="w-3.5 h-3.5" />
                              {isAr ? 'فشل' : 'Failed'}
                            </span>
                            {job.projectId && (
                              <Link
                                href={`/${locale}/studio/${job.projectId}`}
                                className="rounded-lg border border-sky-400/30 bg-[#0A2542] px-2.5 py-1 text-xs font-semibold text-cyan-200 hover:bg-[#0F355C]"
                              >
                                {isAr ? 'إعادة المحاولة' : 'Retry'}
                              </Link>
                            )}
                          </>
                        )}
                        {ytUrl && (
                          <a
                            href={ytUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 rounded-lg bg-gradient-to-r from-[#0EA5E9] to-[#2563EB] px-3 py-1.5 text-xs font-bold text-white"
                          >
                            <span>{isAr ? 'مشاهدة' : 'Watch'}</span>
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </main>
      </div>

      {/* Disconnect Confirmation Modal */}
      {channelToDisconnect && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-sky-400/25 bg-[#06152B] p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-sky-400/15 pb-3">
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <Unlink className="w-4 h-4 text-rose-400" />
                <span>{isAr ? 'تأكيد فصل القناة' : 'Disconnect Channel'}</span>
              </h3>
              <button
                type="button"
                onClick={() => setChannelToDisconnect(null)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              {isAr
                ? `هل تريد فصل القناة "${channelToDisconnect.channelTitle}"؟ لن يتم حذف أي فيديوهات منشورة على YouTube.`
                : `Disconnect "${channelToDisconnect.channelTitle}"? Published YouTube videos will remain untouched.`}
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isDisconnecting}
                onClick={() => setChannelToDisconnect(null)}
                className="rounded-xl border border-sky-400/20 bg-[#0A1E3A] px-4 py-2 text-xs font-semibold text-slate-200"
              >
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="button"
                disabled={isDisconnecting}
                onClick={() => void confirmDisconnect()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 px-4 py-2 text-xs font-bold text-white"
              >
                {isDisconnecting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{isAr ? 'تأكيد الفصل' : 'Confirm'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
