import {
    Trash2,
    Eye,
    EyeOff,
    Lock,
    Film,
    Image as ImageIcon,
    Mic,
    Music,
    Type,
    Sparkles,
    Subtitles,
} from 'lucide-react';
import type { PropertiesPanelProps, SelectedItem } from './types';

interface PropertiesHeaderProps {
    selectedItem: SelectedItem;
    onDelete: PropertiesPanelProps['onDelete'];
    onUpdateVisibility?: PropertiesPanelProps['onUpdateVisibility'];
    isTrackLocked?: boolean;
    lockedLayerName?: string;
}

const TYPE_META: Record<
    string,
    { label: string; badgeClass: string; Icon: any }
> = {
    video: {
        label: 'Video Clip',
        badgeClass: 'bg-blue-500/15 text-blue-400 border-blue-500/30',
        Icon: Film,
    },
    image: {
        label: 'Image Clip',
        badgeClass: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
        Icon: ImageIcon,
    },
    voice: {
        label: 'Voiceover',
        badgeClass: 'bg-violet-500/15 text-violet-400 border-violet-500/30',
        Icon: Mic,
    },
    music: {
        label: 'Audio Track',
        badgeClass: 'bg-cyan-500/15 text-cyan-400 border-cyan-500/30',
        Icon: Music,
    },
    audio: {
        label: 'Audio Clip',
        badgeClass: 'bg-cyan-500/15 text-cyan-400 border-cyan-500/30',
        Icon: Music,
    },
    sfx: {
        label: 'Sound Effect',
        badgeClass: 'bg-teal-500/15 text-teal-400 border-teal-500/30',
        Icon: Music,
    },
    text: {
        label: 'Text Layer',
        badgeClass: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
        Icon: Type,
    },
    subtitle: {
        label: 'Subtitle',
        badgeClass: 'bg-orange-500/15 text-orange-400 border-orange-500/30',
        Icon: Subtitles,
    },
    scene: {
        label: 'Scene Clip',
        badgeClass: 'bg-indigo-500/15 text-indigo-400 border-indigo-500/30',
        Icon: Sparkles,
    },
};

function formatSeconds(sec?: number): string {
    if (sec === undefined || sec === null || Number.isNaN(sec)) return '0.0s';
    return `${Number(sec).toFixed(1)}s`;
}

/** Header bar displaying the active item type badge, label, timing summary, visibility toggle, and delete action. */
export function PropertiesHeader({
    selectedItem,
    onDelete,
    onUpdateVisibility,
    isTrackLocked = false,
    lockedLayerName,
}: PropertiesHeaderProps) {
    const meta = TYPE_META[selectedItem.type] || {
        label: selectedItem.type,
        badgeClass: 'bg-slate-500/15 text-slate-300 border-slate-500/30',
        Icon: Film,
    };
    const TypeIcon = meta.Icon;

    const isVisualItem =
        selectedItem.type === 'video' ||
        selectedItem.type === 'image' ||
        selectedItem.type === 'text' ||
        selectedItem.type === 'subtitle' ||
        selectedItem.type === 'scene';

    const isVisible = selectedItem.visible !== false;
    const rawName =
        selectedItem.name ||
        selectedItem.content ||
        selectedItem.id.substring(0, 8);

    const hasTiming =
        typeof selectedItem.start === 'number' ||
        typeof selectedItem.duration === 'number';

    return (
        <div className="border-b border-[#1e2636] bg-[#111620] px-3.5 py-2.5">
            <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                    <span
                        className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wider border shrink-0 ${meta.badgeClass}`}
                    >
                        <TypeIcon size={11} />
                        {meta.label}
                    </span>

                    {isTrackLocked && (
                        <span
                            title={
                                lockedLayerName
                                    ? `Track "${lockedLayerName}" is locked`
                                    : 'Parent track is locked'
                            }
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-semibold uppercase tracking-wider bg-amber-500/15 text-amber-400 border border-amber-500/30 shrink-0"
                        >
                            <Lock size={9} />
                            Locked
                        </span>
                    )}
                </div>

                <div className="flex items-center gap-1 shrink-0">
                    {isVisualItem && onUpdateVisibility && (
                        <button
                            type="button"
                            disabled={isTrackLocked}
                            onClick={() => onUpdateVisibility(!isVisible)}
                            className={`p-1.5 rounded-md border transition-colors ${
                                isVisible
                                    ? 'bg-[#151b26] border-[#252f42] text-slate-300 hover:text-white hover:border-slate-600'
                                    : 'bg-amber-500/10 border-amber-500/30 text-amber-400 hover:bg-amber-500/20'
                            } disabled:opacity-40 disabled:pointer-events-none`}
                            title={isVisible ? 'Hide Layer' : 'Show Layer'}
                        >
                            {isVisible ? <Eye size={13} /> : <EyeOff size={13} />}
                        </button>
                    )}

                    <button
                        type="button"
                        disabled={isTrackLocked}
                        onClick={() => onDelete(selectedItem.id)}
                        className="p-1.5 rounded-md border border-[#252f42] bg-[#151b26] text-slate-400 hover:text-red-400 hover:bg-red-500/10 hover:border-red-500/30 transition-colors disabled:opacity-40 disabled:pointer-events-none"
                        title="Delete Selected Item (Del)"
                    >
                        <Trash2 size={13} />
                    </button>
                </div>
            </div>

            <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px]">
                <span
                    className="text-slate-200 font-medium truncate"
                    title={rawName}
                >
                    {rawName}
                </span>
                {hasTiming && (
                    <span
                        dir="ltr"
                        className="text-[10px] font-mono text-slate-400 shrink-0 bg-[#0d1117] px-1.5 py-0.5 rounded border border-[#1e2636]"
                    >
                        {formatSeconds(selectedItem.start ?? 0)} •{' '}
                        {formatSeconds(selectedItem.duration ?? 0)}
                    </span>
                )}
            </div>
        </div>
    );
}
