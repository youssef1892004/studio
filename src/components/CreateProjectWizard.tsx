import React, { useState, useEffect } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import { FaGraduationCap, FaCode, FaStethoscope, FaPalette, FaBullhorn, FaVideo, FaRocket, FaCheck } from 'react-icons/fa6';
import { useLanguage } from '@/contexts/LanguageContext';
import toast from 'react-hot-toast';
import { insertProject } from '@/lib/graphql';
import { X, LoaderCircle } from 'lucide-react';

const PROFESSIONS = [
    { id: 'content_creator', icon: FaVideo, labelEn: 'Content Creator', labelAr: 'صانع محتوى' },
    { id: 'marketer', icon: FaBullhorn, labelEn: 'Marketer', labelAr: 'مسوق' },
    { id: 'designer', icon: FaPalette, labelEn: 'Designer / Artist', labelAr: 'مصمم / فنان' },
    { id: 'engineer', icon: FaCode, labelEn: 'Engineer / Developer', labelAr: 'مهندس / مبرمج' },
    { id: 'medical', icon: FaStethoscope, labelEn: 'Medical Professional', labelAr: 'مجال طبي' },
    { id: 'student', icon: FaGraduationCap, labelEn: 'Student', labelAr: 'طالب' },
    { id: 'entrepreneur', icon: FaRocket, labelEn: 'Entrepreneur', labelAr: 'رائد أعمال' },
    { id: 'other', icon: FaCheck, labelEn: 'Other', labelAr: 'أخرى' },
];

export default function CreateProjectWizard({ 
    isOpen, 
    onClose, 
    initialType 
}: { 
    isOpen: boolean; 
    onClose: () => void; 
    initialType?: string; 
}) {
    const { user } = useAuth();
    const router = useRouter();
    const { locale } = useLanguage();
    const isRtl = locale === 'ar';

    const [step, setStep] = useState(1);
    const [profession, setProfession] = useState('');
    const [title, setTitle] = useState('');
    const [description, setDescription] = useState('');
    const [isLoading, setIsLoading] = useState(false);

    useEffect(() => {
        if (isOpen) {
            setStep(1);
            setProfession(initialType || 'content_creator');
            setTitle('');
            setDescription('');
        }
    }, [isOpen, initialType]);

    if (!isOpen || !user) {
        return null;
    }

    const handleNext = () => {
        if (step === 1 && profession) {
            setStep(2);
        }
    };

    const handleBack = () => {
        if (step === 2) {
            setStep(1);
        }
    };

    const handleSubmit = async () => {
        if (!title.trim() || !description.trim()) {
            toast.error(isRtl ? 'يرجى كتابة اسم المشروع ووصف تفصيلي للفيديو' : 'Please provide a project name and a detailed description');
            return;
        }

        setIsLoading(true);
        try {
            // Append Type/Profession dynamically into the description for record-keeping
            const enrichedDescription = `[Type: ${profession}] ${description}`;
            const project = await insertProject(title, enrichedDescription, user.id);
            
            toast.success(isRtl ? 'تم الانتهاء بنجاح! جاري تحضير الاستوديو...' : 'Success! Preparing studio...');
            onClose();
            router.push(`/${locale}/studio/${project.id}`);
        } catch (error: any) {
            toast.error(error.message || (isRtl ? 'خطأ في الاتصال بالخادم' : 'Server connection error'));
            setIsLoading(false);
        }
    };

    return (
        <div className="fixed inset-0 z-[100] bg-[#0a0f18]/95 backdrop-blur-xl flex flex-col items-center justify-center p-4 md:p-8 animate-in fade-in duration-500 overflow-y-auto">
            
            <button onClick={onClose} className="absolute top-6 right-6 text-slate-400 hover:text-white transition-colors bg-slate-800/50 hover:bg-slate-700 w-10 h-10 rounded-full flex items-center justify-center border border-slate-700">
                <X className="w-5 h-5" />
            </button>
            
            <div className="absolute top-10 flex flex-col items-center gap-4 text-center">
                <div className="w-16 h-16 rounded-3xl bg-primary/20 border border-primary/30 flex items-center justify-center shadow-[0_0_40px_rgba(0,166,251,0.3)]">
                    <FaRocket className="text-primary text-3xl" />
                </div>
                <div>
                    <h1 className="text-3xl font-black text-white tracking-tight mb-2">
                        {isRtl ? `أهلاً بك يا ${user.displayName.split(' ')[0]}!` : `Welcome, ${user.displayName.split(' ')[0]}!`}
                    </h1>
                    <p className="text-slate-400 font-medium">
                        {isRtl ? 'باقِ خطوتين فقط لتبدأ رحلتك الإبداعية' : 'Just 2 steps away from starting your creative journey'}
                    </p>
                </div>
            </div>

            <div className="w-full max-w-2xl bg-slate-900/50 border border-slate-800 rounded-3xl p-6 md:p-10 shadow-2xl mt-32 relative overflow-hidden">
                
                {/* Progress Bar */}
                <div className="absolute top-0 left-0 w-full h-1.5 bg-slate-800">
                    <div 
                        className="h-full bg-gradient-to-r from-primary to-blue-400 transition-all duration-500 ease-out"
                        style={{ width: step === 1 ? '50%' : '100%' }}
                    />
                </div>

                {step === 1 ? (
                    <div className="animate-in slide-in-from-right-8 duration-500">
                        <h2 className="text-xl md:text-2xl font-bold text-white mb-6 text-center">
                            {isRtl ? 'ما هو تخصصك أو مجالك؟' : 'What is your profession or field?'}
                        </h2>
                        
                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
                            {PROFESSIONS.map((prof) => {
                                const Icon = prof.icon;
                                const isSelected = profession === prof.id;
                                return (
                                    <button
                                        key={prof.id}
                                        onClick={() => setProfession(prof.id)}
                                        className={`flex flex-col items-center justify-center p-4 rounded-2xl border transition-all duration-200 gap-3 group ${
                                            isSelected 
                                                ? 'bg-primary/10 border-primary text-primary shadow-[0_0_20px_rgba(0,166,251,0.2)] scale-105'
                                                : 'bg-slate-800/50 border-slate-700/50 text-slate-300 hover:bg-slate-800 hover:border-slate-600'
                                        }`}
                                    >
                                        <Icon className={`text-2xl transition-transform ${isSelected ? 'scale-110' : 'group-hover:scale-110 group-hover:text-white'}`} />
                                        <span className="text-sm font-semibold text-center leading-tight">
                                            {isRtl ? prof.labelAr : prof.labelEn}
                                        </span>
                                    </button>
                                );
                            })}
                        </div>

                        <div className="mt-10 flex justify-center">
                            <button
                                onClick={handleNext}
                                disabled={!profession}
                                className="bg-primary hover:bg-primary/90 text-white font-bold py-3.5 px-10 rounded-xl transition-all disabled:opacity-50 disabled:cursor-not-allowed shadow-[0_0_15px_rgba(0,166,251,0.3)] hover:shadow-[0_0_25px_rgba(0,166,251,0.5)] active:scale-95"
                            >
                                {isRtl ? 'التالي' : 'Continue'}
                            </button>
                        </div>
                    </div>
                ) : (
                    <div className="animate-in slide-in-from-left-8 duration-500">
                        <h2 className="text-xl md:text-2xl font-bold text-white mb-2 text-center">
                            {isRtl ? 'معلومات المشروع' : 'Project Details'}
                        </h2>
                        <p className="text-slate-400 text-center mb-8 text-sm max-w-lg mx-auto">
                            {isRtl 
                                ? 'اكتب اسماً لمشروعك الأول ووصفاً للفيديو الذي تصنعه' 
                                : 'Provide a name for your first project and describe the video you want to make'}
                        </p>
                        
                        <div className="relative flex flex-col gap-5">
                            <div>
                                <label className="block text-sm font-medium text-slate-400 mb-2">
                                    {isRtl ? 'اسم المشروع' : 'Project Name'}
                                </label>
                                <input
                                    type="text"
                                    value={title}
                                    onChange={(e) => setTitle(e.target.value)}
                                    placeholder={isRtl ? "مثال: إعلان إنستجرام" : "e.g., Instagram Reel Ad"}
                                    className="w-full bg-slate-900/80 border border-slate-700 rounded-2xl p-4 text-white placeholder-slate-500 focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary text-lg transition-all"
                                    autoFocus
                                />
                            </div>

                            <div>
                                <label className="block text-sm font-bold text-slate-300 mb-2">
                                    {isRtl ? 'وصف تفصيلي للفيديو' : 'Detailed Video Description'} <span className="text-red-500">*</span>
                                </label>
                                <textarea
                                    value={description}
                                    onChange={(e) => setDescription(e.target.value)}
                                    placeholder={isRtl ? "اكتب النص الذي تريده أو الفكرة بتفصيل دقيق ليقوم الذكاء الاصطناعي بتوليدها..." : "Write exactly what your video is about so our AI can generate it accurately..."}
                                    className="w-full bg-slate-900/80 border border-slate-700 rounded-2xl p-4 text-white placeholder-slate-500 focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary min-h-[120px] resize-none text-md transition-all"
                                />
                            </div>
                        </div>

                        <div className="mt-10 flex justify-between items-center px-2">
                            <button
                                onClick={handleBack}
                                className="text-slate-400 font-semibold hover:text-white transition-colors"
                                disabled={isLoading}
                            >
                                {isRtl ? 'عودة' : 'Back'}
                            </button>
                            <button
                                onClick={handleSubmit}
                                disabled={!title.trim() || !description.trim() || isLoading}
                                className="bg-gradient-to-r from-yellow-600 to-yellow-500 hover:from-yellow-500 hover:to-yellow-400 text-gray-900 font-black py-3.5 px-10 rounded-xl transition-all disabled:opacity-50 disabled:cursor-not-allowed shadow-[0_0_20px_rgba(234,179,8,0.3)] hover:shadow-[0_0_30px_rgba(234,179,8,0.5)] active:scale-95 flex items-center gap-2"
                            >
                                {isLoading ? (
                                    <>
                                        <div className="w-5 h-5 border-2 border-slate-900/30 border-t-slate-900 rounded-full animate-spin" />
                                        <span>{isRtl ? 'جاري التحضير...' : 'Preparing...'}</span>
                                    </>
                                ) : (
                                    <span>{isRtl ? 'ابدأ المشروع 🚀' : 'Start Project 🚀'}</span>
                                )}
                            </button>
                        </div>
                    </div>
                )}
            </div>
            
            <div className="mt-8 text-slate-500 text-xs text-center max-w-sm">
                {isRtl 
                    ? 'من خلال المتابعة، أنت توافق على معالجة البيانات بأمان لتقديم تجربة مُخصصة.'
                    : 'By continuing, you agree to secure data processing to deliver a personalized experience.'}
            </div>

        </div>
    );
}
