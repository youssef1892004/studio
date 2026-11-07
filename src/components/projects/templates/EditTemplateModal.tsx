'use client';

import React, { useState } from 'react';
import { X, Edit, Sparkles, CheckCircle2, Loader2 } from 'lucide-react';
import toast from 'react-hot-toast';
import {
  PersonalTemplateSummary,
  TemplateCategory,
  UpdateTemplatePayload,
} from '@/lib/templates/types';
import { updateTemplateMetadata } from '@/lib/templates/templates-client';

export interface EditTemplateModalProps {
  isOpen: boolean;
  onClose: () => void;
  template: PersonalTemplateSummary | null;
  onUpdated: (updated: PersonalTemplateSummary) => void;
  token?: string;
}

const CATEGORIES: { id: TemplateCategory; label: string }[] = [
  { id: 'promotional', label: 'ترويجي وإعلاني (Promotional)' },
  { id: 'social_media', label: 'سوشيال ميديا (Social Media)' },
  { id: 'ecommerce', label: 'متاجر وتجارة إلكترونية (E-Commerce)' },
  { id: 'educational', label: 'تعليمي وشروحات (Educational)' },
  { id: 'youtube', label: 'يوتيوب وريلز (YouTube & Reels)' },
  { id: 'corporate', label: 'شركات وأعمال (Corporate)' },
  { id: 'other', label: 'قالب عام (Other)' },
];

export function EditTemplateModal({
  isOpen,
  onClose,
  template,
  onUpdated,
  token,
}: EditTemplateModalProps) {
  const [name, setName] = useState(template?.name || '');
  const [description, setDescription] = useState(template?.description || '');
  const [category, setCategory] = useState<TemplateCategory>(template?.category || 'promotional');
  const [tagInput, setTagInput] = useState('');
  const [tags, setTags] = useState<string[]>(template?.tags || []);
  const [isSaving, setIsSaving] = useState(false);

  React.useEffect(() => {
    if (template) {
      setName(template.name || '');
      setDescription(template.description || '');
      setCategory(template.category || 'promotional');
      setTags(template.tags || []);
    }
  }, [template]);

  if (!isOpen || !template) return null;

  const handleAddTag = () => {
    const trimmed = tagInput.trim();
    if (trimmed && !tags.includes(trimmed)) {
      setTags([...tags, trimmed]);
      setTagInput('');
    }
  };

  const handleRemoveTag = (tagToRemove: string) => {
    setTags(tags.filter((t) => t !== tagToRemove));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      toast.error('يرجى تحديد اسم للقالب');
      return;
    }

    setIsSaving(true);
    const toastId = toast.loading('جاري حفظ التعديلات...');

    try {
      const updates: UpdateTemplatePayload = {
        name: name.trim(),
        description: description.trim(),
        category,
        tags,
      };

      const res = await updateTemplateMetadata(template.id, updates, token);

      const updatedSummary: PersonalTemplateSummary = {
        ...template,
        name: res.name,
        description: res.description,
        category: res.category,
        tags: res.tags,
        updatedAt: res.updatedAt,
      };

      onUpdated(updatedSummary);
      toast.success('تم تحديث بيانات القالب بنجاح!', { id: toastId });
      onClose();
    } catch (err: any) {
      console.error('Update template error:', err);
      toast.error(err?.message || 'فشل تحديث بيانات القالب.', { id: toastId });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-fadeIn">
      <div
        className="relative w-full max-w-lg bg-[#091522] border border-[#1E3A5F] rounded-2xl shadow-2xl overflow-hidden text-slate-100 flex flex-col"
        dir="rtl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#1E3A5F] flex items-center justify-between bg-[#0B1E32]/70">
          <div className="flex items-center gap-2.5">
            <Edit className="w-5 h-5 text-[#00A6FB]" />
            <h2 className="text-base font-bold text-white">تعديل بيانات القالب</h2>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-slate-300">اسم القالب *</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#030D16] border border-[#1E3A5F] text-sm text-white focus:outline-none focus:border-[#00A6FB]"
              required
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-slate-300">الوصف</label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#030D16] border border-[#1E3A5F] text-sm text-white focus:outline-none focus:border-[#00A6FB] resize-none"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-slate-300">التصنيف</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as TemplateCategory)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#030D16] border border-[#1E3A5F] text-sm text-white focus:outline-none focus:border-[#00A6FB]"
            >
              {CATEGORIES.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.label}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-slate-300">الوسوم (Tags)</label>
            <div className="flex gap-2">
              <input
                type="text"
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddTag();
                  }
                }}
                placeholder="أضف وسم ثم اضغط Enter..."
                className="flex-1 px-3 py-2 rounded-xl bg-[#030D16] border border-[#1E3A5F] text-xs text-white focus:outline-none focus:border-[#00A6FB]"
              />
              <button
                type="button"
                onClick={handleAddTag}
                className="px-3 py-2 rounded-xl bg-[#1E3A5F] hover:bg-[#2A4D7A] text-xs font-bold text-white transition-colors"
              >
                إضافة
              </button>
            </div>
            {tags.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {tags.map((t) => (
                  <span
                    key={t}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#00A6FB]/15 border border-[#00A6FB]/30 text-[#00A6FB] text-[11px]"
                  >
                    #{t}
                    <button
                      type="button"
                      onClick={() => handleRemoveTag(t)}
                      className="hover:text-red-400 transition-colors"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Footer Actions */}
          <div className="pt-4 flex items-center justify-end gap-3 border-t border-[#1E3A5F]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-[#1E3A5F] text-slate-300 hover:text-white text-xs font-medium transition-colors"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={isSaving || !name.trim()}
              className="px-5 py-2.5 rounded-xl bg-[#00A6FB] hover:bg-[#0095e0] text-white font-bold text-xs flex items-center gap-2 transition-all disabled:opacity-50"
            >
              {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
              <span>حفظ التعديلات</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
