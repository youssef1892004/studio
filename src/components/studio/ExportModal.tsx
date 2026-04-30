'use client';

import { useState, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Video, Zap, Gauge, Crown, AlertTriangle, Download, Monitor } from 'lucide-react';
import { EXPORT_PRESETS, ExportPresetId, DEFAULT_PRESET } from '@/lib/export-presets';

export interface ExportSettings {
    presetId: ExportPresetId;
    resolution: '480p' | '720p' | '1080p' | 'native';
    format: 'mp4';
    width?: number; // Optional exact width passed from dynamic aspect ratios
    height?: number; // Optional exact height passed from dynamic aspect ratios
}

const RESOLUTION_OPTIONS_BASE = [
    { value: '1080p' as const, label: '1080p', width: 1920, height: 1080, desc: 'Full HD' },
    { value: '720p' as const, label: '720p', width: 1280, height: 720, desc: 'HD' },
    { value: '480p' as const, label: '480p', width: 854, height: 480, desc: 'SD' },
];

export interface ExportModalProps {
    isOpen: boolean;
    onClose: () => void;
    onExport: (settings: ExportSettings) => void;
    isExporting: boolean;
    nativeDimensions?: { width: number; height: number };
    aspectRatio?: string | number;
}

// Fixed heights for quality tiers
const TIER_HEIGHTS = {
    '1080p': 1080,
    '720p': 720,
    '480p': 480,
};

export default function ExportModal({ isOpen, onClose, onExport, isExporting, nativeDimensions, aspectRatio = '16:9' }: ExportModalProps) {
    const [selectedPreset, setSelectedPreset] = useState<ExportPresetId>(DEFAULT_PRESET);
    const [resolution, setResolution] = useState<'480p' | '720p' | '1080p' | 'native'>('1080p');

    // Parse aspect ratio
    const parsedRatio = useMemo(() => {
        if (typeof aspectRatio === 'number') return aspectRatio;
        const [w, h] = aspectRatio.split(':').map(Number);
        if (!isNaN(w) && !isNaN(h) && h !== 0) return w / h;
        return 16 / 9; // Fallback
    }, [aspectRatio]);

    const resolutionOptions = useMemo(() => {
        const options = [
            {
                value: '1080p' as const,
                label: '1080p',
                width: Math.round(TIER_HEIGHTS['1080p'] * parsedRatio / 2) * 2,
                height: TIER_HEIGHTS['1080p'],
                desc: 'Full HD'
            },
            {
                value: '720p' as const,
                label: '720p',
                width: Math.round(TIER_HEIGHTS['720p'] * parsedRatio / 2) * 2,
                height: TIER_HEIGHTS['720p'],
                desc: 'HD'
            },
            {
                value: '480p' as const,
                label: '480p',
                width: Math.round(TIER_HEIGHTS['480p'] * parsedRatio / 2) * 2,
                height: TIER_HEIGHTS['480p'],
                desc: 'SD'
            }
        ];

        // For portrait (ratio < 1), we constrain by width instead to prevent massive heights
        if (parsedRatio < 1) {
            options.forEach(opt => {
                const targetWidth = opt.height; // Use the height as the target width for portrait
                opt.width = targetWidth;
                opt.height = Math.round((targetWidth / parsedRatio) / 2) * 2;
            });
        }

        return [
            ...(nativeDimensions ? [{
                value: 'native' as const,
                label: 'Native',
                width: nativeDimensions.width,
                height: nativeDimensions.height,
                desc: 'Source'
            }] : []),
            ...options
        ];
    }, [nativeDimensions, parsedRatio]);

    const handleExport = () => {
        const selectedOption = resolutionOptions.find(o => o.value === resolution);
        onExport({
            presetId: selectedPreset,
            resolution,
            format: 'mp4',
            // Export width/height dynamically based on aspect ratio mapping
            width: selectedOption?.width,
            height: selectedOption?.height
        });
    };

    if (!isOpen) return null;

    const selectedPresetData = EXPORT_PRESETS[selectedPreset];

    return (
        <AnimatePresence>
            <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
                <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    onClick={onClose}
                    className="absolute inset-0 bg-black/70 backdrop-blur-sm"
                />

                <motion.div
                    initial={{ opacity: 0, scale: 0.95, y: 20 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.95, y: 20 }}
                    className="bg-zinc-900 border border-zinc-800 rounded-2xl shadow-2xl w-full max-w-2xl relative z-10 overflow-hidden"
                >
                    {/* Header */}
                    <div className="flex items-center justify-between p-6 border-b border-zinc-800 bg-gradient-to-b from-zinc-900 to-zinc-900/50">
                        <div className="flex items-center gap-3">
                            <div className="w-12 h-12 rounded-xl bg-primary/10 flex items-center justify-center text-primary">
                                <Video className="w-6 h-6" />
                            </div>
                            <div>
                                <h2 className="text-2xl font-bold text-white">تصدير الفيديو</h2>
                                <p className="text-sm text-zinc-400">اختر الجودة والدقة المناسبة</p>
                            </div>
                        </div>
                        <button
                            onClick={onClose}
                            className="text-zinc-500 hover:text-white transition-colors p-2 rounded-lg hover:bg-zinc-800"
                            disabled={isExporting}
                        >
                            <X className="w-5 h-5" />
                        </button>
                    </div>

                    <div className="p-6 space-y-6">
                        {/* Resolution Selector - MORE PROMINENT */}
                        <div>
                            <label className="text-sm font-bold text-white mb-3 flex items-center gap-2">
                                <Monitor className="w-4 h-4 text-primary" />
                                الدقة (Resolution)
                            </label>
                            <div className="grid grid-cols-4 gap-3">
                                {resolutionOptions.map((res) => (
                                    <button
                                        key={res.value}
                                        onClick={() => setResolution(res.value)}
                                        disabled={isExporting}
                                        className={`p-4 rounded-xl border-2 transition-all text-center ${resolution === res.value
                                            ? 'border-primary bg-primary/10 shadow-lg shadow-primary/20'
                                            : 'border-zinc-800 bg-zinc-900/50 hover:bg-zinc-800 hover:border-zinc-700'
                                            }`}
                                    >
                                        <div className={`text-2xl font-bold ${resolution === res.value ? 'text-primary' : 'text-white'}`}>
                                            {res.label}
                                        </div>
                                        <div className="text-xs text-zinc-500 mt-1">{res.desc}</div>
                                        <div className="text-[10px] text-zinc-600 mt-1 font-mono">
                                            {res.width}×{res.height}
                                        </div>
                                    </button>
                                ))}
                            </div>
                        </div>

                        {/* Quality Presets */}
                        <div>
                            <label className="text-sm font-bold text-white mb-3 flex items-center gap-2">
                                <Gauge className="w-4 h-4 text-primary" />
                                الجودة والسرعة (Quality & Speed)
                            </label>
                            <div className="grid grid-cols-2 gap-3">
                                {/* 30 FPS Presets */}
                                <button
                                    onClick={() => setSelectedPreset('fast_30')}
                                    disabled={isExporting}
                                    className={`p-4 rounded-xl border-2 transition-all text-right ${selectedPreset === 'fast_30'
                                        ? 'border-primary bg-primary/5'
                                        : 'border-zinc-800 bg-zinc-900/50 hover:bg-zinc-800 hover:border-zinc-700'
                                        }`}
                                >
                                    <div className="flex items-center gap-2 mb-2">
                                        <Zap className="w-5 h-5 text-yellow-500" />
                                        <span className={`font-bold ${selectedPreset === 'fast_30' ? 'text-primary' : 'text-white'}`}>
                                            سريع
                                        </span>
                                        <span className="mr-auto text-xs bg-emerald-500/20 text-emerald-400 px-2 py-0.5 rounded font-bold">
                                            30 FPS
                                        </span>
                                    </div>
                                    <p className="text-xs text-zinc-500">أسرع تصدير للمراجعة السريعة</p>
                                </button>

                                <button
                                    onClick={() => setSelectedPreset('fast_60')}
                                    disabled={isExporting}
                                    className={`p-4 rounded-xl border-2 transition-all text-right ${selectedPreset === 'fast_60'
                                        ? 'border-primary bg-primary/5'
                                        : 'border-zinc-800 bg-zinc-900/50 hover:bg-zinc-800 hover:border-zinc-700'
                                        }`}
                                >
                                    <div className="flex items-center gap-2 mb-2">
                                        <Zap className="w-5 h-5 text-yellow-500" />
                                        <span className={`font-bold ${selectedPreset === 'fast_60' ? 'text-primary' : 'text-white'}`}>
                                            سريع
                                        </span>
                                        <span className="mr-auto text-xs bg-blue-500/20 text-blue-400 px-2 py-0.5 rounded font-bold">
                                            60 FPS
                                        </span>
                                    </div>
                                    <p className="text-xs text-zinc-500">سلاسة عالية + سرعة جيدة</p>
                                </button>

                                <button
                                    onClick={() => setSelectedPreset('balanced_30')}
                                    disabled={isExporting}
                                    className={`p-4 rounded-xl border-2 transition-all text-right ${selectedPreset === 'balanced_30'
                                        ? 'border-primary bg-primary/5'
                                        : 'border-zinc-800 bg-zinc-900/50 hover:bg-zinc-800 hover:border-zinc-700'
                                        }`}
                                >
                                    <div className="flex items-center gap-2 mb-2">
                                        <Gauge className="w-5 h-5 text-blue-500" />
                                        <span className={`font-bold ${selectedPreset === 'balanced_30' ? 'text-primary' : 'text-white'}`}>
                                            متوازن ⭐
                                        </span>
                                        <span className="mr-auto text-xs bg-emerald-500/20 text-emerald-400 px-2 py-0.5 rounded font-bold">
                                            30 FPS
                                        </span>
                                    </div>
                                    <p className="text-xs text-zinc-500">الأفضل للنشر على المنصات</p>
                                </button>

                                <button
                                    onClick={() => setSelectedPreset('balanced_60')}
                                    disabled={isExporting}
                                    className={`p-4 rounded-xl border-2 transition-all text-right ${selectedPreset === 'balanced_60'
                                        ? 'border-primary bg-primary/5'
                                        : 'border-zinc-800 bg-zinc-900/50 hover:bg-zinc-800 hover:border-zinc-700'
                                        }`}
                                >
                                    <div className="flex items-center gap-2 mb-2">
                                        <Gauge className="w-5 h-5 text-blue-500" />
                                        <span className={`font-bold ${selectedPreset === 'balanced_60' ? 'text-primary' : 'text-white'}`}>
                                            متوازن
                                        </span>
                                        <span className="mr-auto text-xs bg-blue-500/20 text-blue-400 px-2 py-0.5 rounded font-bold">
                                            60 FPS
                                        </span>
                                    </div>
                                    <p className="text-xs text-zinc-500">جودة ممتازة مع سلاسة عالية</p>
                                </button>

                                <button
                                    onClick={() => setSelectedPreset('pro_30')}
                                    disabled={isExporting}
                                    className={`p-4 rounded-xl border-2 transition-all text-right ${selectedPreset === 'pro_30'
                                        ? 'border-primary bg-primary/5'
                                        : 'border-zinc-800 bg-zinc-900/50 hover:bg-zinc-800 hover:border-zinc-700'
                                        }`}
                                >
                                    <div className="flex items-center gap-2 mb-2">
                                        <Crown className="w-5 h-5 text-amber-500" />
                                        <span className={`font-bold ${selectedPreset === 'pro_30' ? 'text-primary' : 'text-white'}`}>
                                            احترافي
                                        </span>
                                        <span className="mr-auto text-xs bg-emerald-500/20 text-emerald-400 px-2 py-0.5 rounded font-bold">
                                            30 FPS
                                        </span>
                                    </div>
                                    <p className="text-xs text-zinc-500">أعلى جودة للمشاريع النهائية</p>
                                </button>

                                <button
                                    onClick={() => setSelectedPreset('pro_60')}
                                    disabled={isExporting}
                                    className={`p-4 rounded-xl border-2 transition-all text-right ${selectedPreset === 'pro_60'
                                        ? 'border-primary bg-primary/5'
                                        : 'border-zinc-800 bg-zinc-900/50 hover:bg-zinc-800 hover:border-zinc-700'
                                        }`}
                                >
                                    <div className="flex items-center gap-2 mb-2">
                                        <Crown className="w-5 h-5 text-amber-500" />
                                        <span className={`font-bold ${selectedPreset === 'pro_60' ? 'text-primary' : 'text-white'}`}>
                                            احترافي
                                        </span>
                                        <span className="mr-auto text-xs bg-blue-500/20 text-blue-400 px-2 py-0.5 rounded font-bold">
                                            60 FPS
                                        </span>
                                    </div>
                                    <p className="text-xs text-zinc-500">الأفضل مطلقاً (وقت أطول)</p>
                                </button>
                            </div>
                        </div>

                        {/* Technical Summary */}
                        <div className="bg-zinc-800/50 rounded-xl p-4 border border-zinc-700">
                            <div className="grid grid-cols-3 gap-4 text-center">
                                <div>
                                    <div className="text-xs text-zinc-400 mb-1">الدقة</div>
                                    <div className="text-lg font-bold text-white">{resolution}</div>
                                </div>
                                <div>
                                    <div className="text-xs text-zinc-400 mb-1">معدل الإطارات</div>
                                    <div className="text-lg font-bold text-emerald-400">{selectedPresetData.fps} FPS</div>
                                </div>
                                <div>
                                    <div className="text-xs text-zinc-400 mb-1">الجودة</div>
                                    <div className="text-lg font-bold text-blue-400">CRF {selectedPresetData.crf}</div>
                                </div>
                            </div>
                        </div>

                        {/* Warning for 60 FPS */}
                        {selectedPresetData.fps === 60 && (
                            <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-3 flex items-start gap-3">
                                <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
                                <p className="text-xs text-amber-400 leading-relaxed">
                                    <strong>ملاحظة:</strong> 60 FPS يحتاج وقت تصدير أطول (~2x) وحجم ملف أكبر. مناسب للفيديوهات ذات الحركة السريعة.
                                </p>
                            </div>
                        )}
                    </div>

                    {/* Footer Actions */}
                    <div className="p-6 border-t border-zinc-800 bg-zinc-900/50 flex justify-end gap-3">
                        <button
                            onClick={onClose}
                            disabled={isExporting}
                            className="px-6 py-3 rounded-xl font-bold text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors disabled:opacity-50"
                        >
                            إلغاء
                        </button>
                        <button
                            onClick={handleExport}
                            disabled={isExporting}
                            className="px-8 py-3 bg-gradient-to-r from-primary to-primary/80 hover:from-primary/90 hover:to-primary/70 text-white font-bold rounded-xl shadow-lg shadow-primary/30 flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed transition-all active:scale-95"
                        >
                            {isExporting ? (
                                <>
                                    <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                                    جاري التصدير...
                                </>
                            ) : (
                                <>
                                    <Download className="w-5 h-5" />
                                    بدء التصدير
                                </>
                            )}
                        </button>
                    </div>
                </motion.div>
            </div>
        </AnimatePresence>
    );
}
