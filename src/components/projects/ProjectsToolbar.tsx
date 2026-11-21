"use client";

import { MouseEvent } from "react";
import { LayoutGrid, List, Plus, Search, Zap } from "lucide-react";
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
  return (
    <div className="mb-6">
      <h2 className="text-xl font-bold mb-4 text-slate-100">
        {t.projects.recentProjects}
      </h2>
      <div className="flex flex-col sm:flex-row gap-4 items-end sm:items-center justify-between">
        <div className="flex flex-wrap gap-2 sm:gap-3 w-full sm:w-auto">
          <button
            onClick={onCreateClick}
            className="px-3.5 sm:px-5 py-2.5 bg-[#1F4C6B] text-white font-semibold rounded-lg hover:bg-[#2A658A] transition-colors flex items-center gap-2 text-xs sm:text-sm shadow-lg shadow-blue-900/20"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>{t.projects.createNew}</span>
          </button>
          <div className="relative inline-block group">
            <button className="px-3.5 sm:px-5 py-2.5 bg-[#334155] text-slate-200 font-semibold rounded-lg hover:bg-[#475569] transition-colors flex items-center gap-2 text-xs sm:text-sm cursor-not-allowed">
              <Zap className="w-4 h-4 text-purple-400 shrink-0" />
              <span>{t.projects.voiceCloning}</span>
            </button>
            {/* Tooltip */}
            <div className="absolute -top-3 left-4 translate-x-1/2 -translate-y-full opacity-0 group-hover:opacity-100 transition-all duration-300 pointer-events-none">
              <div className="bg-teal-600 text-white text-md px-3 py-1 rounded-md shadow-lg rotate-6">
                {t.projects.comingSoon}
                <div className="absolute bottom-[-4px] left-14 w-2 h-2 bg-teal-600 rotate-45"></div>
              </div>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3 w-full sm:w-auto justify-end">
          <div className="flex bg-[#1E293B] p-1 rounded-lg border border-[#334155]">
            <button
              onClick={() => onViewModeChange("list")}
              className={`p-1.5 rounded transition-all ${viewMode === "list" ? "bg-[#334155] text-slate-100 shadow" : "text-slate-400 hover:text-slate-100"}`}
            >
              <List className="w-6 h-6" />
            </button>
            <button
              onClick={() => onViewModeChange("grid")}
              className={`p-1.5 rounded transition-all ${viewMode === "grid" ? "bg-[#334155] text-slate-100 shadow" : "text-slate-400 hover:text-slate-100"}`}
            >
              <LayoutGrid className="w-5 h-5" />
            </button>
          </div>

          <div className="relative w-full sm:w-64">
            <Search
              className={
                locale === "ar"
                  ? "absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400"
                  : "absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400"
              }
            />
            <input
              type="text"
              placeholder={t.projects.search}
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              className={`w-full bg-[#1E293B] border border-[#334155] text-slate-200 text-sm rounded-lg py-2 focus:outline-none focus:border-blue-500 placeholder-slate-500 ${locale === "ar" ? "pr-9 pl-4 text-right" : "pl-9 pr-4 text-left"}`}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
