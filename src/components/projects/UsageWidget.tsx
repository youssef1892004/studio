"use client";

import { TrendingUp } from "lucide-react";
import { UsageStats } from "./types";

export function UsageWidget({ stats }: { stats: UsageStats }) {
  // 1000 chars approx 1 min. Free plan = 30k chars (30 mins).
  const maxChars = 30000;
  const percentage = Math.min(
    100,
    Math.max(0, (stats.charsUsed / maxChars) * 100),
  );
  const usedMinutes = Math.ceil(stats.charsUsed / 1000);
  const totalMinutes = 30;

  return (
    <div className="mt-4 bg-muted/30 rounded-xl p-4 border border-border/50">
      <div className="flex items-center justify-between mb-2">
        <span className="text-xs font-bold text-muted-foreground flex items-center gap-1">
          <TrendingUp className="w-3 h-3" />
          الاستهلاك الشهري
        </span>
        <span className="text-xs font-bold text-primary">
          {usedMinutes} / {totalMinutes} دقيقة
        </span>
      </div>
      <div className="h-2 w-full bg-muted/50 rounded-full overflow-hidden mb-2">
        <div
          className="h-full bg-gradient-to-r from-primary to-blue-400 rounded-full transition-all duration-1000"
          style={{ width: `${percentage}%` }}
        ></div>
      </div>
      <p className="text-[10px] text-muted-foreground text-center">
        يتم تجديد الرصيد في بداية الشهر
      </p>
    </div>
  );
}
