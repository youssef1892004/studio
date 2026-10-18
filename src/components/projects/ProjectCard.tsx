"use client";

import { MouseEvent } from "react";
import Image from "next/image";
import Link from "next/link";
import { Clock, Edit, Trash2 } from "lucide-react";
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
      transition={{ delay: index * 0.05 }}
    >
      <Link
        href={`/studio/${project.id}`}
        className={`group relative flex bg-[#2A2B2F] rounded-xl overflow-hidden transition-all duration-300
                    ${
                      viewMode === "grid"
                        ? "flex-col h-full hover:-translate-y-1 hover:shadow-xl"
                        : "flex-row items-center gap-4 p-2 hover:bg-[#34353a]"
                    }`}
      >
        {/* Visual Header */}
        <div
          className={`relative shrink-0 bg-black
                    ${
                      viewMode === "grid"
                        ? "aspect-video w-full"
                        : "w-64 h-28 rounded-lg overflow-hidden"
                    }`}
        >
          <Image
            fill
            src="/assets/project_thumb.png"
            alt="Project Thumbnail"
            className="absolute inset-0 w-full h-full object-cover opacity-80 group-hover:opacity-100 transition-opacity"
          />

          {/* Centered Thumbnail Icon */}
          <div className="absolute inset-0 flex items-center justify-center text-gray-600 group-hover:text-[#00A6FB] transition-colors" />
        </div>

        {/* Content */}
        <div
          className={`flex-1 p-3 flex
                    ${viewMode === "grid" ? "flex-col justify-between" : "flex-row items-center justify-between px-4"}`}
        >
          <div className="min-w-0 flex-1 relative">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="font-bold text-[#E4EBF0] text-md mb-1 truncate pr-2">
                  {project.name}
                </h3>
              </div>

              <div
                className={`flex gap-1 ${viewMode === "grid" ? "" : "hidden"}`}
              >
                <button
                  onClick={onEdit}
                  className="text-[#9CA3AF] hover:text-white p-1 hover:bg-white/10 rounded"
                >
                  <Edit className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={onDelete}
                  className="text-[#9CA3AF] hover:text-red-400 p-1 hover:bg-white/10 rounded"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="flex items-center gap-1.5 text-[10px] text-[#6F777B]">
              <Clock className="w-3 h-3" />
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
            className={`flex items-center gap-2 ${viewMode === "grid" ? "hidden" : ""}`}
          >
            <button
              onClick={onEdit}
              className="p-2 hover:bg-white/10 rounded-full text-[#9CA3AF] hover:text-[#00A6FB]"
            >
              <Edit className="w-4 h-4" />
            </button>
            <button
              onClick={onDelete}
              className="p-2 hover:bg-white/10 rounded-full text-[#9CA3AF] hover:text-red-500"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </div>
      </Link>
    </motion.div>
  );
}
