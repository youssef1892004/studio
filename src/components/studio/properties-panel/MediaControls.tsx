import React, { useRef, useState } from 'react';
import {
    Move,
    Sun,
    Clock,
    Sparkles,
    Scissors,
    CheckCircle2,
    RotateCw,
    Maximize2,
    Minimize2,
    Crosshair,
    Crop,
    Image as ImageIcon,
    Upload,
    Link2,
} from 'lucide-react';
import { VIDEO_FILTERS } from './constants';
import { AccordionItem } from './AccordionItem';
import type { PropertiesPanelProps, SelectedItem } from './types';
import { uploadFileDirectToWasabi } from '@/lib/direct-upload-client';
import toast from 'react-hot-toast';

interface MediaControlsProps {
    selectedItem: SelectedItem;
    openSections: Record<string, boolean>;
    toggleSection: (section: string) => void;
    onUpdateTransform: PropertiesPanelProps['onUpdateTransform'];
    onUpdateAdjustments: PropertiesPanelProps['onUpdateAdjustments'];
    onUpdateCrop: PropertiesPanelProps['onUpdateCrop'];
    onUpdateTiming?: PropertiesPanelProps['onUpdateTiming'];
    onUpdateTrimStart?: PropertiesPanelProps['onUpdateTrimStart'];
    onReplaceMedia?: PropertiesPanelProps['onReplaceMedia'];
    projectAssets?: any[];
    onApplyAutoCut: PropertiesPanelProps['onApplyAutoCut'];
    onAnalyzeVideo: PropertiesPanelProps['onAnalyzeVideo'];
    currentGlobalSpeed: number;
    onUpdateSpeed: PropertiesPanelProps['onUpdateSpeed'];
    onUpdateVolume?: PropertiesPanelProps['onUpdateVolume'];
    onDetachAudio?: PropertiesPanelProps['onDetachAudio'];
}

const DEFAULT_TRANSFORM = {
    x: 50,
    y: 50,
    scale: 1,
    rotation: 0,
    fit: undefined as 'cover' | 'contain' | 'fill' | 'native' | undefined,
};
const DEFAULT_ADJUSTMENTS = {
    brightness: 1,
    contrast: 1,
    saturation: 1,
    blur: 0,
    opacity: 1,
};
const DEFAULT_CROP = { x: 0, y: 0, width: 100, height: 100 };

/** Transform, Crop & Fit, Image Replacement, Appearance (Opacity/Filters/Color), Timing, and AI Video Tools for visual clips. */
export function MediaControls({
    selectedItem,
    openSections,
    toggleSection,
    onUpdateTransform,
    onUpdateAdjustments,
    onUpdateCrop,
    onUpdateTiming,
    onUpdateTrimStart,
    onReplaceMedia,
    projectAssets,
    onApplyAutoCut,
    onAnalyzeVideo,
    currentGlobalSpeed,
    onUpdateSpeed,
}: MediaControlsProps) {
    const fileInputRef = useRef<HTMLInputElement | null>(null);
    const [replaceUrlInput, setReplaceUrlInput] = useState('');

    const transform = {
        ...DEFAULT_TRANSFORM,
        ...(selectedItem.transform || {}),
        x:
            typeof selectedItem.transform?.x === 'number' &&
            Number.isFinite(selectedItem.transform.x)
                ? selectedItem.transform.x
                : 50,
        y:
            typeof selectedItem.transform?.y === 'number' &&
            Number.isFinite(selectedItem.transform.y)
                ? selectedItem.transform.y
                : 50,
        scale:
            typeof selectedItem.transform?.scale === 'number' &&
            Number.isFinite(selectedItem.transform.scale)
                ? selectedItem.transform.scale
                : 1,
        rotation:
            typeof selectedItem.transform?.rotation === 'number' &&
            Number.isFinite(selectedItem.transform.rotation)
                ? selectedItem.transform.rotation
                : 0,
    };

    const adjustments = {
        ...DEFAULT_ADJUSTMENTS,
        opacity:
            selectedItem.adjustments?.opacity ??
            selectedItem.opacity ??
            1,
        ...(selectedItem.adjustments || {}),
    };

    const crop = {
        ...DEFAULT_CROP,
        ...(selectedItem.crop || {}),
    };

    const topCrop = Math.round(crop.y || 0);
    const leftCrop = Math.round(crop.x || 0);
    const bottomCrop = Math.max(
        0,
        Math.round(100 - (crop.y || 0) - (crop.height ?? 100))
    );
    const rightCrop = Math.max(
        0,
        Math.round(100 - (crop.x || 0) - (crop.width ?? 100))
    );

    const isTransformModified =
        Math.abs((transform.x ?? 50) - 50) > 0.1 ||
        Math.abs((transform.y ?? 50) - 50) > 0.1 ||
        Math.abs((transform.scale ?? 1) - 1) > 0.005 ||
        (transform.rotation ?? 0) !== 0;

    const isCropModified =
        topCrop !== 0 ||
        bottomCrop !== 0 ||
        leftCrop !== 0 ||
        rightCrop !== 0 ||
        Boolean(transform.fit);

    const isAppearanceModified =
        Math.abs((adjustments.opacity ?? 1) - 1) > 0.005 ||
        Math.abs((adjustments.brightness ?? 1) - 1) > 0.005 ||
        Math.abs((adjustments.contrast ?? 1) - 1) > 0.005 ||
        Math.abs((adjustments.saturation ?? 1) - 1) > 0.005 ||
        (adjustments.blur ?? 0) > 0;

    const updateCropEdges = (
        edges: {
            top?: number;
            bottom?: number;
            left?: number;
            right?: number;
        },
        isCommit: boolean = true
    ) => {
        if (!onUpdateCrop) return;
        const t = Math.min(45, Math.max(0, edges.top ?? topCrop));
        const b = Math.min(45, Math.max(0, edges.bottom ?? bottomCrop));
        const l = Math.min(45, Math.max(0, edges.left ?? leftCrop));
        const r = Math.min(45, Math.max(0, edges.right ?? rightCrop));
        onUpdateCrop(
            {
                x: l,
                y: t,
                width: Math.max(10, 100 - l - r),
                height: Math.max(10, 100 - t - b),
            },
            isCommit
        );
    };

    const speedValue = Number(
        (selectedItem.playbackRate ?? currentGlobalSpeed ?? 1).toFixed(2)
    );
    const trimInValue = Number(
        (selectedItem.mediaStartOffset ?? selectedItem.trimStart ?? 0).toFixed(
            2
        )
    );

    const stumblesList =
        selectedItem.aiAnalysis?.stumblesToCut ||
        selectedItem.stumbleAnalysis ||
        [];

    return (
        <>
            {/* 1. TRANSFORM SECTION */}
            <AccordionItem
                title="Transform"
                icon={Move}
                isOpen={openSections.transform}
                onToggle={() => toggleSection('transform')}
                badge={
                    isTransformModified
                        ? `${Math.round((transform.scale ?? 1) * 100)}%`
                        : null
                }
                onReset={
                    isTransformModified && onUpdateTransform
                        ? () =>
                              onUpdateTransform(
                                  {
                                      ...transform,
                                      x: 50,
                                      y: 50,
                                      scale: 1,
                                      rotation: 0,
                                  },
                                  true
                              )
                        : undefined
                }
                resetTitle="Reset Transform (Center 50%, 50%, Scale 100%, Rotation 0°)"
            >
                <div className="space-y-3">
                    {/* Quick Fit & Alignment Presets */}
                    <div className="grid grid-cols-4 gap-1.5">
                        <button
                            type="button"
                            onClick={() =>
                                onUpdateTransform?.(
                                    {
                                        ...transform,
                                        x: 50,
                                        y: 50,
                                    },
                                    true
                                )
                            }
                            className="flex items-center justify-center gap-1 py-1.5 px-2 rounded bg-[#151b26] hover:bg-[#1c2433] border border-[#252f42] text-[10px] font-medium text-slate-300 transition-colors"
                            title="Center Position (50%, 50%)"
                        >
                            <Crosshair size={11} className="text-blue-400" />
                            <span>Center</span>
                        </button>
                        <button
                            type="button"
                            onClick={() =>
                                onUpdateTransform?.(
                                    {
                                        ...transform,
                                        x: 50,
                                        y: 50,
                                        scale: 1,
                                        rotation: 0,
                                    },
                                    true
                                )
                            }
                            className="flex items-center justify-center gap-1 py-1.5 px-2 rounded bg-[#151b26] hover:bg-[#1c2433] border border-[#252f42] text-[10px] font-medium text-slate-300 transition-colors"
                            title="Reset Scale & Position (100%)"
                        >
                            <Minimize2 size={11} className="text-emerald-400" />
                            <span>100%</span>
                        </button>
                        <button
                            type="button"
                            onClick={() =>
                                onUpdateTransform?.(
                                    {
                                        ...transform,
                                        x: 50,
                                        y: 50,
                                        scale: 1.25,
                                    },
                                    true
                                )
                            }
                            className="flex items-center justify-center gap-1 py-1.5 px-2 rounded bg-[#151b26] hover:bg-[#1c2433] border border-[#252f42] text-[10px] font-medium text-slate-300 transition-colors"
                            title="Zoom 125%"
                        >
                            <Maximize2 size={11} className="text-sky-400" />
                            <span>125%</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                const nextRot =
                                    (((transform.rotation || 0) + 90 + 180) %
                                        360) -
                                    180;
                                onUpdateTransform?.(
                                    {
                                        ...transform,
                                        rotation: nextRot,
                                    },
                                    true
                                );
                            }}
                            className="flex items-center justify-center gap-1 py-1.5 px-2 rounded bg-[#151b26] hover:bg-[#1c2433] border border-[#252f42] text-[10px] font-medium text-slate-300 transition-colors"
                            title="Rotate +90°"
                        >
                            <RotateCw size={11} className="text-amber-400" />
                            <span>+90°</span>
                        </button>
                    </div>

                    {/* Position X & Y (0-100% Canvas Anchor, 50% = Center) */}
                    <div className="grid grid-cols-2 gap-2">
                        <div className="bg-[#151b26] p-2 rounded border border-[#252f42] flex items-center justify-between focus-within:border-blue-500/60 transition-colors">
                            <span className="text-[10px] text-slate-400 font-mono font-semibold">
                                X Pos
                            </span>
                            <div className="flex items-center gap-1" dir="ltr">
                                <input
                                    type="number"
                                    step="1"
                                    value={Math.round(transform.x ?? 50)}
                                    onChange={(e) => {
                                        const val = parseFloat(e.target.value);
                                        onUpdateTransform?.(
                                            {
                                                ...transform,
                                                x: Number.isNaN(val) ? 50 : val,
                                            },
                                            true
                                        );
                                    }}
                                    className="w-14 bg-transparent text-right text-xs text-slate-100 font-mono focus:outline-none"
                                />
                                <span className="text-[10px] text-slate-500 font-mono">
                                    %
                                </span>
                            </div>
                        </div>

                        <div className="bg-[#151b26] p-2 rounded border border-[#252f42] flex items-center justify-between focus-within:border-blue-500/60 transition-colors">
                            <span className="text-[10px] text-slate-400 font-semibold font-mono">
                                Y Pos
                            </span>
                            <div className="flex items-center gap-1" dir="ltr">
                                <input
                                    type="number"
                                    step="1"
                                    value={Math.round(transform.y ?? 50)}
                                    onChange={(e) => {
                                        const val = parseFloat(e.target.value);
                                        onUpdateTransform?.(
                                            {
                                                ...transform,
                                                y: Number.isNaN(val) ? 50 : val,
                                            },
                                            true
                                        );
                                    }}
                                    className="w-14 bg-transparent text-right text-xs text-slate-100 font-mono focus:outline-none"
                                />
                                <span className="text-[10px] text-slate-500 font-mono">
                                    %
                                </span>
                            </div>
                        </div>
                    </div>

                    {/* Scale Control */}
                    <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                            <span className="text-slate-400 text-[11px]">
                                Scale
                            </span>
                            <div
                                dir="ltr"
                                className="flex items-center gap-0.5 bg-[#151b26] px-2 py-0.5 rounded border border-[#252f42]"
                            >
                                <input
                                    type="number"
                                    min="10"
                                    max="500"
                                    value={Math.round(
                                        (transform.scale ?? 1) * 100
                                    )}
                                    onChange={(e) => {
                                        const pct = parseFloat(e.target.value);
                                        if (!Number.isNaN(pct)) {
                                            onUpdateTransform?.(
                                                {
                                                    ...transform,
                                                    scale: Math.max(
                                                        0.1,
                                                        Math.min(5, pct / 100)
                                                    ),
                                                },
                                                true
                                            );
                                        }
                                    }}
                                    className="w-11 bg-transparent text-right text-[11px] font-mono text-slate-200 focus:outline-none"
                                />
                                <span className="text-[10px] text-slate-500 font-mono">
                                    %
                                </span>
                            </div>
                        </div>
                        <input
                            dir="ltr"
                            type="range"
                            min="0.1"
                            max="3"
                            step="0.02"
                            value={transform.scale ?? 1}
                            onChange={(e) =>
                                onUpdateTransform?.(
                                    {
                                        ...transform,
                                        scale: parseFloat(e.target.value),
                                    },
                                    false
                                )
                            }
                            onMouseUp={() =>
                                onUpdateTransform?.({ ...transform }, true)
                            }
                            onTouchEnd={() =>
                                onUpdateTransform?.({ ...transform }, true)
                            }
                            className="w-full h-1.5 bg-[#1e2636] rounded-lg appearance-none cursor-pointer accent-blue-500"
                        />
                    </div>

                    {/* Rotation Control */}
                    <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                            <span className="text-slate-400 text-[11px]">
                                Rotation
                            </span>
                            <div
                                dir="ltr"
                                className="flex items-center gap-0.5 bg-[#151b26] px-2 py-0.5 rounded border border-[#252f42]"
                            >
                                <input
                                    type="number"
                                    min="-180"
                                    max="180"
                                    value={Math.round(transform.rotation ?? 0)}
                                    onChange={(e) => {
                                        const deg = parseFloat(e.target.value);
                                        if (!Number.isNaN(deg)) {
                                            onUpdateTransform?.(
                                                {
                                                    ...transform,
                                                    rotation: Math.max(
                                                        -180,
                                                        Math.min(180, deg)
                                                    ),
                                                },
                                                true
                                            );
                                        }
                                    }}
                                    className="w-11 bg-transparent text-right text-[11px] font-mono text-slate-200 focus:outline-none"
                                />
                                <span className="text-[10px] text-slate-500 font-mono">
                                    °
                                </span>
                            </div>
                        </div>
                        <input
                            dir="ltr"
                            type="range"
                            min="-180"
                            max="180"
                            step="1"
                            value={transform.rotation ?? 0}
                            onChange={(e) =>
                                onUpdateTransform?.(
                                    {
                                        ...transform,
                                        rotation: parseFloat(e.target.value),
                                    },
                                    false
                                )
                            }
                            onMouseUp={() =>
                                onUpdateTransform?.({ ...transform }, true)
                            }
                            onTouchEnd={() =>
                                onUpdateTransform?.({ ...transform }, true)
                            }
                            className="w-full h-1.5 bg-[#1e2636] rounded-lg appearance-none cursor-pointer accent-blue-500"
                        />
                    </div>
                </div>
            </AccordionItem>

            {/* 2. CROP & FIT MODE SECTION (Video & Image) */}
            {(selectedItem.type === 'video' ||
                selectedItem.type === 'image') && (
                <AccordionItem
                    title="Crop & Fit Mode"
                    icon={Crop}
                    isOpen={Boolean(openSections.crop)}
                    onToggle={() => toggleSection('crop')}
                    badge={
                        transform.fit
                            ? transform.fit.toUpperCase()
                            : isCropModified
                              ? 'Cropped'
                              : null
                    }
                    onReset={
                        isCropModified
                            ? () => {
                                  onUpdateCrop?.(DEFAULT_CROP, true);
                                  if (transform.fit && onUpdateTransform) {
                                      onUpdateTransform(
                                          { ...transform, fit: undefined },
                                          true
                                      );
                                  }
                              }
                            : undefined
                    }
                    resetTitle="Reset Fit Mode & Crop"
                >
                    <div className="space-y-3.5">
                        {/* Object Fit Mode (Cover, Contain, Fill, Native) */}
                        {onUpdateTransform && (
                            <div className="space-y-1.5">
                                <span className="text-[10px] text-slate-400 uppercase font-semibold tracking-wider">
                                    Fit Mode
                                </span>
                                <div className="grid grid-cols-4 gap-1 bg-[#151b26] p-1 rounded border border-[#252f42]">
                                    {(
                                        [
                                            { id: 'cover', label: 'Cover' },
                                            { id: 'contain', label: 'Contain' },
                                            { id: 'fill', label: 'Fill' },
                                            { id: 'native', label: 'Original' },
                                        ] as const
                                    ).map((mode) => {
                                        const activeFit =
                                            transform.fit ||
                                            (selectedItem as any).fit ||
                                            (selectedItem.type === 'image'
                                                ? 'contain'
                                                : 'cover');
                                        return (
                                            <button
                                                key={mode.id}
                                                type="button"
                                                onClick={() =>
                                                    onUpdateTransform(
                                                        {
                                                            ...transform,
                                                            fit: mode.id,
                                                        },
                                                        true
                                                    )
                                                }
                                                className={`py-1 px-1.5 rounded text-[10px] font-medium transition-colors ${
                                                    activeFit === mode.id
                                                        ? 'bg-blue-600 text-white shadow-sm'
                                                        : 'text-slate-400 hover:text-white'
                                                }`}
                                            >
                                                {mode.label}
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                        )}

                        {/* Crop Edge Presets */}
                        <div className="space-y-1.5 pt-2 border-t border-[#1e2636]">
                            <span className="text-[10px] text-slate-400 uppercase font-semibold tracking-wider">
                                Edge Crop (%)
                            </span>
                            <div className="grid grid-cols-3 gap-1.5">
                                <button
                                    type="button"
                                    onClick={() =>
                                        onUpdateCrop?.(DEFAULT_CROP, true)
                                    }
                                    className={`py-1 px-2 rounded text-[10px] font-medium border transition-colors ${
                                        topCrop === 0 &&
                                        bottomCrop === 0 &&
                                        leftCrop === 0 &&
                                        rightCrop === 0
                                            ? 'bg-blue-500/15 border-blue-500/40 text-blue-300'
                                            : 'bg-[#151b26] border-[#252f42] text-slate-400 hover:text-slate-200'
                                    }`}
                                >
                                    Uncropped
                                </button>
                                <button
                                    type="button"
                                    onClick={() =>
                                        updateCropEdges(
                                            {
                                                top: 12,
                                                bottom: 12,
                                                left: 0,
                                                right: 0,
                                            },
                                            true
                                        )
                                    }
                                    className="py-1 px-2 rounded text-[10px] font-medium bg-[#151b26] border border-[#252f42] text-slate-300 hover:border-slate-500 transition-colors"
                                >
                                    Letterbox
                                </button>
                                <button
                                    type="button"
                                    onClick={() =>
                                        updateCropEdges(
                                            {
                                                top: 0,
                                                bottom: 0,
                                                left: 12,
                                                right: 12,
                                            },
                                            true
                                        )
                                    }
                                    className="py-1 px-2 rounded text-[10px] font-medium bg-[#151b26] border border-[#252f42] text-slate-300 hover:border-slate-500 transition-colors"
                                >
                                    Pillarbox
                                </button>
                            </div>

                            <div className="grid grid-cols-2 gap-2 pt-1">
                                {(
                                    [
                                        {
                                            key: 'top',
                                            label: 'Top',
                                            val: topCrop,
                                        },
                                        {
                                            key: 'bottom',
                                            label: 'Bottom',
                                            val: bottomCrop,
                                        },
                                        {
                                            key: 'left',
                                            label: 'Left',
                                            val: leftCrop,
                                        },
                                        {
                                            key: 'right',
                                            label: 'Right',
                                            val: rightCrop,
                                        },
                                    ] as const
                                ).map(({ key, label, val }) => (
                                    <div
                                        key={key}
                                        className="bg-[#151b26] p-2 rounded border border-[#252f42] flex items-center justify-between focus-within:border-blue-500/60"
                                    >
                                        <span className="text-[10px] text-slate-400">
                                            {label}
                                        </span>
                                        <div
                                            dir="ltr"
                                            className="flex items-center gap-0.5"
                                        >
                                            <input
                                                type="number"
                                                min="0"
                                                max="45"
                                                value={val}
                                                onChange={(e) => {
                                                    const parsed = parseFloat(
                                                        e.target.value
                                                    );
                                                    updateCropEdges(
                                                        {
                                                            [key]: Number.isNaN(
                                                                parsed
                                                            )
                                                                ? 0
                                                                : parsed,
                                                        },
                                                        true
                                                    );
                                                }}
                                                className="w-10 bg-transparent text-right text-xs text-slate-100 font-mono focus:outline-none"
                                            />
                                            <span className="text-[10px] text-slate-500 font-mono">
                                                %
                                            </span>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>
                </AccordionItem>
            )}

            {/* 2b. IMAGE REPLACEMENT SECTION (Image Only) */}
            {selectedItem.type === 'image' && onReplaceMedia && (
                <AccordionItem
                    title="Image Source & Replacement"
                    icon={ImageIcon}
                    isOpen={Boolean(openSections.replace)}
                    onToggle={() => toggleSection('replace')}
                >
                    <div className="space-y-3">
                        <input
                            ref={fileInputRef}
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={async (e) => {
                                const file = e.target.files?.[0];
                                e.target.value = '';
                                if (!file || !onReplaceMedia) return;
                                try {
                                    const match =
                                        typeof window !== 'undefined'
                                            ? window.location.pathname.match(/\/studio\/([^/]+)/)
                                            : null;
                                    const inferredProjectId =
                                        (selectedItem as any)?.projectId || match?.[1] || 'temp';
                                    const storedToken =
                                        typeof window !== 'undefined'
                                            ? localStorage.getItem('token') || undefined
                                            : undefined;
                                    const toastId = toast.loading('جارٍ رفع الصورة الجديدة إلى التخزين السحابي...');
                                    const uploaded = await uploadFileDirectToWasabi({
                                        file,
                                        projectId: inferredProjectId,
                                        token: storedToken,
                                        role: 'image',
                                    });
                                    toast.dismiss(toastId);
                                    onReplaceMedia(uploaded.url, uploaded.name || file.name);
                                    toast.success('تم استبدال الصورة وحفظها بنجاح');
                                } catch (err: any) {
                                    toast.dismiss();
                                    toast.error(
                                        `فشل رفع الصورة البديلة: ${err?.message || 'تحقق من الاتصال'}`
                                    );
                                }
                            }}
                        />

                        <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            className="w-full py-2 px-3 bg-emerald-600/15 hover:bg-emerald-600/25 border border-emerald-500/30 rounded-md text-xs font-medium text-emerald-300 flex items-center justify-center gap-2 transition-colors"
                        >
                            <Upload size={13} />
                            <span>Replace from Computer</span>
                        </button>

                        {/* Replace via Direct URL */}
                        <div className="flex gap-1.5" dir="ltr">
                            <div className="flex-1 bg-[#151b26] border border-[#252f42] rounded-md px-2 py-1.5 flex items-center gap-1.5">
                                <Link2
                                    size={12}
                                    className="text-slate-500 shrink-0"
                                />
                                <input
                                    type="url"
                                    value={replaceUrlInput}
                                    onChange={(e) =>
                                        setReplaceUrlInput(e.target.value)
                                    }
                                    placeholder="https://.../image.png"
                                    className="w-full bg-transparent text-[11px] font-mono text-slate-200 focus:outline-none"
                                />
                            </div>
                            <button
                                type="button"
                                disabled={!replaceUrlInput.trim()}
                                onClick={() => {
                                    if (replaceUrlInput.trim()) {
                                        onReplaceMedia(replaceUrlInput.trim());
                                        setReplaceUrlInput('');
                                    }
                                }}
                                className="px-2.5 py-1.5 rounded-md bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white text-[11px] font-medium transition-colors"
                            >
                                Apply
                            </button>
                        </div>

                        {/* Project Image Assets Quick Picker */}
                        {Array.isArray(projectAssets) &&
                            projectAssets.filter(
                                (a: any) =>
                                    typeof a === 'string' ||
                                    a?.type === 'image' ||
                                    /\.(png|jpe?g|webp|gif|svg)(\?|$)/i.test(
                                        a?.url || ''
                                    )
                            ).length > 0 && (
                                <div className="space-y-1.5 pt-2 border-t border-[#1e2636]">
                                    <span className="text-[10px] text-slate-400 uppercase font-semibold tracking-wider">
                                        Project Assets
                                    </span>
                                    <div className="grid grid-cols-4 gap-1.5 max-h-28 overflow-y-auto custom-scrollbar pr-1">
                                        {projectAssets
                                            .filter(
                                                (a: any) =>
                                                    typeof a === 'string' ||
                                                    a?.type === 'image' ||
                                                    /\.(png|jpe?g|webp|gif|svg)(\?|$)/i.test(
                                                        a?.url || ''
                                                    )
                                            )
                                            .slice(0, 12)
                                            .map((asset: any, idx: number) => {
                                                const url =
                                                    typeof asset === 'string'
                                                        ? asset
                                                        : asset.url;
                                                const name =
                                                    typeof asset === 'object'
                                                        ? asset.name
                                                        : undefined;
                                                return (
                                                    <button
                                                        key={idx}
                                                        type="button"
                                                        onClick={() =>
                                                            onReplaceMedia(
                                                                url,
                                                                name
                                                            )
                                                        }
                                                        className="aspect-square rounded border border-[#252f42] hover:border-blue-500 overflow-hidden bg-[#151b26] transition-colors"
                                                        title={
                                                            name ||
                                                            'Use this image'
                                                        }
                                                    >
                                                        <img
                                                            src={url}
                                                            alt={
                                                                name ||
                                                                `Asset ${idx + 1}`
                                                            }
                                                            className="w-full h-full object-cover"
                                                        />
                                                    </button>
                                                );
                                            })}
                                    </div>
                                </div>
                            )}
                    </div>
                </AccordionItem>
            )}

            {/* 3. APPEARANCE & COLOR SECTION */}
            <AccordionItem
                title="Appearance & Color"
                icon={Sun}
                isOpen={openSections.style}
                onToggle={() => toggleSection('style')}
                badge={
                    isAppearanceModified
                        ? `${Math.round((adjustments.opacity ?? 1) * 100)}%`
                        : null
                }
                onReset={
                    isAppearanceModified && onUpdateAdjustments
                        ? () => onUpdateAdjustments(DEFAULT_ADJUSTMENTS, true)
                        : undefined
                }
                resetTitle="Reset Appearance & Color"
            >
                <div className="space-y-4">
                    {/* Opacity */}
                    <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                            <span className="text-[11px] text-slate-400">
                                Opacity
                            </span>
                            <div
                                dir="ltr"
                                className="flex items-center gap-0.5 bg-[#151b26] px-2 py-0.5 rounded border border-[#252f42]"
                            >
                                <input
                                    type="number"
                                    min="0"
                                    max="100"
                                    value={Math.round(
                                        (adjustments.opacity ?? 1) * 100
                                    )}
                                    onChange={(e) => {
                                        const pct = parseFloat(e.target.value);
                                        if (!Number.isNaN(pct)) {
                                            onUpdateAdjustments?.(
                                                {
                                                    ...adjustments,
                                                    opacity: Math.max(
                                                        0,
                                                        Math.min(1, pct / 100)
                                                    ),
                                                },
                                                true
                                            );
                                        }
                                    }}
                                    className="w-10 bg-transparent text-right text-[11px] font-mono text-slate-200 focus:outline-none"
                                />
                                <span className="text-[10px] text-slate-500 font-mono">
                                    %
                                </span>
                            </div>
                        </div>
                        <input
                            dir="ltr"
                            type="range"
                            min="0"
                            max="1"
                            step="0.01"
                            value={adjustments.opacity ?? 1}
                            onChange={(e) =>
                                onUpdateAdjustments?.(
                                    {
                                        ...adjustments,
                                        opacity: parseFloat(e.target.value),
                                    },
                                    false
                                )
                            }
                            onMouseUp={() =>
                                onUpdateAdjustments?.({ ...adjustments }, true)
                            }
                            onTouchEnd={() =>
                                onUpdateAdjustments?.({ ...adjustments }, true)
                            }
                            className="w-full h-1.5 bg-[#1e2636] rounded-lg appearance-none cursor-pointer accent-blue-500"
                        />
                    </div>

                    {/* Filter Presets */}
                    <div className="space-y-1.5 pt-2 border-t border-[#1e2636]">
                        <span className="text-[10px] text-slate-500 font-semibold uppercase tracking-wider">
                            Look Presets
                        </span>
                        <div className="grid grid-cols-3 gap-1.5">
                            {(
                                [
                                    { key: 'cinematic', label: 'Cinematic' },
                                    { key: 'vintage', label: 'Vintage' },
                                    { key: 'bw', label: 'B&W' },
                                ] as const
                            ).map(({ key, label }) => (
                                <button
                                    key={key}
                                    type="button"
                                    onClick={() =>
                                        onUpdateAdjustments?.(
                                            {
                                                ...adjustments,
                                                ...VIDEO_FILTERS[key],
                                            },
                                            true
                                        )
                                    }
                                    className="px-2 py-1.5 bg-[#151b26] hover:bg-[#1c2433] border border-[#252f42] rounded text-[10px] font-medium text-slate-300 transition-colors text-center"
                                >
                                    {label}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Fine Color & Blur Sliders */}
                    <div className="space-y-2.5 pt-2 border-t border-[#1e2636]">
                        {/* Brightness */}
                        <div className="space-y-1">
                            <div className="flex justify-between text-[11px]">
                                <span className="text-slate-400">
                                    Brightness
                                </span>
                                <span
                                    dir="ltr"
                                    className="text-slate-400 font-mono text-[10px]"
                                >
                                    {Math.round(
                                        (adjustments.brightness ?? 1) * 100
                                    )}
                                    %
                                </span>
                            </div>
                            <input
                                dir="ltr"
                                type="range"
                                min="0.5"
                                max="1.5"
                                step="0.05"
                                value={adjustments.brightness ?? 1}
                                onChange={(e) =>
                                    onUpdateAdjustments?.(
                                        {
                                            ...adjustments,
                                            brightness: parseFloat(
                                                e.target.value
                                            ),
                                        },
                                        false
                                    )
                                }
                                onMouseUp={() =>
                                    onUpdateAdjustments?.(
                                        { ...adjustments },
                                        true
                                    )
                                }
                                onTouchEnd={() =>
                                    onUpdateAdjustments?.(
                                        { ...adjustments },
                                        true
                                    )
                                }
                                className="w-full h-1.5 bg-[#1e2636] rounded-lg appearance-none cursor-pointer accent-blue-500"
                            />
                        </div>

                        {/* Contrast */}
                        <div className="space-y-1">
                            <div className="flex justify-between text-[11px]">
                                <span className="text-slate-400">Contrast</span>
                                <span
                                    dir="ltr"
                                    className="text-slate-400 font-mono text-[10px]"
                                >
                                    {Math.round(
                                        (adjustments.contrast ?? 1) * 100
                                    )}
                                    %
                                </span>
                            </div>
                            <input
                                dir="ltr"
                                type="range"
                                min="0.5"
                                max="1.5"
                                step="0.05"
                                value={adjustments.contrast ?? 1}
                                onChange={(e) =>
                                    onUpdateAdjustments?.(
                                        {
                                            ...adjustments,
                                            contrast: parseFloat(
                                                e.target.value
                                            ),
                                        },
                                        false
                                    )
                                }
                                onMouseUp={() =>
                                    onUpdateAdjustments?.(
                                        { ...adjustments },
                                        true
                                    )
                                }
                                onTouchEnd={() =>
                                    onUpdateAdjustments?.(
                                        { ...adjustments },
                                        true
                                    )
                                }
                                className="w-full h-1.5 bg-[#1e2636] rounded-lg appearance-none cursor-pointer accent-blue-500"
                            />
                        </div>

                        {/* Saturation */}
                        <div className="space-y-1">
                            <div className="flex justify-between text-[11px]">
                                <span className="text-slate-400">
                                    Saturation
                                </span>
                                <span
                                    dir="ltr"
                                    className="text-slate-400 font-mono text-[10px]"
                                >
                                    {Math.round(
                                        (adjustments.saturation ?? 1) * 100
                                    )}
                                    %
                                </span>
                            </div>
                            <input
                                dir="ltr"
                                type="range"
                                min="0"
                                max="2"
                                step="0.05"
                                value={adjustments.saturation ?? 1}
                                onChange={(e) =>
                                    onUpdateAdjustments?.(
                                        {
                                            ...adjustments,
                                            saturation: parseFloat(
                                                e.target.value
                                            ),
                                        },
                                        false
                                    )
                                }
                                onMouseUp={() =>
                                    onUpdateAdjustments?.(
                                        { ...adjustments },
                                        true
                                    )
                                }
                                onTouchEnd={() =>
                                    onUpdateAdjustments?.(
                                        { ...adjustments },
                                        true
                                    )
                                }
                                className="w-full h-1.5 bg-[#1e2636] rounded-lg appearance-none cursor-pointer accent-blue-500"
                            />
                        </div>

                        {/* Blur */}
                        <div className="space-y-1">
                            <div className="flex justify-between text-[11px]">
                                <span className="text-slate-400">Blur</span>
                                <span
                                    dir="ltr"
                                    className="text-slate-400 font-mono text-[10px]"
                                >
                                    {adjustments.blur ?? 0}px
                                </span>
                            </div>
                            <input
                                dir="ltr"
                                type="range"
                                min="0"
                                max="20"
                                step="0.5"
                                value={adjustments.blur ?? 0}
                                onChange={(e) =>
                                    onUpdateAdjustments?.(
                                        {
                                            ...adjustments,
                                            blur: parseFloat(e.target.value),
                                        },
                                        false
                                    )
                                }
                                onMouseUp={() =>
                                    onUpdateAdjustments?.(
                                        { ...adjustments },
                                        true
                                    )
                                }
                                onTouchEnd={() =>
                                    onUpdateAdjustments?.(
                                        { ...adjustments },
                                        true
                                    )
                                }
                                className="w-full h-1.5 bg-[#1e2636] rounded-lg appearance-none cursor-pointer accent-blue-500"
                            />
                        </div>
                    </div>
                </div>
            </AccordionItem>

            {/* 4. TIMING & SPEED SECTION */}
            <AccordionItem
                title="Timing & Speed"
                icon={Clock}
                isOpen={openSections.timing}
                onToggle={() => toggleSection('timing')}
                badge={
                    selectedItem.type === 'video' && speedValue !== 1
                        ? `${speedValue}x`
                        : `${Number(selectedItem.duration ?? 5).toFixed(1)}s`
                }
            >
                <div className="space-y-3">
                    {/* Start Time & Duration */}
                    {onUpdateTiming && (
                        <div className="grid grid-cols-2 gap-2">
                            <div className="bg-[#151b26] p-2 rounded border border-[#252f42] flex flex-col gap-1">
                                <span className="text-[10px] text-slate-400">
                                    Start Time
                                </span>
                                <div
                                    dir="ltr"
                                    className="flex items-center justify-between"
                                >
                                    <input
                                        type="number"
                                        min="0"
                                        step="0.1"
                                        value={Number(
                                            (selectedItem.start ?? 0).toFixed(2)
                                        )}
                                        onChange={(e) => {
                                            const val = parseFloat(
                                                e.target.value
                                            );
                                            if (!Number.isNaN(val)) {
                                                onUpdateTiming(
                                                    {
                                                        start: Math.max(0, val),
                                                    },
                                                    true
                                                );
                                            }
                                        }}
                                        className="w-16 bg-transparent text-xs font-mono text-slate-100 focus:outline-none"
                                    />
                                    <span className="text-[10px] text-slate-500 font-mono">
                                        sec
                                    </span>
                                </div>
                            </div>

                            <div className="bg-[#151b26] p-2 rounded border border-[#252f42] flex flex-col gap-1">
                                <span className="text-[10px] text-slate-400">
                                    Duration
                                </span>
                                <div
                                    dir="ltr"
                                    className="flex items-center justify-between"
                                >
                                    <input
                                        type="number"
                                        min="0.1"
                                        step="0.1"
                                        value={Number(
                                            (
                                                selectedItem.duration ?? 5
                                            ).toFixed(2)
                                        )}
                                        onChange={(e) => {
                                            const val = parseFloat(
                                                e.target.value
                                            );
                                            if (!Number.isNaN(val)) {
                                                onUpdateTiming(
                                                    {
                                                        duration: Math.max(
                                                            0.1,
                                                            val
                                                        ),
                                                    },
                                                    true
                                                );
                                            }
                                        }}
                                        className="w-16 bg-transparent text-xs font-mono text-slate-100 focus:outline-none"
                                    />
                                    <span className="text-[10px] text-slate-500 font-mono">
                                        sec
                                    </span>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Trim In / Media Start Offset (Video Only) */}
                    {selectedItem.type === 'video' && onUpdateTrimStart && (
                        <div className="bg-[#151b26] p-2 rounded border border-[#252f42] flex items-center justify-between">
                            <span className="text-[11px] text-slate-400">
                                Trim In (Source Offset)
                            </span>
                            <div dir="ltr" className="flex items-center gap-1">
                                <input
                                    type="number"
                                    min="0"
                                    step="0.1"
                                    value={trimInValue}
                                    onChange={(e) => {
                                        const val = parseFloat(e.target.value);
                                        if (!Number.isNaN(val)) {
                                            onUpdateTrimStart(
                                                Math.max(0, val),
                                                true
                                            );
                                        }
                                    }}
                                    className="w-14 bg-transparent text-right text-xs font-mono text-slate-100 focus:outline-none"
                                />
                                <span className="text-[10px] text-slate-500 font-mono">
                                    s
                                </span>
                            </div>
                        </div>
                    )}

                    {/* Playback Speed (Video Only) */}
                    {selectedItem.type === 'video' && (
                        <div className="space-y-2 pt-2 border-t border-[#1e2636]">
                            <div className="flex items-center justify-between">
                                <span className="text-[11px] text-slate-400">
                                    Playback Speed
                                </span>
                                <span
                                    dir="ltr"
                                    className="text-[11px] font-mono text-blue-400 font-semibold"
                                >
                                    {speedValue}x
                                </span>
                            </div>
                            <div
                                dir="ltr"
                                className="grid grid-cols-6 gap-1 bg-[#151b26] p-1 rounded border border-[#252f42]"
                            >
                                {[0.5, 0.75, 1, 1.25, 1.5, 2].map((rate) => (
                                    <button
                                        key={rate}
                                        type="button"
                                        onClick={() =>
                                            onUpdateSpeed(rate, true)
                                        }
                                        className={`py-1 text-[10px] font-mono font-medium rounded transition-colors ${
                                            Math.abs(speedValue - rate) < 0.03
                                                ? 'bg-blue-600 text-white shadow-sm'
                                                : 'text-slate-400 hover:text-white hover:bg-white/5'
                                        }`}
                                    >
                                        {rate}x
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}
                </div>
            </AccordionItem>

            {/* 5. AI VIDEO TOOLS (Video Only) */}
            {selectedItem.type === 'video' && (
                <AccordionItem
                    title="AI Video Tools"
                    icon={Sparkles}
                    isOpen={Boolean(openSections.ai)}
                    onToggle={() => toggleSection('ai')}
                >
                    <div className="space-y-3">
                        <div className="p-3 bg-gradient-to-br from-indigo-900/20 to-sky-900/20 rounded-lg border border-indigo-500/30">
                            <div className="flex items-start gap-2.5 mb-2.5">
                                <div className="p-1.5 bg-indigo-500/20 rounded-md text-indigo-400 mt-0.5">
                                    <Scissors size={14} />
                                </div>
                                <div>
                                    <h4 className="text-xs font-semibold text-white">
                                        Auto-Cut Stumbles
                                    </h4>
                                    <p className="text-[10px] text-slate-400 leading-tight mt-0.5">
                                        Automatically detect and remove repeated
                                        phrases, stumbles, and long pauses.
                                    </p>
                                </div>
                            </div>

                            {!selectedItem.transcript ? (
                                <div className="text-[11px] text-slate-400 bg-black/30 p-2 rounded border border-white/5 text-center">
                                    No transcript available for this video clip.
                                </div>
                            ) : !selectedItem.aiAnalysis &&
                              stumblesList.length === 0 ? (
                                <button
                                    type="button"
                                    onClick={onAnalyzeVideo}
                                    className="w-full py-1.5 px-3 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium rounded transition-colors flex items-center justify-center gap-1.5 shadow-lg shadow-indigo-900/20"
                                >
                                    <Sparkles size={12} />
                                    <span>Analyze &amp; Detect Breaks</span>
                                </button>
                            ) : (
                                <div className="space-y-2 mt-2 pt-2 border-t border-white/10">
                                    <div className="flex justify-between items-center text-[10px]">
                                        <span className="text-emerald-400 flex items-center gap-1">
                                            <CheckCircle2 size={10} /> Analysis
                                            Complete
                                        </span>
                                    </div>

                                    {selectedItem.aiAnalysis?.feedback && (
                                        <p className="text-[10px] text-slate-300 bg-black/30 p-2 rounded border border-white/5">
                                            {selectedItem.aiAnalysis.feedback}
                                        </p>
                                    )}

                                    {stumblesList.length > 0 ? (
                                        <div className="space-y-2">
                                            <div className="p-2 bg-red-500/10 border border-red-500/20 rounded text-[10px] text-red-200">
                                                Found{' '}
                                                <strong>
                                                    {stumblesList.length}{' '}
                                                    stumbles
                                                </strong>
                                            </div>
                                            <button
                                                type="button"
                                                onClick={onApplyAutoCut}
                                                className="w-full py-1.5 px-3 bg-red-600 hover:bg-red-500 text-white text-xs font-medium rounded transition-colors flex items-center justify-center gap-1.5"
                                            >
                                                <Scissors size={12} />
                                                <span>
                                                    Auto-Cut All Stumbles
                                                </span>
                                            </button>
                                        </div>
                                    ) : (
                                        <div className="text-[10px] text-slate-400 italic text-center py-1">
                                            No stumbles detected! Great take.
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    </div>
                </AccordionItem>
            )}
        </>
    );
}
