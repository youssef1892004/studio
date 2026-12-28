import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  TransitionCategory,
  TransitionTemplate,
  TimelineBoundary,
  TransitionDirection,
} from '@/lib/transitions/transition-registry.types';
import { TransitionRegistry } from '@/lib/transitions/TransitionRegistry';
import {
  findEligibleBoundaries,
  applyTransitionToBoundary,
  removeTransitionFromBoundary,
  applyTransitionToAllBoundaries,
} from '@/lib/transitions/transition-boundary';
import { TimelineItem } from '@/lib/types';
import {
  Search,
  Shuffle,
  Clock,
  Sparkles,
  Check,
  Trash2,
  Layers,
  ArrowRight,
  Sliders,
  Play,
  RotateCcw,
} from 'lucide-react';
import toast from 'react-hot-toast';

interface TransitionsPanelProps {
  timelineItems?: TimelineItem[];
  onUpdateTimelineItems?: (items: TimelineItem[]) => void;
  onSeek?: (time: number) => void;
  currentTime?: number;
}

export const TransitionsPanel: React.FC<TransitionsPanelProps> = ({
  timelineItems = [],
  onUpdateTimelineItems,
  onSeek,
  currentTime = 0,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('cross_dissolve');
  const [customDuration, setCustomDuration] = useState<number>(0.5);
  const [customDirection, setCustomDirection] = useState<TransitionDirection>('left');
  const [customParams, setCustomParams] = useState<Record<string, any>>({});
  const [selectedBoundaryId, setSelectedBoundaryId] = useState<string>('');
  const [hoveredPresetId, setHoveredPresetId] = useState<string | null>(null);

  // Initialize registry
  useEffect(() => {
    TransitionRegistry.initialize();
  }, []);

  // Compute eligible boundaries from timeline items
  const eligibleBoundaries = useMemo(() => {
    return findEligibleBoundaries(timelineItems);
  }, [timelineItems]);

  // Auto-select the closest boundary to the current playhead
  useEffect(() => {
    if (eligibleBoundaries.length > 0 && !selectedBoundaryId) {
      // Find boundary closest to currentTime
      let closest = eligibleBoundaries[0];
      let minDiff = Math.abs(closest.boundaryTime - currentTime);
      for (const b of eligibleBoundaries) {
        const diff = Math.abs(b.boundaryTime - currentTime);
        if (diff < minDiff) {
          minDiff = diff;
          closest = b;
        }
      }
      setSelectedBoundaryId(closest.id);
    }
  }, [eligibleBoundaries, selectedBoundaryId, currentTime]);

  const activeBoundary = useMemo(() => {
    return eligibleBoundaries.find((b) => b.id === selectedBoundaryId) || eligibleBoundaries[0] || null;
  }, [eligibleBoundaries, selectedBoundaryId]);

  // Templates
  const allTemplates = useMemo(() => {
    return TransitionRegistry.getAll();
  }, []);

  const categories = useMemo(() => {
    return [
      { id: 'all', label: 'All Presets' },
      ...TransitionRegistry.getCategories(),
    ];
  }, []);

  const filteredTemplates = useMemo(() => {
    return allTemplates.filter((t) => {
      const matchesCat = selectedCategory === 'all' || t.category === selectedCategory;
      const matchesSearch =
        !searchQuery ||
        t.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        t.description.toLowerCase().includes(searchQuery.toLowerCase());
      return matchesCat && matchesSearch;
    });
  }, [allTemplates, selectedCategory, searchQuery]);

  const selectedTemplate = useMemo(() => {
    return TransitionRegistry.get(selectedTemplateId) || allTemplates[0];
  }, [selectedTemplateId, allTemplates]);

  // Sync duration when template changes
  useEffect(() => {
    if (selectedTemplate) {
      setCustomDuration(selectedTemplate.duration);
      setCustomDirection(selectedTemplate.supportedDirections?.[0] || 'left');
      setCustomParams(selectedTemplate.defaultParameters || {});
    }
  }, [selectedTemplateId]);

  // Apply Transition to Selected Boundary
  const handleApplyToSelectedBoundary = () => {
    if (!activeBoundary) {
      toast.error('No eligible cut boundary selected. Ensure you have adjacent clips on the timeline.');
      return;
    }
    if (!selectedTemplate) return;

    try {
      const { updatedItems, transitionData } = applyTransitionToBoundary(
        timelineItems,
        activeBoundary.id,
        selectedTemplate,
        customDuration,
        customParams,
        customDirection
      );

      onUpdateTimelineItems?.(updatedItems);
      toast.success(`Applied ${selectedTemplate.name} (${transitionData.duration.toFixed(2)}s)`);

      // Optionally seek playhead to boundary
      onSeek?.(activeBoundary.boundaryTime);
    } catch (err: any) {
      toast.error(err.message || 'Failed to apply transition');
    }
  };

  // Remove Transition from Selected Boundary
  const handleRemoveTransition = () => {
    if (!activeBoundary) return;
    const updated = removeTransitionFromBoundary(timelineItems, activeBoundary.id);
    onUpdateTimelineItems?.(updated);
    toast.success('Transition removed from boundary');
  };

  // Apply to All Eligible Boundaries
  const handleApplyToAllBoundaries = () => {
    if (eligibleBoundaries.length === 0) {
      toast.error('No eligible cut boundaries found on visual layers.');
      return;
    }
    if (!selectedTemplate) return;

    const updated = applyTransitionToAllBoundaries(timelineItems, selectedTemplate, customDuration);
    onUpdateTimelineItems?.(updated);
    toast.success(`Applied ${selectedTemplate.name} to all ${eligibleBoundaries.length} cuts!`);
  };

  return (
    <div className="flex flex-col h-full bg-[#0c1017] text-white overflow-hidden text-sm">
      {/* Header */}
      <div className="p-4 border-b border-white/10 flex-shrink-0 bg-[#121721]">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-2">
            <Shuffle className="w-5 h-5 text-[#00B4D8]" />
            <h2 className="font-semibold text-base tracking-wide">Transitions Library</h2>
          </div>
          <span className="text-xs px-2 py-0.5 rounded-full bg-[#00B4D8]/20 text-[#00B4D8] border border-[#00B4D8]/30 font-mono">
            {allTemplates.length} Presets
          </span>
        </div>
        <p className="text-xs text-white/50">
          Seamlessly connect video and image clips with professional transitions.
        </p>

        {/* Search */}
        <div className="relative mt-3">
          <Search className="w-4 h-4 absolute left-3 top-2.5 text-white/40" />
          <input
            type="text"
            placeholder="Search transitions (e.g. Dissolve, Push, Flash, Glitch)..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-[#080b10] border border-white/10 rounded-lg pl-9 pr-3 py-1.5 text-xs text-white placeholder-white/40 focus:outline-none focus:border-[#00B4D8]"
          />
        </div>

        {/* Categories Bar */}
        <div className="flex items-center gap-1.5 overflow-x-auto mt-3 pb-1 no-scrollbar">
          {categories.map((cat) => (
            <button
              key={cat.id}
              onClick={() => setSelectedCategory(cat.id)}
              className={`px-2.5 py-1 rounded-md text-xs whitespace-nowrap transition-colors ${
                selectedCategory === cat.id
                  ? 'bg-[#00B4D8] text-black font-medium shadow-sm'
                  : 'bg-white/5 text-white/70 hover:bg-white/10'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>
      </div>

      {/* Boundary Selector Bar */}
      <div className="p-3 bg-[#151b27] border-b border-white/10 flex flex-col gap-2 flex-shrink-0">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-white/80 flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-[#00B4D8]" /> Target Cut Boundary:
          </span>
          <span className="text-[11px] text-white/40">
            {eligibleBoundaries.length} eligible {eligibleBoundaries.length === 1 ? 'cut' : 'cuts'}
          </span>
        </div>

        {eligibleBoundaries.length > 0 ? (
          <div className="flex items-center gap-2">
            <select
              value={activeBoundary?.id || ''}
              onChange={(e) => {
                setSelectedBoundaryId(e.target.value);
                const b = eligibleBoundaries.find((item) => item.id === e.target.value);
                if (b) onSeek?.(b.boundaryTime);
              }}
              className="flex-1 bg-[#090d14] border border-white/15 rounded px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#00B4D8]"
            >
              {eligibleBoundaries.map((b, idx) => (
                <option key={b.id} value={b.id}>
                  Cut {idx + 1} ({b.boundaryTime.toFixed(1)}s): {b.fromClip.name?.slice(0, 16)} → {b.toClip.name?.slice(0, 16)}
                  {b.existingTransition ? ' [Active]' : ''}
                </option>
              ))}
            </select>

            {activeBoundary?.existingTransition && (
              <button
                onClick={handleRemoveTransition}
                title="Remove transition from this cut"
                className="px-2 py-1.5 bg-red-500/20 text-red-400 border border-red-500/30 rounded hover:bg-red-500/30 transition-colors flex items-center gap-1 text-xs"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        ) : (
          <div className="p-2 bg-yellow-500/10 border border-yellow-500/20 rounded text-[11px] text-yellow-300/80">
            No adjacent visual clips found. Place two clips next to each other on the timeline to add transitions.
          </div>
        )}
      </div>

      {/* Main Content Area */}
      <div className="flex-1 overflow-y-auto p-3 space-y-4 custom-scrollbar">
        {/* Templates Grid */}
        <div className="grid grid-cols-2 gap-2.5">
          {filteredTemplates.map((template) => {
            const isSelected = selectedTemplateId === template.id;
            const isHovered = hoveredPresetId === template.id;

            return (
              <div
                key={template.id}
                draggable
                onDragStart={(e) => {
                  const payload = JSON.stringify({
                    action: 'add-transition',
                    type: 'transition',
                    transitionId: template.id,
                    duration: template.id === selectedTemplateId ? customDuration : template.duration,
                    direction: template.id === selectedTemplateId ? customDirection : (template.supportedDirections?.[0] || 'left'),
                    parameters: template.id === selectedTemplateId ? customParams : (template.defaultParameters || {}),
                    name: template.name,
                  });
                  e.dataTransfer.setData('application/json', payload);
                  e.dataTransfer.setData('text/plain', payload);
                  e.dataTransfer.setData('application/x-muejam-transition', template.id);
                  e.dataTransfer.effectAllowed = 'copy';
                }}
                onClick={() => setSelectedTemplateId(template.id)}
                onMouseEnter={() => setHoveredPresetId(template.id)}
                onMouseLeave={() => setHoveredPresetId(null)}
                title="اسحب وأفلت على أي نقطة قطع (Cut) في التايم لاين"
                className={`relative flex flex-col p-2.5 rounded-lg border cursor-grab active:cursor-grabbing transition-all duration-200 ${
                  isSelected
                    ? 'bg-[#182333] border-[#00B4D8] shadow-md shadow-[#00B4D8]/10'
                    : 'bg-[#121722] border-white/10 hover:border-white/25 hover:bg-[#151c2a]'
                }`}
              >
                {/* Visual Preview Canvas */}
                <div className="w-full h-20 rounded bg-[#070a0f] overflow-hidden mb-2 relative flex items-center justify-center border border-white/5">
                  <TransitionCardPreview
                    template={template}
                    isAnimating={isHovered || isSelected}
                  />
                  {isSelected && (
                    <div className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-[#00B4D8] text-black flex items-center justify-center shadow">
                      <Check className="w-3 h-3 stroke-[3]" />
                    </div>
                  )}
                  <span className="absolute bottom-1 right-1.5 text-[9px] font-mono px-1 rounded bg-black/60 text-white/70">
                    {template.duration}s
                  </span>
                </div>

                {/* Preset Info */}
                <div className="flex items-center justify-between">
                  <span className="font-medium text-xs text-white truncate" title={template.name}>
                    {template.name}
                  </span>
                </div>
                <p className="text-[10px] text-white/45 line-clamp-1 mt-0.5">
                  {template.description}
                </p>
              </div>
            );
          })}
        </div>

        {filteredTemplates.length === 0 && (
          <div className="py-12 text-center text-white/40 flex flex-col items-center gap-2">
            <Shuffle className="w-8 h-8 opacity-40" />
            <p>No transition presets found matching &quot;{searchQuery}&quot;</p>
          </div>
        )}
      </div>

      {/* Customization & Application Footer */}
      {selectedTemplate && (
        <div className="p-3 bg-[#121721] border-t border-white/10 flex-shrink-0 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <Sliders className="w-3.5 h-3.5 text-[#00B4D8]" />
              <span className="text-xs font-medium text-white/90">Customize: {selectedTemplate.name}</span>
            </div>
            <span className="text-[11px] text-[#00B4D8] font-mono">{customDuration.toFixed(2)}s</span>
          </div>

          {/* Duration Selector */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-white/60">
              <span className="flex items-center gap-1"><Clock className="w-3 h-3" /> Duration</span>
              <div className="flex items-center gap-1">
                {[0.2, 0.35, 0.5, 0.8].map((d) => (
                  <button
                    key={d}
                    onClick={() => setCustomDuration(d)}
                    className={`px-1.5 py-0.5 rounded text-[10px] ${
                      Math.abs(customDuration - d) < 0.05
                        ? 'bg-[#00B4D8] text-black font-semibold'
                        : 'bg-white/5 text-white/60 hover:bg-white/10'
                    }`}
                  >
                    {d}s
                  </button>
                ))}
              </div>
            </div>
            <input
              type="range"
              min={0.15}
              max={activeBoundary ? activeBoundary.maxSafeDuration : 2.0}
              step={0.05}
              value={customDuration}
              onChange={(e) => setCustomDuration(parseFloat(e.target.value))}
              className="w-full h-1 bg-white/20 rounded-lg appearance-none cursor-pointer accent-[#00B4D8]"
            />
          </div>

          {/* Direction (if supported) */}
          {selectedTemplate.supportedDirections && selectedTemplate.supportedDirections.length > 0 && (
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-white/60">Direction</span>
              <div className="flex items-center gap-1">
                {selectedTemplate.supportedDirections.map((dir) => (
                  <button
                    key={dir}
                    onClick={() => setCustomDirection(dir)}
                    className={`px-2 py-0.5 rounded capitalize text-[10px] ${
                      customDirection === dir
                        ? 'bg-[#00B4D8] text-black font-semibold'
                        : 'bg-white/5 text-white/60 hover:bg-white/10'
                    }`}
                  >
                    {dir}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Specific Parameters (Schema) */}
          {selectedTemplate.parametersSchema?.map((param) => (
            <div key={param.id} className="flex items-center justify-between text-[11px]">
              <span className="text-white/60">{param.name}</span>
              {param.type === 'color' ? (
                <input
                  type="color"
                  value={customParams[param.id] || param.defaultValue}
                  onChange={(e) => setCustomParams({ ...customParams, [param.id]: e.target.value })}
                  className="w-6 h-6 rounded border border-white/20 bg-transparent cursor-pointer"
                />
              ) : param.type === 'number' ? (
                <div className="flex items-center gap-2">
                  <input
                    type="range"
                    min={param.min ?? 1}
                    max={param.max ?? 50}
                    step={param.step ?? 1}
                    value={customParams[param.id] ?? param.defaultValue}
                    onChange={(e) => setCustomParams({ ...customParams, [param.id]: parseFloat(e.target.value) })}
                    className="w-20 h-1 bg-white/20 rounded-lg appearance-none cursor-pointer accent-[#00B4D8]"
                  />
                  <span className="font-mono text-[10px] w-6 text-right">
                    {customParams[param.id] ?? param.defaultValue}
                  </span>
                </div>
              ) : null}
            </div>
          ))}

          {/* Action Buttons */}
          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              onClick={handleApplyToSelectedBoundary}
              disabled={!activeBoundary}
              className="w-full py-2 bg-[#00B4D8] hover:bg-[#0096B4] disabled:opacity-40 disabled:cursor-not-allowed text-black font-medium rounded-lg text-xs transition-colors flex items-center justify-center gap-1.5 shadow"
            >
              <Check className="w-3.5 h-3.5 stroke-[2.5]" />
              Apply to Cut
            </button>
            <button
              onClick={handleApplyToAllBoundaries}
              disabled={eligibleBoundaries.length === 0}
              className="w-full py-2 bg-white/10 hover:bg-white/15 disabled:opacity-40 disabled:cursor-not-allowed text-white font-medium rounded-lg text-xs transition-colors flex items-center justify-center gap-1.5 border border-white/10"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#00B4D8]" />
              Apply to All ({eligibleBoundaries.length})
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

/**
 * High-performance controlled card preview canvas.
 * Renders a lightweight animated swatch when card is active or hovered.
 */
const TransitionCardPreview: React.FC<{ template: TransitionTemplate; isAnimating: boolean }> = ({
  template,
  isAnimating,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const animFrameRef = useRef<number | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = canvas.width;
    const H = canvas.height;

    // Offscreen Canvas 1 (From swatch)
    const fromCanvas = document.createElement('canvas');
    fromCanvas.width = W;
    fromCanvas.height = H;
    const fCtx = fromCanvas.getContext('2d')!;
    fCtx.fillStyle = '#0f2942';
    fCtx.fillRect(0, 0, W, H);
    fCtx.fillStyle = '#1c5080';
    fCtx.beginPath();
    fCtx.arc(W / 2, H / 2, Math.min(W, H) * 0.35, 0, Math.PI * 2);
    fCtx.fill();
    fCtx.fillStyle = '#ffffff';
    fCtx.font = 'bold 10px monospace';
    fCtx.textAlign = 'center';
    fCtx.fillText('A', W / 2, H / 2 + 3);

    // Offscreen Canvas 2 (To swatch)
    const toCanvas = document.createElement('canvas');
    toCanvas.width = W;
    toCanvas.height = H;
    const tCtx = toCanvas.getContext('2d')!;
    tCtx.fillStyle = '#5c2d16';
    tCtx.fillRect(0, 0, W, H);
    tCtx.fillStyle = '#a64f26';
    tCtx.beginPath();
    tCtx.rect(W * 0.25, H * 0.25, W * 0.5, H * 0.5);
    tCtx.fill();
    tCtx.fillStyle = '#ffffff';
    tCtx.font = 'bold 10px monospace';
    tCtx.textAlign = 'center';
    tCtx.fillText('B', W / 2, H / 2 + 3);

    let startTime = performance.now();
    const cycleDuration = (template.duration || 0.5) * 1000 + 800; // loop period

    const renderLoop = (time: number) => {
      const elapsed = (time - startTime) % cycleDuration;
      let progress = 0;

      if (elapsed < 300) {
        progress = 0;
      } else if (elapsed > cycleDuration - 300) {
        progress = 1;
      } else {
        progress = (elapsed - 300) / (cycleDuration - 600);
      }

      ctx.clearRect(0, 0, W, H);
      try {
        template.render({
          ctx,
          from: fromCanvas,
          to: toCanvas,
          progress: Math.max(0, Math.min(1, progress)),
          params: template.defaultParameters || {},
          width: W,
          height: H,
          direction: template.supportedDirections?.[0] || 'left',
        });
      } catch {
        ctx.drawImage(progress < 0.5 ? fromCanvas : toCanvas, 0, 0, W, H);
      }

      if (isAnimating) {
        animFrameRef.current = requestAnimationFrame(renderLoop);
      }
    };

    if (isAnimating) {
      animFrameRef.current = requestAnimationFrame(renderLoop);
    } else {
      // Draw static midpoint
      template.render({
        ctx,
        from: fromCanvas,
        to: toCanvas,
        progress: 0.5,
        params: template.defaultParameters || {},
        width: W,
        height: H,
        direction: template.supportedDirections?.[0] || 'left',
      });
    }

    return () => {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    };
  }, [template, isAnimating]);

  return <canvas ref={canvasRef} width={140} height={80} className="w-full h-full object-cover" />;
};

export default TransitionsPanel;
