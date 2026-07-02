'use client';
import { useState, useEffect, MouseEvent } from 'react';
import { useAuth } from "@/contexts/AuthContext";
import { getProjectsByUserId, insertProject, deleteProject, updateProject, getUserUsage } from "@/lib/graphql";
import { Album, Folder, Grid, LayoutGrid, List, Plus, Search, Settings, Share2, Sidebar, Trash2, X, Music, Video, Image as ImageIcon, FileText, MoreVertical, Edit, Mic, Youtube, Instagram, Linkedin, Twitter, Facebook, Upload, Clock, AlertCircle, CheckCircle2, ChevronDown, Bell, User, Users, Sparkles, Home, DollarSign, HelpCircle, FilePlus, Zap, LoaderCircle, UserPlus, Sun, TrendingUp, LogOut, Mail } from 'lucide-react';
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import toast from "react-hot-toast";
import { Project } from "@/lib/types";
import { motion, AnimatePresence } from "framer-motion";
import {FaTiktok } from "react-icons/fa";
import Image from "next/image"
import { OtpVerificationModal } from "@/components/auth/OtpVerificationModal";
import CreateProjectWizard from '@/components/CreateProjectWizard';
import posthog from 'posthog-js';
import { useLanguage } from "@/contexts/LanguageContext";
import { FaGlobe } from 'react-icons/fa6';

const upcomingFeatures = [
    {
        title: "المؤثرات الصوتية",
        description: "إضافة تأثيرات (صدى، فلترة، تردد) على المقاطع الصوتية.",
        icon: Zap,
        color: "text-amber-400",
        bg: "bg-amber-400/10"
    },
    {
        title: "أصوات جديدة وموسعة",
        description: "إطلاق مجموعة ضخمة من الأصوات الاحترافية واللهجات الإقليمية.",
        icon: Users,
        color: "text-blue-400",
        bg: "bg-blue-400/10"
    },
    {
        title: "توليد الصور بالذكاء الاصطناعي",
        description: "تحويل النص إلى صورة (Text-to-Image) لإنشاء خلفيات بصرية.",
        icon: ImageIcon,
        color: "text-purple-400",
        bg: "bg-purple-400/10"
    },
    {
        title: "توليد الفيديوهات القصيرة",
        description: "دمج الصوت مع الصور الثابتة أو مقاطع الفيديو البسيطة.",
        icon: Video,
        color: "text-rose-400",
        bg: "bg-rose-400/10"
    }
];

export default function ProjectsClient() {
    const [projects, setProjects] = useState<Project[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [newProjectName, setNewProjectName] = useState("");
    const [newProjectDescription, setNewProjectDescription] = useState("");
    const [showCreateOrEditModal, setShowCreateOrEditModal] = useState(false);
    const [projectToEdit, setProjectToEdit] = useState<Project | null>(null);
    const [projectToDelete, setProjectToDelete] = useState<Project | null>(null);
    const [isDeleting, setIsDeleting] = useState(false);
    const [searchQuery, setSearchQuery] = useState("");
    const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
    const [usageStats, setUsageStats] = useState<{ charsUsed: number, projectsCount: number }>({ charsUsed: 0, projectsCount: 0 });
    const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
    const [visibleCount, setVisibleCount] = useState(8);
    const [isVerifyModalOpen, setIsVerifyModalOpen] = useState(false);
    const [isWizardOpen, setIsWizardOpen] = useState(false);
    const [wizardInitialType, setWizardInitialType] = useState<string | undefined>(undefined);
    const authContext = useAuth();
    const router = useRouter();
    const { t, locale } = useLanguage();
    const pathname = usePathname();
    const [showUpgradeBanner, setShowUpgradeBanner] = useState(false);

    useEffect(() => {
        if (typeof window !== 'undefined') {
            const searchParams = new URLSearchParams(window.location.search);
            if (searchParams.get('new') === 'true' || searchParams.get('action') === 'create') {
                setIsWizardOpen(true);
                // Clear param so it doesn't reopen
                const newUrl = window.location.pathname;
                window.history.replaceState({}, '', newUrl);
            }
        }
    }, []);

    useEffect(() => {
        if (authContext.subscription === null) {
            const hiddenUntil = localStorage.getItem('hideUpgradeBanner');
            if (!hiddenUntil || Date.now() > Number(hiddenUntil)) {
                setShowUpgradeBanner(true);
            }
        } else {
            setShowUpgradeBanner(false);
        }
    }, [authContext.subscription]);

    const hideBanner = () => {
        setShowUpgradeBanner(false);
        localStorage.setItem('hideUpgradeBanner', (Date.now() + 7 * 24 * 60 * 60 * 1000).toString());
    };

    const switchLanguage = () => {
        const nextLocale = locale === 'ar' ? 'en' : 'ar';
        const segments = pathname.split('/');
        // ensure segments[1] is the locale since path is /ar/...
        if (segments[1] === 'ar' || segments[1] === 'en') {
            segments[1] = nextLocale;
            router.push(segments.join('/'));
            router.refresh();
        } else {
            router.push(`/${nextLocale}${pathname}`);
            router.refresh();
        }
    };

    // Uncomment this after testing {BATOL}
    useEffect(() => {
        if (authContext.user?.id && authContext.token) {
            getProjectsByUserId(authContext.user.id, authContext.token)
                .then(setProjects)
                .catch(err => {
                    console.error("Failed to fetch projects", err);
                    toast.error("فشل تحميل المشاريع. حاول إعادة تحميل الصفحة.");
                })
                .finally(() => setIsLoading(false));

            getUserUsage(authContext.user.id, authContext.token)
                .then(setUsageStats)
                .catch(err => console.error("Failed to fetch usage stats", err));
        } else if (!authContext.isLoading) {
            router.push('/login');
        }
    }, [authContext.user, authContext.isLoading, authContext.token, router]);

    // TEMPORARY - Delete this after testing {BATOL}
// useEffect(() => {
//     setProjects([
//         {
//             id: "550e8400-e29b-41d4-a716-446655440000", name: "Demo Project",
//             description: 'This is a demo project for testing purposes',
//             created_at: '2026-05-02T17:13:36+03:00',
//             user_id: '1'
//         },
//         {
//             id: "550e8400-e29b-41d4-a716-446655440001", name: "Test Project",
//             description: 'This is a test project for testing purposes',
//             created_at: '2026-05-02T17:13:36+03:00',
//             user_id: '1'
//         }
//     ]);

//     setUsageStats({
//         charsUsed: 120,
//         projectsCount: 2
//     });

//     setIsLoading(false);
// }, []);


    const openCreateModal = (type?: string | React.MouseEvent) => {
        setWizardInitialType(typeof type === 'string' ? type : undefined);
        setIsWizardOpen(true);
    };

    const handleEditClick = (project: Project, e: MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setProjectToEdit(project);
        setNewProjectName(project.name);
        setNewProjectDescription(project.description || "");
        setShowCreateOrEditModal(true);
    };

    const handleCreateProject = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!newProjectName.trim() || !authContext.user?.id || !authContext.token) return;
        setIsSubmitting(true);
        try {
            const newProject = await insertProject(newProjectName, newProjectDescription, authContext.user.id);
            posthog.capture('project_created', { project_id: newProject.id, project_name: newProjectName });
            toast.success(`تم إنشاء مشروع "${newProjectName}" بنجاح!`);
            router.push(`/studio/${newProject.id}`);
        } catch (error) {
            console.error("Failed to create project", error);
            toast.error("فشل إنشاء المشروع.");
            setIsSubmitting(false);
        }
    };

    const handleUpdateProject = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!projectToEdit || !newProjectName.trim() || !authContext.token) return;
        setIsSubmitting(true);
        try {
            await updateProject(projectToEdit.id, newProjectName, newProjectDescription, authContext.token);
            setProjects(currentProjects =>
                currentProjects.map(p =>
                    p.id === projectToEdit.id
                        ? { ...p, name: newProjectName, description: newProjectDescription }
                        : p
                )
            );
            toast.success(`تم تحديث المشروع "${newProjectName}" بنجاح.`);
        } catch (error) {
            console.error("Failed to update project", error);
            toast.error("فشل تحديث المشروع.");
        } finally {
            setIsSubmitting(false);
            setShowCreateOrEditModal(false);
            setProjectToEdit(null);
        }
    };

    const handleDeleteClick = (project: Project, e: MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setProjectToDelete(project);
    };

    const confirmDelete = async () => {
        if (!projectToDelete || !authContext.token) return;
        setIsDeleting(true);
        const projectName = projectToDelete.name;
        try {
            await deleteProject(projectToDelete.id, authContext.token);
            posthog.capture('project_deleted', { project_id: projectToDelete.id, project_name: projectName });
            setProjects(currentProjects => currentProjects.filter(p => p.id !== projectToDelete.id));
            toast.success(`تم حذف المشروع "${projectName}" بنجاح.`);
        } catch (error) {
            console.error("Failed to delete project", error);
            toast.error("فشل حذف المشروع.");
        } finally {
            setIsDeleting(false);
            setProjectToDelete(null);
        }
    };

    const filteredProjects = projects.filter(project =>
        project.name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        project.description?.toLowerCase().includes(searchQuery.toLowerCase())
    );

    if (isLoading) {
        return (
            <div className="flex flex-col items-center justify-center h-screen bg-background">
                <LoaderCircle className="w-12 h-12 text-primary animate-spin mb-4" />
                <p className="text-lg font-medium text-muted-foreground animate-pulse">جاري تحميل المشاريع...</p>
            </div>
        );
    }

    return (
        <div dir="ltr" className="min-h-screen text-[#F8FAFC] flex flex-col font-sans" style={{ zoom: 1.1 }}>
            <div className="flex flex-row flex-1">
                {/* Sidebar */}
                {/* Mobile Overlay */}
                <AnimatePresence>
                    {isMobileMenuOpen && (
                        <motion.div
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            onClick={() => setIsMobileMenuOpen(false)}
                            className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm lg:hidden"
                        />
                    )}
                </AnimatePresence>
                {/* Sidebar Component */}
                <aside className={`fixed inset-y-0 left-0 z-50 w-64 border-r border-[#1E293B] transform transition-transform duration-300 lg:translate-x-0 lg:sticky lg:top-0 lg:flex flex-col h-screen overflow-y-auto custom-scrollbar ${isMobileMenuOpen ? 'translate-x-0' : '-translate-x-full'}`}>
                    {/* User Workspace Selector */}   {/*change it to muejam icon*/}
                    <div className="p-3 mb-4 border-b border-[#1E293B]">
                        <Link href="/" className="flex w-full items-center p-2 ml-2 gap-3 rounded-lg hover:bg-[#1E293B] transition-colors">
                            <Image src="/logo.svg" alt="Logo" width={21} height={21}/>
                            <span className="font-semibold text-lg text-slate-200">Muejam</span>
                            <span className="px-2 py-0.5 rounded shadow-sm bg-yellow-500/10 text-yellow-500 text-[10px] font-bold border border-yellow-500/20 uppercase tracking-widest mt-0.5 ml-auto mr-4">Beta</span>
                        </Link>
                    </div>

                    {/* Banner */}
                    <div className="px-4 py-2 shrink-0">
                        <Link href="/pricing" className="block relative overflow-hidden rounded-xl transition-transform hover:scale-[1.02] active:scale-95">
                            <img
                                src="/assets/banner_bg.png"
                                alt="Upgrade to Pro"
                                className="w-full h-auto object-cover rounded-xl shadow-lg"
                            />
                        </Link>
                    </div>

                    {/* Main Nav */}
                    <nav className="px-3 space-y-1">
                        <SidebarItem icon={Home} label={t.projects.home} href="/projects" active />
                        <SidebarItem icon={Search} label={t.projects.search} badge={t.projects.Soon} />
                        <SidebarItem icon={Sparkles} label={t.projects.aiTools} badge={t.projects.Soon} />
                        <SidebarItem icon={Settings} label={t.projects.settings} href="/settings" />
                        <SidebarItem icon={DollarSign} label={t.projects.pricing} href="/pricing" />
                        <SidebarItem icon={FileText} label={t.projects.docs} href="/docs" />

                        <div className="pt-6 pb-2">
                            <p className="px-3 text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">{t.projects.teamFolders}</p>
                            <SidebarItem icon={FilePlus} label={t.projects.newFolder} badge={t.projects.Soon} />
                        </div>

                        <div className="pt-4 pb-2">
                            <p className="px-3 text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">{t.projects.privateFolders}</p>
                            <p className="px-3 text-[10px] text-slate-600 mb-2">{t.projects.privateDesc}</p>
                            <SidebarItem icon={Folder} label={t.projects.myProjects} href="/projects" />
                        </div>
                    </nav>

                    {/* Footer Nav */}
                    <div className="p-3 border-t border-[#1E293B] shrink-0">
                        <SidebarItem icon={Users} label={t.projects.sharedWithMe} badge={t.projects.Soon} />
                        <SidebarItem icon={HelpCircle} label={t.projects.help} badge={t.projects.Soon} />
                        <SidebarItem icon={Mail} label={t.projects.contactUs} href="/contact" />
                        <SidebarItem icon={LogOut} label={t.projects.logout} onClick={() => authContext.logout()} />
                        <Link href="/settings" className="mt-2 flex items-center gap-2 p-1.5 rounded-lg hover:bg-[#1E293B] transition-colors cursor-pointer">
                            {authContext.user?.avatarUrl ? (
                                <img src={authContext.user.avatarUrl} alt="Avatar" className="w-7 h-7 rounded-md object-cover" />
                            ) : (
                                <div className="w-7 h-7 rounded-md bg-teal-500 text-white flex items-center justify-center font-bold text-xs">
                                    {authContext.user?.displayName?.[0]?.toUpperCase() || "U"}
                                </div>
                            )}
                            <div className="flex-1 min-w-0">
                                <p className="text-xs font-medium truncate text-slate-200">{authContext.user?.displayName}</p>
                                <p className="text-[9px] text-blue-400 font-bold truncate">{authContext.user?.email}</p>
                            </div>
                        </Link>
                    </div>
                </aside>

                {/* Main Content */}
                <main className="flex-1 min-w-0 overflow-y-auto relative">
                    {/* Top Header */}
                    <header className="sticky top-0 z-30 backdrop-blur-md border-b border-t border-[#1E293B] px-6 py-4 flex items-center justify-between">
                        <div className="lg:hidden flex items-center gap-4">
                            <button onClick={() => setIsMobileMenuOpen(true)} className="text-slate-200">
                                <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="lucide lucide-menu"><line x1="4" x2="20" y1="12" /><line x1="4" x2="20" y1="6" /><line x1="4" x2="20" y1="18" /></svg>
                            </button>
                            <span className="font-semibold text-slate-200">Muejam Studio</span>
                        </div>
                        <div className="hidden lg:block"></div> {/* Spacer */}

                        <div className="flex items-center gap-2 sm:gap-4">
                            <button onClick={() => router.push('/pricing')} className="px-3 sm:px-5 py-1.5 bg-gradient-to-r from-[#1F4C6B] to-[#2A658A] text-white text-xs font-bold rounded-full border border-[#38BDF8]/20 hover:opacity-90 transition-opacity flex items-center gap-1.5 shadow-lg shadow-blue-900/20">
                                {t.projects.upgrade} <Sparkles className="w-3 h-3 text-yellow-300 hidden sm:block" />
                            </button>
                            <button onClick={() => toast("هذه الميزة تحت التطوير، قريباً!", { icon: "🚀" })} className="hidden sm:block text-slate-400 hover:text-slate-100 p-2 hover:bg-white/5 rounded-full transition-colors"><Search className="w-5 h-5" /></button>
                            <button onClick={() => toast("الإشعارات تحت التطوير، قريباً!", { icon: "🔔" })} className="hidden sm:block text-slate-400 hover:text-slate-100 p-2 hover:bg-white/5 rounded-full transition-colors"><Bell className="w-5 h-5" /></button>
                            <button onClick={() => router.push('/settings')} className="text-slate-400 hover:text-slate-100 p-2 hover:bg-white/5 rounded-full transition-colors"><Settings className="w-5 h-5" /></button>
                            <button onClick={() => toast("دعوة فريق العمل تحت التطوير، قريباً!", { icon: "🚧" })} className="hidden md:block text-slate-400 hover:text-slate-100 p-2 hover:bg-white/5 rounded-full transition-colors"><UserPlus className="w-5 h-5" /></button>
                            <button onClick={() => toast("إدارة فريق العمل تحت التطوير، قريباً!", { icon: "🚧" })} className="hidden md:block text-slate-400 hover:text-slate-100 p-2 hover:bg-white/5 rounded-full transition-colors"><Users className="w-5 h-5" /></button>
                            <button 
                                onClick={switchLanguage}
                                className="flex items-center gap-2 text-gray-300 hover:text-white font-medium text-sm transition-colors mr-2"
                            >
                                <FaGlobe />
                                <span>{locale === 'ar' ? 'English' : 'عربي'}</span>
                            </button>

                            {/* Theme Toggle Mockup */}
                            <div onClick={() => toast("تغيير المظهر تحت التطوير", { icon: "🎨" })} className="hidden sm:flex items-center bg-[#334155] rounded-full p-1 w-12 h-6 relative cursor-pointer">
                                <div className="absolute right-1 w-4 h-4 bg-black rounded-full shadow-md z-10"></div>
                                <Sun className="w-3 h-3 text-yellow-400 ml-1" />
                            </div>
                        </div>
                    </header>

                    {/* Unverified Email Banner */}
                    {!authContext.user?.emailVerified && authContext.user && (
                        <div className="bg-gradient-to-r from-red-900/50 to-orange-900/50 border-b border-red-500/30 px-6 py-3 flex items-center justify-between shadow-inner z-20 relative">
                            <div className="flex items-center gap-3">
                                <AlertCircle className="w-5 h-5 text-orange-400" />
                                <p className="text-orange-100 text-sm font-medium">حسابك غير موثق! يرجى توثيق بريدك الإلكتروني لضمان أمان حسابك.</p>
                            </div>
                            <button 
                                onClick={() => setIsVerifyModalOpen(true)}
                                className="px-4 py-1.5 bg-orange-600 hover:bg-orange-500 text-white text-xs font-bold rounded-lg transition-colors shadow-lg"
                            >
                                توثيق الآن
                            </button>
                        </div>
                    )}

                    {/* Upgrade Banner */}
                    {showUpgradeBanner && (
                        <div className="bg-gradient-to-r from-blue-900/50 to-indigo-900/50 border-b border-blue-500/30 px-6 py-3 flex flex-col sm:flex-row sm:items-center justify-between shadow-inner z-20 relative gap-3">
                            <div className="flex items-center gap-3">
                                <Sparkles className="w-5 h-5 text-yellow-400 shrink-0" />
                                <p className="text-blue-100 text-sm font-medium">
                                    {locale === 'ar' 
                                        ? "أنت على الخطة المجانية. قم بالترقية لفتح الأصوات المميزة وتصدير 1080p."
                                        : "You're on the Free plan. Upgrade to unlock premium voices and 1080p export."}
                                </p>
                            </div>
                            <div className="flex items-center gap-3 self-end sm:self-auto shrink-0">
                                <button 
                                    onClick={() => router.push('/pricing')}
                                    className="px-4 py-1.5 bg-yellow-500 hover:bg-yellow-400 text-slate-900 text-xs font-bold rounded-lg transition-colors shadow-lg"
                                >
                                    {locale === 'ar' ? "عرض الخطط" : "View Plans"}
                                </button>
                                <button onClick={hideBanner} className="text-blue-300 hover:text-white p-1 rounded hover:bg-white/10 transition-colors">
                                    <X className="w-4 h-4" />
                                </button>
                            </div>
                        </div>
                    )}

                    <div className="container mx-auto px-4 sm:px-8 py-12 max-w-6xl">

                        {/* Hero Section */}
                        {/* Hero Section */}
                        <div className="text-center mb-16">
                            <h1 className="text-4xl md:text-5xl font-bold mb-12 text-slate-100">{t.projects.whatAreYouCreating}</h1>
                            <div className="grid grid-cols-2 md:grid-cols-4 gap-6 p-10 max-w-6xl mx-auto">
                                <QuickActionCard
                                    icon={Instagram}
                                    label="Instagram"
                                    onClick={() => openCreateModal('content_creator')}
                                />
                                <QuickActionCard
                                    icon={Mic}
                                    label="Podcasts"
                                    onClick={() => openCreateModal('marketer')}
                                />
                                <QuickActionCard
                                    icon={Youtube}
                                    label="YouTube"
                                    onClick={() => openCreateModal('content_creator')}
                                />
                                <QuickActionCard
                                    icon={FaTiktok}
                                    label="TikTok"
                                    onClick={() => openCreateModal('content_creator')}
                                />
                            </div>
                        </div>

                        {/* Recent Projects Toolbar */}
                        {/* Recent Projects Toolbar */}
                        <div className="mb-6">
                            <h2 className="text-xl font-bold mb-4 text-slate-100">{t.projects.recentProjects}</h2>
                            <div className="flex flex-col sm:flex-row gap-4 items-end sm:items-center justify-between">
                                <div className="flex gap-3 w-full sm:w-auto">
                                    <button
                                        onClick={openCreateModal}
                                        className="px-5 py-2.5 bg-[#1F4C6B] text-white font-semibold rounded-lg hover:bg-[#2A658A] transition-colors flex items-center gap-2 text-sm shadow-lg shadow-blue-900/20"
                                    >
                                        <Plus className="w-4 h-4" />
                                        <span>{t.projects.createNew}</span>
                                    </button>
                                    <div className="relative inline-block group">
                                        <button className="px-5 py-2.5 bg-[#334155] text-slate-200 font-semibold rounded-lg hover:bg-[#475569] transition-colors flex items-center gap-2 text-sm cursor-not-allowed">
                                            <Zap className="w-4 h-4 text-purple-400" />
                                            <span>{t.projects.voiceCloning}</span>
                                        </button>
                                    {/* <Tooltip>
                                        <TooltipTrigger asChild>
                                            <button className="px-5 py-2.5 bg-[#334155] text-slate-200 font-semibold rounded-lg hover:bg-[#475569] transition-colors flex items-center gap-2 text-sm">
                                                <Zap className="w-4 h-4 text-purple-400" />
                                                <span>Voice cloning</span>
                                            </button>
                                        </TooltipTrigger>
                                        <TooltipContent>
                                            <p>Voice cloning</p>
                                        </TooltipContent>
                                    </Tooltip> */}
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
                                            onClick={() => setViewMode('list')}
                                            className={`p-1.5 rounded transition-all ${viewMode === 'list' ? 'bg-[#334155] text-slate-100 shadow' : 'text-slate-400 hover:text-slate-100'}`}
                                        >
                                            <List className="w-6 h-6" />
                                        </button>
                                        <button
                                            onClick={() => setViewMode('grid')}
                                            className={`p-1.5 rounded transition-all ${viewMode === 'grid' ? 'bg-[#334155] text-slate-100 shadow' : 'text-slate-400 hover:text-slate-100'}`}
                                        >
                                            <LayoutGrid className="w-5 h-5" />
                                        </button>
                                    </div>

                                    <div className="relative w-full sm:w-64">
                                        <Search className={`${locale === 'ar' ? 'absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400' : 'absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400'}`} />
                                        <input
                                            type="text"
                                            placeholder={t.projects.search}
                                            value={searchQuery}
                                            onChange={(e) => setSearchQuery(e.target.value)}
                                            className={`w-full bg-[#1E293B] border border-[#334155] text-slate-200 text-sm rounded-lg py-2 focus:outline-none focus:border-blue-500 placeholder-slate-500 ${locale === 'ar' ? 'pr-9 pl-4 text-right' : 'pl-9 pr-4 text-left'}`}
                                        />
                                    </div>
                                </div>
                            </div>
                        </div>

                        {/* Projects List */}
                        {filteredProjects.length > 0 ? (
                            <>
                                <div className={viewMode === 'grid'
                                    ? "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6"
                                    : "flex flex-col gap-3"
                                }>
                                    <AnimatePresence>
                                        {filteredProjects.slice(0, visibleCount).map((project, index) => (
                                            <ProjectCard
                                                key={project.id}
                                                project={project}
                                                viewMode={viewMode}
                                                onEdit={(e: any) => handleEditClick(project, e)}
                                                onDelete={(e: any) => handleDeleteClick(project, e)}
                                                index={index}
                                            />
                                        ))}
                                    </AnimatePresence>
                                </div>

                                {filteredProjects.length > visibleCount && (
                                    <div className="mt-8 flex justify-center">
                                        <button
                                            onClick={() => setVisibleCount(prev => prev + 8)}
                                            className="px-6 py-2 bg-[#1E293B] hover:bg-[#334155] text-slate-200 text-sm font-medium rounded-full transition-colors flex items-center gap-2"
                                        >
                                            {t.projects.showMore} <ChevronDown className="w-4 h-4" />
                                        </button>
                                    </div>
                                )}
                            </>
                        ) : (
                            <div className="text-center py-20 rounded-2xl border border-dashed border-[#1E293B]">
                                <Folder className="w-16 h-16 text-slate-700 mx-auto mb-4" />
                                <h3 className="text-lg font-bold text-slate-500 mb-2">{t.projects.noProjectsFound}</h3>
                                <button onClick={openCreateModal} className="text-[#00A6FB] font-bold hover:underline">{t.projects.startYourFirstProject}</button>
                            </div>
                        )}

                    </div>
                </main>
            </div>

            {/* Mobile FAB */}
            <button
                onClick={openCreateModal}
                className="md:hidden fixed bottom-6 right-6 z-50 w-14 h-14 bg-[#00A6FB] text-white rounded-full shadow-2xl flex items-center justify-center hover:scale-110 active:scale-90 transition-all"
            >
                <Plus className="w-7 h-7" />
            </button>

            {/* Modals (Create/Edit/Delete) - Preserved Logic */}
            <AnimatePresence>
                {showCreateOrEditModal && (
                    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
                        <motion.div
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            className="absolute inset-0 bg-black/80 backdrop-blur-sm"
                            onClick={() => setShowCreateOrEditModal(false)}
                        />
                        <motion.div
                            initial={{ opacity: 0, scale: 0.9, y: 20 }}
                            animate={{ opacity: 1, scale: 1, y: 0 }}
                            exit={{ opacity: 0, scale: 0.9, y: 20 }}
                            className="relative w-full max-w-lg rounded-2xl shadow-2xl overflow-hidden border border-[#334155]"
                            onClick={e => e.stopPropagation()}
                        >
                            <div className="p-6 border-b border-[#334155] flex items-center justify-between">
                                <h2 className="text-xl font-bold flex items-center gap-2 text-slate-100">
                                    {projectToEdit ? <Edit className="w-5 h-5 text-[#00A6FB]" /> : <Sparkles className="w-5 h-5 text-[#00A6FB]" />}
                                    {projectToEdit ? "Edit Project" : "New Project"}
                                </h2>
                                <button onClick={() => setShowCreateOrEditModal(false)} className="text-slate-400 hover:text-slate-100 transition-colors">
                                    <X className="w-5 h-5" />
                                </button>
                            </div>

                            <form onSubmit={projectToEdit ? handleUpdateProject : handleCreateProject} className="p-6 space-y-6">
                                <div className="space-y-2">
                                    <label className="text-sm font-medium text-slate-200">Project Name</label>
                                    <input
                                        type="text"
                                        value={newProjectName}
                                        onChange={(e) => setNewProjectName(e.target.value)}
                                        placeholder="e.g. My Awesome Video"
                                        className="w-full px-4 py-3 bg-[#020617] border border-[#334155] rounded-xl text-slate-100 focus:ring-2 focus:ring-[#00A6FB]/20 focus:border-[#00A6FB] transition-all outline-none"
                                        autoFocus
                                    />
                                </div>
                                <div className="space-y-2">
                                    <label className="text-sm font-medium text-slate-200">Description <span className="text-slate-500 text-xs font-normal">(Optional)</span></label>
                                    <textarea
                                        value={newProjectDescription}
                                        onChange={(e) => setNewProjectDescription(e.target.value)}
                                        placeholder="Add some notes..."
                                        className="w-full px-4 py-3 bg-[#020617] border border-[#334155] rounded-xl text-slate-100 focus:ring-2 focus:ring-[#00A6FB]/20 focus:border-[#00A6FB] transition-all outline-none resize-none h-24"
                                    />
                                </div>

                                <div className="flex gap-3 pt-2">
                                    <button
                                        type="button"
                                        onClick={() => setShowCreateOrEditModal(false)}
                                        className="flex-1 px-4 py-3 rounded-xl border border-[#334155] text-slate-200 hover:bg-[#334155] font-medium transition-colors"
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        type="submit"
                                        disabled={isSubmitting || !newProjectName.trim()}
                                        className="flex-1 px-4 py-3 rounded-xl bg-[#00A6FB] text-white font-bold hover:bg-[#0095e0] flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed transition-all shadow-lg shadow-[#00A6FB]/20"
                                    >
                                        {isSubmitting ? <LoaderCircle className="w-5 h-5 animate-spin" /> : (projectToEdit ? "Save Changes" : "Create Now")}
                                    </button>
                                </div>
                            </form>
                        </motion.div>
                    </div>
                )}
            </AnimatePresence>

            <AnimatePresence>
                {projectToDelete && (
                    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
                        <motion.div
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            className="absolute inset-0 bg-black/80 backdrop-blur-sm"
                            onClick={() => setProjectToDelete(null)}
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
                                <h3 className="text-xl font-bold text-slate-100 mb-2">Delete Project?</h3>
                                <p className="text-slate-400 mb-6">
                                    Are you sure you want to delete <span className="font-bold text-slate-100">"{projectToDelete.name}"</span>? This action cannot be undone.
                                </p>
                                <div className="flex gap-3">
                                    <button
                                        onClick={() => setProjectToDelete(null)}
                                        className="flex-1 py-3 border border-[#334155] text-slate-200 rounded-xl hover:bg-[#334155] font-medium transition-colors"
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        onClick={confirmDelete}
                                        disabled={isDeleting}
                                        className="flex-1 py-3 bg-red-600 text-white rounded-xl hover:bg-red-700 font-bold flex items-center justify-center gap-2"
                                    >
                                        {isDeleting ? <LoaderCircle className="w-5 h-5 animate-spin" /> : "Yes, Delete"}
                                    </button>
                                </div>
                            </div>
                        </motion.div>
                    </div>
                )}
            </AnimatePresence>

            {/* OTP Verification Modal */}
            <OtpVerificationModal 
                isOpen={isVerifyModalOpen} 
                onClose={() => setIsVerifyModalOpen(false)} 
                email={authContext.user?.email || ""} 
            />

            <CreateProjectWizard 
                isOpen={isWizardOpen} 
                onClose={() => setIsWizardOpen(false)} 
                initialType={wizardInitialType} 
            />
        </div>
    );
}

// --- Helper Components ---

function SidebarItem({ icon: Icon, label, active, badge, onClick, href }: { icon: any, label: string, active?: boolean, badge?: string, onClick?: () => void, href?: string }) {
    const baseClasses = `w-full flex items-center justify-between px-3 py-2 rounded-lg transition-all duration-200 group text-sm font-medium ${active ? 'bg-[#1E293B] text-[#00A6FB]' : 'text-slate-400 hover:bg-[#1E293B] hover:text-slate-200'}`;

    const { t, locale } = useLanguage();
    if (href) {
        return (
            <Link href={href} className={baseClasses}>
                <div className="flex items-center gap-3">
                    <Icon className={`w-4 h-4 ${active ? 'text-[#00A6FB]' : 'text-slate-400 group-hover:text-slate-200'}`} />
                    <span>{label}</span>
                </div>
                {badge && (
                    <span className="text-[10px] bg-[#00A6FB]/20 text-[#00A6FB] px-1.5 py-0.5 rounded font-bold">
                        {badge}
                    </span>
                )}
            </Link>
        )
    }

    return (
        <button onClick={onClick} className={baseClasses}>
            <div className="flex items-center gap-3">
                <Icon className={`w-4 h-4 ${active ? 'text-[#00A6FB]' : 'text-slate-400 group-hover:text-slate-200'}`} />
                <span>{label}</span>
            </div>
            {badge && (
                <span className="text-[10px] bg-[#00A6FB]/20 text-[#00A6FB] px-1.5 py-0.5 rounded font-bold">
                    {badge}
                </span>
            )}
        </button>
    )
}

function QuickActionCard({ icon: Icon, label, onClick }: any) {
    const getGlow = () => {
        switch (label) {
            case "Instagram":
                return "from-yellow-400 via-pink-500 to-purple-500 text-pink-400"
            case "Podcasts":
                return "from-purple-400 via-indigo-500 to-violet-500 text-purple-600"
            case "YouTube":
                return "from-red-500 via-pink-500 to-red-600 text-red-700"
            case "TikTok":
                return "from-cyan-400 via-blue-400 to-teal-400 text-cyan-400"
            default:
                return "from-white to-white text-white"
        }
    }

    return (
        <button
            onClick={onClick}
            className={`
                relative group
                flex flex-col items-center justify-center
                p-8 rounded-2xl
                bg-[#0b1220]
                transition-all duration-500
                hover:scale-[1.03]
            `}
        >
            {/* Neon Border */}
            <div
                className={`
                    absolute inset-0 rounded-2xl
                    p-[2px]
                    bg-gradient-to-br ${getGlow()}
                `}
            >
                <div className="w-full h-full rounded-2xl bg-[#0b1220]" />
            </div>

            {/* Outer Glow */}
            <div
                className={`
                    absolute inset-0 rounded-2xl
                    blur-xl opacity-10
                    bg-gradient-to-br ${getGlow()}
                    group-hover:opacity-20
                    transition
                `}
            />

            {/* Bottom Reflection */}
            <div
                className={`
                    absolute bottom-[-8px] left-1/2 -translate-x-1/2
                    w-[70%] h-[20px]
                    blur-xl opacity-35
                    bg-gradient-to-r ${getGlow()}
                `}
            />

            {/* Content */}
            <div className="relative z-10 flex flex-col items-center">
                <div
                    className={`mb-2 relative z-10 absolute inset-0 bg-gradient-to-br ${getGlow()} bg-clip-text `}
                    >
                    <div className={`absolute inset-0 blur-xl opacity-70 bg-gradient-to-br ${getGlow()}`}/>
                    <Icon className="w-12 h-12"/>
                </div>
                <span className="font-medium text-white text-lg">{label}</span>
            </div>
        </button>
    )
}

function ProjectCard({ project, viewMode, onEdit, onDelete, index }: any) {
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
                    ${viewMode === 'grid'
                        ? 'flex-col h-full hover:-translate-y-1 hover:shadow-xl'
                        : 'flex-row items-center gap-4 p-2 hover:bg-[#34353a]'
                    }`}
            >
                {/* Visual Header */}
                <div className={`relative shrink-0 bg-black
                    ${viewMode === 'grid'
                        ? 'aspect-video w-full'
                        : 'w-64 h-28 rounded-lg overflow-hidden'
                    }`}
                >
                    {/* Placeholder Gradient/Image */}
                    {/* <div className="absolute inset-0 bg-gradient-to-br from-[#1F2937] to-[#111827]"></div> */}
                    <img
                        src="/assets/project_thumb.png"
                        alt="Project Thumbnail"
                        className="absolute inset-0 w-full h-full object-cover opacity-80 group-hover:opacity-100 transition-opacity"
                    />

                    {/* Centered Thumbnail Icon */}
                    <div className="absolute inset-0 flex items-center justify-center text-gray-600 group-hover:text-[#00A6FB] transition-colors">
                        {/* <Film className="w-8 h-8 opacity-50" /> */}
                        {/* Mock UI for thumbnail - Keeping as overlay if needed, or remove if image is sufficient */}
                        {/* <div className="w-3/4 h-3/4 bg-[#1a1b1e] rounded flex items-center justify-center border border-white/5">
                            <div className="w-full h-full relative opacity-50">
                                <div className="absolute top-2 left-2 right-2 h-2 bg-white/10 rounded-full"></div>
                                <div className="absolute top-6 left-2 right-10 h-2 bg-white/10 rounded-full"></div>
                                <div className="absolute bottom-2 left-2 w-8 h-8 bg-blue-500/20 rounded-full"></div>
                            </div>
                         </div> */}
                    </div>
                </div>

                {/* Content */}
                <div className={`flex-1 p-3 flex
                    ${viewMode === 'grid' ? 'flex-col justify-between' : 'flex-row items-center justify-between px-4'}`}>
                    <div className="min-w-0 flex-1 relative">
                        {/* Action Buttons (Absolute in grid) */}
                        <div className={`absolute -top-12 right-0 flex gap-2 transition-opacity duration-200 ${viewMode === 'grid' ? 'opacity-0 group-hover:opacity-100' : 'hidden'}`}>
                            {/* Note: moved these inside the card for better UX in grid */}
                        </div>

                        <div className="flex items-start justify-between">
                            <div>
                                <h3 className="font-bold text-[#E4EBF0] text-md mb-1 truncate pr-2">{project.name}</h3>
                            </div>

                            <div className={`flex gap-1 ${viewMode === 'grid' ? '' : 'hidden'}`}>
                                <button onClick={onEdit} className="text-[#9CA3AF] hover:text-white p-1 hover:bg-white/10 rounded"><Edit className="w-3.5 h-3.5" /></button>
                                <button onClick={onDelete} className="text-[#9CA3AF] hover:text-red-400 p-1 hover:bg-white/10 rounded"><Trash2 className="w-3.5 h-3.5" /></button>
                            </div>
                        </div>

                        <div className="flex items-center gap-1.5 text-[10px] text-[#6F777B]">
                            <Clock className="w-3 h-3" />
                            <span>{new Date(project.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</span>
                        </div>
                    </div>

                    {/* List View Actions */}
                    <div className={`flex items-center gap-2 ${viewMode === 'grid' ? 'hidden' : ''}`}>
                        <button onClick={onEdit} className="p-2 hover:bg-white/10 rounded-full text-[#9CA3AF] hover:text-[#00A6FB]"><Edit className="w-4 h-4" /></button>
                        <button onClick={onDelete} className="p-2 hover:bg-white/10 rounded-full text-[#9CA3AF] hover:text-red-500"><Trash2 className="w-4 h-4" /></button>
                    </div>
                </div>
            </Link>
        </motion.div>
    )
}

function UsageWidget({ stats }: { stats: { charsUsed: number, projectsCount: number } }) {
    // 1000 chars approx 1 min. Free plan = 30k chars (30 mins).
    const maxChars = 30000;
    const percentage = Math.min(100, Math.max(0, (stats.charsUsed / maxChars) * 100));
    const usedMinutes = Math.ceil(stats.charsUsed / 1000);
    const totalMinutes = 30;

    return (
        <div className="mt-4 bg-muted/30 rounded-xl p-4 border border-border/50">
            <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-muted-foreground flex items-center gap-1">
                    <TrendingUp className="w-3 h-3" />
                    الاستهلاك الشهري
                </span>
                <span className="text-xs font-bold text-primary">{usedMinutes} / {totalMinutes} دقيقة</span>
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
    )
}