'use client';

import React, { useRef, useState, useCallback, useMemo } from 'react';
import { MotionGraphicsDocument, MotionElement, MotionKeyframe } from '@/lib/motion-graphics/types';
import {
  Play,
  Pause,
  Eye,
  EyeOff,
  Lock,
  Unlock,
  Trash2,
  Copy,
  Type,
  Image as ImageIcon,
  Hash,
  Sliders,
  Layers,
  Sparkles,
  Diamond,
  Plus,
  Palette,
  ChevronDown,
  ChevronRight,
} from 'lucide-react';

export interface MotionSceneTimelineProps {
  doc: MotionGraphicsDocument;
  currentTime: number;
  isPlaying?: boolean;
  selectedElementId: string | null;
  onSelectElement: (id: string | null) => void;
  onUpdateElement: (id: string, updates: Partial<MotionElement>) => void;
  onUpdateDoc: (updatedDoc: MotionGraphicsDocument) => void;
  onSeek: (time: number) => void;
  onTogglePlay?: () => void;
  selectedGroupId?: string | null;
  onSelectGroup?: (groupId: string | null) => void;
}

const GROUPS_DEF = [
  { id: 'background', name: 'الخلفية والتوهج (Background)', icon: Palette, color: '#38BDF8' },
  { id: 'media', name: 'الوسائط الرئيسية (Media)', icon: ImageIcon, color: '#34D399' },
  { id: 'typography', name: 'العناوين والنصوص (Typography)', icon: Type, color: '#FBBF24' },
  { id: 'diagram', name: 'مخطط العمليات (Diagram)', icon: Sliders, color: '#A78BFA' },
  { id: 'transitions', name: 'الفواصل والانتقالات (Transitions)', icon: Sparkles, color: '#F472B6' },
];

export const MotionSceneTimeline: React.FC<MotionSceneTimelineProps> = ({
  doc,
  currentTime,
  isPlaying = false,
  selectedElementId,
  onSelectElement,
  onUpdateElement,
  onUpdateDoc,
  onSeek,
  onTogglePlay,
  selectedGroupId,
  onSelectGroup,
}) => {
  const rulerRef = useRef<HTMLDivElement>(null);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [draggingTarget, setDraggingTarget] = useState<{
    elementId: string;
    mode: 'move' | 'trim-start' | 'trim-end';
    startX: number;
    initialStartTime: number;
    initialDuration: number;
  } | null>(null);

  const duration = Math.max(1, doc.duration || 10);
  const elements = useMemo(() => doc.elements || [], [doc.elements]);

  const toggleGroupCollapse = (groupId: string) => {
    setCollapsedGroups((prev) => ({
      ...prev,
      [groupId]: !prev[groupId],
    }));
  };

  // Group elements according to their groupId or default mapping
  const groupedElements = useMemo(() => {
    const map: Record<string, MotionElement[]> = {
      background: [],
      media: [],
      typography: [],
      diagram: [],
      transitions: [],
      other: [],
    };

    elements.forEach((el) => {
      let g = el.groupId;
      if (!g) {
        if (el.id.startsWith('bg-')) g = 'background';
        else if (el.type === 'image' || el.type === 'video' || el.role === 'main_footage') g = 'media';
        else if (el.id.includes('diagram')) g = 'diagram';
        else if (el.id.includes('divider') || el.id.includes('outro')) g = 'transitions';
        else g = 'typography';
      }
      if (map[g]) {
        map[g].push(el);
      } else {
        map.other.push(el);
      }
    });

    return map;
  }, [elements]);

  const getElementIcon = (type: string) => {
    switch (type) {
      case 'text':
        return <Type className="w-3 h-3 text-[#38BDF8]" />;
      case 'image':
      case 'video':
        return <ImageIcon className="w-3 h-3 text-emerald-400" />;
      case 'counter':
        return <Hash className="w-3 h-3 text-amber-400" />;
      case 'card':
      case 'region':
        return <Sliders className="w-3 h-3 text-violet-400" />;
      default:
        return <Layers className="w-3 h-3 text-white/60" />;
    }
  };

  // Convert time to percentage on timeline track
  const timeToPct = useCallback(
    (t: number) => {
      return Math.max(0, Math.min(100, (t / duration) * 100));
    },
    [duration]
  );

  // Convert click/drag X coordinate to scene time
  const coordToTime = useCallback(
    (clientX: number, targetRect: DOMRect) => {
      const offsetX = Math.max(0, Math.min(targetRect.width, clientX - targetRect.left));
      return (offsetX / targetRect.width) * duration;
    },
    [duration]
  );

  // Handle Playhead Scrubbing on Ruler
  const handleRulerPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!rulerRef.current) return;
    const rect = rulerRef.current.getBoundingClientRect();
    const newTime = Math.max(0, Math.min(duration, coordToTime(e.clientX, rect)));
    onSeek(newTime);

    const onPointerMove = (moveEvent: PointerEvent) => {
      const scrubTime = Math.max(0, Math.min(duration, coordToTime(moveEvent.clientX, rect)));
      onSeek(scrubTime);
    };

    const onPointerUp = () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
  };

  // Duplicate an element
  const handleDuplicate = (el: MotionElement, e: React.MouseEvent) => {
    e.stopPropagation();
    const newId = `${el.id}_copy_${Date.now().toString(36).slice(-4)}`;
    const cloned: MotionElement = {
      ...JSON.parse(JSON.stringify(el)),
      id: newId,
      name: `${el.name || el.id} (نسخة)`,
      x: (el.x ?? 0) + 20,
      y: (el.y ?? 0) + 20,
    };
    onUpdateDoc({
      ...doc,
      elements: [...elements, cloned],
    });
    onSelectElement(newId);
  };

  // Delete an element
  const handleDelete = (elId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const filtered = elements.filter((el) => el.id !== elId);
    onUpdateDoc({
      ...doc,
      elements: filtered,
    });
    if (selectedElementId === elId) {
      onSelectElement(filtered[0]?.id || null);
    }
  };

  // Track Drag (move, trim-start, trim-end)
  const handleTrackPointerDown = (
    el: MotionElement,
    mode: 'move' | 'trim-start' | 'trim-end',
    e: React.PointerEvent
  ) => {
    e.stopPropagation();
    onSelectElement(el.id);

    const hasExplicitStart = typeof el.startTime === 'number';
    const startT = hasExplicitStart ? el.startTime! : (el.animation?.entrance?.startTime ?? 0);
    const durT = typeof el.duration === 'number' ? el.duration : Math.max(0.1, duration - startT);

    setDraggingTarget({
      elementId: el.id,
      mode,
      startX: e.clientX,
      initialStartTime: startT,
      initialDuration: durT,
    });

    const parentBar = (e.currentTarget.closest('.mg-track-timeline-area') as HTMLDivElement) || rulerRef.current;
    if (!parentBar) return;
    const barWidth = parentBar.getBoundingClientRect().width;

    const onMove = (me: PointerEvent) => {
      const deltaPx = me.clientX - e.clientX;
      const deltaTime = (deltaPx / barWidth) * duration;

      if (mode === 'move') {
        const nextStart = Math.max(0, Math.min(duration - durT, startT + deltaTime));
        onUpdateElement(el.id, { startTime: Number(nextStart.toFixed(2)) });
      } else if (mode === 'trim-start') {
        const nextStart = Math.max(0, Math.min(startT + durT - 0.2, startT + deltaTime));
        const nextDur = Math.max(0.2, durT - (nextStart - startT));
        onUpdateElement(el.id, {
          startTime: Number(nextStart.toFixed(2)),
          duration: Number(nextDur.toFixed(2)),
        });
      } else if (mode === 'trim-end') {
        const nextDur = Math.max(0.2, Math.min(duration - startT, durT + deltaTime));
        onUpdateElement(el.id, { duration: Number(nextDur.toFixed(2)) });
      }
    };

    const onUp = () => {
      setDraggingTarget(null);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  return (
    <div className="flex flex-col h-full bg-[#03131F] text-white/80 select-none overflow-hidden border-t border-white/10 text-xs">
      {/* Top Controls Header */}
      <div className="flex items-center justify-between px-3 py-2 bg-black/40 border-b border-white/10 shrink-0">
        <div className="flex items-center gap-2">
          {onTogglePlay && (
            <button
              onClick={onTogglePlay}
              className="p-1 rounded bg-[#00B4D8]/20 hover:bg-[#00B4D8]/30 text-[#00B4D8] transition-colors"
              title={isPlaying ? 'إيقاف مؤقت' : 'تشغيل'}
            >
              {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            </button>
          )}
          <span className="font-bold text-white text-[11px]">مخطط المشهد الحركي (Grouped Scene Tracks)</span>
          <span className="font-mono text-[#00B4D8] text-[10px] bg-black/50 px-1.5 py-0.5 rounded border border-white/10">
            {currentTime.toFixed(2)}s / {duration.toFixed(2)}s
          </span>
        </div>

        <div className="flex items-center gap-1.5 text-[10px] text-white/50 font-mono">
          <span>{elements.length} عناصر داخل 5 مجموعات</span>
        </div>
      </div>

      {/* Main Track Grid */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        {/* Left Headers Panel (Groups & Element Names) */}
        <div className="w-64 border-r border-white/10 bg-[#070D18]/90 overflow-y-auto custom-scrollbar shrink-0">
          {/* Header Spacer matching Ruler height */}
          <div className="h-6 border-b border-white/10 px-2 flex items-center text-[10px] text-white/40 font-mono">
            المجموعة / العنصر
          </div>

          {GROUPS_DEF.map((group) => {
            const groupEls = groupedElements[group.id] || [];
            if (groupEls.length === 0) return null;
            const isCollapsed = !!collapsedGroups[group.id];
            const isGroupSelected = selectedGroupId === group.id;

            return (
              <div key={group.id} className="border-b border-white/5">
                {/* Group Accordion Header */}
                <div
                  onClick={() => {
                    toggleGroupCollapse(group.id);
                    onSelectGroup?.(group.id);
                  }}
                  className={`h-7 px-2 flex items-center justify-between cursor-pointer transition-colors ${
                    isGroupSelected ? 'bg-white/10 text-white' : 'hover:bg-white/[0.04] text-white/90'
                  }`}
                  style={{ borderLeft: `3px solid ${group.color}` }}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    {isCollapsed ? (
                      <ChevronRight className="w-3.5 h-3.5 text-white/40 shrink-0" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5 text-white/40 shrink-0" />
                    )}
                    <group.icon className="w-3 h-3 shrink-0" style={{ color: group.color }} />
                    <span className="text-[11px] font-bold truncate">{group.name}</span>
                  </div>
                  <span className="text-[9px] px-1.5 py-0.2 rounded bg-black/50 text-white/60 font-mono border border-white/10">
                    {groupEls.length}
                  </span>
                </div>

                {/* Child Elements in Group */}
                {!isCollapsed &&
                  groupEls.map((el) => {
                    const isSelected = selectedElementId === el.id;
                    return (
                      <div
                        key={el.id}
                        onClick={() => onSelectElement(el.id)}
                        className={`h-6 pl-6 pr-2 flex items-center justify-between cursor-pointer border-t border-white/[0.03] transition-colors ${
                          isSelected
                            ? 'bg-[#00B4D8]/20 text-white font-semibold'
                            : 'hover:bg-white/[0.03] text-white/70'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          {getElementIcon(el.type)}
                          <span className="truncate text-[10px] max-w-[130px]">{el.name || el.id}</span>
                        </div>

                        {/* Visibility and Lock Toggles */}
                        <div className="flex items-center gap-1 opacity-70 hover:opacity-100">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onUpdateElement(el.id, { hidden: !el.hidden });
                            }}
                            className="p-0.5 hover:text-white"
                            title={el.hidden ? 'إظهار' : 'إخفاء'}
                          >
                            {el.hidden ? <EyeOff className="w-2.5 h-2.5 text-red-400" /> : <Eye className="w-2.5 h-2.5" />}
                          </button>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onUpdateElement(el.id, { isLocked: !el.isLocked });
                            }}
                            className="p-0.5 hover:text-white"
                            title={el.isLocked ? 'إلغاء القفل' : 'قفل'}
                          >
                            {el.isLocked ? <Lock className="w-2.5 h-2.5 text-amber-400" /> : <Unlock className="w-2.5 h-2.5" />}
                          </button>
                        </div>
                      </div>
                    );
                  })}
              </div>
            );
          })}
        </div>

        {/* Right Timeline Bars Canvas */}
        <div className="flex-1 flex flex-col min-w-0 overflow-x-auto overflow-y-auto custom-scrollbar relative bg-black/30 mg-track-timeline-area">
          {/* Timeline Time Ruler */}
          <div
            ref={rulerRef}
            onPointerDown={handleRulerPointerDown}
            className="h-6 border-b border-white/10 bg-black/60 relative cursor-pointer select-none shrink-0"
          >
            {/* Second intervals */}
            {Array.from({ length: Math.ceil(duration) + 1 }).map((_, sec) => (
              <div
                key={sec}
                style={{ left: `${(sec / duration) * 100}%` }}
                className="absolute top-0 bottom-0 border-l border-white/10 flex flex-col justify-between"
              >
                <span className="text-[8px] font-mono text-white/40 pl-1">{sec}s</span>
                <div className="h-1.5 w-px bg-white/20" />
              </div>
            ))}

            {/* Playhead Marker on Ruler */}
            <div
              style={{ left: `${timeToPct(currentTime)}%` }}
              className="absolute top-0 bottom-0 w-0 z-30 pointer-events-none"
            >
              <div className="w-2.5 h-2.5 -translate-x-1/2 bg-[#00B4D8] rotate-45 shadow-md shadow-[#00B4D8]/50" />
            </div>
          </div>

          {/* Timeline Rows Container */}
          <div className="relative flex-1 min-h-0">
            {/* Global Playhead Vertical Line */}
            <div
              style={{ left: `${timeToPct(currentTime)}%` }}
              className="absolute top-0 bottom-0 w-px bg-[#00B4D8] z-20 pointer-events-none shadow-[0_0_8px_#00B4D8]"
            />

            {/* Group Rows and Element Bars */}
            {GROUPS_DEF.map((group) => {
              const groupEls = groupedElements[group.id] || [];
              if (groupEls.length === 0) return null;
              const isCollapsed = !!collapsedGroups[group.id];

              // Compute group bounding range
              let minStart = duration;
              let maxEnd = 0;
              groupEls.forEach((el) => {
                const s = el.startTime ?? 0;
                const d = el.duration ?? duration;
                if (s < minStart) minStart = s;
                if (s + d > maxEnd) maxEnd = s + d;
              });

              return (
                <div key={group.id} className="border-b border-white/5">
                  {/* Group Summary Row */}
                  <div className="h-7 relative bg-white/[0.02] border-b border-white/[0.04]">
                    {/* Bounding Span Bar when Collapsed */}
                    {isCollapsed && (
                      <div
                        style={{
                          left: `${timeToPct(minStart)}%`,
                          width: `${Math.max(1, timeToPct(maxEnd) - timeToPct(minStart))}%`,
                          backgroundColor: `${group.color}25`,
                          borderColor: group.color,
                        }}
                        className="absolute top-1 bottom-1 rounded border border-dashed flex items-center px-2 text-[9px] font-mono font-bold"
                      >
                        <span style={{ color: group.color }} className="truncate">
                          {group.name} ({groupEls.length})
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Individual Element Rows when Expanded */}
                  {!isCollapsed &&
                    groupEls.map((el) => {
                      const isSelected = selectedElementId === el.id;
                      const startT = el.startTime ?? (el.animation?.entrance?.startTime ?? 0);
                      const durT = el.duration ?? Math.max(0.1, duration - startT);
                      const leftPct = timeToPct(startT);
                      const widthPct = Math.max(0.5, timeToPct(startT + durT) - leftPct);

                      return (
                        <div
                          key={el.id}
                          className={`h-6 relative border-t border-white/[0.02] ${
                            isSelected ? 'bg-white/[0.03]' : ''
                          }`}
                        >
                          {/* Element Segment Bar */}
                          <div
                            onPointerDown={(e) => handleTrackPointerDown(el, 'move', e)}
                            style={{
                              left: `${leftPct}%`,
                              width: `${widthPct}%`,
                            }}
                            className={`absolute top-0.5 bottom-0.5 rounded px-1.5 flex items-center justify-between text-[9px] font-mono shadow-sm cursor-move group/bar transition-colors ${
                              isSelected
                                ? 'bg-[#00B4D8] text-black font-bold ring-2 ring-white/50'
                                : 'bg-slate-700/80 hover:bg-slate-600 text-white/90 border border-white/10'
                            }`}
                          >
                            {/* Left Trim Handle */}
                            <div
                              onPointerDown={(e) => handleTrackPointerDown(el, 'trim-start', e)}
                              className="absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-white/40 rounded-l"
                              title="تقليص من البداية"
                            />

                            <span className="truncate pr-1.5 pl-1.5 pointer-events-none">
                              {el.name || el.id}
                            </span>

                            {/* Keyframe Diamonds */}
                            {el.keyframes && el.keyframes.length > 0 && (
                              <div className="absolute inset-0 pointer-events-none flex items-center">
                                {el.keyframes.map((kf) => (
                                  <div
                                    key={kf.id}
                                    style={{
                                      left: `${((kf.time - startT) / durT) * 100}%`,
                                    }}
                                    className="absolute -translate-x-1/2 w-2 h-2 rotate-45 bg-amber-400 border border-black shadow-xs pointer-events-auto cursor-pointer"
                                    title={`كي فريم @ ${kf.time.toFixed(2)}s`}
                                  />
                                ))}
                              </div>
                            )}

                            {/* Right Trim Handle */}
                            <div
                              onPointerDown={(e) => handleTrackPointerDown(el, 'trim-end', e)}
                              className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-white/40 rounded-r"
                              title="تقليص من النهاية"
                            />
                          </div>
                        </div>
                      );
                    })}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
