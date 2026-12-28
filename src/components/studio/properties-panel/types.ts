export interface PropertiesPanelProps {
    selectedItem: {
        id: string;
        type: 'video' | 'voice' | 'image' | 'text' | 'subtitle' | 'scene' | 'music' | 'audio' | 'sfx' | 'effect';
        volume?: number;
        playbackRate?: number;
        name?: string;
        content?: string;
        url?: string;
        audioUrl?: string;
        layerId?: string;
        start?: number;
        duration?: number;
        sourceDuration?: number;
        textStyle?: any;
        transform?: {
            scale: number;
            x: number;
            y: number;
            rotation: number;
            fit?: 'cover' | 'contain' | 'fill' | 'native';
            baseWidthPercent?: number;
            baseHeightPercent?: number;
        };
        opacity?: number;
        visible?: boolean;
        animation?: {
            in?: any;
            out?: any;
        };
        adjustments?: {
            brightness?: number;
            contrast?: number;
            saturation?: number;
            blur?: number;
            opacity?: number;
        };
        crop?: {
            x: number;
            y: number;
            width: number;
            height: number;
        };
        isMuted?: boolean;
        fadeIn?: number;
        fadeOut?: number;
        trimStart?: number;
        mediaStartOffset?: number;
        transcript?: any;
        stumbleAnalysis?: any[];
        aiAnalysis?: {
            feedback?: string;
            stumblesToCut?: { start: number; end: number; reason?: string; text: string }[];
        };
        motionGraphics?: import('@/lib/motion-graphics/types').MotionGraphicsDocument;
    } | null;
    selectedItems?: SelectedItem[];
    isTrackLocked?: boolean;
    lockedLayerName?: string;
    currentGlobalSpeed: number;
    onUpdateMotionGraphics?: (doc: any, isCommit?: boolean) => void;
    onUpdateVolume: (val: number, isCommit?: boolean) => void;
    onApplyVolumeToTrack?: (val: number) => void;
    onUpdateSpeed: (val: number, isCommit?: boolean) => void;
    onDelete: (id?: string) => void;
    onUpdateText?: (content: string, style: any, isCommit?: boolean) => void;
    onUpdateTransform?: (
        transform: {
            scale: number;
            x: number;
            y: number;
            rotation: number;
            fit?: 'cover' | 'contain' | 'fill' | 'native';
            baseWidthPercent?: number;
            baseHeightPercent?: number;
        },
        isCommit?: boolean
    ) => void;
    onUpdateVisibility?: (visible: boolean) => void;
    onUpdateAnimation?: (animationArg: { in?: any; out?: any }, isCommit?: boolean) => void;
    onUpdateAdjustments?: (adjustments: {
        brightness?: number;
        contrast?: number;
        saturation?: number;
        blur?: number;
        opacity?: number;
    }, isCommit?: boolean) => void;
    onUpdateCrop?: (crop: {
        x: number;
        y: number;
        width: number;
        height: number;
    }, isCommit?: boolean) => void;
    onUpdateTiming?: (patch: { start?: number; duration?: number }, isCommit?: boolean) => void;
    onReplaceMedia?: (url: string, name?: string) => void;
    onUpdateMute?: (muted: boolean) => void;
    onUpdateFade?: (fadeIn: number, fadeOut: number, isCommit?: boolean) => void;
    onUpdateTrimStart?: (trimStart: number, isCommit?: boolean) => void;
    onApplyStyleToAllText?: () => void;
    onAnalyzeVideo?: () => void;
    onApplyAutoCut?: () => void;
    onDetachAudio?: () => void;
    onSplitAtPlayhead?: () => void;
    onAutoRemoveSilence?: () => void;
    onClearSelection?: () => void;
    canvasSettings?: {
        bgColor: string;
        blur: boolean;
        safeZone: string;
        padding: string;
    };
    onUpdateCanvasSettings?: (settings: any) => void;
    activePresetId?: string;
    onUpdatePreset?: (presetId: string) => void;
    projectId?: string;
    projectAssets?: any[];
    contextItems?: any[];
    onApplyCaptionDesignPlan?: (plan: any, selectedIds?: string[]) => void;
    selectedMotionElementId?: string | null;
    onSelectMotionElementId?: (id: string | null) => void;
    currentTime?: number;
    canUndo?: boolean;
    canRedo?: boolean;
    onUndo?: () => void;
    onRedo?: () => void;
    onApplyMotionScene?: (doc: any, duration: number) => void;
}

export type SelectedItem = NonNullable<PropertiesPanelProps['selectedItem']>;

export const DEFAULT_TRANSFORM = {
    x: 50,
    y: 50,
    scale: 1,
    rotation: 0,
};

