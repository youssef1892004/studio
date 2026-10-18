"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  ExternalLink,
  Film,
  Lock,
  Globe,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  Shield,
  Clock,
  Sparkles,
} from "lucide-react";
import { SafeYouTubeChannel, YouTubePublishJob } from "@/lib/youtube/youtube-db";

function YouTubeBrandIcon({ className = "w-5 h-5" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor">
      <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
    </svg>
  );
}

export function YouTubeDashboardCard({
  locale = "ar",
  userId,
}: {
  locale?: string;
  userId?: string;
}) {
  const isAr = locale === "ar";
  const [channels, setChannels] = useState<SafeYouTubeChannel[]>([]);
  const [jobs, setJobs] = useState<YouTubePublishJob[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    if (!userId) return;

    let isMounted = true;
    async function fetchData() {
      try {
        const [chRes, jobsRes] = await Promise.all([
          fetch("/api/youtube/channels", { cache: "no-store" }),
          fetch("/api/youtube/jobs?limit=5", { cache: "no-store" }),
        ]);

        if (chRes.ok && isMounted) {
          const chData = await chRes.json();
          setChannels(chData.channels || []);
        }

        if (jobsRes.ok && isMounted) {
          const jData = await jobsRes.json();
          setJobs(jData.jobs || []);
        }
      } catch (err) {
        console.warn("[YouTubeDashboardCard] Error fetching data:", err);
      } finally {
        if (isMounted) setIsLoading(false);
      }
    }

    fetchData();

    return () => {
      isMounted = false;
    };
  }, [userId]);

  const activeChannel = channels[0] || null;

  if (isLoading) {
    return (
      <div className="mb-8 p-6 rounded-2xl border border-slate-800/80 bg-slate-900/40 flex items-center justify-center min-h-[140px]">
        <div className="flex items-center gap-2 text-xs text-slate-400">
          <Loader2 className="w-4 h-4 animate-spin text-primary" />
          <span>{isAr ? "جارٍ التحقق من قناة YouTube..." : "Checking YouTube status..."}</span>
        </div>
      </div>
    );
  }

  return (
    <div className="mb-8 rounded-2xl border border-slate-800/80 bg-gradient-to-b from-slate-900/60 to-slate-950/70 p-5 sm:p-6 shadow-xl relative overflow-hidden">
      {/* Background Subtle Accent */}
      <div className="absolute top-0 right-0 w-64 h-64 bg-red-600/5 blur-3xl pointer-events-none rounded-full" />

      <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-5 relative z-10">
        {/* Left / Info */}
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-red-600/10 border border-red-500/20 text-red-500 flex items-center justify-center shrink-0 shadow-md">
            <YouTubeBrandIcon className="w-6 h-6" />
          </div>

          <div className="space-y-1">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h3 className="font-bold text-sm sm:text-base text-slate-100 flex items-center gap-2">
                <span>{isAr ? "نشر YouTube المباشر" : "Direct YouTube Publishing"}</span>
              </h3>

              {activeChannel ? (
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 border border-emerald-500/30 text-emerald-400">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  {isAr ? "متصل:" : "Connected:"} {activeChannel.channelTitle}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-800 text-slate-400 border border-slate-700">
                  {isAr ? "غير مفعل" : "Disconnected"}
                </span>
              )}
            </div>

            <p className="text-xs text-slate-400 max-w-xl">
              {activeChannel
                ? isAr
                  ? `قناتك جاهزة للنشر بنقرة واحدة من المحرر. يتوفر ${jobs.length} مقطع في سجل الرفع.`
                  : `Your channel is ready for 1-click publishing. ${jobs.length} records in upload history.`
                : isAr
                ? "اربط قناتك لنشر مقاطع الفيديو المصممة في الاستوديو مباشرة دون تحميل يدوي."
                : "Connect your channel to publish exported videos directly without manual uploads."}
            </p>
          </div>
        </div>

        {/* Action button */}
        <div className="flex items-center gap-2.5 w-full sm:w-auto self-end lg:self-auto shrink-0">
          {activeChannel ? (
            <Link
              href="/youtube"
              className="px-4 py-2 rounded-xl border border-slate-700 hover:border-slate-600 bg-slate-800/90 hover:bg-slate-800 text-slate-200 text-xs font-semibold transition-all flex items-center justify-center gap-2 shadow-sm"
            >
              <span>{isAr ? "إدارة القناة وسجل الرفع" : "Manage Channel & History"}</span>
              <ArrowRight className={`w-3.5 h-3.5 ${isAr ? "rotate-180" : ""}`} />
            </Link>
          ) : (
            <a
              href={`/api/youtube/auth?return_to=${encodeURIComponent("/projects")}`}
              className="px-5 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold shadow-lg shadow-red-600/20 transition-all flex items-center justify-center gap-2 cursor-pointer hover:scale-[1.02]"
            >
              <YouTubeBrandIcon className="w-4 h-4" />
              <span>{isAr ? "ربط قناة YouTube" : "Connect YouTube"}</span>
            </a>
          )}
        </div>
      </div>

      {/* Mini published videos feed if connected and videos exist */}
      {activeChannel && jobs.length > 0 && (
        <div className="mt-5 pt-4 border-t border-slate-800/80">
          <div className="flex items-center justify-between mb-3 text-xs">
            <span className="font-semibold text-slate-300">
              {isAr ? "أحدث المقاطع المنشورة" : "Recent Published Videos"}
            </span>
            <Link href="/youtube" className="text-primary hover:underline text-[11px] font-medium">
              {isAr ? "عرض الكل" : "View All"}
            </Link>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
            {jobs.slice(0, 3).map((job) => {
              const youtubeUrl = job.youtubeVideoId
                ? `https://www.youtube.com/watch?v=${job.youtubeVideoId}`
                : null;

              return (
                <div
                  key={job.id}
                  className="p-2.5 rounded-xl border border-slate-800/80 bg-slate-900/40 hover:bg-slate-900/70 transition-all flex items-center justify-between gap-2"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-slate-200 truncate">{job.title}</p>
                    <div className="flex items-center gap-1.5 text-[10px] text-slate-400 mt-0.5">
                      <span className="capitalize">{job.status}</span>
                      <span>•</span>
                      <span>
                        {new Date(job.createdAt).toLocaleDateString(isAr ? "ar-EG" : "en-US", {
                          month: "short",
                          day: "numeric",
                        })}
                      </span>
                    </div>
                  </div>

                  {youtubeUrl ? (
                    <a
                      href={youtubeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="p-1.5 rounded-lg bg-red-600/10 hover:bg-red-600/20 text-red-400 hover:text-red-300 transition-colors shrink-0"
                      title={isAr ? "مشاهدة على YouTube" : "Watch on YouTube"}
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  ) : (
                    <span className="w-2 h-2 rounded-full bg-slate-600 shrink-0" />
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
