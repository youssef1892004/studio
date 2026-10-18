"use client";

import { MouseEvent } from "react";
import Image from "next/image";
import Link from "next/link";
import { Clock, Edit3, Trash2, Film, ArrowUpRight } from "lucide-react";
import { motion } from "framer-motion";
import { Project } from "@/lib/types";
import { ViewMode } from "./types";

export interface ProjectCardProps {
  project: Project;
  viewMode: ViewMode;
  onEdit: (e: MouseEvent) => void;
  onDelete: (e: MouseEvent) => void;
  index: number;
}

export function ProjectCard({
  project,
  viewMode,
  onEdit,
  onDelete,
  index,
}: ProjectCardProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.95 }}
      transition={{ delay: index * 0.04 }}
    >
      <Link
        href={`/studio/${project.id}`}
        className={`group relative flex bg-slate-900/70 border border-slate-800/90 rounded-2xl overflow-hidden transition-all duration-200 hover:border-slate-700 hover:shadow-xl ${
          viewMode === "grid"
            ? "flex-col h-full hover:-translate-y-1"
            : "flex-row items-center gap-4 p-3 hover:bg-slate-900"
        }`}
      >
        {/* Visual Header / Thumbnail */}
        <div
          className={`relative shrink-0 bg-slate-950 overflow-hidden ${
            viewMode === "grid"
              ? "aspect-video w-full border-b border-slate-800/80"
              : "w-44 h-24 rounded-xl border border-slate-800"
          }`}
        >
          <Image
            fill
            src="/assets/project_thumb.png"
            alt={project.name}
            className="absolute inset-0 w-full h-full object-cover opacity-75 group-hover:opacity-100 group-hover:scale-105 transition-all duration-300"
          />

          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-transparent to-transparent opacity-60 group-hover:opacity-30 transition-opacity" />

          {/* Quick open icon indicator */}
          <div className="absolute top-2.5 left-2.5 w-7 h-7 rounded-lg bg-black/60 backdrop-blur-md border border-white/10 flex items-center justify-center text-slate-300 opacity-0 group-hover:opacity-100 transition-opacity">
            <ArrowUpRight className="w-3.5 h-3.5" />
          </div>
        </div>

        {/* Content */}
        <div
          className={`flex-1 p-3.5 flex ${
            viewMode === "grid"
              ? "flex-col justify-between"
              : "flex-row items-center justify-between px-3"
          }`}
        >
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <h3 className="font-bold text-slate-200 text-sm group-hover:text-white transition-colors truncate">
                {project.name}
              </h3>

              {/* Grid View Inline Action Buttons */}
              <div
                className={`flex items-center gap-1 shrink-0 ${
                  viewMode === "grid" ? "" : "hidden"
                }`}
              >
                <button
                  type="button"
                  onClick={onEdit}
                  className="text-slate-400 hover:text-white p-1 rounded-md hover:bg-slate-800 transition-colors"
                  title="تعديل اسم ووصف المشروع"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={onDelete}
                  className="text-slate-400 hover:text-red-400 p-1 rounded-md hover:bg-red-500/10 transition-colors"
                  title="حذف المشروع"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {project.description && (
              <p className="text-xs text-slate-400 line-clamp-1 mt-1 font-normal">
                {project.description}
              </p>
            )}

            <div className="flex items-center gap-2 text-[10px] text-slate-400 mt-2 font-mono">
              <Clock className="w-3 h-3 text-slate-400" />
              <span>
                {new Date(project.created_at).toLocaleDateString("en-US", {
                  month: "short",
                  day: "numeric",
                  year: "numeric",
                })}
              </span>
            </div>
          </div>

          {/* List View Actions */}
          <div
            className={`flex items-center gap-1.5 shrink-0 ${
              viewMode === "grid" ? "hidden" : ""
            }`}
          >
            <button
              type="button"
              onClick={onEdit}
              className="p-2 hover:bg-slate-800 rounded-lg text-slate-400 hover:text-slate-200 transition-colors"
              title="تعديل المشروع"
            >
              <Edit3 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onDelete}
              className="p-2 hover:bg-red-500/10 rounded-lg text-slate-400 hover:text-red-400 transition-colors"
              title="حذف المشروع"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </div>
      </Link>
    </motion.div>
  );
}
