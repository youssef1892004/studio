// src/components/studio/ProjectHeader.tsx
'use client';

import { ArrowRight, Download, Play, LoaderCircle, Save, ChevronDown, ArrowLeft, Sparkles, Zap } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { Subscription, ASPECT_RATIO_PRESETS } from '@/lib/types';
import SubscriptionStatus from '@/components/SubscriptionStatus';
import { useCredits } from '@/hooks/useCredits';

function CreditIndicatorBadge() {
  const { remainingCredits, warning, percentageUsed } = useCredits();
  const router = useRouter();

  return (
    <button
      onClick={() => router.push('/subscription')}
      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-bold transition-all cursor-pointer hover:scale-105 active:scale-95 ${
        percentageUsed >= 100
          ? 'bg-red-500/10 text-red-400 border-red-500/30 hover:bg-red-500/20'
          : warning
          ? 'bg-amber-500/10 text-amber-400 border-amber-500/30 hover:bg-amber-500/20'
          : 'bg-[#8B5CF6]/10 text-[#8B5CF6] border-[#8B5CF6]/30 hover:bg-[#8B5CF6]/20'
      }`}
      title={`${remainingCredits} Credits remaining - Click to manage subscription`}
    >
      <Zap className="w-3.5 h-3.5 fill-current" />
      <span>⚡ {remainingCredits.toLocaleString()} Credits</span>
    </button>
  );
}
// import { mockProjects } from './StudioPageClient';

interface ProjectHeaderProps {
  projectTitle: string;
  setProjectTitle: (title: string) => void;
  projectDescription: string;
  setProjectDescription: (description: string) => void;
  isGenerating: boolean;
  isGenerateDisabled?: boolean;
  handleDownloadAll: () => void;
  handleSave?: () => void;
  //   Uncomment this after testing {BATOL}

  subscription: Subscription | null;
  activePresetId: string;
  setActivePresetId: (id: string) => void;
  onToggleAssistant?: () => void;
  isAssistantOpen?: boolean;
}

export default function ProjectHeader({
  projectTitle, setProjectTitle, projectDescription, setProjectDescription, isGenerating, isGenerateDisabled, handleDownloadAll, handleSave, subscription, activePresetId, setActivePresetId, onToggleAssistant, isAssistantOpen
}: ProjectHeaderProps) {
  const router = useRouter();

  return (
    <div className="flex items-center justify-between px-4 h-full w-full overflow-x-auto">
      <div className="flex items-center gap-6 whitespace-nowrap">
        <button onClick={() => router.push('/projects')} className="p-2 hover:bg-gray-800 rounded-lg transition-colors" title="Back to projects">
          <ArrowLeft className="w-5 h-5 text-studio-text" />
        </button>
        <div className="flex flex-col">
          <input
            type="text"
            // TEMPORARY - Delete this after testing {BATOL}
            // value={mockProjects[0].name}
            // onChange={(e) => mockProjects[0].name}

            //   Uncomment this after testing {BATOL}

            value={projectTitle}
            onChange={(e) => setProjectTitle(e.target.value)}

            className="text-2xl bg-transparent focus:outline-none focus:ring-0 border-0 p-0 text-studio-text"
            placeholder="Project name"
          />
        </div>
      </div>

{/* //   Uncomment this after testing {BATOL} */}

      <div className="flex items-center gap-4 whitespace-nowrap">
        {subscription && <SubscriptionStatus subscription={subscription} />}

        <CreditIndicatorBadge />

        {handleSave && (
          <button onClick={handleSave} className="p-2 bg-studio-panel hover:bg-studio-panel/80 rounded-lg transition-colors border border-studio-border" title="Save Project">
            <Save className="w-5 h-5 text-studio-text" />
          </button>
        )}

        {onToggleAssistant && (
          <button 
            onClick={onToggleAssistant} 
            className={`p-2 rounded-lg transition-colors border flex items-center gap-2 ${isAssistantOpen ? 'bg-purple-900/30 border-purple-500/50 text-purple-400' : 'bg-studio-panel hover:bg-studio-panel/80 border-studio-border text-studio-text'}`} 
            title="Toggle AI Assistant"
          >
            <Sparkles className="w-5 h-5" />
            <span className="text-sm font-bold">AI Assistant</span>
          </button>
        )}

        <button onClick={handleDownloadAll} className="p-2 bg-studio-panel hover:bg-studio-panel/80 rounded-lg transition-colors border border-studio-border" title="Download All">
          <Download className="w-5 h-5 text-studio-text" />
        </button>
      </div>

      {/* TEMPORARY - Delete this after testing {BATOL} */}
      {/* <div className="flex items-center gap-6 whitespace-nowrap">

      <button className="p-2 bg-studio-panel hover:bg-gray-800 rounded-lg transition-colors border border-studio-border" title="Save Project">
            <Save className="w-6 h-6 text-gray-400" />
          </button>
          <button className="p-2 bg-studio-panel hover:bg-gray-800 rounded-lg transition-colors border border-studio-border" title="Download All">
          <Download className="w-6 h-6 text-gray-400" />
        </button>
        </div> */}
    </div>
  );
}