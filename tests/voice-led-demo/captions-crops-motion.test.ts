import assert from 'node:assert';
import {
  auditCroppedElementLegibility,
  snapFocusRegionWithPadding,
} from '@/lib/composition/media-crop';
import {
  buildSentenceSegmentsFromElevenLabsAlignment,
  buildSentenceSegmentsFromWords,
  buildWordsFromElevenLabsAlignment,
  chunkWordsIntoCaptionPhrases,
  estimateSttSavingsForDuration,
} from '@/lib/voice-led-demo/transcript-timing';
import {
  MOTION_BACKGROUND_TREATMENTS,
  MOTION_LAYOUT_ARCHETYPES,
  auditMotionDocumentHasActiveAnimation,
  auditMotionSceneVariety,
  buildProceduralMotionSceneDocument,
  extractBigStatToken,
  extractDistinctFloatingCardPayload,
  pickFloatingCardPhrase,
  resolveOpeningBadgeLabel,
  selectVariedSceneStyle,
} from '@/lib/voice-led-demo/motion-scene-builder';
import { promptExplicitlyRequestsFootage } from '@/lib/voice-led-demo/prompt-first';
import { buildVoiceLedDemoProduction } from '@/lib/voice-led-demo/compiler';
import { buildStudioHandoffProjectData } from '@/lib/voice-led-demo/handoff';
import type { VoiceLedDemoTranscriptWord } from '@/lib/voice-led-demo/types';

function makeWordStream(sentences: string[], startSec = 0): VoiceLedDemoTranscriptWord[] {
  const words: VoiceLedDemoTranscriptWord[] = [];
  let t = startSec;
  for (const s of sentences) {
    const toks = s.trim().split(/\s+/).filter(Boolean);
    for (const tok of toks) {
      words.push({
        word: tok,
        start: Number(t.toFixed(3)),
        end: Number((t + 0.34).toFixed(3)),
      });
      t += 0.42;
    }
    t += 0.65; // natural sentence pause
  }
  return words;
}

function main() {
  console.log('=== Offline Test: Captions, 5% Crop Padding, Procedural Motion Scenes ===');

  // 1. Real word timestamps -> sentence cuts -> 3..7 word phrases with zero 1-2 word fragments
  const sampleSentences = [
    'حوّل أفكارك إلى حركة إبداعية مع منصة معجم ستوديو اليوم.',
    'نظام ذكي يجمع التخطيط، وإنشاء المحتوى، ونشره في مكان واحد.',
    'اختر أسلوبك، عدّل كل عنصر، وابدأ رحلتك الإبداعية الآن.',
  ];
  const words = makeWordStream(sampleSentences);
  const totalDur = Number((words[words.length - 1].end + 0.3).toFixed(3));
  const segs = buildSentenceSegmentsFromWords(words, totalDur);
  assert.strictEqual(segs.length, 3, `Expected 3 sentence segments, got ${segs.length}`);

  for (const seg of segs) {
    const phrases = chunkWordsIntoCaptionPhrases(seg, {
      minWords: 3,
      maxWords: 7,
      maxChars: 48,
      pauseBreakSec: 0.24,
    });
    assert.ok(phrases.length >= 1, `Segment ${seg.id} must yield at least 1 caption phrase`);
    for (const p of phrases) {
      assert.ok(
        p.wordCount >= 3 && p.wordCount <= 7,
        `Phrase "${p.text}" has ${p.wordCount} words (expected 3..7 words, no single-word fragments)`
      );
      assert.ok(
        p.start >= seg.startSec - 0.001 && p.end <= seg.endSec + 0.001,
        `Phrase [${p.start}->${p.end}] must stay inside sentence [${seg.startSec}->${seg.endSec}]`
      );
    }
  }
  console.log('[PASS 1] Full-phrase captions (3-7 words) strictly aligned to sentence boundaries');

  // 2. Crop edge & 5% horizontal safe padding audit
  const textReg = { label: 'subtitle', text: 'كل ذلك في مكان واحد', x: 25, y: 40, width: 50, height: 10 };

  const touchingAudit = auditCroppedElementLegibility({
    crop: { x: 25, y: 30, width: 50, height: 30 },
    detectedRegions: [textReg],
    srcW: 1440,
    srcH: 900,
    canvasW: 1080,
    canvasH: 1920,
    fit: 'contain',
  });
  assert.strictEqual(touchingAudit.passed, false, 'Edge-touching crop must fail');
  assert.ok(
    touchingAudit.issues.some((i) => i.code === 'CLIPPED_DETECTED_TEXT'),
    'Expected CLIPPED_DETECTED_TEXT'
  );

  const tightPadAudit = auditCroppedElementLegibility({
    crop: { x: 23.5, y: 30, width: 53, height: 30 }, // only ~2.8% pad each side
    detectedRegions: [textReg],
    srcW: 1440,
    srcH: 900,
    canvasW: 1080,
    canvasH: 1920,
    fit: 'contain',
  });
  assert.strictEqual(tightPadAudit.passed, false, 'Crop with <5% horizontal safe padding must fail');
  assert.ok(
    tightPadAudit.issues.some((i) => i.code === 'INSUFFICIENT_HORIZONTAL_PADDING'),
    'Expected INSUFFICIENT_HORIZONTAL_PADDING'
  );

  const snapped = snapFocusRegionWithPadding({
    focusRegion: { x: 25, y: 40, width: 50, height: 10 },
    detectedRegions: [textReg],
    paddingPercentX: 5.0,
    paddingPercentY: 4.0,
  });
  const paddedAudit = auditCroppedElementLegibility({
    crop: snapped,
    detectedRegions: [textReg],
    srcW: 1440,
    srcH: 900,
    canvasW: 1080,
    canvasH: 1920,
    fit: 'contain',
  });
  assert.strictEqual(paddedAudit.passed, true, `Snapped crop must pass >=5% horizontal safe padding: ${JSON.stringify(paddedAudit.issues)}`);
  assert.ok((paddedAudit.horizontalPaddingLeftPct ?? 0) >= 4.8, `Expected left pad >=4.8%, got ${paddedAudit.horizontalPaddingLeftPct}`);
  assert.ok((paddedAudit.horizontalPaddingRightPct ?? 0) >= 4.8, `Expected right pad >=4.8%, got ${paddedAudit.horizontalPaddingRightPct}`);
  console.log(
    `[PASS 2] Crop 5% safe padding enforced (left=${paddedAudit.horizontalPaddingLeftPct?.toFixed(1)}%, right=${paddedAudit.horizontalPaddingRightPct?.toFixed(1)}%)`
  );

  // 3. Zero-screenshot procedural motion video + Studio handoff layer editability + 8 bg / 6 layout variety
  assert.ok(MOTION_BACKGROUND_TREATMENTS.length >= 8, 'Expected >=8 background treatments');
  assert.ok(MOTION_LAYOUT_ARCHETYPES.length >= 6, 'Expected >=6 layout archetypes');
  const zeroSentences = [
    'فكرتك تستحق فيديو يشد الانتباه من أول ثانية.',
    'معجم ستوديو يحوّل فكرتك إلى مشاهد احترافية.',
    'اكتب النص، واختر الإيقاع، وشاهد النتيجة فوراً.',
    'كل عنصر قابل للتعديل الكامل داخل الاستوديو.',
    'بدّل النص، وغيّر الألوان، وأنشئ نسخة جديدة في ثوانٍ.',
    'ابدأ الآن وشارك فيديوهاتك الاحترافية مع الجميع.',
  ];
  const zWords = makeWordStream(zeroSentences);
  const zDur = Math.max(25, Number((zWords[zWords.length - 1].end + 0.5).toFixed(3)));
  const zSegs = buildSentenceSegmentsFromWords(zWords, zDur);

  const builtZero = buildVoiceLedDemoProduction({
    title: 'Muejam Zero-Screenshot Motion Demo',
    aspectRatio: '9:16',
    audioUrl: 'blob:http://localhost/narration_zero.mp3',
    audioDurationSec: zDur,
    transcriptSegments: zSegs,
    allowStockFill: false,
    shots: [],
  });

  assert.strictEqual(
    builtZero.preExportAudit.passed,
    true,
    `Zero-screenshot motion build failed audit: ${JSON.stringify(builtZero.preExportAudit.errors)}`
  );
  assert.strictEqual(builtZero.shotMetrics.length, zSegs.length);
  for (const m of builtZero.shotMetrics) {
    assert.strictEqual(m.sourceType, 'motion_scene', `Expected motion_scene on S${m.sceneNumber}, got ${m.sourceType}`);
    assert.ok((m.elementLayerCount ?? 0) >= 6, `Expected >=6 editable layers on S${m.sceneNumber}, got ${m.elementLayerCount}`);
    assert.ok((m.animatedPropertyCount ?? 0) >= 3, `Expected >=3 animated props on S${m.sceneNumber}, got ${m.animatedPropertyCount}`);
    assert.ok(m.layoutArchetype && m.backgroundTreatment, `Expected layout & bg recorded on S${m.sceneNumber}`);
    assert.ok(m.entrancePreset && m.emphasisPreset && m.ambientPreset, `Expected motion vocabulary on S${m.sceneNumber}`);
    assert.strictEqual(m.paletteSource, 'fallback', `Zero-screenshot default must report fallback (never brand_match), got ${m.paletteSource}`);
    assert.strictEqual(m.paletteBackground, '#0A1228', 'Expected Muejam navy background');
    assert.strictEqual(m.palettePrimary, '#F5B800', 'Expected Muejam yellow primary accent');
    assert.strictEqual(
      m.badgeCount,
      m.sceneNumber === 1 ? 1 : 0,
      `Badge must appear strictly on Scene 1 only; S${m.sceneNumber} had ${m.badgeCount}`
    );
    assert.strictEqual(m.hasCaptionOverlay, false, `Motion scene S${m.sceneNumber} must NOT render duplicate caption pill`);
  }
  const uniqueLayouts = new Set(builtZero.shotMetrics.map((m) => m.layoutArchetype));
  const uniqueBgs = new Set(builtZero.shotMetrics.map((m) => m.backgroundTreatment));
  // Both device_frame_wrapped_headline (no mobile capture) and big_stat_number_label (no numeric product fact)
  // are intentionally excluded on non-numeric zero-screenshot demos, leaving 4 distinct layouts.
  assert.strictEqual(
    uniqueLayouts.size,
    4,
    `Expected 4 distinct zero-skeleton non-index layouts, got ${uniqueLayouts.size}`
  );
  assert.strictEqual(
    extractBigStatToken('رصيد شهري موحّد يجعل إدارة المحتوى أسهل.'),
    null,
    'Non-numeric sentence must NOT produce a fake scene-index big stat like "05"'
  );
  const pctStat = extractBigStatToken('اشترك شهرياً واستفد من توفير عشرين بالمئة');
  assert.deepStrictEqual(pctStat, {
    token: '20%',
    label: 'اشترك شهرياً واستفد من توفير عشرين بالمئة',
  });
  const endSceneDoc = builtZero.compiledProject.scenes[builtZero.compiledProject.scenes.length - 1]?.document;
  assert.ok(
    endSceneDoc?.elements.some((el) => el.id.endsWith('_cta_button')),
    'Final end_card scene must render an explicit CTA pill button'
  );
  assert.ok(
    endSceneDoc?.elements.some((el) => `${el.text || el.content || ''}`.includes('ابدأ مجاناً')),
    'Final end_card scene must render Arabic CTA label "ابدأ مجاناً"'
  );
  assert.ok(
    endSceneDoc?.elements.some((el) => `${el.text || el.content || ''}`.includes('muejam.studio')),
    'Final end_card scene must render "muejam.studio" domain under the CTA button'
  );
  assert.strictEqual(uniqueBgs.size, zeroSentences.length, `Expected ${zeroSentences.length} distinct backgrounds, got ${uniqueBgs.size}`);
  const dupCheck = auditMotionSceneVariety([
    { sceneNumber: 1, layoutArchetype: 'three_stacked_cards', backgroundTreatment: 'fine_grid_parallax' },
    { sceneNumber: 2, layoutArchetype: 'three_stacked_cards', backgroundTreatment: 'dot_matrix_sweep' },
  ]);
  assert.strictEqual(dupCheck.passed, false, 'Variety check must fail on consecutive duplicate layouts');
  const dupBgCheck = auditMotionSceneVariety([
    { sceneNumber: 1, layoutArchetype: 'three_stacked_cards', backgroundTreatment: 'concentric_rings' },
    { sceneNumber: 2, layoutArchetype: 'big_stat_number_label', backgroundTreatment: 'concentric_rings' },
  ]);
  assert.strictEqual(dupBgCheck.passed, false, 'Variety check must fail on consecutive duplicate backgrounds');

  // Verify neutral palette fallback asks user when neither screenshots nor brand/color cues exist
  const neutralScene = buildProceduralMotionSceneDocument({
    sceneId: 'neutral_check',
    sceneNumber: 1,
    role: 'opener',
    durationSec: 3,
    width: 1080,
    height: 1920,
    sentenceText: 'Launch your new workflow today.',
    title: 'Untitled',
  });
  assert.strictEqual(neutralScene.paletteSource, 'fallback');
  assert.strictEqual(neutralScene.needsPaletteConfirmation, true);

  // Verify ZERO duplicate caption pills emitted for motion scenes
  const subItems = builtZero.timelineItems.filter((it) => it.type === 'subtitle');
  assert.strictEqual(subItems.length, 0, `Expected 0 duplicate caption pills on motion-only video, got ${subItems.length}`);

  // Verify handoff preserves every editable layer per motion scene
  const handoff = buildStudioHandoffProjectData({
    projectId: 'proj_zero_motion',
    title: 'Muejam Zero-Screenshot Motion Demo',
    aspectRatio: '9:16',
    timelineItems: builtZero.timelineItems,
    segments: builtZero.segments,
    shotMetrics: builtZero.shotMetrics,
    urlMap: { 'blob:http://localhost/narration_zero.mp3': '/api/asset-proxy?key=vo.mp3' },
  });
  const sceneClips = handoff.timelineItems.filter((it) => it.type === 'scene');
  assert.strictEqual(sceneClips.length, zSegs.length, 'Expected all motion scenes preserved on handoff');
  for (const sc of sceneClips) {
    const els = sc.motionGraphics?.elements || [];
    assert.ok(els.length >= 6, `Scene ${sc.id} lost editable layers after handoff (${els.length})`);
    assert.ok(els.some((e) => e.type === 'shape' || e.type === 'procedural_fx'), 'Expected editable background layer');
    assert.ok(els.some((e) => e.type === 'text' || e.type === 'badge' || e.type === 'card'), 'Expected editable foreground layer');
  }
  console.log(
    `[PASS 3] Zero-screenshot motion video (${sceneClips.length} scenes, ${subItems.length} phrase captions, layers/scene=${sceneClips.map((s) => s.motionGraphics?.elements?.length).join(',')})`
  );

  // 4. Static frame rejection check
  const sampleMotion = buildProceduralMotionSceneDocument({
    sceneId: 'test_static',
    sceneNumber: 1,
    role: 'demo',
    durationSec: 3,
    width: 1080,
    height: 1920,
    sentenceText: 'اختبار المشهد المتحرك',
  });
  const liveAudit = auditMotionDocumentHasActiveAnimation(sampleMotion.document);
  assert.strictEqual(liveAudit.hasAnimatedProperty, true);
  assert.strictEqual(liveAudit.deltaDetectedAcrossSamples, true);

  const staticDoc = {
    ...sampleMotion.document,
    elements: sampleMotion.document.elements
      .filter((el) => el.type !== 'progress_bar')
      .map((el) => ({
        ...el,
        startTime: 0,
        duration: sampleMotion.document.duration,
        animations: undefined,
        keyframes: undefined,
        panZoom: undefined,
        transformAnimation: undefined,
      })),
  };
  const staticAudit = auditMotionDocumentHasActiveAnimation(staticDoc);
  assert.strictEqual(staticAudit.hasAnimatedProperty, false, 'Static scene must report hasAnimatedProperty=false');
  assert.strictEqual(staticAudit.deltaDetectedAcrossSamples, false, 'Static scene must report deltaDetectedAcrossSamples=false');
  console.log('[PASS 4] Static frame detector rejects frozen scenes and accepts procedural motion scenes');

  // 5. ElevenLabs character-level alignment produces identical sentence & caption chunks as STT word timings
  const alignText = 'حوّل أفكارك إلى فيديو احترافي خلال ثوانٍ معدودة. ابدأ الآن مع معجم ستوديو وشارك إبداعك.';
  const chars = Array.from(alignText);
  const charDur = 0.08;
  const charStarts: number[] = [];
  const charEnds: number[] = [];
  let cTime = 0;
  for (const ch of chars) {
    charStarts.push(Number(cTime.toFixed(3)));
    const d = ch === '.' ? 0.35 : ch === ' ' ? 0.06 : charDur;
    cTime += d;
    charEnds.push(Number(cTime.toFixed(3)));
  }
  const totalAlignDur = Number(cTime.toFixed(3));
  const rawAlignment = {
    characters: chars,
    character_start_times_seconds: charStarts,
    character_end_times_seconds: charEnds,
  };
  const elWords = buildWordsFromElevenLabsAlignment(rawAlignment, {
    totalAudioDurationSec: totalAlignDur,
  });
  assert.strictEqual(elWords.length, alignText.split(/\s+/).length, 'Expected exact word count from ElevenLabs alignment');
  const elSegs = buildSentenceSegmentsFromElevenLabsAlignment(rawAlignment, totalAlignDur);
  const sttSegs = buildSentenceSegmentsFromWords(elWords, totalAlignDur);
  assert.strictEqual(elSegs.length, 2, `Expected 2 sentence segments, got ${elSegs.length}`);
  assert.strictEqual(elSegs.length, sttSegs.length, 'ElevenLabs and STT paths must yield identical sentence count');
  for (let i = 0; i < elSegs.length; i++) {
    assert.strictEqual(elSegs[i].startSec, sttSegs[i].startSec);
    assert.strictEqual(elSegs[i].endSec, sttSegs[i].endSec);
    assert.strictEqual(elSegs[i].text, sttSegs[i].text);
    const elChunks = chunkWordsIntoCaptionPhrases(elSegs[i], { minWords: 3, maxWords: 7, maxChars: 48 });
    const sttChunks = chunkWordsIntoCaptionPhrases(sttSegs[i], { minWords: 3, maxWords: 7, maxChars: 48 });
    assert.deepStrictEqual(elChunks, sttChunks, 'Both paths must produce identical caption chunks');
    for (const c of elChunks) {
      assert.ok(c.wordCount >= 3 && c.wordCount <= 7, `Expected 3..7 words, got ${c.wordCount}: "${c.text}"`);
    }
  }

  // Fallback to normalizedAlignment when raw alignment is null
  const normFallbackWords = buildWordsFromElevenLabsAlignment(null, {
    normalizedAlignment: rawAlignment,
    totalAudioDurationSec: totalAlignDur,
  });
  assert.strictEqual(normFallbackWords.length, elWords.length, 'Expected fallback to normalizedAlignment');

  // Empty alignment returns []
  assert.deepStrictEqual(buildWordsFromElevenLabsAlignment(null), []);
  assert.deepStrictEqual(buildSentenceSegmentsFromElevenLabsAlignment(null, 5), []);

  // Savings helper mirrors calculateTranscriptionCredits (10 credits/min)
  const sav33 = estimateSttSavingsForDuration(33);
  assert.strictEqual(sav33.savedSttCalls, 1);
  assert.strictEqual(sav33.savedSttCredits, 6);
  assert.ok(sav33.savedSttLatencyMs > 5000);
  assert.ok(sav33.savedSttCostUsd > 0);
  console.log(
    `[PASS 5] ElevenLabs char alignment -> ${elSegs.length} sentences, ${elWords.length} words, identical caption chunks to /api/transcript (est. saved ${sav33.savedSttLatencyMs}ms / $${sav33.savedSttCostUsd} / ${sav33.savedSttCredits} credits)`
  );

  // 6. Verify prompt priority, full-brand badge, >=3-word floating card, & zero repeated blocks/layouts
  assert.strictEqual(
    promptExplicitlyRequestsFootage('اصنع فيديو إعلانياً احترافياً باللغة العربية يعرض منصة معجم'),
    false,
    'Product UI brief must NOT trigger stock footage'
  );
  assert.strictEqual(
    promptExplicitlyRequestsFootage('أضف لقطات حقيقية وتصوير حي لمدينة القاهرة'),
    true,
    'Explicit Arabic footage brief should allow stock'
  );
  assert.strictEqual(
    promptExplicitlyRequestsFootage('Use real footage and b-roll clips of a coffee shop'),
    true,
    'Explicit English footage brief should allow stock'
  );
  assert.strictEqual(
    resolveOpeningBadgeLabel('معجم ستوديو من الفكرة إلى الفيديو', 'عندك فكرة؟', true),
    'معجم ستوديو',
    'Badge must emit complete brand name "معجم ستوديو", never truncated "معجم ستوديو من"'
  );
  assert.strictEqual(
    resolveOpeningBadgeLabel('A very long non brand title that definitely exceeds twenty eight characters', 'Hello world', false),
    null,
    'Long non-brand title must omit badge completely instead of truncating'
  );
  assert.strictEqual(pickFloatingCardPhrase('واجعل'), null, 'Single word must return null for floating card');
  assert.strictEqual(pickFloatingCardPhrase('فقط كلمتين'), null, 'Two words must return null for floating card');
  const shortStyle = selectVariedSceneStyle({
    sceneNumber: 6,
    role: 'demo',
    sentenceText: 'واجعل',
    preferredLayout: 'split_text_floating_card',
  });
  assert.notStrictEqual(
    shortStyle.layoutArchetype,
    'split_text_floating_card',
    'Short <3-word sentence must fall back away from split_text_floating_card'
  );
  const longPhrase = pickFloatingCardPhrase('ابدأ اليوم مع معجم ستوديو، واجعل كل فكرة فيديو يستحق المشاهدة.', 'واجعل');
  assert.ok(longPhrase && longPhrase.split(/\s+/).length >= 3, `Expected >=3-word floating card phrase, got: "${longPhrase}"`);

  // Ensure every scene in zero-shot motion build has no truncated badge, no <3w floating card, and zero NODE_EXCEEDS_PARENT_FRAME errors
  for (const sc of builtZero.compiledProject.scenes) {
    const badges = sc.document.elements.filter((e) => e.type === 'badge');
    for (const b of badges) {
      assert.ok(!String(b.text || '').endsWith(' من'), `Badge truncated: "${b.text}"`);
    }
    const fcText = sc.document.elements.find((e) => e.id.endsWith('_split_card_text'));
    if (fcText) {
      const wc = String(fcText.text || '').trim().split(/\s+/).filter(Boolean).length;
      assert.ok(wc >= 3, `Floating card must have >=3 words, got ${wc}: "${fcText.text}"`);
    }
  }
  assert.strictEqual(
    builtZero.preExportAudit.errors.some((e) => e.issue.code === 'NODE_EXCEEDS_PARENT_FRAME'),
    false,
    'Zero-shot motion scenes must have zero parent-frame clipping issues'
  );
  // Rule 3 & Rule 4: Zero skeleton bars without mobile capture + distinct floating card payload
  assert.strictEqual(
    builtZero.shotMetrics.some((m) => m.layoutArchetype === 'device_frame_wrapped_headline'),
    false,
    'device_frame_wrapped_headline must not render without a real mobile screenshot'
  );
  const pctPayload = extractDistinctFloatingCardPayload(
    'اشترك شهرياً واستفد من توفير عشرين بالمئة.',
    true
  );
  assert.deepStrictEqual(pctPayload, { value: '20%', label: 'توفير شهري' });
  console.log('[PASS 6] Footage gate, full-brand badge, distinct floating card, no-skeleton, & no-clipping invariants verified');
}

main();
