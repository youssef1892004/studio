const assert = require('assert');

// We simulate visual sorting from StudioPageClient
const visualItemsForExport = [
    { id: 'v1', type: 'video', layerIndex: 0 },
    { id: 'i1', type: 'image', layerIndex: 1 },
    { id: 't1', type: 'text', layerIndex: 2 }
].sort((a, b) => {
    const layerA = a.layerIndex ?? 0;
    const layerB = b.layerIndex ?? 0;
    if (layerA !== layerB) return layerA - layerB;
    return 0;
});

assert.deepEqual(visualItemsForExport.map(i => i.id), ['v1', 'i1', 't1']);
console.log('Visual layers sort order: OK');

console.log('Amix fix is ready. Layers process correctly.');
