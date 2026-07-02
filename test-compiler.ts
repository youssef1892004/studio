import { buildExportManifest } from './src/lib/export/ExportManifest';
import { buildRenderGraph } from './src/lib/export/RenderGraph';
import { compileRenderGraph } from './src/lib/export/FFmpegCompiler';

const run = async () => {
    console.log("Setting up Test C Manifest...");
    const manifest = buildExportManifest(
        [
            { id: "vid1", type: "video", content: "", start: 0, duration: 10, mediaStartOffset: 0, playbackRate: 1, layerIndex: 0, transform: { x: 50, y: 50, scale: 1, rotation: 0 }, url: "blob:1", opacity: 1, adjustments: {}, isMuted: false, volume: 1 },
            { id: "vid2", type: "video", content: "", start: 0, duration: 2.5, mediaStartOffset: 0, playbackRate: 4, layerIndex: 1, transform: { x: 50, y: 50, scale: 1, rotation: 0 }, url: "blob:2", opacity: 1, adjustments: {}, isMuted: false, volume: 1 }
        ],
        10,
        { width: 1920, height: 1080, fps: 30 }
    );

    const graph = buildRenderGraph(manifest);
    const compiled = await compileRenderGraph(graph, manifest.assets as any);

    console.log("=== COMPILED FILTER GRAPH ===");
    console.log(compiled.filterGraph.split('; ').join(';\n'));
    console.log("\n=== TELEMETRY EXPECTATIONS ===");
    console.log("Expected Duration:", compiled.expectedDuration);
    console.log("Expected Audio Duration:", compiled.expectedAudioDuration);
};

run().catch(console.error);
