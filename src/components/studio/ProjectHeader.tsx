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
        <button onClick={() => router.push('/projects')} className="p-2 hover:bg-muted rounded-lg transition-colors" title="Back to projects">
          <ArrowRight className="w-5 h-5 text-muted-foreground" />
        </button>
        <div className="flex flex-col">
          <input
            type="text"
            value={projectTitle}
            onChange={(e) => setProjectTitle(e.target.value)}
            className="text-h2 bg-transparent focus:outline-none focus:ring-0 border-0 p-0"
            placeholder="Project name"
          />
          <input
            type="text"
            value={projectDescription}
            onChange={(e) => setProjectDescription(e.target.value)}
            className="text-helper bg-transparent focus:outline-none focus:ring-0 border-0 p-0"
            placeholder="Project description..."
          />
        </div>

        {/* Canvas Size Dropdown */}
        <div className="relative group ml-4">
          <select
            value={activePresetId}
            onChange={(e) => setActivePresetId(e.target.value)}
            className="appearance-none bg-[#0A1C29] text-[#E4EBF0] border border-[#0A2D47]/30 pl-3 pr-9 py-1.5 rounded-lg text-sm font-medium focus:outline-none focus:border-[#38BDF8]/50 hover:bg-[#0A2D47]/50 transition-all cursor-pointer"
          >
            {ASPECT_RATIO_PRESETS.map(preset => (
              <option key={preset.id} value={preset.id} className="bg-[#03131F] text-[#E4EBF0]">
                {preset.name}
              </option>
            ))}
          </select>
          <ChevronDown className="w-4 h-4 text-[#94A3B8] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none group-hover:text-[#E4EBF0] transition-colors" />
        </div>
      </div>

      <div className="flex items-center gap-4 whitespace-nowrap">
        {subscription && <SubscriptionStatus subscription={subscription} />}

        {handleSave && (
          <button onClick={handleSave} className="p-2 bg-muted hover:bg-muted/80 rounded-lg transition-colors" title="Save Project">
            <Save className="w-5 h-5 text-foreground" />
          </button>
        )}

        <button onClick={handleGenerate} disabled={isGenerateDisabled ?? isGenerating} className="px-4 py-2 bg-primary hover:bg-primary/90 text-primary-foreground text-sm font-semibold rounded-lg transition-colors disabled:bg-muted disabled:text-muted-foreground flex items-center gap-2">
          {isGenerating ? 'Generating...' : 'Generate'}
          {isGenerating ? <LoaderCircle className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4 -scale-x-100" />}
        </button>

        <button onClick={handleDownloadAll} className="p-2 bg-muted hover:bg-muted/80 rounded-lg transition-colors" title="Download All">
          <Download className="w-5 h-5 text-foreground" />
        </button>

      </div>
    </div>
  );
}