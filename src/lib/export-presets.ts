/**
 * Export Quality Presets
 * Ordered from fastest (rank 1) to slowest (rank 6)
 */

export type ExportPresetId =
    | 'fast_30' | 'fast_60'
    | 'balanced_30' | 'balanced_60'
    | 'pro_30' | 'pro_60';

export type ExportPreset = {
    id: ExportPresetId;
    label: string;
    description: string;

    fps: 30 | 60;

    // FFmpeg x264 preset (speed vs quality tradeoff)
    // ultrafast = fastest / slow = slowest with best quality
    x264Preset: 'ultrafast' | 'veryfast' | 'fast' | 'medium' | 'slow';

    // CRF: lower = better quality, larger file, longer time
    // Range: 18 (visually lossless) to 30 (lower quality)
    crf: number;

    // Audio bitrate in kbps
    audioKbps: 128 | 160 | 192;

    // Display order (lower = faster)
    rank: number;
};

export const EXPORT_PRESETS: Record<ExportPresetId, ExportPreset> = {
    fast_30: {
        id: 'fast_30',
        label: 'سريع 30FPS',
        description: 'أسرع تصدير للمراجعة',
        fps: 30,
        x264Preset: 'ultrafast',
        crf: 30,
        audioKbps: 128,
        rank: 1,
    },
    fast_60: {
        id: 'fast_60',
        label: 'سريع 60FPS',
        description: 'سلاسة أعلى لكن وقت أطول',
        fps: 60,
        x264Preset: 'ultrafast',
        crf: 30,
        audioKbps: 128,
        rank: 2,
    },
    balanced_30: {
        id: 'balanced_30',
        label: 'متوازن 30FPS ⭐',
        description: 'أفضل اختيار للنشر',
        fps: 30,
        x264Preset: 'veryfast',
        crf: 23,
        audioKbps: 160,
        rank: 3,
    },
    balanced_60: {
        id: 'balanced_60',
        label: 'متوازن 60FPS',
        description: 'جودة ممتازة وسلاسة عالية',
        fps: 60,
        x264Preset: 'veryfast',
        crf: 23,
        audioKbps: 160,
        rank: 4,
    },
    pro_30: {
        id: 'pro_30',
        label: 'احترافي 30FPS',
        description: 'جودة أعلى للمشاريع النهائية',
        fps: 30,
        x264Preset: 'slow',
        crf: 18,
        audioKbps: 192,
        rank: 5,
    },
    pro_60: {
        id: 'pro_60',
        label: 'احترافي 60FPS',
        description: 'أعلى جودة (وقت أطول)',
        fps: 60,
        x264Preset: 'slow',
        crf: 18,
        audioKbps: 192,
        rank: 6,
    },
};

export const DEFAULT_PRESET: ExportPresetId = 'balanced_30';

/**
 * Get presets ordered from fastest to slowest
 */
export const EXPORT_PRESET_LIST = Object.values(EXPORT_PRESETS).sort((a, b) => a.rank - b.rank);

/**
 * Resolution mapping for export
 */
export const RES_MAP = {
    '480p': { width: 854, height: 480, label: 'SD' },
    '720p': { width: 1280, height: 720, label: 'HD' },
    '1080p': { width: 1920, height: 1080, label: 'Full HD' },
    '2k': { width: 2560, height: 1440, label: '2K QHD' },
    '4k': { width: 3840, height: 2160, label: '4K UHD' },
} as const;

