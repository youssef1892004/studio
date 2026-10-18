"use client";

import React, { useEffect, useState, useCallback } from "react";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  ExternalLink,
  Film,
  Globe,
  Loader2,
  Lock,
  LogOut,
  Plus,
  RefreshCw,
  Shield,
  Sparkles,
  Tv,
  Unlink,
  Video,
  X,
} from "lucide-react";
import toast from "react-hot-toast";

import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { ProjectsSidebar } from "@/components/projects/ProjectsSidebar";
import { TopHeader } from "@/components/projects/TopHeader";
import { SafeYouTubeChannel, YouTubePublishJob } from "@/lib/youtube/youtube-db";

function YouTubeBrandIcon({ className = "w-5 h-5" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor">
      <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
    </svg>
  );
}

export default function YouTubeManagementClient() {
  const authContext = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const { t, locale } = useLanguage();
  const isAr = locale === "ar";

  // Data State
  const [channels, setChannels] = useState<SafeYouTubeChannel[]>([]);
  const [jobs, setJobs] = useState<YouTubePublishJob[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  // Disconnect Confirmation Modal
  const [channelToDisconnect, setChannelToDisconnect] = useState<SafeYouTubeChannel | null>(null);
  const [isDisconnecting, setIsDisconnecting] = useState(false);

  // Authentication check
  useEffect(() => {
    if (!authContext.isLoading && !authContext.user) {
      router.push("/login");
    }
  }, [authContext.isLoading, authContext.user, router]);

  // Handle OAuth Return feedback in URL
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);

    if (params.get("youtube_connected") === "true") {
      const channelTitle = params.get("channel_title");
      toast.success(
        channelTitle
          ? isAr
            ? `تم ربط قناة YouTube (${channelTitle}) بنجاح!`
            : `YouTube channel "${channelTitle}" connected successfully!`
          : isAr
          ? "تم ربط قناة YouTube بنجاح!"
          : "YouTube channel connected successfully!"
      );
      // Clean query params
      params.delete("youtube_connected");
      params.delete("channel_id");
      params.delete("channel_title");
      const newQuery = params.toString() ? `?${params.toString()}` : "";
      window.history.replaceState(null, "", `${window.location.pathname}${newQuery}`);
      loadData();
    } else if (params.get("youtube_error")) {
      const err = params.get("youtube_error");
      const msg =
        err === "cancelled"
          ? isAr
            ? "تم إلغاء عملية ربط YouTube"
            : "YouTube connection was cancelled"
          : err === "access_denied"
          ? isAr
            ? "تم رفض صلاحيات الوصول إلى YouTube. تأكد من الموافقة على الأذونات."
            : "YouTube access was denied. Please approve the permissions."
          : isAr
          ? "تعذر إتمام ربط حساب YouTube. يرجى المحاولة مرة أخرى."
          : "Failed to connect YouTube account. Please try again.";
      toast.error(msg);
      params.delete("youtube_error");
      const newQuery = params.toString() ? `?${params.toString()}` : "";
      window.history.replaceState(null, "", `${window.location.pathname}${newQuery}`);
    }
  }, [isAr]);

  // Fetch Channels & Published Videos from Real Backend
  const loadData = useCallback(async (isRefresh = false) => {
    if (isRefresh) setIsRefreshing(true);
    else setIsLoading(true);

    try {
      // 1. Fetch connected channels
      const channelsRes = await fetch("/api/youtube/channels", { cache: "no-store" });
      if (channelsRes.ok) {
        const channelsData = await channelsRes.json();
        setChannels(channelsData.channels || []);
      }

      // 2. Fetch publication records
      const jobsRes = await fetch("/api/youtube/jobs?limit=30", { cache: "no-store" });
      if (jobsRes.ok) {
        const jobsData = await jobsRes.json();
        setJobs(jobsData.jobs || []);
      }
    } catch (err) {
      console.error("[YouTubeManagement] Load error:", err);
      toast.error(isAr ? "تعذر تحميل بيانات YouTube" : "Failed to load YouTube data");
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [isAr]);

  useEffect(() => {
    if (authContext.user?.id) {
      loadData();
    }
  }, [authContext.user?.id, loadData]);

  // Initiate Google OAuth Flow
  const handleConnect = () => {
    const returnTo = pathname || "/youtube";
    window.location.href = `/api/youtube/auth?return_to=${encodeURIComponent(returnTo)}`;
  };

  // Disconnect Channel Confirmation
  const confirmDisconnect = async () => {
    if (!channelToDisconnect) return;
    setIsDisconnecting(true);

    try {
      const res = await fetch("/api/youtube/disconnect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ channelId: channelToDisconnect.channelId }),
      });

      if (res.ok) {
        toast.success(
          isAr
            ? `تم إلغاء ربط القناة "${channelToDisconnect.channelTitle}" بنجاح.`
            : `Disconnected channel "${channelToDisconnect.channelTitle}" successfully.`
        );
        setChannelToDisconnect(null);
        await loadData();
      } else {
        const errData = await res.json().catch(() => ({}));
        toast.error(errData.error || (isAr ? "فشل إلغاء الربط" : "Failed to disconnect"));
      }
    } catch (err: any) {
      toast.error(err.message || (isAr ? "حدث خطأ غير متوقع" : "Unexpected error"));
    } finally {
      setIsDisconnecting(false);
    }
  };

  const switchLanguage = () => {
    const nextLocale = locale === "ar" ? "en" : "ar";
    const segments = pathname.split("/");
    if (segments[1] === "ar" || segments[1] === "en") {
      segments[1] = nextLocale;
      router.push(segments.join("/"));
      router.refresh();
    } else {
      router.push(`/${nextLocale}${pathname}`);
      router.refresh();
    }
  };

  const activeChannel = channels[0] || null;

  return (
    <div
      dir={isAr ? "rtl" : "ltr"}
      className="min-h-screen text-[#F8FAFC] flex flex-col font-sans bg-[#090D16]"
    >
      <div className="flex flex-row flex-1">
        <ProjectsSidebar
          t={t}
          user={authContext.user}
          isMobileMenuOpen={isMobileMenuOpen}
          onCloseMobileMenu={() => setIsMobileMenuOpen(false)}
          onLogout={() => authContext.logout()}
        />

        {/* Main Content Area */}
        <main className="flex-1 min-w-0 overflow-y-auto relative">
          <TopHeader
            t={t}
            locale={locale}
            router={router}
            onOpenMobileMenu={() => setIsMobileMenuOpen(true)}
            onSwitchLanguage={switchLanguage}
          />

          <div className="container mx-auto px-4 sm:px-8 py-10 max-w-[1200px]">
            {/* Page Header */}
            <div className="mb-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-slate-800/80 pb-6">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-2xl bg-red-600/15 border border-red-500/30 flex items-center justify-center text-red-500 shadow-lg shadow-red-500/10 shrink-0">
                  <YouTubeBrandIcon className="w-6 h-6" />
                </div>
                <div>
                  <div className="flex items-center gap-3">
                    <h1 className="text-2xl sm:text-3xl font-black text-slate-100 tracking-tight">
                      {isAr ? "إدارة قناة YouTube" : "YouTube Channel Hub"}
                    </h1>
                    {activeChannel ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-500/10 border border-emerald-500/30 text-emerald-400">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                        {isAr ? "متصل" : "Connected"}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-800 border border-slate-700 text-slate-400">
                        {isAr ? "غير متصل" : "Not Connected"}
                      </span>
                    )}
                  </div>
                  <p className="text-xs sm:text-sm text-slate-400 mt-1">
                    {isAr
                      ? "اربط قناتك الرسمية لنشر مقاطع الفيديو المصممة بنقرة واحدة، ومتابعة سجل الرفع والتحقق."
                      : "Connect your official channel to publish exported videos in one click and track upload history."}
                  </p>
                </div>
              </div>

              {/* Action buttons */}
              <div className="flex items-center gap-2.5 self-end sm:self-auto">
                <button
                  onClick={() => loadData(true)}
                  disabled={isRefreshing || isLoading}
                  className="p-2 sm:px-3 sm:py-2 rounded-xl border border-slate-800 hover:border-slate-700 bg-slate-900/60 hover:bg-slate-900 text-slate-300 text-xs font-medium transition-all flex items-center gap-2"
                  title={isAr ? "تحديث البيانات" : "Refresh"}
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? "animate-spin text-primary" : ""}`} />
                  <span className="hidden sm:inline">{isAr ? "تحديث" : "Refresh"}</span>
                </button>

                <button
                  onClick={() => router.push("/projects")}
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold shadow-md shadow-blue-600/20 transition-all flex items-center gap-2"
                >
                  <Plus className="w-4 h-4" />
                  <span>{isAr ? "مشروع جديد للنشر" : "Create Video to Publish"}</span>
                </button>
              </div>
            </div>

            {/* Loading State */}
            {isLoading ? (
              <div className="flex flex-col items-center justify-center py-24 text-center">
                <Loader2 className="w-10 h-10 text-primary animate-spin mb-4" />
                <p className="text-sm font-medium text-slate-400 animate-pulse">
                  {isAr ? "جارٍ فحص حالة الربط مع YouTube..." : "Checking YouTube connection status..."}
                </p>
              </div>
            ) : !activeChannel ? (
              /* DISCONNECTED STATE */
              <div className="space-y-6">
                <div className="rounded-2xl border border-slate-800/90 bg-gradient-to-b from-slate-900/90 to-slate-950 p-6 sm:p-10 shadow-2xl relative overflow-hidden">
                  <div className="absolute top-0 right-0 w-96 h-96 bg-red-600/5 blur-3xl pointer-events-none rounded-full" />
                  <div className="max-w-2xl">
                    <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-red-600/10 border border-red-500/20 text-red-400 text-xs font-bold mb-4">
                      <YouTubeBrandIcon className="w-4 h-4" />
                      <span>{isAr ? "تكامل YouTube المباشر" : "Direct YouTube Integration"}</span>
                    </div>

                    <h2 className="text-xl sm:text-2xl font-black text-slate-100 mb-3 tracking-tight">
                      {isAr
                        ? "انشر فيديوهاتك على YouTube بنقرة واحدة من المحرر"
                        : "Publish directly to YouTube with one click from Studio"}
                    </h2>

                    <p className="text-sm text-slate-300 leading-relaxed mb-6">
                      {isAr
                        ? "من خلال ربط قناتك على YouTube، يمكنك رفع الفيديوهات النهائية فور تصديرها بجودة عالية (1080p / 2K) دون الحاجة لتحميل الملف على جهازك ثم إعادة رفعه يدوياً. يتم النشر باختيارك كفيديو خاص للمراجعة أو غير مدرج أو علني."
                        : "By connecting your YouTube channel, you can publish exported videos immediately in full quality (1080p / 2K) without the hassle of downloading and manual re-uploading. Select Private, Unlisted, or Public."}
                    </p>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-8">
                      <div className="p-3.5 rounded-xl border border-slate-800/80 bg-slate-900/50">
                        <div className="text-primary font-bold text-xs mb-1">
                          {isAr ? "⚡ رفع فوري ومستقر" : "⚡ Resumable Chunking"}
                        </div>
                        <p className="text-[11px] text-slate-400">
                          {isAr
                            ? "استئناف تلقائي في حال انقطاع الشبكة بدون فقدان التقدم."
                            : "Auto-reconnect and resume without restarting from scratch."}
                        </p>
                      </div>

                      <div className="p-3.5 rounded-xl border border-slate-800/80 bg-slate-900/50">
                        <div className="text-primary font-bold text-xs mb-1">
                          {isAr ? "🔒 أمان تام للبيانات" : "🔒 Server-Side Encryption"}
                        </div>
                        <p className="text-[11px] text-slate-400">
                          {isAr
                            ? "مفاتيح الوصول مشفرة على الخادم ولا تظهر للمتصفح نهائياً."
                            : "Access tokens remain encrypted server-side and never exposed."}
                        </p>
                      </div>

                      <div className="p-3.5 rounded-xl border border-slate-800/80 bg-slate-900/50">
                        <div className="text-primary font-bold text-xs mb-1">
                          {isAr ? "🎯 تحكم كامل بالخصوصية" : "🎯 Privacy Controls"}
                        </div>
                        <p className="text-[11px] text-slate-400">
                          {isAr
                            ? "حدد العنوان والوصف والوسوم والخصوصية قبل النشر."
                            : "Set title, description, tags, and visibility beforehand."}
                        </p>
                      </div>
                    </div>

                    <button
                      onClick={handleConnect}
                      className="px-7 py-3 rounded-xl bg-red-600 hover:bg-red-500 text-white font-bold text-sm shadow-xl shadow-red-600/25 transition-all flex items-center gap-3 cursor-pointer hover:scale-[1.02] active:scale-95"
                    >
                      <YouTubeBrandIcon className="w-5 h-5" />
                      <span>{isAr ? "ربط قناة YouTube الآن" : "Connect YouTube Channel Now"}</span>
                    </button>

                    <p className="text-[11px] text-slate-500 mt-3 flex items-center gap-1.5">
                      <Shield className="w-3.5 h-3.5 text-slate-400" />
                      <span>
                        {isAr
                          ? "معجم يطلب فقط تصريح رفع المقاطع دون تعديل مقاطعك السابقة أو بيانات حسابك."
                          : "Muejam requests only video upload permissions without modifying existing content."}
                      </span>
                    </p>

                    <p className="text-[11px] text-slate-500 mt-2 text-center max-w-md leading-relaxed">
                      {isAr ? (
                        <>
                          بربط حسابك، فإنك توافق على{" "}
                          <a
                            href="https://www.youtube.com/t/terms"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-slate-400 hover:text-slate-200 underline"
                          >
                            شروط خدمة YouTube
                          </a>{" "}
                          و{" "}
                          <a
                            href="https://policies.google.com/privacy"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-slate-400 hover:text-slate-200 underline"
                          >
                            سياسة خصوصية Google
                          </a>
                          . راجع أيضاً{" "}
                          <a
                            href="/ar/privacy"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-slate-400 hover:text-slate-200 underline"
                          >
                            سياسة الخصوصية
                          </a>{" "}
                          و{" "}
                          <a
                            href="/ar/terms"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-slate-400 hover:text-slate-200 underline"
                          >
                            شروط الاستخدام
                          </a>
                          .
                        </>
                      ) : (
                        <>
                          By connecting, you agree to the{" "}
                          <a
                            href="https://www.youtube.com/t/terms"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-slate-400 hover:text-slate-200 underline"
                          >
                            YouTube Terms of Service
                          </a>{" "}
                          and{" "}
                          <a
                            href="https://policies.google.com/privacy"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-slate-400 hover:text-slate-200 underline"
                          >
                            Google Privacy Policy
                          </a>
                          . View our{" "}
                          <a
                            href="/en/privacy"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-slate-400 hover:text-slate-200 underline"
                          >
                            Privacy Policy
                          </a>{" "}
                          and{" "}
                          <a
                            href="/en/terms"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-slate-400 hover:text-slate-200 underline"
                          >
                            Terms
                          </a>
                          .
                        </>
                      )}
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              /* CONNECTED STATE */
              <div className="space-y-8">
                {/* Channel Details Card */}
                <div className="rounded-2xl border border-slate-800/90 bg-slate-900/60 p-6 sm:p-7 shadow-xl">
                  <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
                    <div className="flex items-center gap-4">
                      {activeChannel.thumbnailUrl ? (
                        <img
                          src={activeChannel.thumbnailUrl}
                          alt={activeChannel.channelTitle}
                          className="w-16 h-16 rounded-2xl object-cover border-2 border-red-500/30 shadow-md shrink-0"
                        />
                      ) : (
                        <div className="w-16 h-16 rounded-2xl bg-red-600/20 border-2 border-red-500/30 flex items-center justify-center text-red-500 font-bold text-xl shrink-0">
                          {activeChannel.channelTitle?.[0]?.toUpperCase() || "YT"}
                        </div>
                      )}

                      <div className="space-y-1">
                        <div className="flex items-center gap-2.5 flex-wrap">
                          <h2 className="text-lg sm:text-xl font-bold text-slate-100">
                            {activeChannel.channelTitle}
                          </h2>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 border border-emerald-500/30 text-emerald-400">
                            {isAr ? "قناة مفعلة" : "Active Channel"}
                          </span>
                        </div>

                        <div className="flex items-center gap-3 text-xs text-slate-400 font-mono flex-wrap">
                          <span>ID: {activeChannel.channelId}</span>
                          <span className="text-slate-600">•</span>
                          <span>
                            {isAr ? "تاريخ الربط:" : "Connected:"}{" "}
                            {new Date(activeChannel.createdAt || Date.now()).toLocaleDateString(
                              isAr ? "ar-EG" : "en-US",
                              { month: "short", day: "numeric", year: "numeric" }
                            )}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 w-full sm:w-auto">
                      <a
                        href={`https://www.youtube.com/channel/${activeChannel.channelId}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex-1 sm:flex-initial px-4 py-2.5 rounded-xl border border-slate-700 hover:border-slate-600 bg-slate-800/80 hover:bg-slate-800 text-slate-200 text-xs font-semibold transition-colors flex items-center justify-center gap-2"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>{isAr ? "زيارة القناة" : "View Channel"}</span>
                      </a>

                      <button
                        onClick={() => setChannelToDisconnect(activeChannel)}
                        className="px-4 py-2.5 rounded-xl border border-red-500/20 hover:border-red-500/40 bg-red-500/10 hover:bg-red-500/20 text-red-400 text-xs font-semibold transition-colors flex items-center justify-center gap-2"
                      >
                        <Unlink className="w-3.5 h-3.5" />
                        <span>{isAr ? "إلغاء الربط" : "Disconnect"}</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Published Videos & History Section */}
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-lg font-bold text-slate-100">
                        {isAr ? "سجل مقاطع الفيديو المنشورة" : "Published Videos History"}
                      </h3>
                      <p className="text-xs text-slate-400">
                        {isAr
                          ? "المقاطع التي تم رفعها ونشرها مباشرة من استوديو معجم."
                          : "Videos exported and published directly from Muejam Studio."}
                      </p>
                    </div>

                    <span className="text-xs text-slate-400 font-mono">
                      {jobs.length} {isAr ? "مقطع" : "records"}
                    </span>
                  </div>

                  {jobs.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-slate-800 p-12 text-center bg-slate-900/20">
                      <Film className="w-12 h-12 text-slate-700 mx-auto mb-3" />
                      <h4 className="text-sm font-bold text-slate-400 mb-1">
                        {isAr ? "لم تقم بنشر أي مقطع فيديو بعد" : "No videos published yet"}
                      </h4>
                      <p className="text-xs text-slate-500 max-w-sm mx-auto mb-5">
                        {isAr
                          ? "افتح أي مشروع في الاستوديو واضغط على 'تصدير' ثم اختر 'نشر على YouTube'."
                          : "Open any project in Studio, click 'Export' and choose 'Publish to YouTube'."}
                      </p>
                      <button
                        onClick={() => router.push("/projects")}
                        className="px-5 py-2.5 rounded-xl bg-primary text-primary-foreground font-bold text-xs hover:bg-primary/90 transition-all inline-flex items-center gap-2"
                      >
                        <Video className="w-4 h-4" />
                        <span>{isAr ? "الذهاب إلى المشاريع" : "Go to Projects"}</span>
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-3">
                      {jobs.map((job) => {
                        const isPublished = job.status === "published";
                        const isUploading = job.status === "uploading" || job.status === "processing";
                        const isFailed = job.status === "failed";
                        const youtubeUrl = job.youtubeVideoId
                          ? `https://www.youtube.com/watch?v=${job.youtubeVideoId}`
                          : null;

                        return (
                          <div
                            key={job.id}
                            className="rounded-xl border border-slate-800/90 bg-slate-900/50 hover:bg-slate-900/80 p-4 transition-all flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4"
                          >
                            <div className="flex items-start gap-3.5 min-w-0">
                              <div className="w-10 h-10 rounded-xl bg-slate-800 border border-slate-700/80 flex items-center justify-center text-slate-400 shrink-0 mt-0.5">
                                <YouTubeBrandIcon className="w-5 h-5 text-red-500" />
                              </div>

                              <div className="min-w-0">
                                <h4 className="text-sm font-bold text-slate-200 truncate mb-1">
                                  {job.title}
                                </h4>

                                <div className="flex items-center gap-2 text-[11px] text-slate-400 flex-wrap">
                                  {/* Privacy status badge */}
                                  <span className="inline-flex items-center gap-1 px-2 py-0.2 rounded bg-slate-800 border border-slate-700 text-slate-300">
                                    {job.privacyStatus === "private" ? (
                                      <>
                                        <Lock className="w-2.5 h-2.5" />
                                        <span>{isAr ? "خاص" : "Private"}</span>
                                      </>
                                    ) : job.privacyStatus === "unlisted" ? (
                                      <>
                                        <Globe className="w-2.5 h-2.5 text-amber-400" />
                                        <span>{isAr ? "غير مدرج" : "Unlisted"}</span>
                                      </>
                                    ) : (
                                      <>
                                        <Globe className="w-2.5 h-2.5 text-emerald-400" />
                                        <span>{isAr ? "علني" : "Public"}</span>
                                      </>
                                    )}
                                  </span>

                                  <span className="text-slate-600">•</span>

                                  {/* Date */}
                                  <span className="flex items-center gap-1 font-mono text-[10px]">
                                    <Clock className="w-3 h-3 text-slate-500" />
                                    {new Date(job.createdAt).toLocaleDateString(
                                      isAr ? "ar-EG" : "en-US",
                                      { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }
                                    )}
                                  </span>

                                  {job.youtubeVideoId && (
                                    <>
                                      <span className="text-slate-600">•</span>
                                      <span className="font-mono text-slate-400">ID: {job.youtubeVideoId}</span>
                                    </>
                                  )}
                                </div>
                              </div>
                            </div>

                            {/* Status and Action */}
                            <div className="flex items-center gap-3 self-end sm:self-auto shrink-0">
                              {isPublished && (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-500/10 border border-emerald-500/30 text-emerald-400">
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>{isAr ? "تم النشر" : "Published"}</span>
                                </span>
                              )}

                              {isUploading && (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-blue-500/10 border border-blue-500/30 text-blue-400">
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  <span>{isAr ? `جارٍ الرفع (${job.uploadProgress}%)` : `Uploading (${job.uploadProgress}%)`}</span>
                                </span>
                              )}

                              {isFailed && (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-red-500/10 border border-red-500/30 text-red-400">
                                  <AlertTriangle className="w-3.5 h-3.5" />
                                  <span>{isAr ? "فشل الرفع" : "Failed"}</span>
                                </span>
                              )}

                              {youtubeUrl && (
                                <a
                                  href={youtubeUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="px-3.5 py-1.5 rounded-lg bg-red-600/10 hover:bg-red-600/20 border border-red-500/30 text-red-400 hover:text-red-300 text-xs font-bold transition-all flex items-center gap-1.5"
                                >
                                  <span>{isAr ? "مشاهدة على YouTube" : "Watch"}</span>
                                  <ExternalLink className="w-3.5 h-3.5" />
                                </a>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </main>
      </div>

      {/* Disconnect Confirmation Modal */}
      {channelToDisconnect && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <h3 className="text-base font-bold text-slate-100 flex items-center gap-2">
                <Unlink className="w-4 h-4 text-red-400" />
                <span>{isAr ? "تأكيد إلغاء ربط القناة" : "Confirm Disconnecting Channel"}</span>
              </h3>
              <button
                onClick={() => setChannelToDisconnect(null)}
                className="text-slate-400 hover:text-slate-200 p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed">
              {isAr
                ? `هل أنت متأكد من إلغاء ربط القناة "${channelToDisconnect.channelTitle}"؟ لن يتم حذف أي مقاطع فيديو سبق لك نشرها على YouTube، ولكن سيتعين عليك إعادة الربط في حال أردت نشر مقاطع جديدة.`
                : `Are you sure you want to disconnect "${channelToDisconnect.channelTitle}"? Your previously published videos will NOT be deleted, but you will need to reconnect to publish new videos.`}
            </p>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setChannelToDisconnect(null)}
                disabled={isDisconnecting}
                className="px-4 py-2 rounded-xl border border-slate-700 hover:bg-slate-800 text-slate-300 text-xs font-medium transition-colors"
              >
                {isAr ? "إلغاء" : "Cancel"}
              </button>

              <button
                type="button"
                onClick={confirmDisconnect}
                disabled={isDisconnecting}
                className="px-5 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold transition-all shadow-lg shadow-red-600/20 flex items-center gap-2"
              >
                {isDisconnecting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{isAr ? "نعم، فك الربط" : "Yes, Disconnect"}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
