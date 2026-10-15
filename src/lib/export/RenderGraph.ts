import { ExportManifest, ExportVideoTrack, ExportAudioTrack } from "./ExportManifest";

export interface RenderCapabilities {
    opacity: boolean;
    text: boolean;
    transitions: boolean;
    masks: boolean;
    speed: boolean;
    transforms: boolean;
    timeStretch: boolean;
}

export type RenderOperationType = 'trim' | 'speed' | 'scale' | 'rotate' | 'position' | 'opacity' | 'volume';

export interface RenderOperation {
    type: RenderOperationType;
    params: any;
}

export interface RenderClip {
    id: string;
    assetId: string;
    type: 'video' | 'image' | 'audio';
    
    // Timeline coordinates
    timelineStart: number;
    timelineDuration: number;
    
    // Media coordinates
    mediaStartOffset: number;
    sourceDuration: number; // Pre-speed duration (amount of media consumed)
    
    // Operations pipeline
    operations: RenderOperation[];
}

export interface RenderNode {
    id: string;
    assetId: string;
    type: 'video' | 'audio' | 'text' | 'image';
    timelineStart: number;
    timelineDuration: number;
    mediaStartOffset: number;
    sourceDuration: number;
    zIndex: number;
    fit?: 'cover' | 'contain';
    operations: RenderOperation[];
    transition?: any;
}

export interface RenderLayer {
    zOrder: number;
    clips: RenderClip[];
}

export interface AudioBus {
    type: 'voice' | 'music' | 'sfx' | 'ambient';
    clips: RenderClip[];
}

export interface RenderGraph {
    duration: number;
    canvas: {
        width: number;
        height: number;
        fps: number;
    };
    videoNodes: RenderNode[];
    audioBusses: {
        voice: { clips: RenderClip[] };
        music: { clips: RenderClip[] };
        sfx: { clips: RenderClip[] };
        ambient: { clips: RenderClip[] };
    };
    capabilities: RenderCapabilities;
}

export function buildRenderGraph(manifest: ExportManifest): RenderGraph {
    const graph: RenderGraph = {
        duration: manifest.duration,
        canvas: { ...manifest.settings },
        videoNodes: [],
        audioBusses: {
            voice: { clips: [] },
            music: { clips: [] },
            sfx: { clips: [] },
            ambient: { clips: [] }
        },
        capabilities: {
            text: false,
            opacity: true,
            transitions: true,
            masks: false,
            speed: true,
            transforms: true,
            timeStretch: true,
        }
    };

    // Helper to extract operations
    const buildVideoOperations = (v: ExportVideoTrack): RenderOperation[] => {
        const ops: RenderOperation[] = [];
        
        ops.push({ type: 'trim', params: { start: v.mediaStartOffset, duration: v.duration * v.playbackRate } });
        
        if (v.playbackRate !== 1) {
            ops.push({ type: 'speed', params: { rate: v.playbackRate } });
        }
        
        // Always pass scale operation to provide base size even if factor is 1
        ops.push({ 
            type: 'scale', 
            params: { 
                factor: v.transform.scale,
                baseWidthPercent: v.transform.baseWidthPercent,
                baseHeightPercent: v.transform.baseHeightPercent
            } 
        });
        
        if (v.transform.rotation !== 0) {
            ops.push({ type: 'rotate', params: { degrees: v.transform.rotation } });
        }
        
        if (v.transform.xPercent !== 50 || v.transform.yPercent !== 50) {
            ops.push({ type: 'position', params: { xPercent: v.transform.xPercent, yPercent: v.transform.yPercent } });
        }

        if (v.opacity !== 1) {
            ops.push({ type: 'opacity', params: { alpha: v.opacity } });
        }

        if (v.volume !== undefined && v.volume !== 1) {
            ops.push({ type: 'volume', params: { level: v.isMuted ? 0 : v.volume } });
        } else if (v.isMuted) {
            ops.push({ type: 'volume', params: { level: 0 } });
        }

        return ops;
    };

    // Helper to infer audio bus
    const inferBusFromItemType = (type: string): 'voice' | 'music' | 'sfx' | 'ambient' => {
        if (type === 'video' || type === 'scene' || type === 'voice') return 'voice';
        if (type === 'sfx') return 'sfx';
        return 'music'; // default for 'music', 'audio', etc.
    };

    // Push Video Tracks as Independent Nodes
    manifest.videoTracks.forEach(v => {
        const node: RenderNode = {
            id: v.id,
            assetId: v.assetId,
            type: 'video', // we treat everything as video internally for now
            timelineStart: v.start,
            timelineDuration: v.duration,
            mediaStartOffset: v.mediaStartOffset,
            sourceDuration: v.duration * v.playbackRate,
            zIndex: v.zOrder,
            fit: v.fit,
            operations: buildVideoOperations(v),
            transition: (v as any).transition,
        };

        graph.videoNodes.push(node);
        
        // Audio part of the video track (Deep clone to avoid reference mutations)
        const busName = inferBusFromItemType(v.originalType || 'video');
        graph.audioBusses[busName].clips.push(JSON.parse(JSON.stringify(node)));
    });

    // Sort nodes explicitly by zIndex, then by timelineStart
    graph.videoNodes.sort((a, b) => {
        if (a.zIndex !== b.zIndex) return a.zIndex - b.zIndex;
        return a.timelineStart - b.timelineStart;
    });

    // Handle pure Audio Tracks
    manifest.audioTracks.forEach(a => {
        const busName = inferBusFromItemType(a.originalType || 'audio');
        
        const clip: RenderClip = {
            id: a.id,
            assetId: a.assetId,
            type: 'audio',
            timelineStart: a.start,
            timelineDuration: a.duration,
            mediaStartOffset: a.mediaStartOffset,
            sourceDuration: a.duration * a.playbackRate,
            operations: [
                { type: 'trim', params: { start: a.mediaStartOffset, duration: a.duration * a.playbackRate } },
                ...(a.playbackRate !== 1 ? [{ type: 'speed', params: { rate: a.playbackRate } } as RenderOperation] : []),
                { type: 'volume', params: { level: a.isMuted ? 0 : a.volume } }
            ]
        };

        graph.audioBusses[busName].clips.push(clip);
    });

    return graph;
}

export function validateRenderGraph(graph: RenderGraph): string[] {
    const errors: string[] = [];

    // Check capabilities
    graph.videoNodes.forEach(node => {
        const hasOpacity = node.operations.some(op => op.type === 'opacity');
        if (hasOpacity && !graph.capabilities.opacity) {
            errors.push(`Opacity is not yet supported by renderer (Clip ${node.id})`);
        }
    });

    return errors;
}
