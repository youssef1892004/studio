import { RenderGraph } from "./RenderGraph";

export interface CompiledFFmpeg {
    mode: "concat" | "overlay";
    args: string[];
    inputs: string[];
    filterGraph: string;
    hash: string;
    stats: {
        clips: number;
        assets: number;
        nodes: number;
    };
    expectedCanvasX?: Record<string, number>;
    expectedCanvasY?: Record<string, number>;
    expectedDuration: number;
    expectedAudioDuration: number;
}

async function computeHash(data: string): Promise<string> {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
        const msgBuffer = new TextEncoder().encode(data);
        const hashBuffer = await crypto.subtle.digest('SHA-256', msgBuffer);
        const hashArray = Array.from(new Uint8Array(hashBuffer));
        return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
    }
    return "hash_unavailable_" + Math.random().toString(36).substring(7);
}

function buildAtempoChain(rate: number): string {
    if (rate === 1) return "";
    let remaining = rate;
    const filters: string[] = [];
    
    while (remaining < 0.5) {
        filters.push("atempo=0.5");
        remaining /= 0.5;
    }
    
    while (remaining > 2.0) {
        filters.push("atempo=2.0");
        remaining /= 2.0;
    }
    
    if (remaining !== 1) {
        filters.push(`atempo=${remaining.toFixed(3)}`);
    }
    
    return filters.join(',');
}

export async function compileRenderGraph(graph: RenderGraph, assetMap: Record<string, string>): Promise<CompiledFFmpeg> {
    const W = graph.canvas.width;
    const H = graph.canvas.height;
    const FPS = graph.canvas.fps;

    let filterComplex = "";
    const inputs: string[] = [];
    const assetInputMap = new Map<string, number>();

    const expectedCanvasX: Record<string, number> = {};
    const expectedCanvasY: Record<string, number> = {};

    let totalVideoClips = graph.videoNodes.length;

    // Track input files
    const uniqueAssets = new Set<string>();
    graph.videoNodes.forEach(c => uniqueAssets.add(c.assetId));
    Object.values(graph.audioBusses).forEach(b => b.clips.forEach(c => uniqueAssets.add(c.assetId)));

    Array.from(uniqueAssets).forEach((assetId, index) => {
        // use assetId to map back to local names in Renderer
        inputs.push(assetId); 
        assetInputMap.set(assetId, index);
    });

    let canvasCount = 0;
    filterComplex += `color=s=${W}x${H}:c=black:r=${FPS}:d=${graph.duration}[canvas_0]; `;

    graph.videoNodes.forEach((clip, clipIdx) => {
        const inIdx = assetInputMap.get(clip.assetId);
        const vStream = `[${inIdx}:v]`;
        
        const trimOp = clip.operations.find(op => op.type === 'trim');
        const speedOp = clip.operations.find(op => op.type === 'speed');
        const scaleOp = clip.operations.find(op => op.type === 'scale');
        const rotateOp = clip.operations.find(op => op.type === 'rotate');
        const posOp = clip.operations.find(op => op.type === 'position');
        const opacityOp = clip.operations.find(op => op.type === 'opacity');
        
        const vFilters: string[] = [];
        if (trimOp) vFilters.push(`trim=start=${trimOp.params.start}:duration=${trimOp.params.duration}`);
        vFilters.push(speedOp ? `setpts=(PTS-STARTPTS)/${speedOp.params.rate}` : 'setpts=PTS-STARTPTS');
        
        const scaleFactor = scaleOp ? scaleOp.params.factor : 1;
        const baseHeightPercent = scaleOp?.params.baseHeightPercent ?? 100; // Fallback to 100% if not provided

        if (clip.fit === 'cover') {
            vFilters.push(`scale='max(${W}/iw\\,${H}/ih)*iw':'max(${W}/iw\\,${H}/ih)*ih'`);
            vFilters.push(`crop=${W}:${H}`);
            if (scaleFactor !== 1 || baseHeightPercent !== 100) {
                const baseH = H * (baseHeightPercent / 100);
                const targetH = Math.round(baseH * scaleFactor);
                vFilters.push(`scale=-2:${targetH}`);
            }
        } else {
            const baseH = H * (baseHeightPercent / 100);
            const targetH = Math.round(baseH * scaleFactor);
            vFilters.push(`scale=-2:${targetH}`);
        }

        if (rotateOp) {
            vFilters.push(`format=rgba`, `rotate=a=${rotateOp.params.degrees}*PI/180:c=none`);
        } else if (opacityOp) {
            vFilters.push(`format=rgba`);
        } else {
            vFilters.push(`format=yuv420p`);
        }
        
        if (opacityOp) {
            vFilters.push(`colorchannelmixer=aa=${opacityOp.params.alpha}`);
        }

        if (clip.transition) {
            const transDur = clip.transition.duration || 0.5;
            vFilters.push(`fade=t=in:st=0:d=${transDur}`);
        }
        
        vFilters.push('setsar=1');
        
        const processedStream = `[v_proc_${clipIdx}]`;
        filterComplex += `${vStream}${vFilters.join(',')}${processedStream}; `;
        
        let xExpr = '(W-w)/2';
        let yExpr = '(H-h)/2';
        let calcX = W / 2;
        let calcY = H / 2;
        
        if (posOp) {
            const px = posOp.params.xPercent / 100;
            const py = posOp.params.yPercent / 100;
            xExpr = `${W}*${px}-w/2`;
            yExpr = `${H}*${py}-h/2`;
            calcX = (W * px);
            calcY = (H * py);
        }

        expectedCanvasX[clip.id] = calcX;
        expectedCanvasY[clip.id] = calcY;
        
        const nextCanvas = `[canvas_${canvasCount + 1}]`;
        const enableStr = `enable='between(t,${clip.timelineStart},${clip.timelineStart + clip.timelineDuration})'`;
        
        filterComplex += `[canvas_${canvasCount}]${processedStream}overlay=x='${xExpr}':y='${yExpr}':${enableStr}:eof_action=pass${nextCanvas}; `;
        canvasCount++;
    });

    const finalVideo = `[canvas_${canvasCount}]`;
    filterComplex += `${finalVideo}format=yuv420p[outv]; `;

    // Audio Processing
    const allAudioClips: import('./RenderGraph').RenderClip[] = [];
    Object.values(graph.audioBusses).forEach(bus => {
        allAudioClips.push(...bus.clips);
    });

    const mixedAudioStreams: string[] = [];

    allAudioClips.forEach((clip, clipIdx) => {
        const inIdx = assetInputMap.get(clip.assetId);
        const aStream = `[${inIdx}:a]`;
        
        const trimOp = clip.operations.find(op => op.type === 'trim');
        const speedOp = clip.operations.find(op => op.type === 'speed');
        const volOp = clip.operations.find(op => op.type === 'volume');
        
        const aFilters: string[] = [];
        if (trimOp) aFilters.push(`atrim=start=${trimOp.params.start}:duration=${trimOp.params.duration}`);
        
        if (speedOp) {
            aFilters.push('asetpts=PTS-STARTPTS');
            const atempoStr = buildAtempoChain(speedOp.params.rate);
            if (atempoStr) aFilters.push(atempoStr);
        } else {
            aFilters.push('asetpts=PTS-STARTPTS');
        }
        
        if (volOp) {
            aFilters.push(`volume=${volOp.params.level}`);
        }

        const delayMs = Math.round(clip.timelineStart * 1000);
        if (delayMs > 0) {
            aFilters.push(`adelay=${delayMs}|${delayMs}`);
        }

        const processedStream = `[a_proc_${clipIdx}]`;
        filterComplex += `${aStream}${aFilters.join(',')}${processedStream}; `;
        mixedAudioStreams.push(processedStream);
    });

    if (mixedAudioStreams.length > 0) {
        filterComplex += `${mixedAudioStreams.join('')}amix=inputs=${mixedAudioStreams.length}:duration=longest[outa]`;
    } else {
        filterComplex += `anullsrc=r=44100:cl=stereo,atrim=duration=${graph.duration}[outa]`;
    }

    const args = [];
    inputs.forEach(assetId => args.push('-i', `in_${assetId}.mp4`));
    args.push('-filter_complex', filterComplex, '-map', '[outv]', '-map', '[outa]', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '18', '-c:a', 'aac', 'output.mp4');

    const expectedAudioDuration = graph.duration;
    const hash = await computeHash(filterComplex + JSON.stringify(inputs));

    return {
        mode: "overlay",
        args,
        inputs,
        filterGraph: filterComplex,
        hash,
        stats: { clips: totalVideoClips, assets: uniqueAssets.size, nodes: graph.videoNodes.length },
        expectedCanvasX,
        expectedCanvasY,
        expectedDuration: graph.duration,
        expectedAudioDuration
    };
}
