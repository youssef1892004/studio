"use client";

import { useEffect, useState, type FormEvent, type MouseEvent } from "react";
import { usePathname, useRouter } from "next/navigation";
import { AnimatePresence } from "framer-motion";
import posthog from "posthog-js";
import toast from "react-hot-toast";
import { ChevronDown, Folder, Plus, LoaderCircle, LayoutTemplate } from "lucide-react";

import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import {
  deleteProject,
  getProjectsByUserId,
  getUserUsage,
  insertProject,
  updateProject,
} from "@/lib/graphql";
import { Project } from "@/lib/types";
import { OtpVerificationModal } from "@/components/auth/OtpVerificationModal";
import CreateProjectWizard from "@/components/CreateProjectWizard";
import { PersonalTemplatesView } from "@/components/projects/templates/PersonalTemplatesView";

// Extracted Components
import { ViewMode, UsageStats } from "@/components/projects/types";
import { ProjectsSidebar } from "@/components/projects/ProjectsSidebar";
import { TopHeader } from "@/components/projects/TopHeader";
import {
  EmailVerificationBanner,
  UpgradeBanner,
} from "@/components/projects/Banners";
import { PopularFeaturesHero } from "@/components/projects/PopularFeaturesHero";
import { ProjectsToolbar } from "@/components/projects/ProjectsToolbar";
import { ProjectCard } from "@/components/projects/ProjectCard";
import {
  CreateEditProjectModal,
  DeleteProjectModal,
} from "@/components/projects/Modals";

// --- Constants ---

const PROJECTS_PAGE_SIZE = 8;
const UPGRADE_BANNER_SNOOZE_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const UPGRADE_BANNER_STORAGE_KEY = "hideUpgradeBanner";

export default function ProjectsClient() {
  // --- Auth / navigation context ---
  const authContext = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const { t, locale } = useLanguage();

  // --- Projects data state ---
  const [projects, setProjects] = useState<Project[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [usageStats, setUsageStats] = useState<UsageStats>({
    charsUsed: 0,
    projectsCount: 0,
  });

  // --- Create / edit project modal state ---
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [newProjectName, setNewProjectName] = useState("");
  const [newProjectDescription, setNewProjectDescription] = useState("");
  const [showCreateOrEditModal, setShowCreateOrEditModal] = useState(false);
  const [projectToEdit, setProjectToEdit] = useState<Project | null>(null);

  // --- Delete project modal state ---
  const [projectToDelete, setProjectToDelete] = useState<Project | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // --- Project creation wizard state ---
  const [isWizardOpen, setIsWizardOpen] = useState(false);
  const [wizardInitialType, setWizardInitialType] = useState<
    string | undefined
  >(undefined);

  // --- UI / layout state ---
  const [searchQuery, setSearchQuery] = useState("");
  const [viewMode, setViewMode] = useState<ViewMode>("grid");
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [visibleCount, setVisibleCount] = useState(PROJECTS_PAGE_SIZE);
  const [isVerifyModalOpen, setIsVerifyModalOpen] = useState(false);
  const [showUpgradeBanner, setShowUpgradeBanner] = useState(false);
  const [activeMainTab, setActiveMainTab] = useState<"projects" | "templates">("projects");

  // Open the creation wizard automatically when arriving via ?new=true or ?action=create, or open templates tab via ?tab=templates
  useEffect(() => {
    if (typeof window !== "undefined") {
      const searchParams = new URLSearchParams(window.location.search);
      if (searchParams.get("tab") === "templates") {
        setActiveMainTab("templates");
      }
      if (
        searchParams.get("new") === "true" ||
        searchParams.get("action") === "create"
      ) {
        setIsWizardOpen(true);
        // Clear param so it doesn't reopen
        const newUrl = window.location.pathname;
        window.history.replaceState({}, "", newUrl);
      }
    }
  }, []);

  // Show the upgrade banner for free-plan users, unless they've recently dismissed it
  useEffect(() => {
    if (authContext.subscription === null) {
      const hiddenUntil = localStorage.getItem(UPGRADE_BANNER_STORAGE_KEY);
      if (!hiddenUntil || Date.now() > Number(hiddenUntil)) {
        setShowUpgradeBanner(true);
      }
    } else {
      setShowUpgradeBanner(false);
    }
  }, [authContext.subscription]);

  // Load the user's projects and usage stats, or redirect to login if unauthenticated
  useEffect(() => {
    if (authContext.user?.id && authContext.token) {
      getProjectsByUserId(authContext.user.id, authContext.token)
        .then(setProjects)
        .catch((err) => {
          console.error("Failed to fetch projects", err);
          toast.error("فشل تحميل المشاريع. حاول إعادة تحميل الصفحة.");
        })
        .finally(() => setIsLoading(false));

      getUserUsage(authContext.user.id, authContext.token)
        .then(setUsageStats)
        .catch((err) => console.error("Failed to fetch usage stats", err));
    } else if (!authContext.isLoading) {
      router.push("/login");
    }
  }, [authContext.user, authContext.isLoading, authContext.token, router]);

  const hideUpgradeBanner = () => {
    setShowUpgradeBanner(false);
    localStorage.setItem(
      UPGRADE_BANNER_STORAGE_KEY,
      (Date.now() + UPGRADE_BANNER_SNOOZE_MS).toString(),
    );
  };

  const switchLanguage = () => {
    const nextLocale = locale === "ar" ? "en" : "ar";
    const segments = pathname.split("/");
    // ensure segments[1] is the locale since path is /ar/...
    if (segments[1] === "ar" || segments[1] === "en") {
      segments[1] = nextLocale;
      router.push(segments.join("/"));
      router.refresh();
    } else {
      router.push(`/${nextLocale}${pathname}`);
      router.refresh();
    }
  };

  const openCreateModal = (type?: string | MouseEvent<HTMLButtonElement>) => {
    if (projects.length >= 3) {
      toast.error("لقد وصلت للحد الأقصى المسموح به (3 مشاريع). يرجى حذف مشروع قديم لإنشاء مشروع جديد.");
      return;
    }
    setWizardInitialType(typeof type === "string" ? type : undefined);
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

  const handleCreateProject = async (e: FormEvent) => {
    e.preventDefault();
    if (!newProjectName.trim() || !authContext.user?.id || !authContext.token)
      return;
    setIsSubmitting(true);
    try {
      const newProject = await insertProject(
        newProjectName,
        newProjectDescription,
        authContext.user.id,
      );
      posthog.capture("project_created", {
        project_id: newProject.id,
        project_name: newProjectName,
      });
      toast.success(`تم إنشاء مشروع "${newProjectName}" بنجاح!`);
      router.push(`/studio/${newProject.id}`);
    } catch (error: any) {
      console.error("Failed to create project", error);
      toast.error(error?.message || "فشل إنشاء المشروع.");
      setIsSubmitting(false);
    }
  };

  const handleUpdateProject = async (e: FormEvent) => {
    e.preventDefault();
    if (!projectToEdit || !newProjectName.trim() || !authContext.token) return;
    setIsSubmitting(true);
    try {
      await updateProject(
        projectToEdit.id,
        newProjectName,
        newProjectDescription,
        authContext.token,
      );
      setProjects((currentProjects) =>
        currentProjects.map((p) =>
          p.id === projectToEdit.id
            ? { ...p, name: newProjectName, description: newProjectDescription }
            : p,
        ),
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
      posthog.capture("project_deleted", {
        project_id: projectToDelete.id,
        project_name: projectName,
      });
      setProjects((currentProjects) =>
        currentProjects.filter((p) => p.id !== projectToDelete.id),
      );
      toast.success(`تم حذف المشروع "${projectName}" بنجاح.`);
    } catch (error) {
      console.error("Failed to delete project", error);
      toast.error("فشل حذف المشروع.");
    } finally {
      setIsDeleting(false);
      setProjectToDelete(null);
    }
  };

  const filteredProjects = projects.filter(
    (project) =>
      project.name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      project.description?.toLowerCase().includes(searchQuery.toLowerCase()),
  );

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center h-screen bg-background">
        <LoaderCircle className="w-12 h-12 text-primary animate-spin mb-4" />
        <p className="text-lg font-medium text-muted-foreground animate-pulse">
          جاري تحميل المشاريع...
        </p>
      </div>
    );
  }

  return (
    <div
      dir="ltr"
      className="min-h-screen text-[#F8FAFC] flex flex-col font-sans"
      style={{ zoom: 1.1 }}
    >
      <div className="flex flex-row flex-1">
        <ProjectsSidebar
          t={t}
          user={authContext.user}
          isMobileMenuOpen={isMobileMenuOpen}
          onCloseMobileMenu={() => setIsMobileMenuOpen(false)}
          onLogout={() => authContext.logout()}
        />

        {/* Main Content */}
        <main className="flex-1 min-w-0 overflow-y-auto relative">
          <TopHeader
            t={t}
            locale={locale}
            router={router}
            onOpenMobileMenu={() => setIsMobileMenuOpen(true)}
            onSwitchLanguage={switchLanguage}
          />

          {!authContext.user?.emailVerified && authContext.user && (
            <EmailVerificationBanner
              onVerifyClick={() => setIsVerifyModalOpen(true)}
            />
          )}

          {showUpgradeBanner && (
            <UpgradeBanner
              locale={locale}
              onViewPlans={() => router.push("/pricing")}
              onDismiss={hideUpgradeBanner}
            />
          )}

          <div className="container mx-auto px-4 sm:px-8 py-12 max-w-[1200px]">
            <PopularFeaturesHero t={t} onQuickAction={openCreateModal} />

            {/* Main Navigation Tabs: Projects vs Personal Templates */}
            <div className="mb-6 flex items-center gap-2 p-1.5 rounded-2xl bg-[#091522] border border-[#1E3A5F] w-fit shadow-lg">
              <button
                onClick={() => setActiveMainTab("projects")}
                className={`px-5 py-2 rounded-xl font-bold text-xs flex items-center gap-2 transition-all ${
                  activeMainTab === "projects"
                    ? "bg-[#00A6FB] text-white shadow-md shadow-[#00A6FB]/25"
                    : "text-slate-400 hover:text-white hover:bg-white/5"
                }`}
              >
                <Folder className="w-4 h-4" />
                <span>المشاريع ({projects.length})</span>
              </button>

              <button
                onClick={() => setActiveMainTab("templates")}
                className={`px-5 py-2 rounded-xl font-bold text-xs flex items-center gap-2 transition-all ${
                  activeMainTab === "templates"
                    ? "bg-gradient-to-r from-[#00A6FB] to-blue-600 text-white shadow-md shadow-[#00A6FB]/25"
                    : "text-slate-400 hover:text-white hover:bg-white/5"
                }`}
              >
                <LayoutTemplate className="w-4 h-4" />
                <span>قوالبي الشخصية (Templates)</span>
                <span className="px-1.5 py-0.2 rounded-full bg-white/20 text-[10px] font-mono">
                  جديد
                </span>
              </button>
            </div>

            {activeMainTab === "templates" ? (
              <PersonalTemplatesView
                token={authContext.token || undefined}
                onNavigateToProjects={() => setActiveMainTab("projects")}
              />
            ) : (
              <>
                {/* Project Quota Status Bar */}
                <div className="mb-6 flex items-center justify-between p-3.5 rounded-xl bg-slate-900/70 border border-slate-800 text-xs text-slate-300">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-slate-200">مشاريعك:</span>
                    <span className="font-mono px-2 py-0.5 rounded-md bg-blue-500/10 border border-blue-500/30 text-blue-400 font-bold">
                      {projects.length} / 3
                    </span>
                    <span className="text-slate-400">مشاريع مستخدمة</span>
                  </div>
                  {projects.length >= 3 ? (
                    <span className="text-[11px] text-amber-400 bg-amber-500/10 border border-amber-500/20 px-2.5 py-0.5 rounded-full font-medium">
                      تم استهلاك الحد الأقصى (3 مشاريع)
                    </span>
                  ) : (
                    <span className="text-[11px] text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-2.5 py-0.5 rounded-full font-medium">
                      متاح إنشاء {3 - projects.length} مشروع إضافي
                    </span>
                  )}
                </div>

                <ProjectsToolbar
                  t={t}
                  locale={locale}
                  viewMode={viewMode}
                  searchQuery={searchQuery}
                  onCreateClick={openCreateModal}
                  onViewModeChange={setViewMode}
                  onSearchChange={setSearchQuery}
                />

            {filteredProjects.length > 0 ? (
              <>
                <div
                  className={
                    viewMode === "grid"
                      ? "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6"
                      : "flex flex-col gap-3"
                  }
                >
                  <AnimatePresence>
                    {filteredProjects
                      .slice(0, visibleCount)
                      .map((project, index) => (
                        <ProjectCard
                          key={project.id}
                          project={project}
                          viewMode={viewMode}
                          onEdit={(e: MouseEvent) =>
                            handleEditClick(project, e)
                          }
                          onDelete={(e: MouseEvent) =>
                            handleDeleteClick(project, e)
                          }
                          index={index}
                        />
                      ))}
                  </AnimatePresence>
                </div>

                {filteredProjects.length > visibleCount && (
                  <div className="mt-8 flex justify-center">
                    <button
                      onClick={() =>
                        setVisibleCount((prev) => prev + PROJECTS_PAGE_SIZE)
                      }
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
                <h3 className="text-lg font-bold text-slate-500 mb-2">
                  {t.projects.noProjectsFound}
                </h3>
                <button
                  onClick={openCreateModal}
                  className="text-[#00A6FB] font-bold hover:underline"
                >
                  {t.projects.startYourFirstProject}
                </button>
              </div>
            )}
          </>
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

      <CreateEditProjectModal
        isOpen={showCreateOrEditModal}
        projectToEdit={projectToEdit}
        name={newProjectName}
        description={newProjectDescription}
        isSubmitting={isSubmitting}
        onNameChange={setNewProjectName}
        onDescriptionChange={setNewProjectDescription}
        onClose={() => setShowCreateOrEditModal(false)}
        onSubmit={projectToEdit ? handleUpdateProject : handleCreateProject}
      />

      <DeleteProjectModal
        project={projectToDelete}
        isDeleting={isDeleting}
        onCancel={() => setProjectToDelete(null)}
        onConfirm={confirmDelete}
      />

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
