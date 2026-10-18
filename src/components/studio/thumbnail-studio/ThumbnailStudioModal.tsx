import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  ThumbnailScene,
  ThumbnailLayer,
  ThumbnailTextLayer,
  ThumbnailGraphicLayer,
  ThumbnailLightingLayer,
  ThumbnailCreativeBrief,
  ThumbnailCreativeConcept,
} from '@/types/thumbnail-studio';
import {
  createDefaultScene,
  cloneThumbnailScene,
  applyArtDirectionToScene,
  createSceneFromConcept,
} from '@/lib/thumbnail-presets';
import {
  exportThumbnailToBlob,
  downloadThumbnail,
  saveThumbnailAsProjectAsset,
} from '@/lib/thumbnail-exporter';
import { ThumbnailCanvas } from './ThumbnailCanvas';
import { ThumbnailSidebar } from './ThumbnailSidebar';
import {
  X,
  Download,
  Save,
  Undo2,
  Redo2,
  Shield,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Sparkles,
  Layers,
  Image as ImageIcon,
  Check,
  ChevronDown,
} from 'lucide-react';
import toast from 'react-hot-toast';

interface ThumbnailStudioModalProps {
  isOpen: boolean;
  onClose: () => void;
  project: any;
  videoTrackItems?: any[];
  onThumbnailExported?: (assetUrl: string) => void;
}

export const ThumbnailStudioModal: React.FC<ThumbnailStudioModalProps> = ({
  isOpen,
  onClose,
  project,
  videoTrackItems = [],
  onThumbnailExported,
}) => {
  const projectId = project?.id || 'default-project';
  const projectTitle = project?.title || 'مشروع بدون عنوان';

  // ── SCENE & HISTORY STATE ──────────────────────────────────────────────────
  const [scene, setScene] = useState<ThumbnailScene>(() =>
    createDefaultScene(projectId, projectTitle)
  );

  const [activeLayerId, setActiveLayerId] = useState<string | null>(null);
  const [activeConceptId, setActiveConceptId] = useState<string | null>(null);
  const candidateScenesRef = useRef<Record<string, ThumbnailScene>>({});

  const [zoomLevel, setZoomLevel] = useState<number>(1.0);
  const [showSafeZones, setShowSafeZones] = useState<boolean>(true);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [showExportMenu, setShowExportMenu] = useState<boolean>(false);

  // Undo / Redo History
  const historyRef = useRef<ThumbnailScene[]>([]);
  const historyIndexRef = useRef<number>(-1);
  const isUndoRedoAction = useRef<boolean>(false);

  // Initialize and load saved scene from localStorage
  useEffect(() => {
    if (!isOpen) return;

    try {
      const storageKey = `muejam_thumbnail_${projectId}`;
      const savedRaw = localStorage.getItem(storageKey);
      if (savedRaw) {
        const parsed = JSON.parse(savedRaw);
        if (parsed && Array.isArray(parsed.layers)) {
          setScene(parsed);
          historyRef.current = [parsed];
          historyIndexRef.current = 0;
          return;
        }
      }
    } catch (e) {
      console.warn('Failed to restore thumbnail scene from storage:', e);
    }

    const defaultScene = createDefaultScene(projectId, projectTitle);
    setScene(defaultScene);
    historyRef.current = [defaultScene];
    historyIndexRef.current = 0;
  }, [isOpen, projectId, projectTitle]);

  // Push to history helper
  const pushHistory = useCallback((nextScene: ThumbnailScene) => {
    if (isUndoRedoAction.current) {
      isUndoRedoAction.current = false;
      return;
    }

    const newHistory = historyRef.current.slice(0, historyIndexRef.current + 1);
    newHistory.push(cloneThumbnailScene(nextScene));
    // Keep max 30 history states
    if (newHistory.length > 30) newHistory.shift();

    historyRef.current = newHistory;
    historyIndexRef.current = newHistory.length - 1;

    // Autosave to localStorage
    try {
      localStorage.setItem(`muejam_thumbnail_${projectId}`, JSON.stringify(nextScene));
    } catch {}
  }, [projectId]);

  // Undo
  const handleUndo = useCallback(() => {
    if (historyIndexRef.current > 0) {
      isUndoRedoAction.current = true;
      historyIndexRef.current -= 1;
      const targetScene = historyRef.current[historyIndexRef.current];
      setScene(cloneThumbnailScene(targetScene));
      toast('تراجع (Undo)', { icon: '↩️', duration: 1000 });
    }
  }, []);

  // Redo
  const handleRedo = useCallback(() => {
    if (historyIndexRef.current < historyRef.current.length - 1) {
      isUndoRedoAction.current = true;
      historyIndexRef.current += 1;
      const targetScene = historyRef.current[historyIndexRef.current];
      setScene(cloneThumbnailScene(targetScene));
      toast('إعادة (Redo)', { icon: '↪️', duration: 1000 });
    }
  }, []);

  // Global Keyboard Shortcuts (Ctrl+Z, Ctrl+Y, Ctrl+S)
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key === 'y') {
        e.preventDefault();
        handleRedo();
      } else if ((e.ctrlKey || e.metaKey) && e.key === 's') {
        e.preventDefault();
        handleSaveScene();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, handleUndo, handleRedo]);

  // ── LAYER MANIPULATION HANDLERS ───────────────────────────────────────────
  const handleUpdateLayer = useCallback(
    (layerId: string, updates: Partial<ThumbnailLayer>) => {
      setScene((prev) => {
        const nextLayers = prev.layers.map((l) =>
          l.id === layerId ? ({ ...l, ...updates } as ThumbnailLayer) : l
        );
        const nextScene = { ...prev, layers: nextLayers };
        pushHistory(nextScene);
        return nextScene;
      });
    },
    [pushHistory]
  );

  const handleUpdateBackground = useCallback(
    (updates: Partial<ThumbnailScene['background']>) => {
      setScene((prev) => {
        const nextScene = {
          ...prev,
          background: { ...prev.background, ...updates },
        };
        pushHistory(nextScene);
        return nextScene;
      });
    },
    [pushHistory]
  );

  const handleAddLayer = useCallback(
    (layer: ThumbnailLayer) => {
      setScene((prev) => {
        const maxZ = prev.layers.reduce((max, l) => Math.max(max, l.zIndex), 0);
        const nextScene = {
          ...prev,
          layers: [...prev.layers, { ...layer, zIndex: maxZ + 1 }],
        };
        pushHistory(nextScene);
        return nextScene;
      });
      setActiveLayerId(layer.id);
    },
    [pushHistory]
  );

  const handleDeleteLayer = useCallback(
    (layerId: string) => {
      setScene((prev) => {
        const nextScene = {
          ...prev,
          layers: prev.layers.filter((l) => l.id !== layerId),
        };
        pushHistory(nextScene);
        return nextScene;
      });
      if (activeLayerId === layerId) setActiveLayerId(null);
      toast.success('تم حذف الطبقة');
    },
    [activeLayerId, pushHistory]
  );

  const handleDuplicateLayer = useCallback(
    (layerId: string) => {
      const source = scene.layers.find((l) => l.id === layerId);
      if (!source) return;

      const duplicate: ThumbnailLayer = {
        ...JSON.parse(JSON.stringify(source)),
        id: `layer_${Date.now()}`,
        name: `${source.name} (نسخة)`,
        x: source.x + 24,
        y: source.y + 24,
        zIndex: scene.layers.length + 1,
      };

      handleAddLayer(duplicate);
      toast.success('تم تكرار الطبقة');
    },
    [scene.layers, handleAddLayer]
  );

  const handleReorderLayer = useCallback(
    (layerId: string, direction: 'up' | 'down') => {
      setScene((prev) => {
        const sorted = [...prev.layers].sort((a, b) => a.zIndex - b.zIndex);
        const idx = sorted.findIndex((l) => l.id === layerId);
        if (idx === -1) return prev;

        const targetIdx = direction === 'up' ? idx + 1 : idx - 1;
        if (targetIdx < 0 || targetIdx >= sorted.length) return prev;

        const currentZ = sorted[idx].zIndex;
        const targetZ = sorted[targetIdx].zIndex;

        sorted[idx].zIndex = targetZ;
        sorted[targetIdx].zIndex = currentZ;

        const nextScene = { ...prev, layers: sorted };
        pushHistory(nextScene);
        return nextScene;
      });
    },
    [pushHistory]
  );

  // Apply Pre-configured Archetype
  const handleApplySceneProposal = useCallback(
    (layoutType: string) => {
      setScene((prev) => {
        const next = cloneThumbnailScene(prev);

        if (layoutType === 'arabic_right' || layoutType === 'subject_right_text_left') {
          // Standard YouTube Arabic Archetype:
          // Subject on the RIGHT (FLUX rendered at x: 680 to 1240)
          // Reserved Text Region on the LEFT 40-45% (center x: 310)
          const textLayers = next.layers.filter((l) => l.type === 'text') as ThumbnailTextLayer[];
          const headline = textLayers.find((l) => l.id.includes('headline') || l.zIndex >= 10) || textLayers[0];
          const subtitle = textLayers.find((l) => l.id !== headline?.id);

          if (headline) {
            headline.x = 310;
            headline.y = 315;
            headline.width = 490;
            headline.fontSize = 88;
            headline.textAlign = 'right';
            headline.direction = 'rtl';
            headline.fillColor = '#FFDE00';
            headline.strokeColor = '#000000';
            headline.strokeWidth = 10;
            headline.shadowColor = 'rgba(0, 0, 0, 0.98)';
            headline.shadowBlur = 24;
            headline.shadowOffsetX = 2;
            headline.shadowOffsetY = 8;
          }

          if (subtitle) {
            subtitle.x = 310;
            subtitle.y = 470;
            subtitle.width = 490;
            subtitle.fontSize = 44;
            subtitle.textAlign = 'right';
            subtitle.direction = 'rtl';
            subtitle.fillColor = '#FFFFFF';
            subtitle.strokeColor = '#000000';
            subtitle.strokeWidth = 6;
            subtitle.shadowColor = 'rgba(0, 0, 0, 0.95)';
            subtitle.shadowBlur = 16;
          }

          const badge = next.layers.find((l) => l.type === 'graphic');
          if (badge) {
            badge.x = 190;
            badge.y = 170;
          }

          const glow = next.layers.find((l) => l.type === 'lighting');
          if (glow) {
            glow.x = 270;
            glow.y = 330;
          }

          next.background.darkenBehindText = true;
        } else if (layoutType === 'split_focus') {
          const headline = next.layers.find((l) => l.type === 'text');
          if (headline) {
            headline.x = 640;
            headline.y = 180;
            (headline as ThumbnailTextLayer).fontSize = 82;
            (headline as ThumbnailTextLayer).textAlign = 'center';
          }
          const badge = next.layers.find((l) => l.type === 'graphic');
          if (badge) {
            badge.x = 640;
            badge.y = 360;
          }
        } else if (layoutType === 'center_punch') {
          const headline = next.layers.find((l) => l.type === 'text');
          if (headline) {
            headline.x = 640;
            headline.y = 560;
            headline.width = 900;
            (headline as ThumbnailTextLayer).fontSize = 92;
            (headline as ThumbnailTextLayer).textAlign = 'center';
            (headline as ThumbnailTextLayer).fillColor = '#FFDE00';
            (headline as ThumbnailTextLayer).strokeColor = '#000000';
            (headline as ThumbnailTextLayer).strokeWidth = 10;
          }
        } else if (layoutType === 'neon_tech') {
          const headline = next.layers.find((l) => l.type === 'text') as ThumbnailTextLayer | undefined;
          if (headline) {
            headline.x = 310;
            headline.y = 315;
            headline.width = 490;
            headline.fillColor = '#00F0FF';
            headline.glowColor = '#00F0FF';
            headline.glowRadius = 35;
            headline.strokeWidth = 5;
            headline.strokeColor = '#000000';
          }
          const glow = next.layers.find((l) => l.type === 'lighting');
          if (glow) {
            glow.x = 270;
            glow.y = 330;
            (glow as ThumbnailLightingLayer).color = 'rgba(0, 240, 255, 0.7)';
          }
        }

        pushHistory(next);
        return next;
      });
      toast.success('تم تطبيق نمط التوزيع بنجاح!');
    },
    [pushHistory]
  );

  // Apply Full AI Art Direction Plan
  const handleApplyArtDirection = useCallback(
    (brief: ThumbnailCreativeBrief) => {
      setScene((prev) => {
        const next = applyArtDirectionToScene(prev, brief);
        pushHistory(next);
        return next;
      });
      toast.success('تم تطبيق الإخراج الفني الذكي بالكامل على التصميم!');
    },
    [pushHistory]
  );

  // Handle Candidate Creative Concept Switching (ThumbGen & Tela Pattern)
  const handleSelectConcept = useCallback(
    (concept: ThumbnailCreativeConcept) => {
      // 1. Cache current scene state for previously active concept so manual edits are never lost
      const currentKey = activeConceptId || 'default';
      candidateScenesRef.current[currentKey] = cloneThumbnailScene(scene);

      // 2. Load cached scene or construct new art-directed scene from concept
      let targetScene: ThumbnailScene;
      if (candidateScenesRef.current[concept.id]) {
        targetScene = cloneThumbnailScene(candidateScenesRef.current[concept.id]);
      } else {
        targetScene = createSceneFromConcept(concept, projectId, scene.background?.imageUrl);
        candidateScenesRef.current[concept.id] = cloneThumbnailScene(targetScene);
      }

      setActiveConceptId(concept.id);
      setScene(targetScene);
      pushHistory(targetScene);
      toast.success(`تم التبديل إلى: ${concept.title}`, { icon: '🎨' });
    },
    [activeConceptId, scene, projectId, pushHistory]
  );

  // Save Scene to LocalStorage & Project metadata
  const handleSaveScene = useCallback(() => {
    try {
      localStorage.setItem(`muejam_thumbnail_${projectId}`, JSON.stringify(scene));
      toast.success('تم حفظ المشهد والطبقات بنجاح!');
    } catch (e) {
      toast.error('حدث خطأ أثناء الحفظ');
    }
  }, [projectId, scene]);

  // Full-Resolution Export Action
  const handleExport = async (format: 'png' | 'jpeg') => {
    setIsExporting(true);
    setShowExportMenu(false);
    const toastId = toast.loading(`جاري تصيير وتصدير الصورة المصغرة بدقة 1280×720 (${format.toUpperCase()})...`);

    try {
      // 1. Download file locally
      const cleanTitle = (projectTitle || 'thumbnail').replace(/[\s/\\?%*:|"<>]/g, '_');
      await downloadThumbnail(scene, `thumbnail_${cleanTitle}`, format);

      // 2. Register as project asset in Muejam Studio
      const assetResult = await saveThumbnailAsProjectAsset(scene, projectId, `thumbnail_${cleanTitle}`);
      if (assetResult.success && assetResult.assetUrl) {
        onThumbnailExported?.(assetResult.assetUrl);
      }

      toast.success('تم تصدير الصورة المصغرة وحفظها في المشروع بجودة فائقة!', { id: toastId });
    } catch (err: any) {
      console.error('Thumbnail export failed:', err);
      toast.error('فشل التصدير: ' + (err.message || 'خطأ أثناء المعالجة'), { id: toastId });
    } finally {
      setIsExporting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-md overflow-hidden animate-fadeIn select-none">
      <div className="w-full h-full flex flex-col bg-[#070D18] text-white overflow-hidden">
        {/* ── TOP HEADER BAR ── */}
        <div className="h-14 border-b border-white/10 bg-[#091222] px-4 flex items-center justify-between shrink-0 z-20">
          {/* Left: Close & Title */}
          <div className="flex items-center gap-3">
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white transition-colors"
              title="إغلاق والعودة لمحرر الفيديو"
            >
              <X className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2">
              <div className="p-1.5 rounded-lg bg-gradient-to-tr from-[#00A6FB] to-purple-600 text-black shadow-md">
                <Sparkles className="w-4 h-4 fill-current" />
              </div>
              <div>
                <h1 className="text-sm font-extrabold text-white flex items-center gap-2">
                  <span>استوديو الصور المصغرة بالذكاء الاصطناعي</span>
                  <span className="text-[10px] bg-cyan-500/20 text-cyan-300 px-2 py-0.5 rounded-full font-bold">
                    YouTube 16:9
                  </span>
                </h1>
                <p className="text-[10px] text-gray-400 truncate max-w-xs">{projectTitle}</p>
              </div>
            </div>
          </div>

          {/* Center: Undo/Redo & Zoom & Safe Zones */}
          <div className="flex items-center gap-2">
            {/* Undo / Redo */}
            <div className="flex items-center bg-black/30 border border-white/10 rounded-lg p-0.5">
              <button
                onClick={handleUndo}
                disabled={historyIndexRef.current <= 0}
                className="p-1.5 rounded hover:bg-white/10 text-gray-300 hover:text-white transition-colors disabled:opacity-30 disabled:pointer-events-none"
                title="تراجع (Ctrl+Z)"
              >
                <Undo2 className="w-4 h-4" />
              </button>
              <div className="w-px h-4 bg-white/10" />
              <button
                onClick={handleRedo}
                disabled={historyIndexRef.current >= historyRef.current.length - 1}
                className="p-1.5 rounded hover:bg-white/10 text-gray-300 hover:text-white transition-colors disabled:opacity-30 disabled:pointer-events-none"
                title="إعادة (Ctrl+Y)"
              >
                <Redo2 className="w-4 h-4" />
              </button>
            </div>

            {/* Safe Zone Toggle */}
            <button
              onClick={() => setShowSafeZones(!showSafeZones)}
              className={`px-2.5 py-1.5 rounded-lg border text-xs font-bold transition-all flex items-center gap-1.5 ${
                showSafeZones
                  ? 'bg-amber-400/20 border-amber-400/50 text-amber-300'
                  : 'bg-white/5 border-white/10 text-gray-400 hover:text-white'
              }`}
              title="إظهار / إخفاء منطقة أمان يوتيوب وشارة الوقت"
            >
              <Shield className="w-3.5 h-3.5" />
              <span>منطقة الأمان</span>
            </button>

            {/* Zoom Controls */}
            <div className="flex items-center bg-black/30 border border-white/10 rounded-lg p-0.5 text-xs">
              <button
                onClick={() => setZoomLevel((z) => Math.max(0.5, z - 0.15))}
                className="p-1.5 hover:bg-white/10 text-gray-300 rounded"
                title="تصغير"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="px-2 font-mono text-[11px] text-cyan-400">
                {Math.round(zoomLevel * 100)}%
              </span>
              <button
                onClick={() => setZoomLevel((z) => Math.min(1.5, z + 0.15))}
                className="p-1.5 hover:bg-white/10 text-gray-300 rounded"
                title="تكبير"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => setZoomLevel(1.0)}
                className="px-1.5 py-0.5 text-[10px] text-gray-400 hover:text-white"
                title="ملاءمة"
              >
                100%
              </button>
            </div>
          </div>

          {/* Right: Save & Export Actions */}
          <div className="flex items-center gap-2">
            <button
              onClick={handleSaveScene}
              className="px-3 py-1.5 bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg text-xs font-bold text-gray-200 transition-all flex items-center gap-1.5"
              title="حفظ المشهد والطبقات (Ctrl+S)"
            >
              <Save className="w-3.5 h-3.5" />
              <span>حفظ المشهد</span>
            </button>

            {/* Export Menu Dropdown */}
            <div className="relative">
              <div className="flex items-center rounded-lg shadow-lg overflow-hidden">
                <button
                  onClick={() => handleExport('png')}
                  disabled={isExporting}
                  className="px-3.5 py-1.5 bg-gradient-to-r from-[#00A6FB] to-[#0088CC] hover:from-[#0096E6] hover:to-[#0077B6] text-black font-extrabold text-xs transition-all flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>تصدير الصورة المصغرة (PNG)</span>
                </button>
                <button
                  onClick={() => setShowExportMenu(!showExportMenu)}
                  className="px-2 py-2 bg-[#0077B6] hover:bg-[#006699] text-black border-r border-black/20"
                >
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>
              </div>

              {showExportMenu && (
                <div className="absolute left-0 mt-1.5 w-48 bg-[#0B1728] border border-white/15 rounded-xl shadow-2xl overflow-hidden py-1 z-50">
                  <button
                    onClick={() => handleExport('png')}
                    className="w-full px-3 py-2 text-right text-xs font-bold text-white hover:bg-white/10 flex items-center justify-between"
                  >
                    <span className="text-[10px] text-cyan-400 font-mono">1280×720</span>
                    <span>تصدير بصيغة PNG (أعلى جودة)</span>
                  </button>
                  <button
                    onClick={() => handleExport('jpeg')}
                    className="w-full px-3 py-2 text-right text-xs font-bold text-white hover:bg-white/10 flex items-center justify-between"
                  >
                    <span className="text-[10px] text-gray-400 font-mono">حجم مضغوط</span>
                    <span>تصدير بصيغة JPEG</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* ── MAIN WORKSPACE BODY ── */}
        <div className="flex-1 flex overflow-hidden relative">
          {/* Main 16:9 Canvas Area */}
          <ThumbnailCanvas
            scene={scene}
            activeLayerId={activeLayerId}
            onSelectLayer={setActiveLayerId}
            onUpdateLayer={handleUpdateLayer}
            zoomLevel={zoomLevel}
            showSafeZoneGuides={showSafeZones}
          />

          {/* Right/Inspector Sidebar */}
          <ThumbnailSidebar
            scene={scene}
            activeLayerId={activeLayerId}
            onSelectLayer={setActiveLayerId}
            onUpdateLayer={handleUpdateLayer}
            onUpdateBackground={handleUpdateBackground}
            onAddLayer={handleAddLayer}
            onDeleteLayer={handleDeleteLayer}
            onDuplicateLayer={handleDuplicateLayer}
            onReorderLayer={handleReorderLayer}
            onApplySceneProposal={handleApplySceneProposal}
            onApplyArtDirection={handleApplyArtDirection}
            onSelectConcept={handleSelectConcept}
            activeConceptId={activeConceptId}
            projectId={projectId}
            projectTitle={projectTitle}
            videoTrackItems={videoTrackItems}
            project={project}
          />
        </div>
      </div>
    </div>
  );
};
