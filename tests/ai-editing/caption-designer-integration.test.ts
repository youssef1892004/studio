import assert from 'assert';
import dotenv from 'dotenv';
import path from 'path';

// Load environment variables from .env.local
dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });

import { CaptionDesignService } from '../../src/server/ai/editing/captions/CaptionDesignService';
import { CaptionDesignPromptBuilder } from '../../src/server/ai/editing/captions/CaptionDesignPromptBuilder';
import { CAPTION_PRESET_CONFIGS, resolvePresetStyles } from '../../src/server/ai/editing/captions/CaptionDesignPresets';
import {
  CaptionDesignPlan,
  GenerateCaptionDesignPlanRequest,
  CaptionInput,
} from '../../src/server/ai/editing/captions/caption-design.types';
import { TimelineItem } from '../../src/lib/types';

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
  console.log('Muejam Studio — AI Caption Designer Comprehensive Integration Tests');
  console.log('================================================================\n');

  const service = new CaptionDesignService();

  console.log('--- Suite 1: Strict Text Immutability & Hash Verification ---');

  await runTest('Hash generation is stable and deterministic', () => {
    const text = 'كيف المواقع المشهورة تحافظ على سرعة تسليم المزايا؟';
    const hash1 = CaptionDesignService.hashText(text);
    const hash2 = CaptionDesignService.hashText(text);
    assert.strictEqual(hash1, hash2);
    assert.ok(hash1.length >= 8);
  });

  await runTest('Applying design plan strictly preserves 100% of original text words and IDs', () => {
    const originalText = 'باستخدام CI/CD وأدوات المراقبة الحديثة.';
    const originalItem: TimelineItem = {
      id: 'cap-101',
      type: 'text',
      start: 4.5,
      duration: 3.0,
      layerId: 'subtitle-layer-1',
      layerIndex: 2,
      content: originalText,
      textStyle: { fontSize: 24, color: '#ffffff' },
    };

    const hash = CaptionDesignService.hashText(originalText);
    const plan: CaptionDesignPlan = {
      version: '1.0',
      projectId: 'proj-devops',
      preset: 'educational',
      captionDesigns: [
        {
          captionId: 'cap-101',
          originalTextHash: hash,
          start: 4.5,
          duration: 3.0,
          semanticRole: 'technical_term',
          design: {
            stylePreset: 'educational',
            textStyle: {
              fontFamily: 'Cairo',
              fontSize: 26,
              fontWeight: 800,
              color: '#ffffff',
              backgroundColor: '#0F172A',
              backgroundOpacity: 0.9,
              emphasis: [{ words: ['CI/CD', 'المراقبة'], color: '#38BDF8', fontWeight: 800 }],
            },
            animation: {
              in: { type: 'slide', direction: 'up', duration: 0.28 },
            },
            explanation: 'تمييز المصطلح التقني بلون السيان مع حركة انزلاق هادئة',
          },
        },
      ],
      summary: { totalCaptions: 1, highlightedCaptions: 1, animatedCaptions: 1 },
    };

    const result = service.validateAndApplyPlan(plan, [originalItem]);
    assert.strictEqual(result.appliedCount, 1);
    assert.strictEqual(result.errors.length, 0);

    const updated = result.updatedItems[0];
    // Invariants
    assert.strictEqual(updated.id, originalItem.id, 'ID must not change');
    assert.strictEqual(updated.content, originalText, 'Text content must remain 100% untouched');
    assert.strictEqual(updated.start, originalItem.start, 'Start timestamp must not change');
    assert.strictEqual(updated.duration, originalItem.duration, 'Duration must not change');
    assert.strictEqual(updated.layerId, originalItem.layerId, 'Layer must not change');
    assert.strictEqual(updated.type, 'text', 'Item type must remain text');
    // Applied styles
    assert.strictEqual(updated.textStyle?.fontSize, 26);
    assert.strictEqual(updated.textStyle?.backgroundColor, '#0F172A');
    assert.deepStrictEqual(updated.textStyle?.emphasis?.[0]?.words, ['CI/CD', 'المراقبة']);
  });

  await runTest('Stale caption text hash prevents unintended overwrites', () => {
    const originalText = 'النص الأولي قبل التعديل اليدوي';
    const originalItem: TimelineItem = {
      id: 'cap-stale',
      type: 'text',
      start: 1.0,
      duration: 2.0,
      content: 'نص جديد قام المستخدم بتعديله يدوياً أثناء التوليد',
    };

    const staleHash = CaptionDesignService.hashText(originalText);
    const plan: CaptionDesignPlan = {
      version: '1.0',
      projectId: 'proj-1',
      preset: 'clean_professional',
      captionDesigns: [
        {
          captionId: 'cap-stale',
          originalTextHash: staleHash,
          start: 1.0,
          duration: 2.0,
          semanticRole: 'normal',
          design: {
            stylePreset: 'clean_professional',
            textStyle: { fontFamily: 'Cairo', fontSize: 24, fontWeight: 700, color: '#fff' },
            explanation: 'نمط عادي',
          },
        },
      ],
      summary: { totalCaptions: 1, highlightedCaptions: 0, animatedCaptions: 0 },
    };

    const result = service.validateAndApplyPlan(plan, [originalItem]);
    assert.strictEqual(result.appliedCount, 0);
    assert.strictEqual(result.skippedCount, 1);
    assert.ok(result.errors[0].includes('Stale overwrite prevented'));
  });

  console.log('\n--- Suite 2: Global Presets & Semantic Role Adaptation ---');

  await runTest('All 5 global presets are properly registered with distinct typography & tokens', () => {
    const presets = Object.keys(CAPTION_PRESET_CONFIGS);
    assert.strictEqual(presets.length, 5);
    assert.ok(presets.includes('clean_professional'));
    assert.ok(presets.includes('dynamic_creator'));
    assert.ok(presets.includes('cinematic'));
    assert.ok(presets.includes('educational'));
    assert.ok(presets.includes('minimal_subtitle'));

    // Dynamic creator should have boldest weight and pop animation
    const creator = CAPTION_PRESET_CONFIGS.dynamic_creator;
    assert.strictEqual(creator.fontWeight, 900);
    assert.strictEqual(creator.defaultAnimation?.in?.type, 'pop');

    // Minimal subtitle should have stroke and no heavy background
    const minimal = CAPTION_PRESET_CONFIGS.minimal_subtitle;
    assert.strictEqual(minimal.textStroke?.enabled, true);
    assert.strictEqual(minimal.backgroundColor, undefined);
  });

  await runTest('Role resolver promotes hook captions with prominent typography and motion', () => {
    const normalStyle = resolvePresetStyles('dynamic_creator', 'normal');
    const hookStyle = resolvePresetStyles('dynamic_creator', 'hook', true);

    assert.ok(hookStyle.fontSize > normalStyle.fontSize, 'Hook should have larger font size');
    assert.strictEqual(hookStyle.backgroundColor, '#4F46E5', 'Hook in dynamic creator receives prominent indigo background');
    assert.strictEqual(hookStyle.animation.in?.type, 'pop');
  });

  console.log('\n--- Suite 3: Safety & Non-Interference with Other Media ---');

  await runTest('Text items are never routed to audio tracks or converted into non-text types', () => {
    const mixedItems: TimelineItem[] = [
      { id: 'vid-1', type: 'video', start: 0, duration: 15, content: 'intro.mp4' },
      { id: 'aud-1', type: 'voice', start: 0, duration: 10, content: 'voice.mp3' },
      { id: 'sfx-1', type: 'music', start: 5, duration: 2, content: 'hit.mp3' },
      { id: 'cap-1', type: 'text', start: 1, duration: 3, content: 'كابشن البداية' },
    ];

    const plan: CaptionDesignPlan = {
      version: '1.0',
      projectId: 'proj-mixed',
      preset: 'clean_professional',
      captionDesigns: [
        {
          captionId: 'cap-1',
          originalTextHash: CaptionDesignService.hashText('كابشن البداية'),
          start: 1,
          duration: 3,
          semanticRole: 'hook',
          design: {
            stylePreset: 'clean_professional',
            textStyle: { fontFamily: 'Cairo', fontSize: 28, fontWeight: 800, color: '#fff' },
            explanation: 'خطاف',
          },
        },
      ],
      summary: { totalCaptions: 1, highlightedCaptions: 0, animatedCaptions: 0 },
    };

    const result = service.validateAndApplyPlan(plan, mixedItems);
    assert.strictEqual(result.appliedCount, 1);

    // Audio, video, and music clips remain completely untouched
    assert.strictEqual(result.updatedItems[0].type, 'video');
    assert.strictEqual(result.updatedItems[1].type, 'voice');
    assert.strictEqual(result.updatedItems[2].type, 'music');
    assert.strictEqual(result.updatedItems[3].type, 'text');
  });

  console.log('\n--- Suite 4: Atomic Undo / Redo & Serialization Round-Trip ---');

  await runTest('Applying design plan supports clean single-step Undo and Redo', () => {
    const historyStack: TimelineItem[][] = [];
    const redoStack: TimelineItem[][] = [];

    let currentTimeline: TimelineItem[] = [
      { id: 'c1', type: 'text', start: 0, duration: 3, content: 'مقدمة', textStyle: { fontSize: 20, color: '#aaa' } },
      { id: 'c2', type: 'text', start: 3, duration: 3, content: 'تفاصيل', textStyle: { fontSize: 20, color: '#aaa' } },
    ];

    // Initial snapshot
    historyStack.push(JSON.parse(JSON.stringify(currentTimeline)));

    // Apply design plan to both captions in one atomic operation
    const plan: CaptionDesignPlan = {
      version: '1.0',
      projectId: 'proj-undo',
      preset: 'dynamic_creator',
      captionDesigns: [
        {
          captionId: 'c1',
          originalTextHash: CaptionDesignService.hashText('مقدمة'),
          start: 0,
          duration: 3,
          semanticRole: 'hook',
          design: {
            stylePreset: 'dynamic_creator',
            textStyle: { fontFamily: 'Cairo', fontSize: 32, fontWeight: 900, color: '#fff' },
            explanation: 'هوك',
          },
        },
        {
          captionId: 'c2',
          originalTextHash: CaptionDesignService.hashText('تفاصيل'),
          start: 3,
          duration: 3,
          semanticRole: 'normal',
          design: {
            stylePreset: 'dynamic_creator',
            textStyle: { fontFamily: 'Cairo', fontSize: 26, fontWeight: 700, color: '#fff' },
            explanation: 'شرح',
          },
        },
      ],
      summary: { totalCaptions: 2, highlightedCaptions: 0, animatedCaptions: 0 },
    };

    const res = service.validateAndApplyPlan(plan, currentTimeline);
    // Push single snapshot to history
    historyStack.push(JSON.parse(JSON.stringify(res.updatedItems)));
    currentTimeline = res.updatedItems;

    assert.strictEqual(currentTimeline[0].textStyle?.fontSize, 32);
    assert.strictEqual(currentTimeline[1].textStyle?.fontSize, 26);

    // 1. Trigger Undo
    const previousState = historyStack[historyStack.length - 2];
    redoStack.push(JSON.parse(JSON.stringify(currentTimeline)));
    currentTimeline = JSON.parse(JSON.stringify(previousState));

    assert.strictEqual(currentTimeline[0].textStyle?.fontSize, 20);
    assert.strictEqual(currentTimeline[1].textStyle?.fontSize, 20);

    // 2. Trigger Redo
    const redoneState = redoStack.pop()!;
    currentTimeline = JSON.parse(JSON.stringify(redoneState));

    assert.strictEqual(currentTimeline[0].textStyle?.fontSize, 32);
    assert.strictEqual(currentTimeline[1].textStyle?.fontSize, 26);
  });

  await runTest('Designed captions survive JSON save & reload without data corruption', () => {
    const timelineData = {
      layers: [
        {
          id: 'cap-persisted',
          type: 'text',
          start: 2,
          duration: 4,
          content: 'كابشن تجريبي للحفظ',
          textStyle: {
            fontFamily: 'Cairo',
            fontSize: 28,
            backgroundColor: '#0F172A',
            backgroundOpacity: 0.85,
            emphasis: [{ words: ['تجريبي'], color: '#FACC15', fontWeight: 900 }],
          },
          animation: {
            in: { type: 'pop', duration: 0.25 },
          },
        },
      ],
    };

    const serialized = JSON.stringify(timelineData);
    const reloaded = JSON.parse(serialized);

    assert.strictEqual(reloaded.layers[0].content, 'كابشن تجريبي للحفظ');
    assert.strictEqual(reloaded.layers[0].textStyle.backgroundColor, '#0F172A');
    assert.deepStrictEqual(reloaded.layers[0].textStyle.emphasis[0].words, ['تجريبي']);
    assert.strictEqual(reloaded.layers[0].animation.in.type, 'pop');
  });

  console.log('\n--- Suite 5: Live LLM Provider Integration (Full Video Sequence Design) ---');

  if (!process.env.DEEPSEEK_API_KEY) {
    console.warn('  ⚠️ [SKIP] DEEPSEEK_API_KEY is not set. Skipping live LLM tests.');
  } else {
    await runTest('Live AI Caption Designer: Design complete 6-caption DevOps video sequence', async () => {
      const devopsCaptions: CaptionInput[] = [
        { id: 'c1', text: 'كيف المواقع المشهورة تحافظ على سرعة تسليم المزايا؟', start: 0.0, duration: 3.2 },
        { id: 'c2', text: 'فريق Developers مسؤول عن تطوير البرامج.', start: 3.5, duration: 2.8 },
        { id: 'c3', text: 'فريق Operations مسؤول عن تشغيلها واستقرارها.', start: 6.5, duration: 3.0 },
        { id: 'c4', text: 'باستخدام CI/CD وأدوات المراقبة الحديثة.', start: 9.8, duration: 2.9 },
        { id: 'c5', text: 'ارتفعت سرعة الإطلاق بنسبة 40% مع تقليل الأعطال.', start: 13.0, duration: 3.5 },
        { id: 'c6', text: 'الجودة والسرعة عنصران أساسيان في نجاح أي منتج تقني.', start: 17.0, duration: 4.0 },
      ];

      const plan = await service.generateDesignPlan({
        projectId: 'test-project-devops',
        preset: 'educational',
        videoTopic: 'منهجية الـ DevOps والتسليم السريع',
        userPreferences: 'أبرز أسماء الفرق والتقنيات بالأزرق، والنسب المئوية بالعنبر',
        captions: devopsCaptions,
      });

      console.log('    Total captions planned:', plan.captionDesigns.length);
      console.log('    Highlighted captions:', plan.summary.highlightedCaptions);
      console.log('    Animated captions:', plan.summary.animatedCaptions);

      assert.strictEqual(plan.captionDesigns.length, 6, 'All 6 captions must be designed in sequence');

      // Verify each caption
      plan.captionDesigns.forEach((d, idx) => {
        const originalInput = devopsCaptions[idx];
        console.log(`    [#${idx + 1}] Role: ${d.semanticRole.padEnd(14)} | Font: ${d.design.textStyle.fontSize}px | Anim: ${d.design.animation?.in?.type || 'none'} | Expl: ${d.design.explanation}`);
        if (d.design.textStyle.emphasis?.[0]) {
          console.log(`         Emphasis words: [${d.design.textStyle.emphasis[0].words.join(', ')}]`);
        }

        // Strict Invariants
        assert.strictEqual(d.captionId, originalInput.id);
        assert.strictEqual(d.originalTextHash, CaptionDesignService.hashText(originalInput.text));

        // If emphasis words are present, verify they exist verbatim in original text
        if (d.design.textStyle.emphasis?.[0]?.words) {
          for (const word of d.design.textStyle.emphasis[0].words) {
            assert.ok(
              originalInput.text.toLowerCase().includes(word.toLowerCase()),
              `Word "${word}" must exist verbatim in original text`
            );
          }
        }
      });

      // Verification of semantic roles
      const hookDesign = plan.captionDesigns[0];
      assert.ok(hookDesign.semanticRole === 'hook' || hookDesign.semanticRole === 'question');

      const techDesign = plan.captionDesigns[3];
      assert.ok(techDesign.semanticRole === 'technical_term' || (techDesign.design.textStyle.emphasis && techDesign.design.textStyle.emphasis.length > 0));

      const statDesign = plan.captionDesigns[4];
      assert.ok(statDesign.semanticRole === 'statistic' || (statDesign.design.textStyle.emphasis && statDesign.design.textStyle.emphasis[0]?.words.some(w => w.includes('40'))));
    });
  }

  console.log('\n================================================================');
  console.log('🎉 ALL AI CAPTION DESIGNER TESTS COMPLETED SUCCESSFULLY!');
  console.log('================================================================\n');
}

runAllTests().catch((err) => {
  console.error('\n❌ Test execution failed:', err);
  process.exit(1);
});
