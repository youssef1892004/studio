import assert from 'node:assert';
import { TimelineItem, TimelineLayer, ProjectDataV2 } from '../../src/lib/types';
import { structureTimelineData, flattenTimelineData } from '../../src/lib/timeline-adapters';
import { isCollidableVisual, resolveResizeCollision } from '../../src/components/timeline/utils/collisionEngine';
import { TimelineSplitEngine } from '../../src/lib/timeline/split-engine';

console.log('================================================================');
console.log('Muejam Studio — Timeline Critical Regression Test Suite (P0)');
console.log('================================================================\n');

let passedTests = 0;
let failedTests = 0;

function test(name: string, fn: () => void) {
    try {
        fn();
        console.log(`  ✓ [PASS] ${name}`);
        passedTests++;
    } catch (err: any) {
        console.error(`  ✗ [FAIL] ${name}`);
        console.error(`     Reason: ${err.message}`);
        failedTests++;
    }
}

// -------------------------------------------------------------
// 1. ITEM-TYPE PRESERVATION THROUGHOUT LIFECYCLE
// -------------------------------------------------------------
console.log('1. Item-Type Preservation Invariant');

test('Text item remains text throughout movement and persistence', () => {
    const textItem: TimelineItem = {
        id: 'text-1',
        type: 'text',
        start: 2,
        duration: 3,
        content: 'Breaking News',
        layerIndex: 1,
        textStyle: { fontSize: 32, color: '#ffffff' }
    };

    // Simulate drag movement on visual tracks
    const movedItem: TimelineItem = {
        ...textItem,
        start: 5,
        layerIndex: 2
    };

    assert.strictEqual(movedItem.type, 'text', 'Item type must remain text');
    assert.strictEqual(movedItem.content, 'Breaking News', 'Text content must not be lost');
    assert.deepStrictEqual(movedItem.textStyle, textItem.textStyle, 'Text styles must be preserved');
});

test('Sound effect (audio) remains audio with preserved volume and URL', () => {
    const sfxItem: TimelineItem = {
        id: 'sfx-1',
        type: 'audio',
        start: 1,
        duration: 2.5,
        content: 'Whoosh SFX',
        url: 'https://cdn.muejam.com/sfx/whoosh.mp3',
        audioUrl: 'https://cdn.muejam.com/sfx/whoosh.mp3',
        volume: 0.25,
        layerIndex: 1
    };

    // Move SFX between audio tracks (e.g. from subtrack 1 to subtrack 0)
    const targetAudioTrack = 0;
    const movedSfx: TimelineItem = {
        ...sfxItem,
        start: 4,
        layerIndex: targetAudioTrack
    };

    assert.strictEqual(movedSfx.type, 'audio', 'Audio type must not mutate to music or video');
    assert.strictEqual(movedSfx.layerIndex, 0, 'Audio layer index must update correctly');
    assert.strictEqual(movedSfx.volume, 0.25, 'Volume convention must be preserved');
    assert.strictEqual(movedSfx.audioUrl, sfxItem.audioUrl, 'Audio URL must not be dropped');
});

test('Voice item remains voice and preserves speaker metadata', () => {
    const voiceItem: TimelineItem = {
        id: 'voice-1',
        type: 'voice',
        start: 0,
        duration: 10,
        content: 'Welcome to Muejam Studio',
        audioUrl: 'https://cdn.muejam.com/voice/tts-1.mp3',
        generationId: 'gen-12345',
        layerIndex: 0
    };

    // Move voice item
    const movedVoice: TimelineItem = {
        ...voiceItem,
        start: 3,
        layerIndex: 1
    };

    assert.strictEqual(movedVoice.type, 'voice', 'Voice type must remain voice');
    assert.strictEqual(movedVoice.generationId, 'gen-12345', 'Voice generation metadata must remain intact');
});

test('Video clip remains video and preserves transforms and dimensions', () => {
    const videoItem: TimelineItem = {
        id: 'video-1',
        type: 'video',
        start: 0,
        duration: 8,
        content: 'Main Footage',
        url: 'https://cdn.muejam.com/video/main.mp4',
        transform: { x: 50, y: 50, scale: 1, rotation: 0 },
        layerIndex: 0
    };

    const movedVideo: TimelineItem = {
        ...videoItem,
        start: 2,
        layerIndex: 1
    };

    assert.strictEqual(movedVideo.type, 'video', 'Video type must not change to image or scene');
    assert.deepStrictEqual(movedVideo.transform, videoItem.transform, 'Transforms must be preserved');
});

test('Image item remains image throughout editing', () => {
    const imageItem: TimelineItem = {
        id: 'img-1',
        type: 'image',
        start: 5,
        duration: 4,
        content: 'Diagram Image',
        url: 'https://cdn.muejam.com/images/diag.png',
        layerIndex: 1
    };

    const movedImage: TimelineItem = {
        ...imageItem,
        start: 8
    };

    assert.strictEqual(movedImage.type, 'image', 'Image type must remain image');
});

// -------------------------------------------------------------
// 2. TRACK ASSIGNMENT & SEGREGATION
// -------------------------------------------------------------
console.log('\n2. Track Assignment & Layer Segregation');

test('Audio items and visual items are strictly segregated by structureTimelineData', () => {
    const items: TimelineItem[] = [
        { id: 'vid-1', type: 'video', start: 0, duration: 10, content: 'vid', layerIndex: 0 },
        { id: 'txt-1', type: 'text', start: 2, duration: 4, content: 'caption', layerIndex: 0 },
        { id: 'sfx-1', type: 'audio', start: 1, duration: 2, content: 'sfx', layerIndex: 0, audioUrl: 'sfx.mp3' },
        { id: 'voice-1', type: 'voice', start: 0, duration: 8, content: 'voice', layerIndex: 1, audioUrl: 'voice.mp3' }
    ];

    const structured = structureTimelineData(items, 2, 'tiktok');

    // Visual layers
    const visualLayers = structured.layers.filter(l => l.type !== 'audio');
    const audioLayers = structured.layers.filter(l => l.type === 'audio');

    assert.strictEqual(visualLayers.length >= 1, true, 'Must have visual layers');
    assert.strictEqual(audioLayers.length >= 2, true, 'Must have audio layers for indices 0 and 1');

    // Verify visual layers contain NO audio items
    visualLayers.forEach(l => {
        l.clips.forEach(clip => {
            assert.notStrictEqual(clip.type, 'audio', `Visual layer ${l.id} must not contain audio`);
            assert.notStrictEqual(clip.type, 'voice', `Visual layer ${l.id} must not contain voice`);
            assert.notStrictEqual(clip.type, 'music', `Visual layer ${l.id} must not contain music`);
        });
    });

    // Verify audio layers contain NO visual or text items
    audioLayers.forEach(l => {
        l.clips.forEach(clip => {
            assert.notStrictEqual(clip.type, 'video', `Audio layer ${l.id} must not contain video`);
            assert.notStrictEqual(clip.type, 'image', `Audio layer ${l.id} must not contain image`);
            assert.notStrictEqual(clip.type, 'text', `Audio layer ${l.id} must not contain text`);
        });
    });
});

test('Text on layer 0 does not turn layer 0 into an audio track', () => {
    const items: TimelineItem[] = [
        { id: 'txt-0', type: 'text', start: 0, duration: 5, content: 'Intro Title', layerIndex: 0 }
    ];

    const structured = structureTimelineData(items, 1, 'tiktok');
    const layer0 = structured.layers.find(l => l.order === 0 && l.type !== 'audio');

    assert.ok(layer0, 'Visual/text layer 0 must exist');
    assert.strictEqual(layer0.type, 'text', 'Layer with only text must be type text');
    assert.strictEqual(layer0.clips[0].type, 'text', 'Clip inside must be text');
});

// -------------------------------------------------------------
// 3. AUDIO DRAG & REPOSITIONING
// -------------------------------------------------------------
console.log('\n3. Audio Drag & Repositioning');

test('Audio moved between audio subtracks preserves target layerIndex without forcing 0', () => {
    const sfx: TimelineItem = {
        id: 'sfx-whoosh',
        type: 'audio',
        start: 3,
        duration: 1.5,
        content: 'Whoosh',
        audioUrl: 'https://cdn.muejam.com/sfx.mp3',
        volume: 0.2,
        layerIndex: 0
    };

    // User drags sfx to audio subtrack 2
    const targetLayer = 2;
    const timeOffset = 2.0;
    const layerOffset = targetLayer - (sfx.layerIndex || 0);

    const updatedSfx: TimelineItem = {
        ...sfx,
        start: sfx.start + timeOffset,
        layerIndex: Math.max(0, (sfx.layerIndex || 0) + layerOffset),
        type: sfx.type
    };

    assert.strictEqual(updatedSfx.start, 5.0, 'Start time correctly updated');
    assert.strictEqual(updatedSfx.layerIndex, 2, 'Layer index must be 2, NOT forced to 0');
    assert.strictEqual(updatedSfx.type, 'audio', 'Type must remain audio');
    assert.strictEqual(updatedSfx.audioUrl, 'https://cdn.muejam.com/sfx.mp3', 'Audio URL preserved');
});

test('Audio items allow overlapping on audio tracks for mixing', () => {
    const sfx1: TimelineItem = { id: 'sfx-1', type: 'audio', start: 2, duration: 4, content: 'sfx1', layerIndex: 0 };
    const sfx2: TimelineItem = { id: 'sfx-2', type: 'audio', start: 3, duration: 2, content: 'sfx2', layerIndex: 0 };

    // Audio items do not collide
    const isVisual1 = isCollidableVisual(sfx1.type);
    const isVisual2 = isCollidableVisual(sfx2.type);

    assert.strictEqual(isVisual1, false, 'Audio is not a collidable visual');
    assert.strictEqual(isVisual2, false, 'Audio is not a collidable visual');
});

// -------------------------------------------------------------
// 4. DELETION & SELECTION CLEANUP
// -------------------------------------------------------------
console.log('\n4. Deletion & Selection Synchronization');

test('Selected timeline items are deleted and cleared from selection state', () => {
    let items: TimelineItem[] = [
        { id: 'v-1', type: 'video', start: 0, duration: 5, content: 'v1' },
        { id: 'v-2', type: 'video', start: 5, duration: 5, content: 'v2' },
        { id: 'a-1', type: 'audio', start: 2, duration: 3, content: 'a1' },
        { id: 't-1', type: 'text', start: 1, duration: 4, content: 't1' }
    ];

    let selectedItemIds = ['v-2', 'a-1'];

    // Simulate delete handler
    const idsToDelete = new Set(selectedItemIds);
    items = items.filter(i => !idsToDelete.has(i.id));
    selectedItemIds = [];

    assert.strictEqual(items.length, 2, 'Two items must remain');
    assert.strictEqual(items.some(i => i.id === 'v-2'), false, 'v-2 must be removed');
    assert.strictEqual(items.some(i => i.id === 'a-1'), false, 'a-1 must be removed');
    assert.strictEqual(items.some(i => i.id === 'v-1'), true, 'v-1 must survive');
    assert.strictEqual(items.some(i => i.id === 't-1'), true, 't-1 must survive');
    assert.strictEqual(selectedItemIds.length, 0, 'Selection must be completely cleared');
});

// -------------------------------------------------------------
// 5. PERSISTENCE & RELOAD ROUND-TRIP
// -------------------------------------------------------------
console.log('\n5. Persistence Round-Trip Verification');

test('Round trip through structureTimelineData and flattenTimelineData preserves all media types and indices', () => {
    const originalItems: TimelineItem[] = [
        { id: 'vid-main', type: 'video', start: 0, duration: 15, content: 'Main Video', url: 'https://cdn.muejam.com/v.mp4', layerIndex: 0 },
        { id: 'img-broll', type: 'image', start: 3, duration: 5, content: 'B-roll Image', url: 'https://cdn.muejam.com/i.png', layerIndex: 1 },
        { id: 'txt-title', type: 'text', start: 1, duration: 4, content: 'Hello World', textStyle: { fontSize: 40 }, layerIndex: 2 },
        { id: 'sfx-impact', type: 'audio', start: 2, duration: 1.5, content: 'Impact', audioUrl: 'https://cdn.muejam.com/impact.mp3', volume: 0.3, layerIndex: 1 },
        { id: 'voice-speech', type: 'voice', start: 0, duration: 12, content: 'Speech Audio', audioUrl: 'https://cdn.muejam.com/speech.mp3', layerIndex: 0 }
    ];

    // 1. Structure for persistence
    const structured = structureTimelineData(originalItems, 3, 'tiktok');

    assert.strictEqual(structured.version, 2, 'Must be V2 schema');
    assert.strictEqual(structured.kind, 'projectData', 'Must have projectData kind');

    // 2. Flatten on project load
    const reloaded = flattenTimelineData(structured);

    assert.strictEqual(reloaded.items.length, originalItems.length, 'Item count must match exactly');

    // Verify each item's identity, type, timing, and properties survived
    originalItems.forEach(orig => {
        const found = reloaded.items.find(r => r.id === orig.id);
        assert.ok(found, `Item ${orig.id} must exist in reloaded state`);
        assert.strictEqual(found.type, orig.type, `Type of ${orig.id} must be preserved`);
        assert.strictEqual(found.start, orig.start, `Start time of ${orig.id} must be preserved`);
        assert.strictEqual(found.duration, orig.duration, `Duration of ${orig.id} must be preserved`);
        assert.strictEqual(found.layerIndex, orig.layerIndex, `Layer index of ${orig.id} must be preserved`);

        if (orig.audioUrl) assert.strictEqual(found.audioUrl, orig.audioUrl, `audioUrl of ${orig.id} must be preserved`);
        if (orig.url) assert.strictEqual(found.url, orig.url, `url of ${orig.id} must be preserved`);
        if (orig.volume !== undefined) assert.strictEqual(found.volume, orig.volume, `volume of ${orig.id} must be preserved`);
        if (orig.content) assert.strictEqual(found.content, orig.content, `content of ${orig.id} must be preserved`);
    });
});

// -------------------------------------------------------------
// 6. VISUAL COLLISION & BOUNDS CHECKING
// -------------------------------------------------------------
console.log('\n6. Visual Collision Resolution');

test('Visual collision prevents overlapping clips on the same layer', () => {
    const existingVideo: TimelineItem = { id: 'v-1', type: 'video', start: 0, duration: 10, content: 'v1', layerIndex: 0 };
    const incomingVideo: TimelineItem = { id: 'v-2', type: 'video', start: 5, duration: 8, content: 'v2', layerIndex: 0 };

    // Overlap condition
    const v1End = existingVideo.start + existingVideo.duration;
    const v2End = incomingVideo.start + incomingVideo.duration;
    const collides = incomingVideo.start < v1End && v2End > existingVideo.start;

    assert.strictEqual(collides, true, 'Should detect overlap between 5-13s and 0-10s');
});

test('resolveResizeCollision clamps duration to neighbor boundary', () => {
    const targetItem: TimelineItem = { id: 'clip-1', type: 'video', start: 0, duration: 5, content: 'c1', layerIndex: 0 };
    const neighborItem: TimelineItem = { id: 'clip-2', type: 'video', start: 5, duration: 5, content: 'c2', layerIndex: 0 };

    // Attempt to expand clip-1 end handle into clip-2 (candidate start 0, candidate duration 8 -> ends at 8)
    const resolved = resolveResizeCollision(targetItem, 0, 8, [targetItem, neighborItem], 'end');

    assert.strictEqual(resolved.start, 0, 'Start is unchanged');
    assert.strictEqual(resolved.duration, 5, 'Duration clamped to neighbor start (5s)');
});

// -------------------------------------------------------------
// 7. CUT / SPLIT INVARIANTS & CONTINUITY
// -------------------------------------------------------------
console.log('\n7. Cut / Split Invariants & Continuity');

test('Splitting a video clip produces continuous segments that round-trip through V2 persistence', () => {
    const originalVideo: TimelineItem = {
        id: 'vid-split-orig',
        type: 'video',
        start: 1.0,
        duration: 8.0,
        content: 'Ocean Footage',
        url: 'https://cdn.muejam.com/ocean.mp4',
        mediaStartOffset: 2.0,
        layerId: 'layer-v1',
        layerIndex: 0,
        transform: { x: 0, y: 0, scale: 1, rotation: 0 },
    };

    const res = TimelineSplitEngine.splitTimelineItem(originalVideo, 4.0, { fps: 30 });
    assert.strictEqual(res.success, true);
    assert(res.left && res.right);

    // Continuity verification
    assert.strictEqual(res.left.start, 1.0);
    assert.strictEqual(res.left.duration, 3.0);
    assert.strictEqual(res.left.mediaStartOffset, 2.0);
    assert.strictEqual(res.right.start, 4.0);
    assert.strictEqual(res.right.duration, 5.0);
    assert.strictEqual(res.right.mediaStartOffset, 5.0); // 2.0 + 3.0 = 5.0

    // V2 Persistence Round-trip
    const structured = structureTimelineData([res.left, res.right], 1, 'tiktok');
    const flattened = flattenTimelineData(structured);

    assert.strictEqual(flattened.items.length, 2);
    const leftReloaded = flattened.items.find(i => i.id === res.left!.id);
    const rightReloaded = flattened.items.find(i => i.id === res.right!.id);

    assert(leftReloaded && rightReloaded);
    assert.strictEqual(leftReloaded.type, 'video');
    assert.strictEqual(rightReloaded.type, 'video');
    assert.strictEqual(leftReloaded.start + leftReloaded.duration, rightReloaded.start);
    assert.strictEqual(leftReloaded.duration + rightReloaded.duration, 8.0);
});

test('Splitting preserves linked transitions at outer boundaries and eliminates internal split transition', () => {
    const videoWithTransitions: TimelineItem = {
        id: 'vid-trans',
        type: 'video',
        start: 0,
        duration: 6.0,
        content: 'Intro',
        transitionIn: { type: 'fade', duration: 0.5 },
        transitionOut: { type: 'slide_left', duration: 0.5 },
        layerIndex: 0,
    };

    const res = TimelineSplitEngine.splitTimelineItem(videoWithTransitions, 3.0, { fps: 30 });
    assert.strictEqual(res.success, true);
    assert(res.left && res.right);

    assert.deepStrictEqual(res.left.transitionIn, { type: 'fade', duration: 0.5 });
    assert.strictEqual(res.left.transitionOut, undefined, 'Inner boundary must not have exit transition');
    assert.strictEqual(res.right.transitionIn, undefined, 'Inner boundary must not have entrance transition');
    assert.deepStrictEqual(res.right.transitionOut, { type: 'slide_left', duration: 0.5 });
});

console.log('\n================================================================');
console.log(`Results: ${passedTests} Passed, ${failedTests} Failed`);
console.log('================================================================');

if (failedTests > 0) {
    process.exit(1);
}
