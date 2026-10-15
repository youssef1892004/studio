import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveActiveWordIndex,
  cleanPunctuation,
  buildMultiLineWordOffsets,
  tokenizeCaptionText,
} from '../../src/lib/caption-templates/wordSync';
import {
  classifyCaptionContext,
} from '../../src/lib/caption-templates/contextAwareStyles';
import {
  applyCaptionTemplateToItems,
  hashCaptionText,
} from '../../src/lib/caption-templates/applyTemplate';
import { CAPTION_TEMPLATES } from '../../src/lib/caption-templates/registry';
import { TimelineItem } from '../../src/lib/types';
import { TimelineNormalizer } from '../../src/lib/composition/normalizer';
import { SharedTextLayoutEngine } from '../../src/lib/composition/text-layout';
import { CaptionDesignService } from '../../src/server/ai/editing/captions/CaptionDesignService';

console.log('Running Caption Quality & Parity Upgrade Test Suite...\n');

// 1. Word Highlighting at Exact Timing Boundaries
console.log('1. Testing Word Highlighting at Exact Timing Boundaries');
{
  const wordTimings = [
    { word: 'فريق', start: 0.2, end: 0.6 },
    { word: 'Developers', start: 0.7, end: 1.2 },
    { word: 'مسؤول', start: 1.3, end: 1.8 },
  ];

  // At 0.4s -> word 0
  assert.equal(
    resolveActiveWordIndex({
      wordTimings,
      totalWords: 3,
      localTimeSeconds: 0.4,
      clipDurationSeconds: 2.0,
    }),
    0,
    'Should highlight word 0 during its duration'
  );

  // At 0.9s -> word 1
  assert.equal(
    resolveActiveWordIndex({
      wordTimings,
      totalWords: 3,
      localTimeSeconds: 0.9,
      clipDurationSeconds: 2.0,
    }),
    1,
    'Should highlight word 1 during its duration'
  );

  // At 1.5s -> word 2
  assert.equal(
    resolveActiveWordIndex({
      wordTimings,
      totalWords: 3,
      localTimeSeconds: 1.5,
      clipDurationSeconds: 2.0,
    }),
    2,
    'Should highlight word 2 during its duration'
  );
  console.log('  ✓ [PASS] Exact timing boundaries matched accurately');
}

// 2. Pause Handling & Flicker Prevention
console.log('2. Testing Pause Handling & Anti-Flicker Smoothing');
{
  const wordTimings = [
    { word: 'WordA', start: 0.2, end: 0.6 },
    // 0.2s pause between 0.6s and 0.8s
    { word: 'WordB', start: 0.8, end: 1.2 },
  ];

  // During 0.65s (pause between WordA and WordB)
  const activeInPause = resolveActiveWordIndex({
    wordTimings,
    totalWords: 2,
    localTimeSeconds: 0.65,
    clipDurationSeconds: 1.5,
  });

  assert.equal(
    activeInPause,
    0,
    'During brief pause (< 0.6s), should smoothly retain current word instead of flickering to -1'
  );
  console.log('  ✓ [PASS] Brief pauses do not flicker to empty highlight');
}

// 3. Fallback Pacing When Timestamps Are Missing
console.log('3. Testing Documented Fallback Pacing');
{
  const totalWords = 4;
  const clipDuration = 4.0; // 1 second per word

  assert.equal(
    resolveActiveWordIndex({
      wordTimings: undefined,
      totalWords,
      localTimeSeconds: 0.5,
      clipDurationSeconds: clipDuration,
    }),
    0,
    'At 0.5s, word 0 should be active'
  );

  assert.equal(
    resolveActiveWordIndex({
      wordTimings: undefined,
      totalWords,
      localTimeSeconds: 1.5,
      clipDurationSeconds: clipDuration,
    }),
    1,
    'At 1.5s, word 1 should be active'
  );

  assert.equal(
    resolveActiveWordIndex({
      wordTimings: undefined,
      totalWords,
      localTimeSeconds: 3.5,
      clipDurationSeconds: clipDuration,
    }),
    3,
    'At 3.5s, word 3 should be active'
  );
  console.log('  ✓ [PASS] Fallback pacing smoothly distributes words across clip duration');
}

// 4. Multi-Line Word Offset Mapping
console.log('4. Testing Multi-Line Word Offset Mapping');
{
  const lines = [
    'فريق Developers مسؤول',
    'عن التطوير باستخدام CI/CD.',
  ];

  const { lineTokens, lineOffsets, totalWordCount } = buildMultiLineWordOffsets(lines);

  assert.equal(totalWordCount, 7, 'Total words should be 7');
  assert.equal(lineOffsets[0], 0, 'Line 0 starts at offset 0');
  assert.equal(lineOffsets[1], 3, 'Line 1 starts at offset 3');
  assert.equal(lineTokens[1][0], 'عن', 'Line 1 token 0 is "عن" (global index 3)');
  assert.equal(lineTokens[1][3], 'CI/CD.', 'Line 1 token 3 is "CI/CD." (global index 6)');
  console.log('  ✓ [PASS] Multi-line word offsets correctly compute global indices');
}

// 5. Arabic RTL & Mixed-Language Text Validation
console.log('5. Testing Arabic RTL & Mixed-Language Representation');
{
  const text1 = 'فريق Developers مسؤول عن التطوير باستخدام CI/CD.';
  const text2 = 'ارتفعت السرعة بنسبة 40%.';

  const tokens1 = tokenizeCaptionText(text1);
  assert.ok(tokens1.includes('Developers'), 'Contains Latin word Developers intact');
  assert.ok(tokens1.includes('CI/CD.'), 'Contains Latin acronym CI/CD. intact');
  assert.equal(tokens1[0], 'فريق', 'First token is Arabic فريق');

  const tokens2 = tokenizeCaptionText(text2);
  assert.ok(tokens2.includes('40%.'), 'Contains percentage 40%. intact');
  assert.equal(tokens2[0], 'ارتفعت', 'First token is Arabic ارتفعت');

  // Verify punctuation cleaner
  assert.equal(cleanPunctuation('CI/CD.'), 'cicd');
  assert.equal(cleanPunctuation('40%'), '40');
  assert.equal(cleanPunctuation('«السر»'), 'السر');
  assert.equal(cleanPunctuation('ماذا؟'), 'ماذا');
  console.log('  ✓ [PASS] Arabic RTL, Latin acronyms, and percentages tokenize cleanly');
}

// 6. Context-Aware Semantic Role & Verbatim Emphasis Extraction
console.log('6. Testing Context-Aware Semantic Analysis');
{
  // Test 1: Statistics
  const statRes = classifyCaptionContext('ارتفعت أرباح المشروع بنسبة 40% هذا العام.');
  assert.equal(statRes.role, 'statistic');
  assert.ok(statRes.emphasisWords.includes('40%'), 'Extracts 40% as verbatim emphasis');

  // Test 2: Technical Term
  const techRes = classifyCaptionContext('فريقنا يعتمد على بنية CI/CD الحديثة.');
  assert.equal(techRes.role, 'technical_term');
  assert.ok(techRes.emphasisWords.includes('CI/CD'), 'Extracts CI/CD as verbatim emphasis');

  // Test 3: Question
  const qRes = classifyCaptionContext('كيف تبني استوديو متكامل بالذكاء الاصطناعي؟');
  assert.equal(qRes.role, 'question');
  assert.ok(qRes.emphasisWords.includes('كيف'), 'Extracts question starter verbatim');

  // Test 4: Important statement
  const empRes = classifyCaptionContext('السر الحقيقي للنجاح يكمن في الاستمرارية.');
  assert.equal(empRes.role, 'important_point');
  assert.ok(empRes.emphasisWords.includes('السر'), 'Extracts emphatic word verbatim');

  // Test 5: Call to action
  const ctaRes = classifyCaptionContext('اشترك في القناة للمزيد من الدروس.');
  assert.equal(ctaRes.role, 'call_to_action');
  assert.ok(ctaRes.emphasisWords.includes('اشترك'), 'Extracts CTA word verbatim');

  console.log('  ✓ [PASS] Semantic roles and verbatim keyword targets identified accurately');
}

// 7. Strict Text Immutability Across Template Application
console.log('7. Testing Strict Text Immutability');
{
  const originalCaptions: TimelineItem[] = [
    {
      id: 'cap-1',
      type: 'text',
      start: 0,
      duration: 3,
      content: 'فريق Developers مسؤول عن التطوير باستخدام CI/CD.',
      words: [
        { word: 'فريق', start: 0.1, end: 0.5 },
        { word: 'Developers', start: 0.6, end: 1.2 },
        { word: 'مسؤول', start: 1.3, end: 1.8 },
      ],
    },
    {
      id: 'cap-2',
      type: 'text',
      start: 3,
      duration: 2.5,
      content: 'ارتفعت السرعة بنسبة 40%.',
    },
  ];

  const { updatedItems } = applyCaptionTemplateToItems(
    originalCaptions,
    'caption_moving_pill',
    { pillBgColor: '#4F46E5' },
    undefined,
    true
  );

  assert.equal(updatedItems[0].content, originalCaptions[0].content, 'Cap 1 content MUST be 100% identical');
  assert.equal(updatedItems[1].content, originalCaptions[1].content, 'Cap 2 content MUST be 100% identical');
  assert.equal(updatedItems[0].id, originalCaptions[0].id, 'Item ID preserved');
  assert.equal(updatedItems[0].start, originalCaptions[0].start, 'Item start preserved');
  assert.equal(updatedItems[0].duration, originalCaptions[0].duration, 'Item duration preserved');
  assert.deepEqual((updatedItems[0] as any).words, originalCaptions[0].words, 'Word timings preserved');
  console.log('  ✓ [PASS] Original text, item IDs, timestamps, and word timings 100% preserved');
}

// 8. Stale State Rejection via Hash Verification
console.log('8. Testing Stale State Rejection');
{
  const service = new CaptionDesignService();
  const testItem: TimelineItem = {
    id: 'cap-stale',
    type: 'text',
    start: 0,
    duration: 3,
    content: 'النص الأصلي للكابشن',
  };

  const { plan } = applyCaptionTemplateToItems([testItem], 'caption_basic');

  // Verify normal application succeeds
  const normalApply = service.validateAndApplyPlan(plan, [testItem]);
  assert.equal(normalApply.appliedCount, 1, 'Should apply plan when content has not changed');

  // Now simulate user editing the text after plan was produced
  const modifiedItem: TimelineItem = {
    ...testItem,
    content: 'نص تم تعديله يدوياً بواسطة المستخدم',
  };

  const staleApply = service.validateAndApplyPlan(plan, [modifiedItem]);
  assert.equal(staleApply.appliedCount, 0, 'Must NOT apply plan over manually modified text');
  assert.equal(staleApply.skippedCount, 1, 'Must increment skippedCount');
  assert.ok(staleApply.errors.length > 0, 'Must log stale overwrite error');
  console.log('  ✓ [PASS] Stale overwrite prevented when caption text changes');
}

// 9. Timeline Normalizer Parity
console.log('9. Testing Timeline Normalizer Parity');
{
  const item: TimelineItem = {
    id: 'norm-test',
    type: 'text',
    start: 5.0,
    duration: 3.0,
    content: 'اختبار المعايرة الموحدة',
    words: [{ word: 'اختبار', start: 5.1, end: 5.8 }],
    textStyle: {
      captionTemplate: 'caption_rounded',
      borderRadius: 24,
      padding: '12px 24px',
      color: '#FFFFFF',
      fontSize: 28,
    },
  };

  const canonical = TimelineNormalizer.normalize({
    projectId: 'test-p',
    timelineItems: [item],
  });
  assert.equal(canonical.layers.length, 1);
  const textData = canonical.layers[0].textData!;
  assert.equal(textData.captionTemplate, 'caption_rounded');
  assert.equal(textData.borderRadius, 24);
  assert.ok(textData.words && textData.words.length === 1);
  assert.equal(textData.words[0].word, 'اختبار');
  console.log('  ✓ [PASS] TimelineNormalizer forwards template, radius, and word timings');
}

// 10. Canvas Layout Measurement
console.log('10. Testing Shared Text Layout Engine Computation');
async function testLayout() {
  const layout = await SharedTextLayoutEngine.computeLayout({
    content: 'فريق Developers مسؤول عن التطوير باستخدام CI/CD.',
    fontSize: 32,
    fontFamily: 'Cairo, sans-serif',
    containerWidth: 1920,
    containerHeight: 1080,
    captionTemplate: 'caption_moving_pill',
  });

  assert.ok(layout.boxWidth > 0, 'Box width should be calculated');
  assert.ok(layout.boxHeight > 0, 'Box height should be calculated');
  assert.equal(layout.isRtl, true, 'Arabic text should resolve isRtl = true');
  assert.equal(layout.displayLines.length, 1, 'Single line measured');
  console.log('  ✓ [PASS] SharedTextLayoutEngine computes deterministic RTL metrics');
}

testLayout().then(() => {
  console.log('\n================================================================');
  console.log('ALL 10 CAPTION QUALITY & PARITY GATES PASSED SUCCESSFULLY!');
  console.log('================================================================');
});
