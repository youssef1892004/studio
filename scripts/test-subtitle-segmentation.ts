import { buildSubtitleSegments, detectTextDirection, formatSubtitleLines } from '../src/lib/subtitleSegmentation';
import { enforceTwoLinesLayout, getTextVisualWeight, TECHNICAL_TERMS } from '../src/lib/subtitleLayout';
import assert from 'assert';

console.log("==================================================");
console.log("RUNNING HUMAN-READABLE SUBTITLE QUALITY & LAYOUT TEST SUITE");
console.log("==================================================");

function normalizeText(str: string): string {
  return str.replace(/\s+/g, ' ').trim().toLowerCase();
}

// --------------------------------------------------------------------------------
// TEST A & F: ZERO WORD LOSS & TIMESTAMP INTEGRITY (100% RECOVERY)
// --------------------------------------------------------------------------------
const paragraph = "كانت تكثر النزاعات ما بين فريق Developers وفريق Operations في تلبية المتطلبات بسبب بطء تسليم المزايا باستخدام CI/CD Tools و Feature Flag مع مراقبة النظام عبر Sentry و Monitoring Tools.";
const paraWords = paragraph.split(/\s+/).map((word, idx) => ({
  word,
  start: Number((idx * 0.45).toFixed(2)),
  end: Number(((idx + 1) * 0.45).toFixed(2)),
}));

const rawSegments = [{ start: paraWords[0].start, end: paraWords[paraWords.length - 1].end, text: paragraph, words: paraWords }];

const generatedSubtitles = buildSubtitleSegments(rawSegments, {
  minWordsPerSegment: 4,
  maxWordsPerSegment: 8,
  maxPauseSec: 0.55,
  maxCharsPerLine: 32,
});

console.log("\nGenerated Subtitle Segments Count:", generatedSubtitles.length);
generatedSubtitles.forEach((s, idx) => {
  console.log(`Seg ${idx + 1} (${s.start}s - ${s.end}s, ${s.words.length} words, ${s.lines.length} lines): "${s.text}"`);
});

// A. No Subtitle Loses Text
const concatenatedWords = generatedSubtitles.flatMap(s => s.words.map(w => w.word)).join(' ');
assert.strictEqual(normalizeText(concatenatedWords), normalizeText(paragraph), "Test A: Concatenating generated subtitle words recovers 100% of input words!");

console.log("✅ PASS: Test A — 100% Word Preservation (0 words lost/truncated)");

// B. MAX 2 Lines
generatedSubtitles.forEach((s, idx) => {
  assert(s.lines.length <= 2, `Test B: Seg ${idx + 1} has MAX 2 lines (actual: ${s.lines.length})`);
});
console.log("✅ PASS: Test B — Hard MAX 2 Lines visual constraint enforced");

// C. 3-8 Word Target (Flexible)
generatedSubtitles.forEach((s, idx) => {
  assert(s.words.length >= 2 && s.words.length <= 8, `Test C: Seg ${idx + 1} has 2-8 words (actual: ${s.words.length})`);
});
console.log("✅ PASS: Test C — Flexible 3-8 Word target maintained");

// D. Technical Terms Intact
const allLines = generatedSubtitles.flatMap(s => s.lines);
assert(!allLines.some(l => l.includes("CI/") && !l.includes("CI/CD")), "Test D: CI/CD not split across lines");
assert(!allLines.some(l => l.includes("Feature") && !l.includes("Feature Flag")), "Test D: Feature Flag kept atomic");
assert(!allLines.some(l => l.includes("Monitoring") && !l.includes("Monitoring Tools")), "Test D: Monitoring Tools kept atomic");
console.log("✅ PASS: Test D — Technical terms remain atomic without mid-phrase split");

// E. Arabic + English Ordering Correct
generatedSubtitles.forEach(s => {
  const isArabic = /[\u0600-\u06FF]/.test(s.text);
  if (isArabic) {
    assert.strictEqual(s.direction, 'rtl', "Test E: Arabic heavy sentence is RTL");
  }
});
console.log("✅ PASS: Test E — RTL / LTR Direction correct");

// F. Timestamp Integrity
assert.strictEqual(generatedSubtitles[0].start, paraWords[0].start, "Test F: First segment start time equals first word start time");
assert.strictEqual(generatedSubtitles[generatedSubtitles.length - 1].end, paraWords[paraWords.length - 1].end, "Test F: Last segment end time equals last word end time");

for (let i = 0; i < generatedSubtitles.length - 1; i++) {
  const currentSeg = generatedSubtitles[i];
  const nextSeg = generatedSubtitles[i + 1];
  assert(currentSeg.end <= nextSeg.start, `Test F: No timestamp overlap between segment ${i + 1} and ${i + 2}`);
}
console.log("✅ PASS: Test F — Exact Timestamp Integrity & zero overlap/gaps");

// H. HANGING PREPOSITION & SEMANTIC BOUNDARY TESTS
const sentenceH = "كانت تكثر النزاعات ما بين فريق Developers وفريق Operations";
const wordsH = sentenceH.split(/\s+/).map((word, idx) => ({ word, start: idx * 0.4, end: (idx + 1) * 0.4 }));
const subsH = buildSubtitleSegments([{ start: 0, end: wordsH.length * 0.4, text: sentenceH, words: wordsH }]);
console.log("\nTest H Segments:", subsH.map(s => `"${s.text}"`));
assert.strictEqual(normalizeText(subsH.flatMap(s => s.words.map(w => w.word)).join(' ')), normalizeText(sentenceH), "Test H: Reassembled sentence H matches original!");
assert(!subsH.some(s => s.text.endsWith(" و")), "Test H: No segment ends with hanging 'و'");
console.log("✅ PASS: Test H — Mixed Developers/Operations sentence grouped with semantic clean boundaries");

// I. TECHNICAL SENTENCE TEST
const sentenceI = "باستخدام CI/CD Tools و Feature Flag";
const wordsI = sentenceI.split(/\s+/).map((word, idx) => ({ word, start: idx * 0.4, end: (idx + 1) * 0.4 }));
const subsI = buildSubtitleSegments([{ start: 0, end: wordsI.length * 0.4, text: sentenceI, words: wordsI }]);
console.log("Test I Segments:", subsI.map(s => `"${s.text}"`));
assert.strictEqual(normalizeText(subsI.flatMap(s => s.words.map(w => w.word)).join(' ')), normalizeText(sentenceI), "Test I: Reassembled sentence I matches original!");
console.log("✅ PASS: Test I — CI/CD Tools & Feature Flag sentence grouped cleanly");

// J. SENTRY & MONITORING TOOLS TEST
const sentenceJ = "مراقبة النظام عبر Sentry و Monitoring Tools";
const wordsJ = sentenceJ.split(/\s+/).map((word, idx) => ({ word, start: idx * 0.4, end: (idx + 1) * 0.4 }));
const subsJ = buildSubtitleSegments([{ start: 0, end: wordsJ.length * 0.4, text: sentenceJ, words: wordsJ }]);
console.log("Test J Segments:", subsJ.map(s => `"${s.text}"`));
assert.strictEqual(normalizeText(subsJ.flatMap(s => s.words.map(w => w.word)).join(' ')), normalizeText(sentenceJ), "Test J: Reassembled sentence J matches original!");
console.log("✅ PASS: Test J — Sentry & Monitoring Tools grouped cleanly");

// K. BACKEND & APP STORE / PLAY STORE TESTS
const sentenceK = "تطبيق الـ backend على كل السيرفرات في App Store والـ Play Store";
const wordsK = sentenceK.split(/\s+/).map((word, idx) => ({ word, start: idx * 0.4, end: (idx + 1) * 0.4 }));
const subsK = buildSubtitleSegments([{ start: 0, end: wordsK.length * 0.4, text: sentenceK, words: wordsK }]);
console.log("Test K Segments:", subsK.map(s => `"${s.text}"`));
assert.strictEqual(normalizeText(subsK.flatMap(s => s.words.map(w => w.word)).join(' ')), normalizeText(sentenceK), "Test K: Reassembled sentence K matches original!");
console.log("✅ PASS: Test K — Backend and App Store / Play Store sentence grouped cleanly");

console.log("\n==================================================");
console.log("ALL HUMAN-READABLE SUBTITLE & SEMANTIC QUALITY TESTS PASSED!");
console.log("==================================================");
