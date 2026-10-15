import assert from 'node:assert';
import { 
  CAPTION_TEMPLATES, 
  CAPTION_TEMPLATES_LIST, 
  getCaptionTemplate, 
  CaptionTemplateId 
} from '../../src/lib/caption-templates';
import { applyCaptionTemplateToItems } from '../../src/lib/caption-templates/applyTemplate';
import { TimelineItem } from '../../src/lib/types';
import { TimelineNormalizer } from '../../src/lib/composition/normalizer';

console.log('================================================================');
console.log('Muejam Studio — Caption Templates Integration & Safety Test Suite');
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
// GATE 1: TEMPLATE REGISTRY AUDIT (5 Templates Present & Valid)
// -------------------------------------------------------------
console.log('1. Template Registry Verification');

test('All five Remotion-inspired templates are registered with correct IDs', () => {
  const expectedIds: CaptionTemplateId[] = [
    'caption_basic',
    'caption_moving_pill',
    'caption_popping_word',
    'caption_rounded',
    'caption_word_highlight',
  ];

  assert.strictEqual(CAPTION_TEMPLATES_LIST.length, 5, 'Must contain exactly 5 templates');

  for (const id of expectedIds) {
    const template = getCaptionTemplate(id);
    assert.ok(template, `Template ${id} must exist in registry`);
    assert.strictEqual(template.id, id);
    assert.ok(template.name.length > 0, `Template ${id} must have an English name`);
    assert.ok(template.nameArabic.length > 0, `Template ${id} must have an Arabic name`);
    assert.ok(template.descriptionArabic.length > 0, `Template ${id} must have an Arabic description`);
    assert.ok(template.defaultStyle, `Template ${id} must have defaultStyle`);
    assert.ok(Array.isArray(template.supportedControls), `Template ${id} must declare supportedControls`);
  }
});

test('Word-sync templates flag requiresWordTimestamps correctly', () => {
  const movingPill = getCaptionTemplate('caption_moving_pill')!;
  const poppingWord = getCaptionTemplate('caption_popping_word')!;
  const wordHighlight = getCaptionTemplate('caption_word_highlight')!;
  const basic = getCaptionTemplate('caption_basic')!;
  const rounded = getCaptionTemplate('caption_rounded')!;

  assert.strictEqual(movingPill.requiresWordTimestamps, true);
  assert.strictEqual(poppingWord.requiresWordTimestamps, true);
  assert.strictEqual(wordHighlight.requiresWordTimestamps, true);
  assert.strictEqual(basic.requiresWordTimestamps, false);
  assert.strictEqual(rounded.requiresWordTimestamps, false);
});

// -------------------------------------------------------------
// GATE 2: TEXT CONTENT IMMUTABILITY
// -------------------------------------------------------------
console.log('\n2. Strict Text Content Immutability & Timeline Invariants');

test('Applying any template guarantees original caption text is 100% unchanged', () => {
  const originalCaptions: TimelineItem[] = [
    {
      id: 'cap-1',
      type: 'subtitle',
      start: 0.0,
      duration: 3.5,
      content: 'مرحباً بكم في استوديو معجم لتعديل الفيديو بالذكاء الاصطناعي.',
      layerIndex: 2,
    },
    {
      id: 'cap-2',
      type: 'text',
      start: 3.5,
      duration: 4.0,
      content: 'فريق Developers مسؤول عن التطوير باستخدام أدوات CI/CD الحديثة.',
      layerIndex: 2,
    },
  ];

  const templateIds: CaptionTemplateId[] = [
    'caption_basic',
    'caption_moving_pill',
    'caption_popping_word',
    'caption_rounded',
    'caption_word_highlight',
  ];

  for (const tid of templateIds) {
    const result = applyCaptionTemplateToItems(originalCaptions, tid);
    assert.strictEqual(result.appliedCount, 2);

    for (let i = 0; i < result.updatedItems.length; i++) {
      const orig = originalCaptions[i];
      const updated = result.updatedItems[i];

      assert.strictEqual(updated.content, orig.content, `Content must remain verbatim for ${tid}`);
      assert.strictEqual(updated.id, orig.id, `ID must be preserved for ${tid}`);
      assert.strictEqual(updated.type, orig.type, `Item type must be preserved for ${tid}`);
      assert.strictEqual(updated.start, orig.start, `Start time must be preserved for ${tid}`);
      assert.strictEqual(updated.duration, orig.duration, `Duration must be preserved for ${tid}`);
      assert.strictEqual(updated.layerIndex, orig.layerIndex, `Layer index must be preserved for ${tid}`);
    }
  }
});

// -------------------------------------------------------------
// GATE 3: TARGET SCOPE ISOLATION (Single vs All)
// -------------------------------------------------------------
console.log('\n3. Scope Selection & Isolation');

test('Applying template to selected item only modifies that item', () => {
  const items: TimelineItem[] = [
    { id: 'cap-1', type: 'subtitle', start: 0, duration: 3, content: 'الكابشن الأول' },
    { id: 'cap-2', type: 'subtitle', start: 3, duration: 3, content: 'الكابشن الثاني' },
    { id: 'video-1', type: 'video', start: 0, duration: 10, content: 'video.mp4' },
  ];

  const result = applyCaptionTemplateToItems(items, 'caption_moving_pill', undefined, ['cap-2']);
  assert.strictEqual(result.appliedCount, 1);

  // cap-1 should be untouched
  assert.strictEqual(result.updatedItems[0].textStyle?.captionTemplate, undefined);
  // cap-2 should have caption_moving_pill
  assert.strictEqual(result.updatedItems[1].textStyle?.captionTemplate, 'caption_moving_pill');
  // video-1 should be untouched
  assert.strictEqual(result.updatedItems[2].type, 'video');
});

// -------------------------------------------------------------
// GATE 4: TIMELINE NORMALIZER & PREVIEW RENDERER COMPATIBILITY
// -------------------------------------------------------------
console.log('\n4. Timeline Normalizer & Composition Surface Parity');

test('TimelineNormalizer converts template properties into CanonicalTextData', () => {
  const items: TimelineItem[] = [
    {
      id: 'cap-rounded-1',
      type: 'subtitle',
      start: 0,
      duration: 3,
      content: 'نص كبسولة دائرية',
      textStyle: {
        fontSize: 32,
        captionTemplate: 'caption_rounded',
        templateConfig: { borderRadius: 24, paddingX: 24, paddingY: 12 },
        borderRadius: 24,
      },
    },
  ];

  const composition = TimelineNormalizer.normalize({
    projectId: 'test-p',
    timelineItems: items,
  });

  const layer = composition.layers.find((l) => l.id === 'cap-rounded-1');
  assert.ok(layer, 'Layer must be normalized');
  assert.strictEqual(layer.type, 'subtitle');
  assert.ok(layer.textData, 'textData must be present');
  assert.strictEqual(layer.textData.content, 'نص كبسولة دائرية');
  assert.strictEqual(layer.textData.captionTemplate, 'caption_rounded');
  assert.strictEqual(layer.textData.borderRadius, 24);
});

// -------------------------------------------------------------
// GATE 5: WORD-LEVEL TIMESTAMP GRACEFUL FALLBACK
// -------------------------------------------------------------
console.log('\n5. Word-Level Synchronization & Graceful Fallback');

test('Template application does not crash when word-level timestamps are missing', () => {
  const sentenceOnlyCaption: TimelineItem[] = [
    {
      id: 'cap-no-words',
      type: 'subtitle',
      start: 0,
      duration: 4,
      content: 'كابشن بدون مصفوفة توقيت للكلمات',
    },
  ];

  const result = applyCaptionTemplateToItems(sentenceOnlyCaption, 'caption_moving_pill');
  assert.strictEqual(result.appliedCount, 1);
  assert.strictEqual(result.updatedItems[0].textStyle?.captionTemplate, 'caption_moving_pill');
  assert.strictEqual(result.updatedItems[0].content, 'كابشن بدون مصفوفة توقيت للكلمات');
});

// -------------------------------------------------------------
// SUMMARY
// -------------------------------------------------------------
console.log('\n================================================================');
console.log(`Results: ${passedTests} PASSED, ${failedTests} FAILED`);
console.log('================================================================');

if (failedTests > 0) {
  process.exit(1);
}
