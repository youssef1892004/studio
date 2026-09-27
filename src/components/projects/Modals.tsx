"use client";

import { FormEvent } from "react";
import { Edit, LoaderCircle, Sparkles, Trash2, X } from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { Project } from "@/lib/types";

export function CreateEditProjectModal({
  isOpen,
  projectToEdit,
  name,
  description,
  isSubmitting,
  onNameChange,
  onDescriptionChange,
  onClose,
  onSubmit,
}: {
  isOpen: boolean;
  projectToEdit: Project | null;
  name: string;
  description: string;
  isSubmitting: boolean;
  onNameChange: (value: string) => void;
  onDescriptionChange: (value: string) => void;
  onClose: () => void;
  onSubmit: (e: FormEvent) => void;
}) {
  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 bg-black/80 backdrop-blur-sm"
            onClick={onClose}
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.9, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.9, y: 20 }}
            className="relative w-full max-w-lg rounded-2xl shadow-2xl overflow-hidden border border-[#334155]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-6 border-b border-[#334155] flex items-center justify-between">
              <h2 className="text-xl font-bold flex items-center gap-2 text-slate-100">
                {projectToEdit ? (
                  <Edit className="w-5 h-5 text-[#00A6FB]" />
                ) : (
                  <Sparkles className="w-5 h-5 text-[#00A6FB]" />
                )}
                {projectToEdit ? "Edit Project" : "New Project"}
              </h2>
              <button
                onClick={onClose}
                className="text-slate-400 hover:text-slate-100 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={onSubmit} className="p-6 space-y-6">
              <div className="space-y-2">
                <label className="text-sm font-medium text-slate-200">
                  Project Name
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => onNameChange(e.target.value)}
                  placeholder="e.g. My Awesome Video"
                  className="w-full px-4 py-3 bg-[#020617] border border-[#334155] rounded-xl text-slate-100 focus:ring-2 focus:ring-[#00A6FB]/20 focus:border-[#00A6FB] transition-all outline-none"
                  autoFocus
                />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium text-slate-200">
                  Description{" "}
                  <span className="text-slate-500 text-xs font-normal">
                    (Optional)
                  </span>
                </label>
                <textarea
                  value={description}
                  onChange={(e) => onDescriptionChange(e.target.value)}
                  placeholder="Add some notes..."
                  className="w-full px-4 py-3 bg-[#020617] border border-[#334155] rounded-xl text-slate-100 focus:ring-2 focus:ring-[#00A6FB]/20 focus:border-[#00A6FB] transition-all outline-none resize-none h-24"
                />
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="flex-1 px-4 py-3 rounded-xl border border-[#334155] text-slate-200 hover:bg-[#334155] font-medium transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting || !name.trim()}
                  className="flex-1 px-4 py-3 rounded-xl bg-[#00A6FB] text-white font-bold hover:bg-[#0095e0] flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed transition-all shadow-lg shadow-[#00A6FB]/20"
                >
                  {isSubmitting ? (
                    <LoaderCircle className="w-5 h-5 animate-spin" />
                  ) : projectToEdit ? (
                    "Save Changes"
                  ) : (
                    "Create Now"
                  )}
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

export function DeleteProjectModal({
  project,
  isDeleting,
  onCancel,
  onConfirm,
}: {
  project: Project | null;
  isDeleting: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <AnimatePresence>
      {project && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 bg-black/80 backdrop-blur-sm"
            onClick={onCancel}
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.95 }}
            className="relative w-full max-w-sm rounded-2xl shadow-2xl overflow-hidden border border-[#334155]"
          >
            <div className="p-6 text-center">
              <div className="w-16 h-16 bg-red-900/20 text-red-500 rounded-full flex items-center justify-center mx-auto mb-4">
                <Trash2 className="w-8 h-8" />
              </div>
              <h3 className="text-xl font-bold text-slate-100 mb-2">
                Delete Project?
              </h3>
              <p className="text-slate-400 mb-6">
                Are you sure you want to delete{" "}
                <span className="font-bold text-slate-100">
                  "{project.name}"
                </span>
                ? This action cannot be undone.
              </p>
              <div className="flex gap-3">
                <button
                  onClick={onCancel}
                  className="flex-1 py-3 border border-[#334155] text-slate-200 rounded-xl hover:bg-[#334155] font-medium transition-colors"
                >
                  Cancel
                </button>
                <button
                  onClick={onConfirm}
                  disabled={isDeleting}
                  className="flex-1 py-3 bg-red-600 text-white rounded-xl hover:bg-red-700 font-bold flex items-center justify-center gap-2"
                >
                  {isDeleting ? (
                    <LoaderCircle className="w-5 h-5 animate-spin" />
                  ) : (
                    "Yes, Delete"
                  )}
                </button>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
