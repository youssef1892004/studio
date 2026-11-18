'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import toast from 'react-hot-toast';
import { insertProject } from '@/lib/graphql';
import {
  X,
  Video,
  Smartphone,
  Mic,
  Megaphone,
  GraduationCap,
  Clapperboard,
  Briefcase,
  Sparkles,
  ArrowLeft,
  ArrowRight,
  Loader2,
  FolderPlus,
} from 'lucide-react';

export interface VideoContentType {
  id: string;
  icon: React.ComponentType<{ className?: string }>;
  labelAr: string;
  labelEn: string;
  descAr: string;
  descEn: string;
}

const CONTENT_TYPES: VideoContentType[] = [
  {
    id: 'youtube_vlog',
    icon: Video,
    labelAr: 'يوتيوب وفلوجات',
    labelEn: 'YouTube & Vlogs',
    descAr: 'محتوى طويل وحلقات قنوات',
    descEn: 'Long-form channel content',
  },
  {
    id: 'shorts_reels',
    icon: Smartphone,
    labelAr: 'شورتس وريلز وتيك توك',
    labelEn: 'Shorts & Reels',
    descAr: 'فيديوهات طولية سريعة',
    descEn: 'Fast vertical viral media',
  },
  {
    id: 'podcast_talk',
    icon: Mic,
    labelAr: 'بودكاست ومقابلات',
    labelEn: 'Podcasts & Talks',
    descAr: 'حلقات صوتية ومرئية',
    descEn: 'Audio & video episodes',
  },
  {
    id: 'ads_promo',
    icon: Megaphone,
    labelAr: 'إعلانات وترويج',
    labelEn: 'Ads & Commercials',
    descAr: 'تسويق منتجات وخدمات',
    descEn: 'Product promo & campaigns',
  },
  {
    id: 'education_tutorial',
    icon: GraduationCap,
    labelAr: 'شروحات وتعليم',
    labelEn: 'Tutorials & Courses',
    descAr: 'دروس وكورسات وتدريب',
    descEn: 'Educational guides & courses',
  },
  {
    id: 'documentary_story',
    icon: Clapperboard,
    labelAr: 'وثائقي وقصص',
    labelEn: 'Documentaries & Stories',
    descAr: 'سرد قصصي ومحتوى سينمائي',
    descEn: 'Cinematic storytelling',
  },
  {
    id: 'business_corporate',
    icon: Briefcase,
    labelAr: 'أعمال وشركات',
    labelEn: 'Corporate & Business',
    descAr: 'فيديوهات ومشاريع مؤسسية',
    descEn: 'Brand & corporate presentations',
  },
  {
    id: 'custom_other',
    icon: Sparkles,
    labelAr: 'فكرة مخصصة',
    labelEn: 'Custom Project',
    descAr: 'أي فكرة أو نوع فيديو آخر',
    descEn: 'Any custom video concept',
  },
];

function resolveInitialType(type?: string): string {
  if (!type) return 'youtube_vlog';
  const t = type.toLowerCase();
  if (t.includes('tiktok') || t.includes('short') || t.includes('reel') || t.includes('instagram')) return 'shorts_reels';
  if (t.includes('podcast') || t.includes('audio') || t.includes('voice')) return 'podcast_talk';
  if (t.includes('ad') || t.includes('promo') || t.includes('market')) return 'ads_promo';
  if (t.includes('tutorial') || t.includes('course') || t.includes('edu')) return 'education_tutorial';
  if (t.includes('doc') || t.includes('story') || t.includes('film')) return 'documentary_story';
  if (t.includes('business') || t.includes('corp')) return 'business_corporate';
  return 'youtube_vlog';
}

export default function CreateProjectWizard({
  isOpen,
  onClose,
  initialType,
}: {
  isOpen: boolean;
  onClose: () => void;
  initialType?: string;
}) {
  const { user } = useAuth();
  const router = useRouter();
  const { locale } = useLanguage();
  const isRtl = locale === 'ar';

  const [step, setStep] = useState<1 | 2>(1);
  const [contentType, setContentType] = useState<string>('youtube_vlog');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setStep(1);
      setContentType(resolveInitialType(initialType));
      setTitle('');
      setDescription('');
    }
  }, [isOpen, initialType]);

  if (!isOpen || !user) {
    return null;
  }

  const handleNext = () => {
    if (step === 1 && contentType) {
      setStep(2);
    }
  };

  const handleBack = () => {
    if (step === 2) {
      setStep(1);
    }
  };

  const handleSubmit = async (
    e?: React.FormEvent,
    destination: 'studio' | 'create' = 'studio'
  ) => {
    if (e) e.preventDefault();

    if (!title.trim() || !description.trim()) {
      toast.error(
        isRtl
          ? 'يرجى كتابة اسم المشروع ووصف تفصيلي لفكرة الفيديو'
          : 'Please provide a project name and a detailed video description'
      );
      return;
    }

    setIsLoading(true);
    try {
      const enrichedDescription = `[Type: ${contentType}] ${description.trim()}`;
      const project = await insertProject(title.trim(), enrichedDescription, user.id);

      toast.success(
        destination === 'create'
          ? isRtl
            ? 'تم إنشاء المشروع بنجاح! جاري فتح محادثة الإنشاء...'
            : 'Project created! Opening AI Creation Chat...'
          : isRtl
            ? 'تم إنشاء المشروع بنجاح! جاري فتح الاستوديو...'
            : 'Project created successfully! Opening studio...'
      );
      onClose();
      router.push(
        destination === 'create'
          ? `/${locale}/projects/${project.id}/create`
          : `/${locale}/studio/${project.id}`
      );
    } catch (error: any) {
      toast.error(
        error.message ||
          (isRtl ? 'حدث خطأ أثناء إنشاء المشروع' : 'Failed to create project')
      );
      setIsLoading(false);
    }
  };

  return (
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-[100] bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-5 md:p-6 overflow-y-auto animate-in fade-in duration-200"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isLoading) onClose();
      }}
    >
      <div className="relative w-full max-w-2xl bg-slate-900 border border-slate-700/80 rounded-2xl sm:rounded-3xl shadow-2xl shadow-black/70 overflow-hidden my-auto flex flex-col animate-in zoom-in-95 duration-200">
        
        {/* Top Progress Line */}
        <div className="w-full h-1.5 bg-slate-800 shrink-0">
          <div
            className="h-full bg-gradient-to-r from-blue-600 to-indigo-500 transition-all duration-300 ease-out"
            style={{ width: step === 1 ? '50%' : '100%' }}
          />
        </div>

        {/* Close Button */}
        <button
          onClick={onClose}
          disabled={isLoading}
          aria-label={isRtl ? 'إغلاق' : 'Close'}
          className="absolute top-3.5 end-3.5 sm:top-5 sm:end-5 w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-slate-800/80 hover:bg-slate-700 text-slate-400 hover:text-white transition-all flex items-center justify-center border border-slate-700/70 z-20 cursor-pointer disabled:opacity-50"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Modal Header */}
        <div className="px-5 sm:px-8 pt-6 sm:pt-7 pb-4 border-b border-slate-800/60 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-blue-500/15 border border-blue-500/30 flex items-center justify-center text-blue-400 shrink-0">
              <FolderPlus className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-base sm:text-lg font-bold text-white tracking-tight">
                {isRtl
                  ? `أهلاً بك يا ${user.displayName?.split(' ')[0] || ''}`
                  : `Welcome, ${user.displayName?.split(' ')[0] || ''}!`}
              </h1>
              <p className="text-xs sm:text-sm text-slate-400">
                {step === 1
                  ? isRtl
                    ? 'الخطوة 1 من 2: حدد نوع محتوى الفيديو'
                    : 'Step 1 of 2: Select your video content type'
                  : isRtl
                  ? 'الخطوة 2 من 2: تفاصيل وفكرة المشروع'
                  : 'Step 2 of 2: Project details & concept'}
              </p>
            </div>
          </div>
        </div>

        {/* Modal Body */}
        <div className="p-5 sm:p-8 overflow-y-auto max-h-[70vh] custom-scrollbar">
          {step === 1 ? (
            <div className="space-y-5 animate-in slide-in-from-right-4 duration-300">
              <div className="text-center sm:text-start">
                <h2 className="text-sm sm:text-base font-bold text-slate-100">
                  {isRtl ? 'ما هو نوع الفيديو الذي تود إنتاجه؟' : 'What type of video are you creating?'}
                </h2>
                <p className="text-xs text-slate-400 mt-1">
                  {isRtl
                    ? 'اختر التخصص الأنسب لمشروعك لمساعدة أدوات الاستوديو في التوجيه الصحيح'
                    : 'Choose the best match for your project to optimize studio tools'}
                </p>
              </div>

              {/* Specialties Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-4 gap-2.5 sm:gap-3">
                {CONTENT_TYPES.map((type) => {
                  const Icon = type.icon;
                  const isSelected = contentType === type.id;
                  return (
                    <button
                      key={type.id}
                      type="button"
                      onClick={() => setContentType(type.id)}
                      className={`flex flex-col items-center justify-center p-3 sm:p-4 rounded-xl sm:rounded-2xl border text-center transition-all duration-200 gap-2 cursor-pointer group ${
                        isSelected
                          ? 'bg-blue-600/15 border-blue-500 text-white shadow-md shadow-blue-500/10 ring-1 ring-blue-500/50'
                          : 'bg-slate-950/40 border-slate-800 text-slate-300 hover:bg-slate-800/60 hover:border-slate-700 hover:text-white'
                      }`}
                    >
                      <div
                        className={`w-9 h-9 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center transition-transform group-hover:scale-105 ${
                          isSelected
                            ? 'bg-blue-500 text-white shadow-sm'
                            : 'bg-slate-800/80 text-blue-400 group-hover:text-blue-300'
                        }`}
                      >
                        <Icon className="w-4 h-4 sm:w-5 sm:h-5" />
                      </div>
                      <div className="w-full">
                        <span className="text-xs sm:text-sm font-bold block leading-tight">
                          {isRtl ? type.labelAr : type.labelEn}
                        </span>
                        <span className="text-[10px] text-slate-400 block mt-0.5 leading-tight line-clamp-1">
                          {isRtl ? type.descAr : type.descEn}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Step 1 Actions */}
              <div className="pt-4 flex justify-end">
                <button
                  type="button"
                  onClick={handleNext}
                  disabled={!contentType}
                  className="w-full sm:w-auto px-7 py-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs sm:text-sm transition-all shadow-lg shadow-blue-600/30 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <span>{isRtl ? 'التالي' : 'Continue'}</span>
                  {isRtl ? <ArrowLeft className="w-4 h-4" /> : <ArrowRight className="w-4 h-4" />}
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={(e) => handleSubmit(e, 'studio')} className="space-y-4 animate-in slide-in-from-left-4 duration-300">
              <div className="text-center sm:text-start">
                <h2 className="text-sm sm:text-base font-bold text-slate-100">
                  {isRtl ? 'بيانات المشروع والفكرة' : 'Project Information & Concept'}
                </h2>
                <p className="text-xs text-slate-400 mt-1">
                  {isRtl
                    ? 'اكتب اسماً واضحاً ووصفاً دقيقاً لفكرة ومحتوى الفيديو المطلوب'
                    : 'Provide a project title and detailed concept for your video'}
                </p>
              </div>

              {/* Title input */}
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-200">
                  {isRtl ? 'اسم المشروع (إجباري) *' : 'Project Name (Required) *'}
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={
                    isRtl
                      ? 'مثال: حلقة بودكاست عن الذكاء الاصطناعي'
                      : 'e.g., AI Podcast Episode 1'
                  }
                  className="w-full bg-slate-950/80 border border-slate-700/80 focus:border-blue-500 focus:ring-1 focus:ring-blue-500/30 rounded-xl p-3 text-white placeholder-slate-500 text-xs sm:text-sm transition-all focus:outline-none"
                  autoFocus
                />
              </div>

              {/* Description input - STRICTLY REQUIRED */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-semibold text-slate-200">
                    {isRtl ? 'وصف تفصيلي لفكرة الفيديو (إجباري) *' : 'Detailed Video Concept / Script (Required) *'}
                  </label>
                  <span className="text-[10px] text-amber-400 font-medium">
                    {isRtl ? 'مطلوب لتهيئة الاستوديو' : 'Required for studio setup'}
                  </span>
                </div>
                <textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={4}
                  placeholder={
                    isRtl
                      ? 'اكتب بالتفصيل فكرة الفيديو، المواضيع التي يتناولها، أو نص المشهد... (إجباري لتوليد المشروع بدقة)'
                      : 'Write your video concept, topics, or script in detail... (Required for accurate project generation)'
                  }
                  className="w-full bg-slate-950/80 border border-slate-700/80 focus:border-blue-500 focus:ring-1 focus:ring-blue-500/30 rounded-xl p-3 text-white placeholder-slate-500 text-xs sm:text-sm transition-all resize-y min-h-[110px] max-h-48 focus:outline-none"
                />
              </div>

              {/* Step 2 Actions */}
              <div className="pt-4 flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={handleBack}
                  disabled={isLoading}
                  className="px-5 py-2.5 rounded-xl border border-slate-700 bg-slate-800/80 hover:bg-slate-700 text-slate-300 hover:text-white font-semibold text-xs sm:text-sm transition-all cursor-pointer flex items-center gap-1.5"
                >
                  {isRtl ? <ArrowRight className="w-3.5 h-3.5" /> : <ArrowLeft className="w-3.5 h-3.5" />}
                  <span>{isRtl ? 'عودة' : 'Back'}</span>
                </button>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-testid="wizard-start-ai-chat"
                    disabled={!title.trim() || !description.trim() || isLoading}
                    onClick={() => void handleSubmit(undefined, 'create')}
                    className="px-4 py-2.5 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/40 text-cyan-200 font-bold text-xs sm:text-sm transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-cyan-300" />
                    <span>{isRtl ? 'البدء بمحادثة AI' : 'Start with AI Chat'}</span>
                  </button>

                  <button
                    type="submit"
                    disabled={!title.trim() || !description.trim() || isLoading}
                    className="px-7 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs sm:text-sm transition-all shadow-lg shadow-blue-600/30 flex items-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isLoading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin text-white" />
                        <span>{isRtl ? 'جاري إنشاء المشروع...' : 'Creating Project...'}</span>
                      </>
                    ) : (
                      <span>{isRtl ? 'ابدأ المشروع 🚀' : 'Start Project 🚀'}</span>
                    )}
                  </button>
                </div>
              </div>
            </form>
          )}
        </div>

        {/* Modal Footer Note */}
        <div className="px-6 py-3 bg-slate-950/60 border-t border-slate-800/50 text-[11px] text-slate-500 text-center shrink-0">
          {isRtl
            ? 'من خلال المتابعة، يتم حفظ بيانات وتفضيلات مشروعك بأمان لتقديم تجربة تحرير مخصصة.'
            : 'By continuing, your project preferences are securely saved to deliver a tailored editing experience.'}
        </div>

      </div>
    </div>
  );
}
