"use client";

import { MouseEvent } from "react";
import { LayoutGrid, List, Plus, Search } from "lucide-react";
import { Translations, Locale, ViewMode } from "./types";

export function ProjectsToolbar({
  t,
  locale,
  viewMode,
  searchQuery,
  onCreateClick,
  onViewModeChange,
  onSearchChange,
}: {
  t: Translations;
  locale: Locale;
  viewMode: ViewMode;
  searchQuery: string;
  onCreateClick: (e: MouseEvent<HTMLButtonElement>) => void;
  onViewModeChange: (mode: ViewMode) => void;
  onSearchChange: (value: string) => void;
}) {
  const isAr = locale === "ar";

  return (
    <div className="mb-6 space-y-4">
      <div className="flex flex-col sm:flex-row gap-4 items-start sm:items-center justify-between">
        <div>
          <h2 className="text-xl font-black text-slate-100 tracking-tight">
            {t.projects.recentProjects}
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            {isAr
              ? "مشاريعك المحفوظة في الاستوديو مع المعاينة والتحرير المباشر"
              : "Your saved Studio compositions with instant preview & editing"}
          </p>
        </div>

        <div className="flex items-center gap-3 w-full sm:w-auto justify-between sm:justify-end">
          {/* Create Button */}
          <button
            onClick={onCreateClick}
            className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-xl transition-all flex items-center gap-2 text-xs shadow-md shadow-blue-600/20 active:scale-95"
          >
            <Plus className="w-4 h-4" />
            <span>{t.projects.createNew}</span>
          </button>

          {/* View Mode Toggle */}
          <div className="flex bg-[#1E293B] p-1 rounded-xl border border-slate-800">
            <button
              onClick={() => onViewModeChange("grid")}
              className={`p-1.5 rounded-lg transition-all ${
                viewMode === "grid"
                  ? "bg-slate-800 text-white shadow-sm"
                  : "text-slate-400 hover:text-slate-200"
              }`}
              title={isAr ? "عرض شبكي" : "Grid View"}
            >
              <LayoutGrid className="w-4 h-4" />
            </button>
            <button
              onClick={() => onViewModeChange("list")}
              className={`p-1.5 rounded-lg transition-all ${
                viewMode === "list"
                  ? "bg-slate-800 text-white shadow-sm"
                  : "text-slate-400 hover:text-slate-200"
              }`}
              title={isAr ? "عرض قائمة" : "List View"}
            >
              <List className="w-4 h-4" />
            </button>
          </div>

          {/* Search Box */}
          <div className="relative w-full sm:w-56">
            <Search
              className={
                isAr
                  ? "absolute right-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400 pointer-events-none"
                  : "absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400 pointer-events-none"
              }
            />
            <input
              type="text"
              placeholder={t.projects.search}
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              className={`w-full bg-[#1E293B]/90 border border-slate-800 text-slate-200 text-xs rounded-xl py-2 focus:outline-none focus:border-blue-500 placeholder-slate-500 transition-colors ${
                isAr ? "pr-9 pl-4 text-right" : "pl-9 pr-4 text-left"
              }`}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
