import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Save, ChevronDown, Sparkles, Zap, ExternalLink } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { Subscription, ASPECT_RATIO_PRESETS } from '@/lib/types';
import SubscriptionStatus from '@/components/SubscriptionStatus';
import { useCredits } from '@/hooks/useCredits';
import Image from 'next/image';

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

interface ProjectHeaderProps {
  projectTitle: string;
  setProjectTitle: (title: string) => void;
  projectDescription: string;
  setProjectDescription: (description: string) => void;
  isGenerating: boolean;
  isGenerateDisabled?: boolean;
  handleDownloadAll: () => void;
  handleSave?: () => void;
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
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [dropdownPos, setDropdownPos] = useState({ top: 0, left: 0, width: 0 });
  const buttonRef = useRef<HTMLButtonElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const activePreset = ASPECT_RATIO_PRESETS.find((p) => p.id === activePresetId) || ASPECT_RATIO_PRESETS[0];

  const openDropdown = () => {
    if (buttonRef.current) {
      const rect = buttonRef.current.getBoundingClientRect();
      setDropdownPos({ top: rect.bottom + 4, left: rect.left, width: rect.width });
    }
    setIsDropdownOpen(true);
  };

  useEffect(() => {
    if (!isDropdownOpen) return;
    const close = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        buttonRef.current && !buttonRef.current.contains(target) &&
        dropdownRef.current && !dropdownRef.current.contains(target)
      ) {
        setIsDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [isDropdownOpen]);

  return (
    <div className="flex items-center justify-between px-4 h-full w-full">
      <div className="flex items-center gap-4 whitespace-nowrap">
        {/* Logo */}
        <div 
          onClick={() => router.push('/projects')}
          className="flex items-center justify-center cursor-pointer hover:opacity-80 transition-opacity"
          title="Back to projects"
        >
          <Image src="/logo-icon.jpg" alt="Logo" width={40} height={40} className="w-10 h-auto rounded-xl mix-blend-screen" />
        </div>
        
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={projectTitle}
            onChange={(e) => setProjectTitle(e.target.value)}
            className="text-lg font-medium bg-transparent focus:outline-none focus:ring-0 border-0 p-0 text-white w-[120px]"
            placeholder="Project name"
          />
          <span className="text-gray-400 font-bold mx-1">{'>'}</span>

          <button
            ref={buttonRef}
            onClick={isDropdownOpen ? () => setIsDropdownOpen(false) : openDropdown}
            className={`flex items-center justify-between gap-3 bg-white text-[#0A1C29] px-4 py-2 rounded-lg font-medium text-sm w-[185px] transition-colors border-2 ${isDropdownOpen ? 'border-blue-500' : 'border-gray-200 hover:border-blue-300'}`}
          >
            <span>{activePreset.name}</span>
            <ChevronDown className={`w-4 h-4 text-gray-500 transition-transform ${isDropdownOpen ? 'rotate-180' : ''}`} strokeWidth={2.5} />
          </button>

          {isDropdownOpen && typeof window !== 'undefined' && createPortal(
            <div
              ref={dropdownRef}
              style={{ position: 'fixed', top: dropdownPos.top, left: dropdownPos.left, width: dropdownPos.width, zIndex: 9999 }}
              className="bg-white rounded-lg shadow-xl border border-gray-100 py-1 flex flex-col"
            >
              {ASPECT_RATIO_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onMouseDown={(e) => {
                    // Prevent mousedown from firing document listener prematurely if needed, though ref should handle it
                    e.stopPropagation();
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    setActivePresetId(preset.id);
                    setIsDropdownOpen(false);
                  }}
                  className={`w-full text-left px-4 py-2 text-sm font-medium transition-colors ${
                    activePresetId === preset.id
                      ? 'bg-[#C7CAE8] text-[#111827]'
                      : 'text-[#374151] hover:bg-gray-50'
                  }`}
                >
                  {preset.name}
                </button>
              ))}
            </div>,
            document.body
          )}
        </div>
      </div>

      <div className="flex items-center gap-4 whitespace-nowrap">
        {/* Hidden temporarily to match clean design, can be toggled if needed */}
        {/* {subscription && <SubscriptionStatus subscription={subscription} />}
        <CreditIndicatorBadge />
        {handleSave && (
          <button onClick={handleSave} className="p-2 bg-studio-panel hover:bg-studio-panel/80 rounded-lg transition-colors border border-studio-border" title="Save Project">
            <Save className="w-5 h-5 text-studio-text" />
          </button>
        )} */}

        <button 
          onClick={handleDownloadAll} 
          className="flex items-center gap-2 text-gray-200 hover:text-white transition-colors text-sm font-medium pr-4" 
          title="Export Video"
        >
          <span>Export video</span>
          <ExternalLink className="w-4 h-4" />
        </button>

        {onToggleAssistant && (
          <button 
            onClick={onToggleAssistant} 
            className="bg-[#FACC15] hover:bg-[#EAB308] text-[#111827] px-5 py-2 rounded-full font-bold flex items-center gap-2 transition-colors shadow-sm"
            title="Analyze With AI"
          >
            <span>Analyze With AI</span>
            <Sparkles className="w-4 h-4" fill="currentColor" />
          </button>
        )}
      </div>
    </div>
  );
}