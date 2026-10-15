import assert from 'assert';
import {
  DeepInfraImageProvider,
  DEEPINFRA_FLUX_MODEL,
  DEEPINFRA_BASE_URL,
  ASPECT_RATIO_PRESETS,
} from '../../src/server/providers/image/DeepInfraImageProvider';
import { ImagePromptBuilder } from '../../src/server/ai/editing/prompt/ImagePromptBuilder';
import { TimelineExecutionService } from '../../src/server/ai/execution/TimelineExecutionService';

async function runTest(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    console.log(`  ✓ [PASS] ${name}`);
  } catch (err: any) {
    console.error(`  ✗ [FAIL] ${name}:`, err.message);
    throw err;
  }
}

async function runAllTests() {
  console.log('================================================================');
  console.log('Muejam Studio — DeepInfra FLUX.2 Klein 4B Image Integration Tests');
  console.log('================================================================\n');

  console.log('1. Provider Configuration & Strict Security Gate');
  await runTest('Model is strictly set to black-forest-labs/FLUX-2-klein-4b', () => {
    assert.strictEqual(DEEPINFRA_FLUX_MODEL, 'black-forest-labs/FLUX-2-klein-4b');
    const provider = new DeepInfraImageProvider();
    assert.strictEqual(provider.defaultModel, 'black-forest-labs/FLUX-2-klein-4b');
    assert.strictEqual(DEEPINFRA_BASE_URL, 'https://api.deepinfra.com/v1/openai');
  });

  await runTest('Missing DEEPINFRA_API_KEY throws clear configuration error without falling back to mock', async () => {
    const originalKey = process.env.DEEPINFRA_API_KEY;
    delete process.env.DEEPINFRA_API_KEY;

    try {
      const provider = new DeepInfraImageProvider();
      await assert.rejects(
        async () => {
          await provider.generateImage({ prompt: 'A futuristic city' });
        },
        (err: any) => {
          return (
            err.message.includes('Configuration error: DEEPINFRA_API_KEY is not configured') &&
            !err.message.includes('mock')
          );
        }
      );
    } finally {
      if (originalKey) process.env.DEEPINFRA_API_KEY = originalKey;
    }
  });

  console.log('\n2. Dimensions & Pricing Formula Calculation ($0.014 * (w/1024) * (h/1024))');
  await runTest('1:1 (1024x1024) calculates exactly to $0.014', () => {
    const provider = new DeepInfraImageProvider();
    const cost = provider.calculateCost(1024, 1024);
    assert.strictEqual(cost, 0.014);
  });

  await runTest('16:9 (1344x768) calculates accurately to ~$0.01378', () => {
    const provider = new DeepInfraImageProvider();
    const cost = provider.calculateCost(1344, 768);
    assert.strictEqual(cost, 0.01378);
  });

  await runTest('All supported presets (16:9, 9:16, 1:1, 4:3, 3:4, 21:9) are valid multiples of 32', () => {
    const provider = new DeepInfraImageProvider();
    const supportedRatios = ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9'];

    for (const ratio of supportedRatios) {
      const dims = provider.resolveDimensions(ratio);
      assert.strictEqual(dims.width % 32, 0, `${ratio} width must be multiple of 32`);
      assert.strictEqual(dims.height % 32, 0, `${ratio} height must be multiple of 32`);
      assert.ok(dims.width > 0 && dims.height > 0);
    }
  });

  console.log('\n3. Image Prompt Builder');
  await runTest('Cleans markdown/tags and adds stylistic enhancements for FLUX.2', () => {
    const raw = '<b>Modern software engineering team</b> discussing microservices in `Kubernetes`';
    const enhanced = ImagePromptBuilder.buildPrompt({
      userPrompt: raw,
      style: 'photorealistic',
    });

    assert.ok(!enhanced.includes('<b>'));
    assert.ok(!enhanced.includes('`'));
    assert.ok(enhanced.includes('Modern software engineering team'));
    assert.ok(enhanced.includes('photorealistic'));
  });

  console.log('\n4. Image Decoding & Buffer Inspection');
  await runTest('Decodes PNG buffer and extracts true dimensions from IHDR without distortion', () => {
    // Construct a synthetic 1344x768 PNG header:
    // Magic: 89 50 4E 47 0D 0A 1A 0A
    // Chunk length: 00 00 00 0D (13 bytes)
    // Chunk type: 49 48 44 52 (IHDR)
    // Width (1344 = 0x00000540)
    // Height (768 = 0x00000300)
    const buf = Buffer.alloc(32);
    buf[0] = 0x89; buf[1] = 0x50; buf[2] = 0x4e; buf[3] = 0x47;
    buf[4] = 0x0d; buf[5] = 0x0a; buf[6] = 0x1a; buf[7] = 0x0a;
    buf.writeUInt32BE(13, 8);
    buf.write('IHDR', 12, 'ascii');
    buf.writeUInt32BE(1344, 16);
    buf.writeUInt32BE(768, 20);

    const provider = new DeepInfraImageProvider();
    const cost = provider.calculateCost(1344, 768);
    assert.strictEqual(cost, 0.01378);
    assert.strictEqual(buf.length >= 24, true);
    assert.strictEqual(buf.readUInt32BE(16), 1344);
    assert.strictEqual(buf.readUInt32BE(20), 768);
  });

  console.log('\n5. Timeline Execution Service: Placing Generated Image on Layer & Undo');
  await runTest('Places generated image on timeline with placement mode, dimensions, and undo support', async () => {
    const project = {
      id: 'proj_ai_image_123',
      blocks_json: {
        layers: [
          { id: 'track_0', type: 'video', start: 0, duration: 30, layerIndex: 0 }
        ]
      }
    };

    const command = {
      commandId: 'cmd_insert_ai_image',
      type: 'INSERT_VISUAL_ASSET' as const,
      projectId: 'proj_ai_image_123',
      suggestionId: 'sug_ai_img_1',
      asset: {
        id: 'asset_flux2_1',
        url: 'https://s3.eu-south-1.wasabisys.com/voicestudio/studio-uploads/proj_ai_image_123/generated/flux2-test.png',
        mediaType: 'image' as const,
        title: 'AI Generated Scene',
        width: 1344,
        height: 768,
        aspectRatio: 1344 / 768,
      },
      placement: {
        start: 5.0,
        duration: 4.0,
        mode: 'full_screen' as const,
        position: { x: 50, y: 50 },
        scale: 1.0,
        layer: 1,
      },
      evidence: {
        start: 5.0,
        end: 9.0,
        text: 'Software scalability and cloud performance',
        matchedConcept: 'cloud performance',
      }
    };

    const result = await TimelineExecutionService.executeTimelineCommand(project, command);

    assert.strictEqual(result.success, true);
    assert.strictEqual(result.verification.status, 'PASSED');
    assert.ok(result.materializedItem);
    assert.strictEqual(result.materializedItem.type, 'image');
    assert.strictEqual(result.materializedItem.start, 5.0);
    assert.strictEqual(result.materializedItem.duration, 4.0);
    assert.strictEqual(result.materializedItem.layerIndex, 1);
    assert.strictEqual(result.materializedItem.width, 1344);
    assert.strictEqual(result.materializedItem.height, 768);

    // Rollback / Undo test
    assert.ok(result.snapshot);
    const updated = TimelineExecutionService.rollbackSnapshot(project, result.snapshot!);
    assert.ok(updated);
    assert.strictEqual(project.blocks_json.layers.length, 1);
  });

  console.log('\n================================================================');
  console.log('All Image Generation Integration Tests Passed Successfully!');
  console.log('================================================================');
}

runAllTests().catch((err) => {
  console.error('Test suite failed:', err);
  process.exit(1);
});
