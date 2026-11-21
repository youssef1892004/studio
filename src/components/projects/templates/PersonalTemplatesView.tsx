'use client';

import React, { useEffect, useState, useMemo, useRef } from 'react';
import { useRouter } from 'next/navigation';
import {
  LayoutTemplate,
  Search,
  Filter,
  Plus,
  LayoutGrid,
  List,
  Sparkles,
  ArrowUpRight,
  AlertCircle,
  Loader2,
  Trash2,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { PersonalTemplateSummary, TemplateCategory } from '@/lib/templates/types';
import {
  fetchPersonalTemplates,
  deletePersonalTemplate,
  duplicatePersonalTemplate,
  createProjectFromTemplate,
} from '@/lib/templates/templates-client';
import { TemplateCard } from './TemplateCard';
import { TemplatePreviewModal } from './TemplatePreviewModal';
import { EditTemplateModal } from './EditTemplateModal';
import { useLanguage } from '@/contexts/LanguageContext';

export interface PersonalTemplatesViewProps {
  token?: string;
  onNavigateToProjects?: () => void;
}

const CATEGORY_FILTERS: { id: string; label: string }[] = [
  { id: 'all', label: 'الكل' },
  { id: 'promotional', label: 'إعلاني وترويجي' },
  { id: 'social_media', label: 'سوشيال ميديا' },
  { id: 'ecommerce', label: 'تجارة إلكترونية' },
  { id: 'educational', label: 'تعليمي وشروحات' },
  { id: 'youtube', label: 'يوتيوب وريلز' },
  { id: 'corporate', label: 'شركات وأعمال' },
];

const ASPECT_RATIO_FILTERS = ['all', '16:9', '9:16', '1:1', '4:5'];

export function PersonalTemplatesView({ token, onNavigateToProjects }: PersonalTemplatesViewProps) {
  const router = useRouter();
  const { locale } = useLanguage();

  const [templates, setTemplates] = useState<PersonalTemplateSummary[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters state
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [selectedRatio, setSelectedRatio] = useState<string>('all');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');

  // Modals state
  const [previewTemplate, setPreviewTemplate] = useState<PersonalTemplateSummary | null>(null);
  const [editTemplate, setEditTemplate] = useState<PersonalTemplateSummary | null>(null);
  const [deleteConfirmTemplate, setDeleteConfirmTemplate] = useState<PersonalTemplateSummary | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isInstantiating, setIsInstantiating] = useState<string | null>(null);
  const instantiatingRef = useRef(false);
  const uiLocale = locale === 'en' ? 'en' : 'ar';

  // Load templates on mount
  const loadTemplates = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const data = await fetchPersonalTemplates(token);
      setTemplates(data);
    } catch (err: any) {
      console.error('Failed to load personal templates:', err);
      setError(err?.message || 'تعذر تحميل مكتبة القوالب الشخصية.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadTemplates();
  }, [token]);

  // Filtered templates list
  const filteredTemplates = useMemo(() => {
    return templates.filter((tpl) => {
      // Search match
      const q = searchQuery.toLowerCase().trim();
      const matchesSearch =
        !q ||
        tpl.name.toLowerCase().includes(q) ||
        tpl.description?.toLowerCase().includes(q) ||
        tpl.tags?.some((t) => t.toLowerCase().includes(q));

      // Category match
      const matchesCategory = selectedCategory === 'all' || tpl.category === selectedCategory;

      // Aspect ratio match
      const matchesRatio = selectedRatio === 'all' || tpl.aspectRatio === selectedRatio;

      return matchesSearch && matchesCategory && matchesRatio;
    });
  }, [templates, searchQuery, selectedCategory, selectedRatio]);

  // Handler: Use Template -> Create Project -> Open AI Creation Chat
  const handleUseTemplate = async (template: PersonalTemplateSummary) => {
    if (instantiatingRef.current) return;
    instantiatingRef.current = true;
    setIsInstantiating(template.id);
    const toastId = toast.loading(
      uiLocale === 'ar'
        ? `جاري إنشاء مشروع جديد من قالب "${template.name}"...`
        : `Creating a new project from "${template.name}"...`
    );

    try {
      const res = await createProjectFromTemplate(template.id, undefined, token);
      toast.success(
        uiLocale === 'ar'
          ? `تم إنشاء المشروع "${res.name}" بنجاح!`
          : `Project "${res.name}" created!`,
        { id: toastId }
      );
      router.push(`/${uiLocale}/projects/${res.id}/create`);
    } catch (err: any) {
      console.error('Failed to instantiate project from template:', err);
      toast.error(
        err?.message ||
          (uiLocale === 'ar'
            ? 'فشل إنشاء المشروع من القالب.'
            : 'Failed to create project from template.'),
        { id: toastId }
      );
      instantiatingRef.current = false;
      setIsInstantiating(null);
    }
  };

  // Handler: Duplicate Template
  const handleDuplicateTemplate = async (template: PersonalTemplateSummary) => {
    const toastId = toast.loading(`جاري نسخ قالب "${template.name}"...`);
    try {
      const duplicated = await duplicatePersonalTemplate(template.id, token);
      toast.success(`تم نسخ القالب باسم "${duplicated.name}"`, { id: toastId });
      loadTemplates();
    } catch (err: any) {
      console.error('Failed to duplicate template:', err);
      toast.error(err?.message || 'فشل نسخ القالب.', { id: toastId });
    }
  };

  // Handler: Delete Template
  const handleConfirmDelete = async () => {
    if (!deleteConfirmTemplate) return;
    setIsDeleting(true);
    const toastId = toast.loading('جاري حذف القالب...');

    try {
      await deletePersonalTemplate(deleteConfirmTemplate.id, token);
      toast.success(`تم حذف القالب "${deleteConfirmTemplate.name}" بنجاح.`, { id: toastId });
      setTemplates((prev) => prev.filter((t) => t.id !== deleteConfirmTemplate.id));
      setDeleteConfirmTemplate(null);
    } catch (err: any) {
      console.error('Failed to delete template:', err);
      toast.error(err?.message || 'فشل حذف القالب.', { id: toastId });
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-6" dir="rtl">
      {/* Top Banner / Hero */}
      <div className="p-6 rounded-2xl bg-gradient-to-r from-[#071F36] via-[#0A2744] to-[#0A1826] border border-[#1E3A5F] shadow-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#00A6FB]/20 border border-[#00A6FB]/40 flex items-center justify-center text-[#00A6FB]">
              <LayoutTemplate className="w-5 h-5" />
            </div>
            <h1 className="text-xl font-bold text-white">مكتبة القوالب الشخصية (Personal Templates)</h1>
          </div>
          <p className="text-xs text-slate-300 max-w-xl leading-relaxed">
            احفظ مشاريعك الناجحة كقوالب قابلة للتخصيص وإعادة الاستخدام. يمكنك استبدال الشعارات وصور المنتجات بضغطة زر مع الحفاظ التام على هوية المشاهد والتحريكات والتوقيتات.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="px-3.5 py-1.5 rounded-xl bg-black/40 border border-slate-700 text-xs font-mono font-bold text-slate-200">
            {templates.length} قوالب محفوظة
          </div>
        </div>
      </div>

      {/* Toolbar: Search, Filters, and View Modes */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          {/* Search Box */}
          <div className="relative flex-1 max-w-md">
            <Search className="absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ابحث في القوالب بالاسم، الوصف، أو الوسم..."
              className="w-full pl-4 pr-10 py-2.5 bg-[#091522] border border-[#1E3A5F] text-slate-200 text-xs rounded-xl focus:outline-none focus:border-[#00A6FB] placeholder-slate-500 transition-colors"
            />
          </div>

          {/* View Mode Toggle & Ratio Filters */}
          <div className="flex items-center gap-2 justify-end">
            {/* Aspect Ratio Filter Pills */}
            <div className="hidden md:flex items-center gap-1 p-1 bg-[#091522] border border-[#1E3A5F] rounded-xl text-xs">
              {ASPECT_RATIO_FILTERS.map((ratio) => (
                <button
                  key={ratio}
                  onClick={() => setSelectedRatio(ratio)}
                  className={`px-2.5 py-1 rounded-lg font-mono text-[11px] font-bold transition-all ${
                    selectedRatio === ratio
                      ? 'bg-[#00A6FB] text-white shadow-sm'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {ratio === 'all' ? 'جميع الأبعاد' : ratio}
                </button>
              ))}
            </div>

            {/* Grid / List View Toggle */}
            <div className="flex items-center p-1 bg-[#091522] border border-[#1E3A5F] rounded-xl">
              <button
                onClick={() => setViewMode('grid')}
                className={`p-1.5 rounded-lg transition-colors ${
                  viewMode === 'grid' ? 'bg-[#1E3A5F] text-white shadow' : 'text-slate-400 hover:text-white'
                }`}
                title="عرض شبكي"
              >
                <LayoutGrid className="w-4 h-4" />
              </button>
              <button
                onClick={() => setViewMode('list')}
                className={`p-1.5 rounded-lg transition-colors ${
                  viewMode === 'list' ? 'bg-[#1E3A5F] text-white shadow' : 'text-slate-400 hover:text-white'
                }`}
                title="عرض قائمة"
              >
                <List className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Category Filter Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 custom-scrollbar text-xs">
          {CATEGORY_FILTERS.map((cat) => (
            <button
              key={cat.id}
              onClick={() => setSelectedCategory(cat.id)}
              className={`px-3 py-1.5 rounded-xl whitespace-nowrap transition-all text-xs font-semibold ${
                selectedCategory === cat.id
                  ? 'bg-[#00A6FB]/20 border border-[#00A6FB] text-[#00A6FB]'
                  : 'bg-[#091522] border border-[#1E3A5F]/60 text-slate-400 hover:text-white hover:border-[#1E3A5F]'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>
      </div>

      {/* Content States */}
      {isLoading ? (
        <div className="py-20 flex flex-col items-center justify-center space-y-4">
          <Loader2 className="w-10 h-10 text-[#00A6FB] animate-spin" />
          <p className="text-sm font-medium text-slate-400">جاري تحميل مكتبة قوالبك الشخصية...</p>
        </div>
      ) : error ? (
        <div className="p-8 rounded-2xl bg-red-500/10 border border-red-500/30 text-center space-y-3">
          <AlertCircle className="w-10 h-10 text-red-400 mx-auto" />
          <h3 className="text-sm font-bold text-red-200">{error}</h3>
          <button
            onClick={loadTemplates}
            className="px-4 py-2 rounded-xl bg-red-500 text-white font-bold text-xs hover:bg-red-600 transition-colors"
          >
            إعادة المحاولة
          </button>
        </div>
      ) : filteredTemplates.length === 0 ? (
        <div className="py-16 px-6 text-center rounded-2xl bg-[#091522] border border-[#1E3A5F]/60 space-y-4">
          <div className="w-16 h-16 rounded-2xl bg-[#00A6FB]/10 border border-[#00A6FB]/25 flex items-center justify-center text-[#00A6FB] mx-auto">
            <LayoutTemplate className="w-8 h-8" />
          </div>

          <div className="space-y-1.5 max-w-md mx-auto">
            <h3 className="text-base font-bold text-white">
              {searchQuery || selectedCategory !== 'all' || selectedRatio !== 'all'
                ? 'لا توجد قوالب مطابقة للتصفية الحالية'
                : 'لا توجد قوالب شخصية محفوظة حتى الآن'}
            </h3>
            <p className="text-xs text-slate-400 leading-relaxed">
              {searchQuery || selectedCategory !== 'all' || selectedRatio !== 'all'
                ? 'جرب البحث بكلمات أخرى أو إزالة قيود التصفية.'
                : 'افتح أي مشروع في الاستوديو واضغط على زر "حفظ كقالب" في الشريط العلوي لتحويله فورًا إلى قالب ذكي يمكنك إعادة استخدامه متى شئت.'}
            </p>
          </div>

          {(searchQuery || selectedCategory !== 'all' || selectedRatio !== 'all') && (
            <button
              onClick={() => {
                setSearchQuery('');
                setSelectedCategory('all');
                setSelectedRatio('all');
              }}
              className="px-4 py-2 rounded-xl bg-[#1E3A5F] hover:bg-[#2A4D7A] text-white text-xs font-bold transition-colors"
            >
              إلغاء التصفية
            </button>
          )}
        </div>
      ) : (
        /* Templates Grid / List */
        <div
          className={
            viewMode === 'grid'
              ? 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5'
              : 'flex flex-col gap-3'
          }
        >
          {filteredTemplates.map((tpl) => (
            <TemplateCard
              key={tpl.id}
              template={tpl}
              viewMode={viewMode}
              onUse={handleUseTemplate}
              onPreview={setPreviewTemplate}
              onEdit={setEditTemplate}
              onDuplicate={handleDuplicateTemplate}
              onDelete={setDeleteConfirmTemplate}
            />
          ))}
        </div>
      )}

      {/* Template Preview Modal */}
      <TemplatePreviewModal
        isOpen={Boolean(previewTemplate)}
        onClose={() => setPreviewTemplate(null)}
        templateSummary={previewTemplate}
        onUse={handleUseTemplate}
        token={token}
      />

      {/* Edit Template Modal */}
      <EditTemplateModal
        isOpen={Boolean(editTemplate)}
        onClose={() => setEditTemplate(null)}
        template={editTemplate}
        token={token}
        onUpdated={(updated) => {
          setTemplates((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
        }}
      />

      {/* Delete Confirmation Modal */}
      {deleteConfirmTemplate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fadeIn">
          <div
            className="w-full max-w-md bg-[#091522] border border-red-500/40 rounded-2xl shadow-2xl p-6 text-slate-100 space-y-4"
            dir="rtl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 text-red-400">
              <div className="w-10 h-10 rounded-xl bg-red-500/10 border border-red-500/30 flex items-center justify-center">
                <Trash2 className="w-5 h-5" />
              </div>
              <h2 className="text-base font-bold text-white">تأكيد حذف القالب</h2>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed">
              هل أنت متأكد من رغبتك في حذف القالب الشخصي{' '}
              <span className="font-bold text-white">&quot;{deleteConfirmTemplate.name}&quot;</span>؟
              لن يؤثر حذف القالب على أي مشاريع تم إنشاؤها مسبقًا منه.
            </p>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setDeleteConfirmTemplate(null)}
                disabled={isDeleting}
                className="px-4 py-2 rounded-xl border border-[#1E3A5F] text-slate-300 hover:text-white text-xs font-medium transition-colors"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={isDeleting}
                className="px-5 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-xs flex items-center gap-2 transition-all disabled:opacity-50"
              >
                {isDeleting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                <span>نعم، حذف القالب</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
