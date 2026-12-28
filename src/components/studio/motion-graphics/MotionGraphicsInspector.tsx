'use client';

import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { TimelineItem } from '@/lib/types';
import { uploadFileDirectToWasabi } from '@/lib/direct-upload-client';
import {
  MotionGraphicsDocument,
  MotionElement,
  AnimationType,
  EasingType,
  MotionKeyframe,
  MotionGraphicsBaseline,
} from '@/lib/motion-graphics/types';
import { compileMotionGraphicsDocument } from '@/lib/motion-graphics/compiler';
import {
  classifyProtectedField,
  diffModifiedFields,
  getPendingAiSuggestions,
  getTargetFieldValue,
  hasPendingAiSuggestions,
  isElementUserProtected,
  markAiElementDeleted,
  resolveAllPendingAiSuggestions,
  resolvePendingAiSuggestion,
  stampUserModifiedFields,
} from '@/lib/creative-brain/user-edit-protection';
import { MotionSceneTimeline } from './MotionSceneTimeline';
import { AIMotionSceneCreatorModal } from './AIMotionSceneCreatorModal';
import toast from 'react-hot-toast';
import {
  Layers,
  Type,
  Image as ImageIcon,
  Sliders,
  PlayCircle,
  Palette,
  Sparkles,
  Hash,
  Move,
  Clock,
  Eye,
  EyeOff,
  Lock,
  Unlock,
  Trash2,
  Copy,
  Plus,
  Diamond,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Maximize2,
  Minimize2,
  Upload,
  FolderOpen,
  RefreshCw,
  RotateCcw,
  Undo2,
  Redo2,
  X,
  Check,
  ChevronDown,
  ChevronRight,
  Film,
  AlertTriangle,
  Wand2,
} from 'lucide-react';

export interface MotionGraphicsInspectorProps {
  item: TimelineItem;
  onUpdateItem: (updated: TimelineItem, isCommit?: boolean) => void;
  currentTime?: number;
  selectedElementId?: string;
  onSelectElementId?: (id: string | null) => void;
  projectId?: string;
  projectAssets?: any[];
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  onApplyMotionScene?: (doc: MotionGraphicsDocument, dur: number) => void;
}

const GRADIENT_PRESETS = [
  {
    name: 'أزرق سيبراني (Cyber Blue)',
    gradient: 'radial-gradient(ellipse at 50% 30%, #0F2744 0%, #070D18 80%)',
    preview: '#0F2744',
  },
  {
    name: 'سديم فضائي (Dark Nebula)',
    gradient: 'radial-gradient(circle at 70% 20%, #1e1b4b 0%, #09090b 80%)',
    preview: '#1e1b4b',
  },
  {
    name: 'نيون كهربائي (Electric Neon)',
    gradient: 'linear-gradient(135deg, #0f172a 0%, #0284c7 50%, #030712 100%)',
    preview: '#0284c7',
  },
  {
    name: 'فحم داكن أملس (Slate Charcoal)',
    gradient: 'linear-gradient(180deg, #1e293b 0%, #0f172a 100%)',
    preview: '#1e293b',
  },
  {
    name: 'بنفسجي ملكي (Royal Purple)',
    gradient: 'radial-gradient(circle at 30% 40%, #2e1065 0%, #030712 90%)',
    preview: '#2e1065',
  },
];

const FIELD_LABEL_MAP: Record<string, string> = {
  text: 'النص (Text)',
  content: 'المحتوى (Content)',
  mediaUrl: 'الوسائط (Asset)',
  src: 'رابط الوسائط (Source)',
  url: 'الرابط (URL)',
  audioUrl: 'الصوت (Audio)',
  startTime: 'وقت البداية (Start)',
  start: 'وقت البداية (Start)',
  duration: 'المدة (Duration)',
  color: 'اللون (Color)',
  textColor: 'لون النص (Text Color)',
  backgroundColor: 'لون الخلفية (Background)',
  fillColor: 'لون التعبئة (Fill)',
  fontSize: 'حجم الخط (Font Size)',
  fontFamily: 'الخط (Font)',
  fontWeight: 'وزن الخط (Weight)',
  animation: 'الحركة (Animation)',
  animations: 'الحركات (Animations)',
  keyframes: 'الكي فريمات (Keyframes)',
  x: 'الموضع X',
  y: 'الموضع Y',
  width: 'العرض (Width)',
  height: 'الارتفاع (Height)',
  scale: 'الحجم (Scale)',
  rotation: 'الدوران (Rotation)',
  opacity: 'الشفافية (Opacity)',
  mediaFit: 'نمط الملاءمة (Fit)',
};

function formatProtectedFieldLabel(field: string): string {
  if (FIELD_LABEL_MAP[field]) return FIELD_LABEL_MAP[field];
  const category = classifyProtectedField(field);
  const categoryLabels: Record<string, string> = {
    text: 'نص',
    timing: 'توقيت',
    style: 'مظهر',
    asset: 'وسائط',
    animation: 'حركة',
    transform: 'موضع/أبعاد',
    visibility: 'ظهور',
    other: 'خاصية',
  };
  return `${categoryLabels[category] || 'خاصية'} (${field})`;
}

function formatSuggestionValuePreview(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return '""';
    if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith('/')) {
      const parts = trimmed.split('/');
      const tail = parts[parts.length - 1] || trimmed;
      return tail.length > 34 ? `${tail.slice(0, 31)}...` : tail;
    }
    return trimmed.length > 48 ? `${trimmed.slice(0, 45)}...` : trimmed;
  }
  if (typeof value === 'number') return String(Number(value.toFixed(2)));
  if (typeof value === 'boolean') return value ? 'نعم' : 'لا';
  try {
    const json = JSON.stringify(value);
    return json.length > 48 ? `${json.slice(0, 45)}...` : json;
  } catch {
    return String(value);
  }
}

export const MotionGraphicsInspector: React.FC<MotionGraphicsInspectorProps> = ({
  item,
  onUpdateItem,
  currentTime = 0,
  selectedElementId: externalSelectedElementId,
  onSelectElementId: externalOnSelectElementId,
  projectId,
  projectAssets = [],
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
  onApplyMotionScene,
}) => {
  const doc = item.motionGraphics;
  if (!doc) return null;

  // Initialize or maintain genuine baseline snapshot (Phase 7D.5.3)
  const baseline: MotionGraphicsBaseline = useMemo(() => {
    if (doc.baseline && Array.isArray(doc.baseline.elements) && doc.baseline.elements.length > 0) {
      return doc.baseline;
    }
    return {
      elements: JSON.parse(JSON.stringify(doc.elements || [])),
      backgroundColor: doc.backgroundColor,
      backgroundGradient: doc.backgroundGradient,
      backgroundMediaUrl: doc.backgroundMediaUrl,
      backgroundType: doc.backgroundType,
      backgroundAnimation: doc.backgroundAnimation,
      backgroundMediaFit: doc.backgroundMediaFit,
      duration: doc.duration,
    };
  }, [doc.baseline, doc.elements, doc.backgroundColor, doc.backgroundGradient, doc.backgroundMediaUrl, doc.backgroundType, doc.backgroundAnimation, doc.backgroundMediaFit, doc.duration]);

  const [internalSelectedId, setInternalSelectedId] = useState<string>(doc.elements[0]?.id || '');
  const [activeTab, setActiveTab] = useState<'transform' | 'timing' | 'style' | 'animation' | 'keyframes'>('transform');
  const [selectedGroupFilter, setSelectedGroupFilter] = useState<string>('all');
  const [isUploading, setIsUploading] = useState<boolean>(false);
  const [showAssetPicker, setShowAssetPicker] = useState<boolean>(false);
  const [showBgAssetPicker, setShowBgAssetPicker] = useState<boolean>(false);
  const [showTimelineDrawer, setShowTimelineDrawer] = useState<boolean>(true);
  const [showResetSceneModal, setShowResetSceneModal] = useState<boolean>(false);
  const [showAiModal, setShowAiModal] = useState<boolean>(false);

  // Debounced history commit ref for continuous text input
  const textCommitTimerRef = useRef<NodeJS.Timeout | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const bgFileInputRef = useRef<HTMLInputElement>(null);

  const selectedElementId = externalSelectedElementId ?? internalSelectedId;
  const setSelectedElementId = (id: string | null) => {
    if (id) setInternalSelectedId(id);
    externalOnSelectElementId?.(id);
  };

  const selectedElement = useMemo(() => {
    return doc.elements.find((el) => el.id === selectedElementId) || doc.elements[0];
  }, [doc.elements, selectedElementId]);

  // Synchronize document, preserve baseline, and recompile HTML/CSS/JS source
  const updateDoc = useCallback(
    (updatedDoc: MotionGraphicsDocument, isCommit: boolean = true) => {
      // Always guarantee baseline is preserved across all updates
      const docToCompile: MotionGraphicsDocument = {
        ...updatedDoc,
        baseline: updatedDoc.baseline || baseline,
      };

      const compiled = compileMotionGraphicsDocument(docToCompile);
      const syncedDoc: MotionGraphicsDocument = {
        ...docToCompile,
        compiledHtml: compiled.fullDocument,
        compiledCss: compiled.css,
        compiledJs: compiled.js,
      };

      const mergedDeletedIds = Array.from(
        new Set([
          ...(item.metadata?.userDeletedElementIds || []),
          ...(syncedDoc.metadata?.userDeletedElementIds || []),
        ])
      );

      const nextMetadata =
        item.metadata?.isCodeAuthored && item.metadata?.source
          ? {
              ...item.metadata,
              motionGraphicsBaseline: syncedDoc.baseline,
              ...(mergedDeletedIds.length > 0 ? { userDeletedElementIds: mergedDeletedIds } : {}),
              source: {
                html: compiled.html,
                css: compiled.css,
                js: compiled.js,
                fullDocument: compiled.fullDocument,
              },
            }
          : {
              ...(item.metadata || {}),
              motionGraphicsBaseline: syncedDoc.baseline,
              ...(mergedDeletedIds.length > 0 ? { userDeletedElementIds: mergedDeletedIds } : {}),
            };

      onUpdateItem(
        {
          ...item,
          duration: syncedDoc.duration,
          motionGraphics: syncedDoc,
          metadata: nextMetadata,
        },
        isCommit
      );
    },
    [item, baseline, onUpdateItem]
  );

  const updateElement = useCallback(
    (
      elementId: string,
      updates: Partial<MotionElement>,
      isCommit: boolean = true,
      options?: { skipStamp?: boolean }
    ) => {
      const updatedElements = doc.elements.map((el) => {
        if (el.id !== elementId) return el;
        const nextEl: MotionElement = { ...el, ...updates };
        if (options?.skipStamp) return nextEl;

        const explicitKeys = Object.keys(updates).filter(
          (k) =>
            (updates as Record<string, unknown>)[k] !== undefined &&
            k !== 'ownership' &&
            k !== 'userModifiedFields' &&
            k !== 'pendingAiSuggestions' &&
            k !== 'generationSessionId' &&
            k !== 'aiSourceRevision'
        );
        const diffedKeys = diffModifiedFields(el, nextEl);
        const fieldsToStamp = Array.from(new Set([...diffedKeys, ...explicitKeys]));
        return fieldsToStamp.length > 0
          ? stampUserModifiedFields(nextEl, fieldsToStamp)
          : nextEl;
      });

      updateDoc(
        {
          ...doc,
          elements: updatedElements,
        },
        isCommit
      );
    },
    [doc, updateDoc]
  );

  const handleResolveElementSuggestion = useCallback(
    (elementId: string, field: string, decision: 'accept' | 'keep') => {
      const updatedElements = doc.elements.map((el) =>
        el.id === elementId ? resolvePendingAiSuggestion(el, field, decision) : el
      );
      updateDoc(
        {
          ...doc,
          elements: updatedElements,
        },
        true
      );
      toast.success(
        decision === 'accept'
          ? 'تم قبول اقتراح الذكاء الاصطناعي وتحديث العنصر'
          : 'تم الإبقاء على تعديلك وتجاهل اقتراح الذكاء'
      );
    },
    [doc, updateDoc]
  );

  const handleResolveAllElementSuggestions = useCallback(
    (elementId: string, decision: 'accept' | 'keep') => {
      const updatedElements = doc.elements.map((el) =>
        el.id === elementId ? resolveAllPendingAiSuggestions(el, decision) : el
      );
      updateDoc(
        {
          ...doc,
          elements: updatedElements,
        },
        true
      );
      toast.success(
        decision === 'accept'
          ? 'تم قبول جميع اقتراحات الذكاء الاصطناعي لهذا العنصر'
          : 'تم الإبقاء على جميع تعديلاتك لهذا العنصر'
      );
    },
    [doc, updateDoc]
  );

  const handleResolveItemSuggestion = useCallback(
    (field: string, decision: 'accept' | 'keep') => {
      const resolvedItem = resolvePendingAiSuggestion(item, field, decision);
      onUpdateItem(resolvedItem, true);
      toast.success(
        decision === 'accept'
          ? 'تم قبول اقتراح الذكاء الاصطناعي للمشهد'
          : 'تم الإبقاء على تعديلك للمشهد'
      );
    },
    [item, onUpdateItem]
  );

  const itemPendingSuggestions = useMemo(() => getPendingAiSuggestions(item), [item]);
  const selectedElementPendingSuggestions = useMemo(
    () => (selectedElement ? getPendingAiSuggestions(selectedElement) : {}),
    [selectedElement]
  );

  // Determine if selected element has a text-based capability
  const isTextElement = useMemo(() => {
    if (!selectedElement) return false;
    if (selectedElement.type === 'text' || selectedElement.type === 'badge' || selectedElement.type === 'counter') {
      return true;
    }
    if (typeof selectedElement.text === 'string' && selectedElement.text.trim().length > 0) {
      return true;
    }
    if (
      selectedElement.type === 'card' &&
      typeof selectedElement.content === 'string' &&
      !selectedElement.content.startsWith('/') &&
      !selectedElement.content.startsWith('http') &&
      !selectedElement.content.startsWith('blob:') &&
      !selectedElement.content.startsWith('data:')
    ) {
      return true;
    }
    return false;
  }, [selectedElement]);

  // Handle continuous text editing with real-time preview and debounced history commit
  const handleTextChange = (newText: string) => {
    if (!selectedElement) return;

    // 1. Immediate visual update in Canvas and HTML previews (isCommit = false, no history flooding)
    updateElement(
      selectedElement.id,
      {
        text: newText,
        content: newText,
      },
      false
    );

    // 2. Debounce commit to history after 600ms pause in typing
    if (textCommitTimerRef.current) {
      clearTimeout(textCommitTimerRef.current);
    }
    textCommitTimerRef.current = setTimeout(() => {
      updateElement(
        selectedElement.id,
        {
          text: newText,
          content: newText,
        },
        true
      );
    }, 600);
  };

  const handleTextBlur = (finalText: string) => {
    if (!selectedElement) return;
    if (textCommitTimerRef.current) {
      clearTimeout(textCommitTimerRef.current);
      textCommitTimerRef.current = null;
    }
    // Commit to history on blur
    updateElement(
      selectedElement.id,
      {
        text: finalText,
        content: finalText,
      },
      true
    );
  };

  // ==========================================
  // RESET OPERATIONS (Phase 7D.5.3)
  // ==========================================

  // A. Reset Selected Property Group
  const handleResetProperty = (
    group: 'position' | 'size' | 'text' | 'typography' | 'appearance' | 'timing' | 'animation' | 'media'
  ) => {
    if (!selectedElement) return;
    const baselineEl = baseline.elements.find((b) => b.id === selectedElement.id);
    if (!baselineEl) {
      toast.error('لا توجد نسخة أصلية محفوظة لهذا العنصر');
      return;
    }

    switch (group) {
      case 'position':
        updateElement(selectedElement.id, { x: baselineEl.x, y: baselineEl.y }, true);
        toast.success('تمت استعادة الموضع الأصلي! 📍');
        break;
      case 'size':
        updateElement(
          selectedElement.id,
          {
            width: baselineEl.width,
            height: baselineEl.height,
            scale: baselineEl.scale ?? 1,
            scaleX: baselineEl.scaleX,
            scaleY: baselineEl.scaleY,
            rotation: baselineEl.rotation ?? 0,
          },
          true
        );
        toast.success('تمت استعادة الأبعاد والحجم الأصلي! 📐');
        break;
      case 'text':
        updateElement(
          selectedElement.id,
          {
            content: baselineEl.content,
            text: baselineEl.text,
          },
          true
        );
        toast.success('تمت استعادة النص الأصلي! ✍️');
        break;
      case 'typography':
        updateElement(
          selectedElement.id,
          {
            fontSize: baselineEl.fontSize,
            fontWeight: baselineEl.fontWeight,
            fontFamily: baselineEl.fontFamily,
            textColor: baselineEl.textColor,
            color: baselineEl.color,
            textAlign: baselineEl.textAlign,
            direction: baselineEl.direction,
            letterSpacing: baselineEl.letterSpacing,
            lineHeight: baselineEl.lineHeight,
            textShadow: baselineEl.textShadow,
          },
          true
        );
        toast.success('تمت استعادة تنسيق الخط الأصلي! 🔤');
        break;
      case 'appearance':
        updateElement(
          selectedElement.id,
          {
            backgroundColor: baselineEl.backgroundColor,
            fillColor: baselineEl.fillColor,
            strokeColor: baselineEl.strokeColor,
            strokeWidth: baselineEl.strokeWidth,
            borderColor: baselineEl.borderColor,
            borderWidth: baselineEl.borderWidth,
            borderRadius: baselineEl.borderRadius,
            boxShadow: baselineEl.boxShadow,
            opacity: baselineEl.opacity ?? 1,
            glowColor: baselineEl.glowColor,
            glowBlur: baselineEl.glowBlur,
          },
          true
        );
        toast.success('تمت استعادة المظهر والألوان الأصلية! 🎨');
        break;
      case 'timing':
        updateElement(
          selectedElement.id,
          {
            startTime: baselineEl.startTime ?? 0,
            duration: baselineEl.duration ?? (baseline.duration || 10),
          },
          true
        );
        toast.success('تمت استعادة التوقيت الأصلي! ⏱️');
        break;
      case 'animation':
        updateElement(
          selectedElement.id,
          {
            keyframes: baselineEl.keyframes ? JSON.parse(JSON.stringify(baselineEl.keyframes)) : [],
            animations: baselineEl.animations ? JSON.parse(JSON.stringify(baselineEl.animations)) : [],
            animation: baselineEl.animation ? JSON.parse(JSON.stringify(baselineEl.animation)) : undefined,
            transformAnimation: baselineEl.transformAnimation
              ? JSON.parse(JSON.stringify(baselineEl.transformAnimation))
              : undefined,
          },
          true
        );
        toast.success('تمت استعادة الحركة الأصلية! 🎬');
        break;
      case 'media':
        updateElement(
          selectedElement.id,
          {
            content: baselineEl.content,
            mediaUrl: baselineEl.mediaUrl,
            src: baselineEl.src,
            url: baselineEl.url,
            mediaFit: baselineEl.mediaFit,
            objectFit: baselineEl.objectFit,
            crop: baselineEl.crop,
          },
          true
        );
        toast.success('تمت استعادة الوسائط الأصلية! 🖼️');
        break;
    }
  };

  // B. Reset Entire Selected Element
  const handleResetElement = (elementId: string) => {
    const baselineEl = baseline.elements.find((b) => b.id === elementId);
    if (!baselineEl) {
      toast.error('لا توجد نسخة أصلية محفوظة لهذا العنصر');
      return;
    }

    const restoredElements = doc.elements.map((el) => {
      if (el.id !== elementId) return el;
      return {
        ...JSON.parse(JSON.stringify(baselineEl)),
        id: elementId, // Strictly preserve stable element ID
      };
    });

    updateDoc(
      {
        ...doc,
        elements: restoredElements,
      },
      true
    );
    toast.success('تمت إعادة ضبط العنصر لحالته الأصلية بالكامل! 🔄');
  };

  // C. Reset Entire Motion Graphics Scene
  const handleResetScene = () => {
    if (!baseline || !baseline.elements || baseline.elements.length === 0) {
      toast.error('لا توجد نسخة أصلية موثقة للمشهد');
      return;
    }

    const restoredDoc: MotionGraphicsDocument = {
      ...doc,
      elements: JSON.parse(JSON.stringify(baseline.elements)),
      backgroundColor: baseline.backgroundColor,
      backgroundGradient: baseline.backgroundGradient,
      backgroundMediaUrl: baseline.backgroundMediaUrl,
      backgroundType: baseline.backgroundType,
      backgroundAnimation: baseline.backgroundAnimation,
      backgroundMediaFit: baseline.backgroundMediaFit,
      duration: baseline.duration ?? doc.duration,
      baseline: baseline, // Baseline remains preserved
    };

    updateDoc(restoredDoc, true);
    setShowResetSceneModal(false);
    toast.success('تمت استعادة المشهد بالكامل إلى حالته الأصلية المولدة! 🎬');
  };

  // Upload Asset via /api/upload
  const handleUploadImage = async (e: React.ChangeEvent<HTMLInputElement>, target: 'element' | 'background') => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploading(true);
    const toastId = toast.loading('جاري رفع الصورة...');
    try {
      const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
      const data = await uploadFileDirectToWasabi({
        file,
        projectId: projectId || 'temp',
        token,
      });
      if (!data?.url) throw new Error('فشل رفع الصورة إلى الخادم');
      const uploadedUrl = data.url;

      if (target === 'element' && selectedElement) {
        updateElement(
          selectedElement.id,
          {
            content: uploadedUrl,
            mediaUrl: uploadedUrl,
            src: uploadedUrl,
          },
          true
        );
        toast.success('تم استبدال صورة العنصر بنجاح! 🖼️', { id: toastId });
      } else if (target === 'background') {
        updateDoc(
          {
            ...doc,
            backgroundType: 'image',
            backgroundMediaUrl: uploadedUrl,
          },
          true
        );
        toast.success('تم تعيين صورة الخلفية بنجاح! 🎨', { id: toastId });
      }
    } catch (err: any) {
      console.error('Upload error:', err);
      toast.error(err.message || 'حدث خطأ أثناء رفع الصورة', { id: toastId });
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
      if (bgFileInputRef.current) bgFileInputRef.current.value = '';
    }
  };

  // Available Project and Built-in Assets
  const availableImages = useMemo(() => {
    const assets: Array<{ url: string; name?: string }> = [];
    if (Array.isArray(projectAssets)) {
      projectAssets.forEach((a) => {
        if (a?.url && (a.type === 'image' || /\.(png|jpe?g|webp|svg|gif)$/i.test(a.url))) {
          assets.push({ url: a.url, name: a.name || 'صورة من المشروع' });
        }
      });
    }
    assets.push({ url: '/feature.png', name: 'واجهة معجم ستوديو (افتراضي)' });
    return assets;
  }, [projectAssets]);

  const handleAddElement = (type: MotionElement['type']) => {
    const newId = `${type}_${Date.now().toString(36).slice(-4)}`;
    let g: 'background' | 'media' | 'typography' | 'diagram' | 'transitions' = 'typography';
    if (type === 'image' || type === 'video') g = 'media';
    else if (type === 'card' || type === 'region') g = 'diagram';

    const newEl: MotionElement = {
      id: newId,
      name: `عنصر ${type} جديد`,
      type,
      groupId: g,
      x: 960,
      y: 540,
      width: type === 'text' ? 600 : type === 'badge' ? 240 : 400,
      height: type === 'text' ? 120 : type === 'badge' ? 56 : 300,
      startTime: 0,
      duration: doc.duration || 10,
      content: type === 'text' ? 'نص جديد قابل للتعديل' : type === 'counter' ? '100' : type === 'image' ? '/feature.png' : '',
      text: type === 'text' ? 'نص جديد قابل للتعديل' : undefined,
      textColor: '#FFFFFF',
      fontSize: type === 'badge' ? 20 : 36,
      backgroundColor: type === 'card' ? 'rgba(15,23,42,0.85)' : type === 'badge' ? 'rgba(0,180,216,0.2)' : undefined,
      borderRadius: type === 'card' ? 24 : type === 'badge' ? 999 : 0,
      zIndex: doc.elements.length + 1,
      ownership: 'user',
    };

    // Capture newly added element in baseline so it can be reset to its added initial state
    const nextBaselineElements = [...(baseline.elements || []), JSON.parse(JSON.stringify(newEl))];

    updateDoc(
      {
        ...doc,
        elements: [...doc.elements, newEl],
        baseline: {
          ...baseline,
          elements: nextBaselineElements,
        },
      },
      true
    );
    setSelectedElementId(newId);
  };

  const handleDeleteElement = (id: string) => {
    const tombstonedDoc = markAiElementDeleted(doc, id);
    updateDoc(tombstonedDoc, true);
    if (selectedElementId === id) {
      setSelectedElementId(tombstonedDoc.elements[0]?.id || null);
    }
  };

  const handleDuplicateElement = (el: MotionElement) => {
    const newId = `${el.id}_copy_${Date.now().toString(36).slice(-4)}`;
    const cloned: MotionElement = {
      ...JSON.parse(JSON.stringify(el)),
      id: newId,
      name: `${el.name || el.id} (نسخة)`,
      x: (el.x ?? 0) + 30,
      y: (el.y ?? 0) + 30,
      zIndex: (el.zIndex ?? 1) + 1,
      ownership: 'user',
      pendingAiSuggestions: undefined,
    };

    // Duplicate's reset state is its own duplicated initial state
    const nextBaselineElements = [...(baseline.elements || []), JSON.parse(JSON.stringify(cloned))];

    updateDoc(
      {
        ...doc,
        elements: [...doc.elements, cloned],
        baseline: {
          ...baseline,
          elements: nextBaselineElements,
        },
      },
      true
    );
    setSelectedElementId(newId);
  };

  // Alignment helpers
  const alignElement = (direction: 'center-h' | 'center-v' | 'left' | 'right' | 'top' | 'bottom') => {
    if (!selectedElement) return;
    const docW = doc.width || 1920;
    const docH = doc.height || 1080;
    const w = selectedElement.width || 200;
    const h = selectedElement.height || 100;

    switch (direction) {
      case 'center-h':
        updateElement(selectedElement.id, { x: Math.round((docW - w) / 2) }, true);
        break;
      case 'center-v':
        updateElement(selectedElement.id, { y: Math.round((docH - h) / 2) }, true);
        break;
      case 'left':
        updateElement(selectedElement.id, { x: 80 }, true);
        break;
      case 'right':
        updateElement(selectedElement.id, { x: docW - w - 80 }, true);
        break;
      case 'top':
        updateElement(selectedElement.id, { y: 60 }, true);
        break;
      case 'bottom':
        updateElement(selectedElement.id, { y: docH - h - 60 }, true);
        break;
    }
  };

  // Filter elements by selected group
  const filteredElements = useMemo(() => {
    if (selectedGroupFilter === 'all') return doc.elements;
    return doc.elements.filter((el) => {
      let g = el.groupId;
      if (!g) {
        if (el.id.startsWith('bg-')) g = 'background';
        else if (el.type === 'image' || el.type === 'video' || el.role === 'main_footage') g = 'media';
        else if (el.id.includes('diagram')) g = 'diagram';
        else if (el.id.includes('divider') || el.id.includes('outro')) g = 'transitions';
        else g = 'typography';
      }
      return g === selectedGroupFilter;
    });
  }, [doc.elements, selectedGroupFilter]);

  // Keyframe handler
  const handleAddKeyframeAtPlayhead = () => {
    if (!selectedElement) return;
    const kfs = selectedElement.keyframes ? [...selectedElement.keyframes] : [];
    const newKf: MotionKeyframe = {
      id: `kf_${Date.now().toString(36)}`,
      time: Number(currentTime.toFixed(2)),
      properties: {
        x: selectedElement.x,
        y: selectedElement.y,
        width: selectedElement.width,
        height: selectedElement.height,
        scale: selectedElement.scale ?? 1,
        rotation: selectedElement.rotation ?? 0,
        opacity: selectedElement.opacity ?? 1,
      },
      easing: 'easeInOutQuad',
    };
    const existingIdx = kfs.findIndex((k) => Math.abs(k.time - newKf.time) < 0.05);
    if (existingIdx >= 0) {
      kfs[existingIdx] = newKf;
    } else {
      kfs.push(newKf);
      kfs.sort((a, b) => a.time - b.time);
    }
    updateElement(selectedElement.id, { keyframes: kfs }, true);
  };

  const handleDeleteKeyframe = (kfId: string) => {
    if (!selectedElement?.keyframes) return;
    const kfs = selectedElement.keyframes.filter((k) => k.id !== kfId);
    updateElement(selectedElement.id, { keyframes: kfs }, true);
  };

  return (
    <div className="flex flex-col space-y-3.5 text-xs text-white/80 p-3 select-none">
      {/* Hidden File Inputs for Direct Uploads */}
      <input
        type="file"
        ref={fileInputRef}
        onChange={(e) => handleUploadImage(e, 'element')}
        accept="image/*"
        className="hidden"
      />
      <input
        type="file"
        ref={bgFileInputRef}
        onChange={(e) => handleUploadImage(e, 'background')}
        accept="image/*"
        className="hidden"
      />

      {/* Confirmation Dialog: Reset Entire Scene */}
      {showResetSceneModal && (
        <div className="p-3 bg-red-950/40 border border-red-500/40 rounded-xl space-y-2 animate-in fade-in duration-200">
          <div className="flex items-center gap-2 text-red-300 font-bold text-xs">
            <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
            <span>إعادة ضبط المشهد بالكامل (Reset Scene)</span>
          </div>
          <p className="text-[11px] text-white/80 leading-relaxed">
            هل أنت متأكد من رغبتك في إعادة ضبط المشهد؟ سيتم استرجاع كافة العناصر والتوقيتات والخلفية والميديا الأصلية، وإلغاء جميع التعديلات التي أجريتها. يمكنك التراجع عن هذا الإجراء بواسطة زر التراجع (Undo).
          </p>
          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              onClick={() => setShowResetSceneModal(false)}
              className="px-3 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white text-[11px] transition-colors"
            >
              إلغاء
            </button>
            <button
              onClick={handleResetScene}
              className="px-3 py-1 rounded-lg bg-red-600 hover:bg-red-500 text-white font-bold text-[11px] flex items-center gap-1.5 transition-colors shadow-sm"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>تأكيد إعادة الضبط</span>
            </button>
          </div>
        </div>
      )}

      {/* Header with Undo/Redo, Reset Scene and AI Creator Trigger */}
      <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-[#00B4D8]" />
          <span className="font-bold text-white text-sm">محرر الموشن جرافيك والمجموعات</span>
        </div>

        <div className="flex items-center gap-1.5">
          {/* AI Scene Creator Modal Trigger (Phase 7E) */}
          <button
            onClick={() => setShowAiModal(true)}
            className="px-2.5 py-1 rounded-lg bg-gradient-to-r from-[#00B4D8]/20 to-[#00A6FB]/20 hover:from-[#00B4D8]/30 hover:to-[#00A6FB]/30 text-[#00B4D8] border border-[#00B4D8]/40 text-[10px] font-bold flex items-center gap-1.5 transition-colors shadow-sm"
            title="إنشاء مشهد موشن جرافيك جديد بالذكاء الاصطناعي (HTML/CSS/JS)"
          >
            <Wand2 className="w-3 h-3 text-amber-300" />
            <span>توليد بالذكاء الاصطناعي</span>
          </button>

          {/* Quick Undo / Redo */}
          {onUndo && (
            <button
              onClick={onUndo}
              disabled={!canUndo}
              className="p-1.5 rounded-lg bg-white/5 hover:bg-white/15 text-white disabled:opacity-30 disabled:hover:bg-transparent transition-colors"
              title="تراجع (Ctrl+Z)"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
          )}
          {onRedo && (
            <button
              onClick={onRedo}
              disabled={!canRedo}
              className="p-1.5 rounded-lg bg-white/5 hover:bg-white/15 text-white disabled:opacity-30 disabled:hover:bg-transparent transition-colors"
              title="إعادة (Ctrl+Y)"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
          )}

          {/* Reset Entire Scene Button */}
          <button
            onClick={() => setShowResetSceneModal(true)}
            className="px-2 py-1 rounded-lg bg-red-500/10 hover:bg-red-500/20 text-red-400 hover:text-red-300 border border-red-500/20 text-[10px] font-medium flex items-center gap-1 transition-colors"
            title="إعادة ضبط المشهد بالكامل لحالته المولدة الأصلية"
          >
            <RotateCcw className="w-3 h-3" />
            <span>إعادة ضبط</span>
          </button>

          <span className="text-[10px] uppercase font-mono px-2 py-0.5 rounded bg-[#00B4D8]/20 text-[#00B4D8] border border-[#00B4D8]/30">
            {doc.elements.length} عناصر
          </span>
        </div>
      </div>

      {/* Dedicated Scene Background Suite */}
      <div className="space-y-2.5 bg-white/[0.03] p-3 rounded-xl border border-white/5">
        <div className="flex items-center justify-between text-[11px] font-semibold text-white/90">
          <div className="flex items-center gap-1.5">
            <Palette className="w-3.5 h-3.5 text-[#00B4D8]" />
            <span>خلفية المشهد العامة (Scene Background)</span>
          </div>
          <span className="text-[10px] text-white/40 font-mono">{doc.duration}s</span>
        </div>

        {/* Background Type Toggle */}
        <div className="grid grid-cols-3 gap-1 bg-black/40 p-1 rounded-lg border border-white/5 text-[10px]">
          <button
            onClick={() => updateDoc({ ...doc, backgroundType: 'solid' }, true)}
            className={`py-1 rounded font-medium transition-colors ${
              doc.backgroundType === 'solid' || (!doc.backgroundType && !doc.backgroundGradient)
                ? 'bg-[#00B4D8] text-black font-bold'
                : 'text-white/60 hover:text-white'
            }`}
          >
            لون مصمت
          </button>
          <button
            onClick={() => updateDoc({ ...doc, backgroundType: 'gradient' }, true)}
            className={`py-1 rounded font-medium transition-colors ${
              doc.backgroundType === 'gradient' || (!doc.backgroundType && doc.backgroundGradient)
                ? 'bg-[#00B4D8] text-black font-bold'
                : 'text-white/60 hover:text-white'
            }`}
          >
            تدرج لوني
          </button>
          <button
            onClick={() => updateDoc({ ...doc, backgroundType: 'image' }, true)}
            className={`py-1 rounded font-medium transition-colors ${
              doc.backgroundType === 'image'
                ? 'bg-[#00B4D8] text-black font-bold'
                : 'text-white/60 hover:text-white'
            }`}
          >
            صورة خلفية
          </button>
        </div>

        {/* Solid Color Picker */}
        {(doc.backgroundType === 'solid' || (!doc.backgroundType && !doc.backgroundGradient)) && (
          <div className="grid grid-cols-2 gap-2 pt-1">
            <div>
              <label className="text-[10px] text-white/50 block mb-1">لون الخلفية</label>
              <input
                type="color"
                value={doc.backgroundColor || '#070D18'}
                onChange={(e) => updateDoc({ ...doc, backgroundColor: e.target.value }, true)}
                className="w-full h-8 bg-transparent border border-white/10 rounded-lg cursor-pointer"
              />
            </div>
            <div>
              <label className="text-[10px] text-white/50 block mb-1">كود اللون</label>
              <input
                type="text"
                value={doc.backgroundColor || '#070D18'}
                onChange={(e) => updateDoc({ ...doc, backgroundColor: e.target.value }, false)}
                onBlur={(e) => updateDoc({ ...doc, backgroundColor: e.target.value }, true)}
                className="w-full bg-black/40 border border-white/10 rounded-lg px-2 py-1 text-white font-mono text-[11px] focus:outline-none focus:border-[#00B4D8]"
              />
            </div>
          </div>
        )}

        {/* Gradient Presets */}
        {(doc.backgroundType === 'gradient' || (!doc.backgroundType && doc.backgroundGradient)) && (
          <div className="space-y-1.5 pt-1">
            <label className="text-[10px] text-white/50 block">قوالب التدرجات اللونية الفاخرة</label>
            <div className="grid grid-cols-1 gap-1.5 max-h-36 overflow-y-auto">
              {GRADIENT_PRESETS.map((preset, idx) => (
                <button
                  key={idx}
                  onClick={() =>
                    updateDoc(
                      {
                        ...doc,
                        backgroundType: 'gradient',
                        backgroundGradient: preset.gradient,
                      },
                      true
                    )
                  }
                  className={`flex items-center gap-2 p-1.5 rounded-lg border text-right transition-all ${
                    doc.backgroundGradient === preset.gradient
                      ? 'border-[#00B4D8] bg-[#00B4D8]/10 text-white'
                      : 'border-white/5 bg-black/20 text-white/70 hover:bg-white/5'
                  }`}
                >
                  <span
                    className="w-4 h-4 rounded-full border border-white/20 shrink-0"
                    style={{ background: preset.gradient }}
                  />
                  <span className="text-[10px] font-medium truncate">{preset.name}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Background Image Suite */}
        {doc.backgroundType === 'image' && (
          <div className="space-y-2 pt-1">
            <div className="flex items-center gap-2">
              <button
                onClick={() => bgFileInputRef.current?.click()}
                disabled={isUploading}
                className="flex-1 py-1.5 px-3 rounded-lg bg-[#00B4D8] text-black font-bold flex items-center justify-center gap-1.5 hover:bg-[#38BDF8] transition-colors"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>رفع صورة للخلفية</span>
              </button>
              <button
                onClick={() => setShowBgAssetPicker(!showBgAssetPicker)}
                className="py-1.5 px-3 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center gap-1.5 transition-colors"
                title="اختيار من مكتبة المشروع"
              >
                <FolderOpen className="w-3.5 h-3.5" />
                <span>المكتبة</span>
              </button>
            </div>

            {/* Background Asset Picker Drawer */}
            {showBgAssetPicker && (
              <div className="p-2 bg-black/50 border border-white/10 rounded-lg max-h-36 overflow-y-auto grid grid-cols-3 gap-1.5">
                {availableImages.map((img, i) => (
                  <div
                    key={i}
                    onClick={() => {
                      updateDoc({ ...doc, backgroundType: 'image', backgroundMediaUrl: img.url }, true);
                      setShowBgAssetPicker(false);
                    }}
                    className="cursor-pointer group relative rounded border border-white/10 overflow-hidden hover:border-[#00B4D8]"
                  >
                    <img src={img.url} alt="" className="w-full h-12 object-cover" />
                    <span className="text-[8px] bg-black/70 truncate block px-1 py-0.5 text-white/80">
                      {img.name}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {/* Background Image Fit & Motion */}
            <div className="grid grid-cols-2 gap-2 pt-1">
              <div>
                <label className="text-[10px] text-white/50 block mb-1">نمط الملاءمة</label>
                <select
                  value={doc.backgroundMediaFit || 'cover'}
                  onChange={(e) => updateDoc({ ...doc, backgroundMediaFit: e.target.value as any }, true)}
                  className="w-full bg-black/40 border border-white/10 rounded-lg px-2 py-1 text-white focus:outline-none focus:border-[#00B4D8]"
                >
                  <option value="cover">Cover (ملء الشاشة)</option>
                  <option value="contain">Contain (احتواء كامل)</option>
                </select>
              </div>
              <div>
                <label className="text-[10px] text-white/50 block mb-1">حركة الخلفية الهادئة</label>
                <select
                  value={doc.backgroundAnimation || 'none'}
                  onChange={(e) => updateDoc({ ...doc, backgroundAnimation: e.target.value as any }, true)}
                  className="w-full bg-black/40 border border-white/10 rounded-lg px-2 py-1 text-white focus:outline-none focus:border-[#00B4D8]"
                >
                  <option value="none">بدون حركة</option>
                  <option value="subtle-zoom">تكبير بطيء (Ken Burns)</option>
                  <option value="pulse">نبض هادئ (Pulse Glow)</option>
                  <option value="pan-left">تحريك لليسار (Pan Left)</option>
                </select>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Logical Group Filter Tabs & Add Menu */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <label className="text-[11px] font-semibold text-white/90 flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-[#00B4D8]" />
            <span>عناصر المشهد والمجموعات ({doc.elements.length})</span>
          </label>

          {/* Quick Add Element Dropdown */}
          <div className="flex items-center gap-1">
            <button
              onClick={() => handleAddElement('text')}
              className="px-1.5 py-0.5 rounded bg-white/5 hover:bg-[#00B4D8] hover:text-black text-[10px] transition-colors"
              title="+ نص"
            >
              + نص
            </button>
            <button
              onClick={() => handleAddElement('card')}
              className="px-1.5 py-0.5 rounded bg-white/5 hover:bg-sky-500 hover:text-white text-[10px] transition-colors"
              title="+ بطاقة"
            >
              + بطاقة
            </button>
            <button
              onClick={() => handleAddElement('image')}
              className="px-1.5 py-0.5 rounded bg-white/5 hover:bg-emerald-500 hover:text-black text-[10px] transition-colors"
              title="+ ميديا"
            >
              + ميديا
            </button>
            <button
              onClick={() => handleAddElement('counter')}
              className="px-1.5 py-0.5 rounded bg-white/5 hover:bg-amber-500 hover:text-black text-[10px] transition-colors"
              title="+ عداد"
            >
              + عداد
            </button>
          </div>
        </div>

        {/* Group Filter Chips */}
        <div className="flex items-center gap-1 overflow-x-auto pb-1 text-[10px] custom-scrollbar">
          {[
            { id: 'all', label: 'الكل' },
            { id: 'background', label: '🎨 الخلفية' },
            { id: 'media', label: '🖼️ الوسائط' },
            { id: 'typography', label: '✍️ النصوص' },
            { id: 'diagram', label: '📊 المخطط' },
            { id: 'transitions', label: '⚡ الانتقالات' },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setSelectedGroupFilter(tab.id)}
              className={`px-2 py-0.5 rounded-full shrink-0 transition-colors ${
                selectedGroupFilter === tab.id
                  ? 'bg-[#00B4D8] text-black font-bold'
                  : 'bg-white/5 text-white/60 hover:bg-white/10'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Element Selection Chips */}
        <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto p-1 bg-black/20 rounded-lg border border-white/5">
          {filteredElements.map((el) => {
            const isSelected = el.id === selectedElement?.id;
            const hasPending = hasPendingAiSuggestions(el);
            return (
              <button
                key={el.id}
                onClick={() => setSelectedElementId(el.id)}
                className={`px-2 py-1 rounded text-[10px] font-medium transition-all flex items-center gap-1.5 ${
                  isSelected
                    ? 'bg-[#00B4D8] text-black font-semibold shadow-sm'
                    : 'bg-white/5 text-white/60 hover:text-white hover:bg-white/10'
                }`}
              >
                {el.type === 'text' && <Type className="w-3 h-3" />}
                {el.type === 'image' && <ImageIcon className="w-3 h-3 text-emerald-400" />}
                {el.type === 'counter' && <Hash className="w-3 h-3 text-amber-400" />}
                {el.type === 'card' && <Sliders className="w-3 h-3 text-sky-400" />}
                <span className="truncate max-w-[85px]">{el.name || el.id}</span>
                {hasPending && (
                  <span
                    className="w-2 h-2 rounded-full bg-amber-400 shrink-0"
                    title="اقتراح ذكاء اصطناعي معلق (AI Suggestion Pending)"
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Top-Level Scene/Layer Pending AI Suggestions Banner */}
      {Object.keys(itemPendingSuggestions).length > 0 && (
        <div
          data-testid="item-pending-ai-suggestions-panel"
          className="p-2.5 bg-amber-950/35 border border-amber-500/40 rounded-xl space-y-2"
        >
          <div className="flex items-center justify-between text-[11px] font-bold text-amber-300">
            <div className="flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-amber-400" />
              <span>اقتراح ذكاء اصطناعي معلق للمشهد (AI Suggestion Pending)</span>
            </div>
            <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-200">
              {Object.keys(itemPendingSuggestions).length}
            </span>
          </div>
          <div className="space-y-1.5">
            {Object.entries(itemPendingSuggestions).map(([field, suggestion]) => (
              <div
                key={field}
                className="p-2 rounded-lg bg-black/40 border border-white/10 space-y-1.5"
              >
                <div className="flex items-center justify-between text-[10px]">
                  <span className="font-semibold text-white">{formatProtectedFieldLabel(field)}</span>
                  <span className="text-[9px] font-mono text-amber-300/80">
                    rev #{suggestion.aiSourceRevision}
                  </span>
                </div>
                <div className="text-[10px] text-white/60 space-y-0.5">
                  <div className="truncate">
                    <span className="text-white/40">تعديلك: </span>
                    <span className="text-white/90">{formatSuggestionValuePreview(getTargetFieldValue(item, field))}</span>
                  </div>
                  <div className="truncate">
                    <span className="text-amber-300/70">اقتراح الذكاء: </span>
                    <span className="text-amber-200">{formatSuggestionValuePreview(suggestion.value)}</span>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 pt-0.5">
                  <button
                    data-testid={`accept-ai-item-suggestion-${field}`}
                    onClick={() => handleResolveItemSuggestion(field, 'accept')}
                    className="flex-1 py-1 px-2 rounded bg-emerald-500/20 hover:bg-emerald-500/35 text-emerald-300 border border-emerald-500/40 text-[10px] font-bold flex items-center justify-center gap-1 transition-colors"
                  >
                    <Check className="w-3 h-3" />
                    <span>قبول الذكاء (Accept AI)</span>
                  </button>
                  <button
                    data-testid={`keep-mine-item-suggestion-${field}`}
                    onClick={() => handleResolveItemSuggestion(field, 'keep')}
                    className="flex-1 py-1 px-2 rounded bg-white/10 hover:bg-white/20 text-white border border-white/15 text-[10px] font-medium flex items-center justify-center gap-1 transition-colors"
                  >
                    <X className="w-3 h-3" />
                    <span>الإبقاء على تعديلي (Keep Mine)</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Selected Element Editing Workspace */}
      {selectedElement && (
        <div className="space-y-3 bg-white/[0.03] p-3 rounded-xl border border-white/5">
          {/* Element Header & Quick Actions */}
          <div className="flex items-center justify-between border-b border-white/5 pb-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-semibold text-white text-[12px] truncate">
                {selectedElement.name || selectedElement.id}
              </span>
              <span className="text-[9px] uppercase px-1.5 py-0.2 rounded bg-white/10 text-white/70 font-mono">
                {selectedElement.type}
              </span>
              {isElementUserProtected(selectedElement) && (
                <span
                  data-testid="element-user-protected-badge"
                  className="text-[9px] px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 shrink-0"
                  title="تعديلاتك على هذا العنصر محمية من الكتابة التلقائية بالذكاء الاصطناعي"
                >
                  محمي بتعديلك
                </span>
              )}
            </div>

            <div className="flex items-center gap-1">
              {/* Reset Selected Element Button */}
              <button
                onClick={() => handleResetElement(selectedElement.id)}
                className="px-2 py-1 rounded-lg bg-white/5 hover:bg-amber-500/20 text-amber-400 hover:text-amber-300 border border-amber-500/20 text-[10px] font-medium flex items-center gap-1 transition-colors"
                title="إعادة ضبط العنصر (Reset Element) لحالته الأصلية"
              >
                <RotateCcw className="w-3 h-3" />
                <span>إعادة ضبط العنصر</span>
              </button>

              <button
                onClick={() => updateElement(selectedElement.id, { hidden: !selectedElement.hidden }, true)}
                className="p-1 rounded hover:bg-white/10 text-white/60 hover:text-white"
                title={selectedElement.hidden ? 'إظهار' : 'إخفاء'}
              >
                {selectedElement.hidden ? <EyeOff className="w-3.5 h-3.5 text-red-400" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
              <button
                onClick={() => updateElement(selectedElement.id, { isLocked: !selectedElement.isLocked }, true)}
                className="p-1 rounded hover:bg-white/10 text-white/60 hover:text-white"
                title={selectedElement.isLocked ? 'إلغاء القفل' : 'قفل'}
              >
                {selectedElement.isLocked ? <Lock className="w-3.5 h-3.5 text-amber-400" /> : <Unlock className="w-3.5 h-3.5" />}
              </button>
              <button
                onClick={() => handleDuplicateElement(selectedElement)}
                className="p-1 rounded hover:bg-white/10 text-white/60 hover:text-white"
                title="تكرار العنصر"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => handleDeleteElement(selectedElement.id)}
                className="p-1 rounded hover:bg-red-500/20 text-red-400 hover:text-red-300"
                title="حذف العنصر"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Non-Blocking AI Suggestion Pending Panel (Accept AI / Keep Mine) */}
          {Object.keys(selectedElementPendingSuggestions).length > 0 && (
            <div
              data-testid="pending-ai-suggestions-panel"
              className="p-2.5 bg-amber-950/35 border border-amber-500/40 rounded-xl space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-amber-300">
                  <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span>اقتراح ذكاء اصطناعي معلق (AI Suggestion Pending)</span>
                </div>
                {Object.keys(selectedElementPendingSuggestions).length > 1 && (
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      data-testid="accept-all-ai-suggestions"
                      onClick={() => handleResolveAllElementSuggestions(selectedElement.id, 'accept')}
                      className="px-1.5 py-0.5 rounded bg-emerald-500/20 hover:bg-emerald-500/35 text-emerald-300 text-[9px] font-bold"
                    >
                      قبول الكل
                    </button>
                    <button
                      data-testid="keep-all-mine-suggestions"
                      onClick={() => handleResolveAllElementSuggestions(selectedElement.id, 'keep')}
                      className="px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20 text-white/80 text-[9px]"
                    >
                      إبقاء تعديلاتي
                    </button>
                  </div>
                )}
              </div>

              <p className="text-[10px] text-amber-200/75 leading-relaxed">
                أنت عدّلت هذا العنصر يدوياً، لذلك تم تأجيل تحديث الذكاء الاصطناعي لحماية تعديلك. اختر قبول اقتراح الذكاء أو الإبقاء على تعديلك.
              </p>

              <div className="space-y-1.5">
                {Object.entries(selectedElementPendingSuggestions).map(([field, suggestion]) => (
                  <div
                    key={field}
                    className="p-2 rounded-lg bg-black/45 border border-white/10 space-y-1.5"
                  >
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="font-semibold text-white">
                        {formatProtectedFieldLabel(field)}
                      </span>
                      <span className="text-[9px] font-mono text-amber-300/80">
                        rev #{suggestion.aiSourceRevision}
                      </span>
                    </div>
                    <div className="text-[10px] text-white/60 space-y-0.5">
                      <div className="truncate">
                        <span className="text-white/40">تعديلك الحالي: </span>
                        <span className="text-white/90">
                          {formatSuggestionValuePreview(getTargetFieldValue(selectedElement, field))}
                        </span>
                      </div>
                      <div className="truncate">
                        <span className="text-amber-300/70">اقتراح الذكاء: </span>
                        <span className="text-amber-200">
                          {formatSuggestionValuePreview(suggestion.value)}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 pt-0.5">
                      <button
                        data-testid={`accept-ai-suggestion-${field}`}
                        onClick={() => handleResolveElementSuggestion(selectedElement.id, field, 'accept')}
                        className="flex-1 py-1 px-2 rounded bg-emerald-500/20 hover:bg-emerald-500/35 text-emerald-300 border border-emerald-500/40 text-[10px] font-bold flex items-center justify-center gap-1 transition-colors"
                      >
                        <Check className="w-3 h-3" />
                        <span>قبول الذكاء (Accept AI)</span>
                      </button>
                      <button
                        data-testid={`keep-mine-suggestion-${field}`}
                        onClick={() => handleResolveElementSuggestion(selectedElement.id, field, 'keep')}
                        className="flex-1 py-1 px-2 rounded bg-white/10 hover:bg-white/20 text-white border border-white/15 text-[10px] font-medium flex items-center justify-center gap-1 transition-colors"
                      >
                        <X className="w-3 h-3" />
                        <span>الإبقاء على تعديلي (Keep Mine)</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* DEDICATED REAL TEXT CONTENT EDITOR (Phase 7D.5.3) */}
          {isTextElement && (
            <div className="p-3 bg-white/[0.04] border border-white/10 rounded-xl space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-bold text-white flex items-center gap-1.5">
                  <Type className="w-3.5 h-3.5 text-[#00B4D8]" />
                  <span>محتوى النص (Text Content)</span>
                </label>
                <button
                  onClick={() => handleResetProperty('text')}
                  className="text-[10px] text-white/50 hover:text-[#00B4D8] flex items-center gap-1 transition-colors"
                  title="إعادة ضبط النص الأصلي"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>إعادة ضبط النص</span>
                </button>
              </div>

              <textarea
                dir="rtl"
                rows={3}
                value={selectedElement.text ?? selectedElement.content ?? ''}
                onChange={(e) => handleTextChange(e.target.value)}
                onBlur={(e) => handleTextBlur(e.target.value)}
                placeholder="أدخل النص هنا..."
                className="w-full bg-black/50 border border-white/15 rounded-lg p-2.5 text-white text-xs leading-relaxed focus:outline-none focus:border-[#00B4D8] resize-y custom-scrollbar"
                style={{
                  whiteSpace: 'pre-wrap',
                  direction: 'rtl',
                  textAlign: selectedElement.textAlign || 'right',
                }}
              />

              <div className="flex items-center justify-between text-[10px] text-white/40">
                <span>يدعم الأسطر المتعددة وتشكيل الحروف العربية</span>
                <span className="font-mono">
                  {(selectedElement.text ?? selectedElement.content ?? '').length} حرف
                </span>
              </div>
            </div>
          )}

          {/* Asset Replacement Box for Image / Media Elements */}
          {(selectedElement.type === 'image' || selectedElement.type === 'video' || selectedElement.mediaUrl || selectedElement.role === 'main_footage') && (
            <div className="p-2.5 bg-emerald-950/20 border border-emerald-500/30 rounded-xl space-y-2.5">
              <div className="flex items-center justify-between text-[11px] font-bold text-emerald-300">
                <div className="flex items-center gap-1.5">
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>استبدال الميديا / الصورة (Asset Replacement)</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => handleResetProperty('media')}
                    className="text-[10px] text-emerald-300/60 hover:text-emerald-200 flex items-center gap-1"
                    title="إعادة ضبط الوسائط الأصلية"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>إعادة ضبط</span>
                  </button>
                  <span className="text-[9px] font-mono bg-emerald-500/20 px-1.5 py-0.5 rounded text-emerald-300">
                    {selectedElement.mediaFit || 'cover'}
                  </span>
                </div>
              </div>

              {/* Preview Thumbnail */}
              <div className="flex items-center gap-2.5">
                <div className="w-16 h-12 rounded-lg bg-black/60 border border-white/10 overflow-hidden flex items-center justify-center shrink-0">
                  {selectedElement.content || selectedElement.mediaUrl || selectedElement.src ? (
                    <img
                      src={selectedElement.content || selectedElement.mediaUrl || selectedElement.src}
                      alt=""
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <Film className="w-6 h-6 text-white/30" />
                  )}
                </div>

                <div className="flex-1 space-y-1">
                  <span className="text-[10px] text-white/60 truncate block max-w-[190px]">
                    {selectedElement.content || selectedElement.mediaUrl || '/feature.png'}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => fileInputRef.current?.click()}
                      disabled={isUploading}
                      className="px-2.5 py-1 rounded bg-[#00B4D8] text-black font-bold text-[10px] flex items-center gap-1 hover:bg-[#38BDF8] transition-colors"
                    >
                      <Upload className="w-3 h-3" />
                      <span>رفع صورة</span>
                    </button>
                    <button
                      onClick={() => setShowAssetPicker(!showAssetPicker)}
                      className="px-2 py-1 rounded bg-white/10 hover:bg-white/20 text-white text-[10px] flex items-center gap-1 transition-colors"
                    >
                      <FolderOpen className="w-3 h-3" />
                      <span>من المكتبة</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Asset Library Picker Dropdown */}
              {showAssetPicker && (
                <div className="p-2 bg-black/70 border border-white/10 rounded-lg max-h-36 overflow-y-auto grid grid-cols-3 gap-1.5">
                  {availableImages.map((img, i) => (
                    <div
                      key={i}
                      onClick={() => {
                        updateElement(
                          selectedElement.id,
                          {
                            content: img.url,
                            mediaUrl: img.url,
                            src: img.url,
                          },
                          true
                        );
                        setShowAssetPicker(false);
                        toast.success('تم اختيار الصورة بنجاح!');
                      }}
                      className="cursor-pointer group relative rounded border border-white/10 overflow-hidden hover:border-[#00B4D8]"
                    >
                      <img src={img.url} alt="" className="w-full h-12 object-cover" />
                      <span className="text-[8px] bg-black/70 truncate block px-1 py-0.5 text-white/80">
                        {img.name}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {/* Fit Controls */}
              <div className="grid grid-cols-3 gap-1 bg-black/40 p-1 rounded-lg border border-white/5 text-[10px]">
                <button
                  onClick={() => updateElement(selectedElement.id, { mediaFit: 'cover' }, true)}
                  className={`py-0.5 rounded font-medium ${
                    selectedElement.mediaFit === 'cover' || !selectedElement.mediaFit
                      ? 'bg-emerald-500 text-black font-bold'
                      : 'text-white/60 hover:text-white'
                  }`}
                >
                  Cover (ملء)
                </button>
                <button
                  onClick={() => updateElement(selectedElement.id, { mediaFit: 'contain' }, true)}
                  className={`py-0.5 rounded font-medium ${
                    selectedElement.mediaFit === 'contain'
                      ? 'bg-emerald-500 text-black font-bold'
                      : 'text-white/60 hover:text-white'
                  }`}
                >
                  Contain (احتواء)
                </button>
                <button
                  onClick={() => updateElement(selectedElement.id, { mediaFit: 'fill' }, true)}
                  className={`py-0.5 rounded font-medium ${
                    selectedElement.mediaFit === 'fill'
                      ? 'bg-emerald-500 text-black font-bold'
                      : 'text-white/60 hover:text-white'
                  }`}
                >
                  Fill (تمدد)
                </button>
              </div>
            </div>
          )}

          {/* Sub-Tabs: Transform, Timing, Style, Keyframes */}
          <div className="grid grid-cols-4 gap-1 bg-black/40 p-1 rounded-lg border border-white/5 text-[10px]">
            <button
              onClick={() => setActiveTab('transform')}
              className={`py-1 rounded font-medium transition-colors ${
                activeTab === 'transform' ? 'bg-[#00B4D8] text-black font-bold' : 'text-white/60 hover:text-white'
              }`}
            >
              الأبعاد
            </button>
            <button
              onClick={() => setActiveTab('timing')}
              className={`py-1 rounded font-medium transition-colors ${
                activeTab === 'timing' ? 'bg-[#00B4D8] text-black font-bold' : 'text-white/60 hover:text-white'
              }`}
            >
              التوقيت
            </button>
            <button
              onClick={() => setActiveTab('style')}
              className={`py-1 rounded font-medium transition-colors ${
                activeTab === 'style' ? 'bg-[#00B4D8] text-black font-bold' : 'text-white/60 hover:text-white'
              }`}
            >
              المظهر
            </button>
            <button
              onClick={() => setActiveTab('keyframes')}
              className={`py-1 rounded font-medium transition-colors ${
                activeTab === 'keyframes' ? 'bg-[#00B4D8] text-black font-bold' : 'text-white/60 hover:text-white'
              }`}
            >
              الكي فريم
            </button>
          </div>

          {/* TAB 1: TRANSFORM & ALIGNMENT */}
          {activeTab === 'transform' && (
            <div className="space-y-2.5">
              {/* Quick Alignment Bar & Reset Group */}
              <div className="flex items-center justify-between bg-black/30 p-1.5 rounded-lg border border-white/5">
                <span className="text-[10px] text-white/50">محاذاة سريعة:</span>
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => alignElement('center-h')}
                    className="p-1 rounded bg-white/5 hover:bg-white/15 text-white/70"
                    title="توسيط أفقي"
                  >
                    <AlignCenter className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => alignElement('center-v')}
                    className="p-1 rounded bg-white/5 hover:bg-white/15 text-white/70"
                    title="توسيط عمودي"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => alignElement('left')}
                    className="p-1 rounded bg-white/5 hover:bg-white/15 text-white/70"
                    title="محاذاة لليسار"
                  >
                    <AlignLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => alignElement('right')}
                    className="p-1 rounded bg-white/5 hover:bg-white/15 text-white/70"
                    title="محاذاة لليمين"
                  >
                    <AlignRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* X, Y Coordinates with Reset Position */}
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] text-white/50">الموضع (Position)</span>
                  <button
                    onClick={() => handleResetProperty('position')}
                    className="text-[9px] text-white/40 hover:text-[#00B4D8] flex items-center gap-0.5"
                    title="إعادة ضبط الموضع الأصلي"
                  >
                    <RotateCcw className="w-2.5 h-2.5" />
                    <span>إعادة ضبط الموضع</span>
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] text-white/50 block mb-1">X (px)</label>
                    <input
                      type="number"
                      value={Math.round(selectedElement.x ?? 0)}
                      onChange={(e) => updateElement(selectedElement.id, { x: Number(e.target.value) }, false)}
                      onBlur={(e) => updateElement(selectedElement.id, { x: Number(e.target.value) }, true)}
                      className="w-full bg-black/40 border border-white/10 rounded-lg px-2 py-1 text-white focus:outline-none focus:border-[#00B4D8]"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-white/50 block mb-1">Y (px)</label>
                    <input
                      type="number"
                      value={Math.round(selectedElement.y ?? 0)}
                      onChange={(e) => updateElement(selectedElement.id, { y: Number(e.target.value) }, false)}
                      onBlur={(e) => updateElement(selectedElement.id, { y: Number(e.target.value) }, true)}
                      className="w-full bg-black/40 border border-white/10 rounded-lg px-2 py-1 text-white focus:outline-none focus:border-[#00B4D8]"
                    />
                  </div>
                </div>
              </div>

              {/* Width, Height with Reset Size */}
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] text-white/50">الأبعاد (Dimensions)</span>
                  <button
                    onClick={() => handleResetProperty('size')}
                    className="text-[9px] text-white/40 hover:text-[#00B4D8] flex items-center gap-0.5"
                    title="إعادة ضبط الأبعاد والحجم الأصلي"
                  >
                    <RotateCcw className="w-2.5 h-2.5" />
                    <span>إعادة ضبط الأبعاد</span>
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] text-white/50 block mb-1">العرض (Width)</label>
                    <input
                      type="number"
                      min={10}
                      value={Math.round(selectedElement.width ?? 100)}
                      onChange={(e) => updateElement(selectedElement.id, { width: Number(e.target.value) }, false)}
                      onBlur={(e) => updateElement(selectedElement.id, { width: Number(e.target.value) }, true)}
                      className="w-full bg-black/40 border border-white/10 rounded-lg px-2 py-1 text-white focus:outline-none focus:border-[#00B4D8]"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-white/50 block mb-1">الارتفاع (Height)</label>
                    <input
                      type="number"
                      min={10}
                      value={Math.round(selectedElement.height ?? 100)}
                      onChange={(e) => updateElement(selectedElement.id, { height: Number(e.target.value) }, false)}
                      onBlur={(e) => updateElement(selectedElement.id, { height: Number(e.target.value) }, true)}
                      className="w-full bg-black/40 border border-white/10 rounded-lg px-2 py-1 text-white focus:outline-none focus:border-[#00B4D8]"
                    />
                  </div>
                </div>
              </div>

              {/* Scale, Rotation, Opacity */}
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="text-[10px] text-white/50 block mb-1">الحجم (Scale)</label>
                  <input
                    type="number"
                    step={0.05}
                    min={0.1}
                    max={5}
                    value={selectedElement.scale ?? 1.0}
                    onChange={(e) => updateElement(selectedElement.id, { scale: Number(e.target.value) }, false)}
                    onBlur={(e) => updateElement(selectedElement.id, { scale: Number(e.target.value) }, true)}
                    className="w-full bg-black/40 border border-white/10 rounded-lg px-2 py-1 text-white focus:outline-none focus:border-[#00B4D8]"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-white/50 block mb-1">الدوران (deg)</label>
                  <input
                    type="number"
                    step={5}
                    value={Math.round(selectedElement.rotation ?? 0)}
                    onChange={(e) => updateElement(selectedElement.id, { rotation: Number(e.target.value) }, false)}
                    onBlur={(e) => updateElement(selectedElement.id, { rotation: Number(e.target.value) }, true)}
                    className="w-full bg-black/40 border border-white/10 rounded-lg px-2 py-1 text-white focus:outline-none focus:border-[#00B4D8]"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-white/50 block mb-1">الشفافية (Opacity)</label>
                  <input
                    type="number"
                    step={0.1}
                    min={0}
                    max={1}
                    value={selectedElement.opacity ?? 1.0}
                    onChange={(e) => updateElement(selectedElement.id, { opacity: Number(e.target.value) }, false)}
                    onBlur={(e) => updateElement(selectedElement.id, { opacity: Number(e.target.value) }, true)}
                    className="w-full bg-black/40 border border-white/10 rounded-lg px-2 py-1 text-white focus:outline-none focus:border-[#00B4D8]"
                  />
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: TIMING */}
          {activeTab === 'timing' && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] text-white/50">توقيت ظهور العنصر (Timeline Timing)</span>
                <button
                  onClick={() => handleResetProperty('timing')}
                  className="text-[9px] text-white/40 hover:text-[#00B4D8] flex items-center gap-0.5"
                  title="إعادة ضبط التوقيت الأصلي"
                >
                  <RotateCcw className="w-2.5 h-2.5" />
                  <span>إعادة ضبط التوقيت</span>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] text-white/50 block mb-1">وقت البداية (ثوانٍ)</label>
                  <input
                    type="number"
                    step={0.1}
                    min={0}
                    max={doc.duration || 10}
                    value={selectedElement.startTime ?? 0}
                    onChange={(e) => updateElement(selectedElement.id, { startTime: Number(e.target.value) }, false)}
                    onBlur={(e) => updateElement(selectedElement.id, { startTime: Number(e.target.value) }, true)}
                    className="w-full bg-black/40 border border-white/10 rounded-lg px-2 py-1 text-white focus:outline-none focus:border-[#00B4D8]"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-white/50 block mb-1">مدة الظهور (ثوانٍ)</label>
                  <input
                    type="number"
                    step={0.1}
                    min={0.1}
                    max={doc.duration || 10}
                    value={selectedElement.duration ?? (doc.duration || 10)}
                    onChange={(e) => updateElement(selectedElement.id, { duration: Number(e.target.value) }, false)}
                    onBlur={(e) => updateElement(selectedElement.id, { duration: Number(e.target.value) }, true)}
                    className="w-full bg-black/40 border border-white/10 rounded-lg px-2 py-1 text-white focus:outline-none focus:border-[#00B4D8]"
                  />
                </div>
              </div>

              <div className="p-2.5 bg-black/30 rounded-lg border border-white/5 text-[11px] space-y-1">
                <div className="flex justify-between text-white/60">
                  <span>توقيت الانتهاء:</span>
                  <span className="font-mono text-white font-bold">
                    {(((selectedElement.startTime ?? 0) + (selectedElement.duration ?? doc.duration ?? 10))).toFixed(2)}s
                  </span>
                </div>
                <div className="flex justify-between text-white/60">
                  <span>الموقع بالنسبة للتايم لاين:</span>
                  <span className="font-mono text-[#00B4D8]">
                    {currentTime >= (selectedElement.startTime ?? 0) &&
                    currentTime <= ((selectedElement.startTime ?? 0) + (selectedElement.duration ?? 10))
                      ? 'ظاهر حالياً ✓'
                      : 'مخفي حالياً'}
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: STYLE & APPEARANCE */}
          {activeTab === 'style' && (
            <div className="space-y-3">
              {/* Typography Group Header & Reset */}
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-semibold text-white/70">تنسيق الخط والألوان</span>
                <button
                  onClick={() => handleResetProperty('typography')}
                  className="text-[9px] text-white/40 hover:text-[#00B4D8] flex items-center gap-0.5"
                  title="إعادة ضبط تنسيق الخط الأصلي"
                >
                  <RotateCcw className="w-2.5 h-2.5" />
                  <span>إعادة ضبط الخط</span>
                </button>
              </div>

              {/* Typography Controls */}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] text-white/50 block mb-1">حجم الخط (px)</label>
                  <input
                    type="number"
                    value={selectedElement.fontSize || 32}
                    onChange={(e) => updateElement(selectedElement.id, { fontSize: Number(e.target.value) }, false)}
                    onBlur={(e) => updateElement(selectedElement.id, { fontSize: Number(e.target.value) }, true)}
                    className="w-full bg-black/40 border border-white/10 rounded-lg px-2 py-1 text-white focus:outline-none focus:border-[#00B4D8]"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-white/50 block mb-1">وزن الخط (Weight)</label>
                  <select
                    value={selectedElement.fontWeight || '700'}
                    onChange={(e) => updateElement(selectedElement.id, { fontWeight: e.target.value }, true)}
                    className="w-full bg-black/40 border border-white/10 rounded-lg px-2 py-1 text-white focus:outline-none focus:border-[#00B4D8]"
                  >
                    <option value="400">400 - عادي</option>
                    <option value="600">600 - شبه عريض</option>
                    <option value="700">700 - عريض</option>
                    <option value="800">800 - غامق جداً</option>
                    <option value="900">900 - أسود</option>
                  </select>
                </div>
              </div>

              {/* Colors with Reset Appearance */}
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-semibold text-white/70">الألوان والمظهر</span>
                  <button
                    onClick={() => handleResetProperty('appearance')}
                    className="text-[9px] text-white/40 hover:text-[#00B4D8] flex items-center gap-0.5"
                    title="إعادة ضبط المظهر والألوان الأصلية"
                  >
                    <RotateCcw className="w-2.5 h-2.5" />
                    <span>إعادة ضبط المظهر</span>
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] text-white/50 block mb-1">لون النص</label>
                    <input
                      type="color"
                      value={selectedElement.textColor || '#FFFFFF'}
                      onChange={(e) => updateElement(selectedElement.id, { textColor: e.target.value }, true)}
                      className="w-full h-7 bg-transparent border border-white/10 rounded-lg cursor-pointer"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-white/50 block mb-1">لون التعبئة</label>
                    <input
                      type="color"
                      value={selectedElement.backgroundColor || '#0F172A'}
                      onChange={(e) => updateElement(selectedElement.id, { backgroundColor: e.target.value }, true)}
                      className="w-full h-7 bg-transparent border border-white/10 rounded-lg cursor-pointer"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: KEYFRAMES */}
          {activeTab === 'keyframes' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-white/90">كي فريمات الحركة</span>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => handleResetProperty('animation')}
                    className="text-[9px] text-white/40 hover:text-[#00B4D8] flex items-center gap-0.5"
                    title="إعادة ضبط الحركة والكي فريمات الأصلية"
                  >
                    <RotateCcw className="w-2.5 h-2.5" />
                    <span>إعادة ضبط الحركة</span>
                  </button>
                  <button
                    onClick={handleAddKeyframeAtPlayhead}
                    className="px-2 py-1 rounded bg-[#00B4D8] text-black font-bold text-[10px] flex items-center gap-1 hover:bg-[#38BDF8]"
                  >
                    <Diamond className="w-3 h-3" />
                    <span>+ إضافة كي فريم @ {currentTime.toFixed(2)}s</span>
                  </button>
                </div>
              </div>

              {/* Keyframes list */}
              {selectedElement.keyframes && selectedElement.keyframes.length > 0 ? (
                <div className="space-y-1.5 max-h-40 overflow-y-auto">
                  {selectedElement.keyframes.map((kf) => (
                    <div
                      key={kf.id}
                      className="flex items-center justify-between p-2 rounded-lg bg-black/40 border border-white/5 text-[10px]"
                    >
                      <div className="flex items-center gap-2">
                        <Diamond className="w-3 h-3 text-amber-400" />
                        <span className="font-mono text-white font-bold">{kf.time.toFixed(2)}s</span>
                      </div>
                      <button
                        onClick={() => handleDeleteKeyframe(kf.id)}
                        className="p-1 hover:text-red-400"
                        title="حذف الكي فريم"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-center py-4 text-white/40 text-[10px] bg-black/20 rounded-lg border border-dashed border-white/10">
                  لا توجد كي فريمات مسجلة لهذا العنصر. انقر إضافة أعلاه لتثبيت تحويل عند التوقيت الحالي.
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Embedded Grouped Scene Timeline Accordion Drawer */}
      <div className="border border-white/10 rounded-xl overflow-hidden bg-black/40">
        <div
          onClick={() => setShowTimelineDrawer(!showTimelineDrawer)}
          className="px-3 py-2 bg-white/[0.04] hover:bg-white/[0.07] flex items-center justify-between cursor-pointer"
        >
          <div className="flex items-center gap-2 font-bold text-white text-[11px]">
            {showTimelineDrawer ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
            <span>مخطط تايم لاين المشهد المجموعاتي (Scene Timeline)</span>
          </div>
          <span className="text-[10px] font-mono text-[#00B4D8]">{doc.duration}s</span>
        </div>

        {showTimelineDrawer && (
          <div className="h-64 border-t border-white/5">
            <MotionSceneTimeline
              doc={doc}
              currentTime={currentTime}
              selectedElementId={selectedElementId}
              onSelectElement={setSelectedElementId}
              onUpdateElement={(id, updates) => updateElement(id, updates, true)}
              onUpdateDoc={(updated) => updateDoc(updated, true)}
              onSeek={() => {}}
            />
          </div>
        )}
      </div>

      {/* AI Motion Scene Creator Modal (Phase 7E) */}
      <AIMotionSceneCreatorModal
        isOpen={showAiModal}
        onClose={() => setShowAiModal(false)}
        projectAssets={projectAssets}
        defaultAspectRatio={(doc.aspectRatio as any) || '16:9'}
        onApplyToTimeline={(newDoc, dur) => {
          if (onApplyMotionScene) {
            onApplyMotionScene(newDoc, dur);
          } else {
            updateDoc(newDoc, true);
          }
        }}
      />
    </div>
  );
};

export default MotionGraphicsInspector;
