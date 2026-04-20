// src/components/studio/ProjectHeader.tsx
'use client';

import { ArrowRight, Download, Play, LoaderCircle, Save, ChevronDown } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { Subscription, ASPECT_RATIO_PRESETS } from '@/lib/types';
import SubscriptionStatus from '@/components/SubscriptionStatus';

interface ProjectHeaderProps {
  projectTitle: string;
  setProjectTitle: (title: string) => void;
  projectDescription: string;
  setProjectDescription: (description: string) => void;
  isGenerating: boolean;
  isGenerateDisabled?: boolean;
  handleGenerate: () => void;
  handleDownloadAll: () => void;
  handleSave?: () => void;
  subscription: Subscription | null;
  activePresetId: string;
  setActivePresetId: (id: string) => void;
}

export default function ProjectHeader({
  projectTitle, setProjectTitle, projectDescription, setProjectDescription, isGenerating, isGenerateDisabled, handleGenerate, handleDownloadAll, handleSave, subscription, activePresetId, setActivePresetId
}: ProjectHeaderProps) {
  const router = useRouter();

  return (
    <div className="flex items-center justify-between px-4 h-full w-full overflow-x-auto">
      <div className="flex items-center gap-4 whitespace-nowrap">
        <button onClick={() => router.push('/projects')} className="p-2 hover:bg-studio-panel rounded-lg transition-colors" title="Back to projects">
          <ArrowRight className="w-5 h-5 text-studio-text-muted" />
        </button>
        <div className="flex flex-col">
          <input
            type="text"
            value={projectTitle}
            onChange={(e) => setProjectTitle(e.target.value)}
            className="text-h2 bg-transparent focus:outline-none focus:ring-0 border-0 p-0 text-studio-text"
            placeholder="Project name"
          />
        </div>
      </div>

      <div className="flex items-center gap-4 whitespace-nowrap">
        {subscription && <SubscriptionStatus subscription={subscription} />}

        {handleSave && (
          <button onClick={handleSave} className="p-2 bg-studio-panel hover:bg-studio-panel/80 rounded-lg transition-colors border border-studio-border" title="Save Project">
            <Save className="w-5 h-5 text-studio-text" />
          </button>
        )}

        <button onClick={handleDownloadAll} className="p-2 bg-studio-panel hover:bg-studio-panel/80 rounded-lg transition-colors border border-studio-border" title="Download All">
          <Download className="w-5 h-5 text-studio-text" />
        </button>

      </div>
    </div>
  );
}