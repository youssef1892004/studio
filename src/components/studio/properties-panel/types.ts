export interface PropertiesPanelProps {
    selectedItem: {
        id: string;
        type: 'video' | 'voice' | 'image' | 'text' | 'subtitle' | 'scene' | 'music';
        volume?: number;
        playbackRate?: number;
        name?: string;
        content?: string;
        textStyle?: any;
        transform?: { scale: number; x: number; y: number; rotation: number };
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
        duration?: number;
    } | null;
    currentGlobalSpeed: number;
    onUpdateVolume: (val: number) => void;
    onUpdateSpeed: (val: number) => void;
    onDelete: (id?: string) => void;
    onUpdateText?: (content: string, style: any) => void;
    onUpdateTransform?: (transform: {
        scale: number;
        x: number;
        y: number;
        rotation: number;
    }) => void;
    onUpdateVisibility?: (visible: boolean) => void;
    onUpdateAnimation?: (animationArg: { in?: any; out?: any }) => void;
    onUpdateAdjustments?: (adjustments: {
        brightness?: number;
        contrast?: number;
        saturation?: number;
        blur?: number;
        opacity?: number;
    }) => void;
    onUpdateCrop?: (crop: {
        x: number;
        y: number;
        width: number;
        height: number;
    }) => void;
    onUpdateMute?: (muted: boolean) => void;
    onUpdateFade?: (fadeIn: number, fadeOut: number) => void;
    onUpdateTrimStart?: (trimStart: number) => void;
    onApplyStyleToAllText?: () => void;
    onAnalyzeVideo?: () => void;
    onApplyAutoCut?: () => void;
    onDetachAudio?: () => void;
    onSplitAtPlayhead?: () => void;
    onAutoRemoveSilence?: () => void;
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
    contextItems?: any[];
    onApplyCaptionDesignPlan?: (plan: any, selectedIds?: string[]) => void;
}

export type SelectedItem = NonNullable<PropertiesPanelProps['selectedItem']>;
