/**
 * Deterministic JSON State
 * 
 * This file defines the mathematical, absolute truth of a project's timeline.
 * It is completely stripped of UI concepts (like "center" or "snapToEdge")
 * and relies strictly on frames, absolute coordinates, and exact numeric maps.
 * 
 * Mismatch Mitigation: Both WebGL (Client) and FFmpeg (Server) MUST interpret 
 * these interfaces identically.
 */

export interface Position {
    x: number; // Exact pixels from left
    y: number; // Exact pixels from top
}

export interface Size {
    width: number;
    height: number;
}

export interface RenderEffect {
    type: 'blur' | 'brightness' | 'contrast' | 'grayscale';
    // Mapped mathematically. 
    // e.g. blur maps to FFmpeg's boxblur radius, brightness maps to eq=brightness.
    value: number; 
}

export interface MuejamLayer {
    id: string;
    type: 'video' | 'image' | 'text';
    sourceUrl?: string; // Resolved CDN / S3 / API url
    
    // Type: text specifics
    textPayload?: string;
    fontSize?: number;
    fontFamily?: string;
    hexColor?: string;

    // Strict Timing in FRAMES (No seconds, prevents rounding float errors)
    startFrame: number;
    endFrame: number;
    
    // Native source slicing (e.g., if trimming a video)
    sourceStartFrame?: number; 
    
    // Spatial positioning
    position: Position;
    size: Size;
    zIndex: number;
    opacity: number; // 0.0 to 1.0
    
    effects: RenderEffect[];
}

export interface AudioLayer {
    id: string;
    sourceUrl: string;
    startFrame: number; // Timeline start
    endFrame: number;   // Timeline end
    sourceStartFrame: number; // Native file start offset
    volume: number; // 0.0 to 1.0 (Linear scale)
}

export interface DeterministicTimeline {
    version: 'v3.0.0';
    resolution: Size; // Enforced limits: 1920x1080 -> 1280x720
    fps: 30 | 60;     // Strictly locked FPS
    totalFrames: number;
    layers: MuejamLayer[];
    audioTracks: AudioLayer[];
    exportQuality: 'high' | 'medium' | 'efficiency';
}
