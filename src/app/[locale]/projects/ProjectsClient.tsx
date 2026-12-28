'use client';

import { useEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import toast from 'react-hot-toast';
import { LoaderCircle } from 'lucide-react';

import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import {
  deleteProject,
  getProjectsByUserId,
  getUserUsage,
  insertProject,
  updateProject,
} from '@/lib/graphql';
import { resolveProjectPlanCap } from '@/lib/tools/project-caps';
import { Project } from '@/lib/types';
import type { CreditWalletStatus } from '@/server/credits/credits.types';
import { OtpVerificationModal } from '@/components/auth/OtpVerificationModal';
import CreateProjectWizard from '@/components/CreateProjectWizard';
import { PersonalTemplatesView } from '@/components/projects/templates/PersonalTemplatesView';
import { persistCreationChatProjectState } from '@/lib/creation-chat/project-sync';
import {
  buildInitialDraftChatState,
  deriveProjectTitleFromBrief,
} from '@/lib/creation-chat/landing-helpers';

import { ViewMode, UsageStats } from '@/components/projects/types';
import { EmailVerificationBanner } from '@/components/projects/Banners';
import {
  CreateEditProjectModal,
  DeleteProjectModal,
} from '@/components/projects/Modals';
import { DashboardSidebar } from '@/components/projects/v2/DashboardSidebar';
import { DashboardHeader } from '@/components/projects/v2/DashboardHeader';
import { HeroAndComposerSection } from '@/components/projects/v2/HeroAndComposerSection';
import { RecentProjectsSection } from '@/components/projects/v2/RecentProjectsSection';
import { RightInfoPanel } from '@/components/projects/v2/RightInfoPanel';

export default function ProjectsClient() {
  const authContext = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const { t, locale } = useLanguage();
  const uiLocale: 'ar' | 'en' = locale === 'en' ? 'en' : 'ar';
  const isAr = uiLocale === 'ar';

  const [projects, setProjects] = useState<Project[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [usageStats, setUsageStats] = useState<UsageStats>({
    charsUsed: 0,
    projectsCount: 0,
  });
  const [walletStatus, setWalletStatus] = useState<CreditWalletStatus | null>(null);
  const [walletError, setWalletError] = useState(false);

  // Create / edit / delete modal state
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [newProjectName, setNewProjectName] = useState('');
  const [newProjectDescription, setNewProjectDescription] = useState('');
  const [showCreateOrEditModal, setShowCreateOrEditModal] = useState(false);
  const [projectToEdit, setProjectToEdit] = useState<Project | null>(null);
  const [projectToDelete, setProjectToDelete] = useState<Project | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Wizard & UI state
  const [isWizardOpen, setIsWizardOpen] = useState(false);
  const [wizardInitialType, setWizardInitialType] = useState<string | undefined>(undefined);
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<ViewMode>('grid');
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isVerifyModalOpen, setIsVerifyModalOpen] = useState(false);
  const [activeMainTab, setActiveMainTab] = useState<'projects' | 'templates'>('projects');
  const [composerFocusTrigger, setComposerFocusTrigger] = useState(0);
  const createModalSubmittingRef = useRef(false);

  // Handle query flags (?tab=templates, ?new=true, ?action=create)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const searchParams = new URLSearchParams(window.location.search);
    if (searchParams.get('tab') === 'templates') {
      setActiveMainTab('templates');
    }
    if (searchParams.get('new') === 'true' || searchParams.get('action') === 'create') {
      setActiveMainTab('projects');
      setComposerFocusTrigger((prev) => prev + 1);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, []);

  // Load real projects, usage stats, and real credit wallet status
  useEffect(() => {
    if (authContext.user?.id && authContext.token) {
      getProjectsByUserId(authContext.user.id, authContext.token)
        .then(setProjects)
        .catch((err) => {
          console.error('Failed to fetch projects', err);
          toast.error(isAr ? 'فشل تحميل المشاريع. حاول إعادة تحميل الصفحة.' : 'Failed to load projects.');
        })
        .finally(() => setIsLoading(false));

      getUserUsage(authContext.user.id, authContext.token)
        .then(setUsageStats)
        .catch((err) => console.error('Failed to fetch usage stats', err));

      fetch('/api/usage', {
        headers: authContext.token ? { Authorization: `Bearer ${authContext.token}` } : undefined,
        credentials: 'include',
      })
        .then(async (res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const data = await res.json();
          setWalletStatus(data as CreditWalletStatus);
          setWalletError(false);
        })
        .catch(() => {
          setWalletStatus(null);
          setWalletError(true);
        });
    } else if (!authContext.isLoading) {
      router.push('/login');
    }
  }, [authContext.user, authContext.isLoading, authContext.token, router, isAr]);

  const capInfo = useMemo(
    () => resolveProjectPlanCap(authContext.subscription?.plan?.name),
    [authContext.subscription?.plan?.name]
  );
  const localizedPlans = (t?.toolsShell?.plans || {}) as Record<string, string>;
  const planLabel =
    localizedPlans[capInfo.currentPlanId] ||
    authContext.subscription?.plan?.name ||
    (isAr ? 'المجانية' : 'Free');

  const switchLanguage = () => {
    const nextLocale = uiLocale === 'ar' ? 'en' : 'ar';
    const segments = pathname.split('/');
    if (segments[1] === 'ar' || segments[1] === 'en') {
      segments[1] = nextLocale;
      router.push(segments.join('/'));
      router.refresh();
    } else {
      router.push(`/${nextLocale}${pathname}`);
      router.refresh();
    }
  };

  const openCreateModal = () => {
    setProjectToEdit(null);
    setNewProjectName('');
    setNewProjectDescription('');
    setShowCreateOrEditModal(true);
  };

  const handleEditClick = (project: Project, e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setProjectToEdit(project);
    setNewProjectName(project.name);
    setNewProjectDescription(project.description || '');
    setShowCreateOrEditModal(true);
  };

  const handleDeleteClick = (project: Project, e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setProjectToDelete(project);
  };

  const handleCreateProject = async (e: FormEvent) => {
    e.preventDefault();
    if (createModalSubmittingRef.current) return;
    if (!authContext.user?.id) return;

    const trimmedName = newProjectName.trim() || deriveProjectTitleFromBrief(newProjectDescription, uiLocale);
    const trimmedDescription = newProjectDescription.trim();
    if (!trimmedName) {
      toast.error(isAr ? 'يرجى إدخال اسم المشروع.' : 'Please enter a project name.');
      return;
    }

    createModalSubmittingRef.current = true;
    setIsSubmitting(true);
    try {
      const newProject = await insertProject(trimmedName, trimmedDescription, authContext.user.id);
      if (trimmedDescription) {
        await persistCreationChatProjectState({
          projectId: newProject.id,
          token: authContext.token,
          existingRawBlocksJson: {},
          parsedTimeline: null,
          creationChat: buildInitialDraftChatState({ draftBrief: trimmedDescription }),
          generationPrompt: trimmedDescription,
        }).catch(() => {});
      }
      toast.success(
        isAr ? `تم إنشاء مشروع "${trimmedName}" بنجاح!` : `Project "${trimmedName}" created!`
      );
      setProjects((prev) => [newProject, ...prev.filter((p) => p.id !== newProject.id)]);
      setShowCreateOrEditModal(false);
    } catch (err: any) {
      toast.error(err?.message || (isAr ? 'تعذّر إنشاء المشروع.' : 'Failed to create project.'));
    } finally {
      createModalSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleUpdateProject = async (e: FormEvent) => {
    e.preventDefault();
    if (!projectToEdit || !authContext.token) return;
    const trimmedName = newProjectName.trim();
    if (!trimmedName) return;

    setIsSubmitting(true);
    try {
      await updateProject(projectToEdit.id, trimmedName, newProjectDescription.trim(), authContext.token);
      setProjects((prev) =>
        prev.map((p) =>
          p.id === projectToEdit.id
            ? { ...p, name: trimmedName, description: newProjectDescription.trim() }
            : p
        )
      );
      toast.success(isAr ? 'تم تحديث المشروع بنجاح.' : 'Project updated.');
      setShowCreateOrEditModal(false);
    } catch (err: any) {
      toast.error(err?.message || (isAr ? 'تعذّر تحديث المشروع.' : 'Failed to update project.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const confirmDelete = async () => {
    if (!projectToDelete || !authContext.token) return;
    setIsDeleting(true);
    try {
      await deleteProject(projectToDelete.id, authContext.token);
      setProjects((current) => current.filter((p) => p.id !== projectToDelete.id));
      toast.success(
        isAr
          ? `تم حذف مشروع "${projectToDelete.name}".`
          : `Deleted "${projectToDelete.name}".`
      );
      setProjectToDelete(null);
    } catch (err: any) {
      toast.error(err?.message || (isAr ? 'تعذّر حذف المشروع.' : 'Failed to delete project.'));
    } finally {
      setIsDeleting(false);
    }
  };

  if (isLoading || authContext.isLoading) {
    return (
      <div className="flex flex-col items-center justify-center h-screen bg-[#040B16] text-slate-200">
        <LoaderCircle className="w-10 h-10 text-cyan-400 animate-spin mb-3" />
        <p className="text-sm font-medium text-slate-400 animate-pulse">
          {isAr ? 'جارٍ تحميل لوحة التحكم...' : 'Loading dashboard...'}
        </p>
      </div>
    );
  }

  return (
    <div
      dir={isAr ? 'rtl' : 'ltr'}
      data-testid="dashboard-v2-root"
      className="min-h-screen w-full overflow-x-hidden bg-gradient-to-br from-[#040B16] via-[#061224] to-[#040C1A] text-slate-100 flex font-sans"
    >
      {/* Column 1: Left Fixed Sidebar (~260px) */}
      <DashboardSidebar
        locale={uiLocale}
        user={authContext.user}
        projectsCount={projects.length}
        maxProjects={capInfo.currentCap}
        usageStats={usageStats}
        activeMainTab={activeMainTab}
        onSelectProjectsTab={() => setActiveMainTab('projects')}
        onSelectTemplatesTab={() => setActiveMainTab('templates')}
        onOpenAIDirector={() => {
          setActiveMainTab('projects');
          setWizardInitialType('ai-director');
          setIsWizardOpen(true);
        }}
        isMobileMenuOpen={isMobileMenuOpen}
        onCloseMobileMenu={() => setIsMobileMenuOpen(false)}
      />

      {/* Column 2 & 3 Wrapper */}
      <div className="flex-1 flex flex-col min-w-0">
        <DashboardHeader
          locale={uiLocale}
          user={authContext.user}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          onOpenMobileMenu={() => setIsMobileMenuOpen(true)}
          onSwitchLanguage={switchLanguage}
          onLogout={() => authContext.logout()}
        />

        {!authContext.user?.emailVerified && authContext.user && (
          <EmailVerificationBanner onVerifyClick={() => setIsVerifyModalOpen(true)} />
        )}

        <div className="flex-1 flex flex-col xl:flex-row gap-6 p-4 sm:p-6 min-w-0 max-w-[1600px] w-full mx-auto">
          {/* Column 2: Central Workspace */}
          <main className="flex-1 min-w-0 space-y-8">
            {activeMainTab === 'templates' ? (
              <PersonalTemplatesView
                token={authContext.token || undefined}
                onNavigateToProjects={() => setActiveMainTab('projects')}
              />
            ) : (
              <>
                <HeroAndComposerSection
                  locale={uiLocale}
                  userId={authContext.user?.id}
                  token={authContext.token}
                  projectsCount={projects.length}
                  maxProjects={capInfo.currentCap}
                  focusTrigger={composerFocusTrigger}
                  onProjectCreated={(created) =>
                    setProjects((prev) => [created, ...prev.filter((p) => p.id !== created.id)])
                  }
                />

                <RecentProjectsSection
                  locale={uiLocale}
                  userId={authContext.user?.id}
                  projects={projects}
                  searchQuery={searchQuery}
                  viewMode={viewMode}
                  onViewModeChange={setViewMode}
                  onCreateClick={openCreateModal}
                  onEditProject={handleEditClick}
                  onDeleteProject={handleDeleteClick}
                />
              </>
            )}
          </main>

          {/* Column 3: Right Information Panel */}
          <RightInfoPanel
            locale={uiLocale}
            planLabel={planLabel}
            projectsCount={projects.length}
            maxProjects={capInfo.currentCap}
            wallet={walletStatus}
            walletError={walletError}
          />
        </div>
      </div>

      {/* Existing Modals — 100% preserved */}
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
        email={authContext.user?.email || ''}
      />

      <CreateProjectWizard
        isOpen={isWizardOpen}
        onClose={() => setIsWizardOpen(false)}
        initialType={wizardInitialType}
      />
    </div>
  );
}
