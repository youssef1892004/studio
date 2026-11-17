import assert from 'node:assert';
import { createArabicExplainer10sScene } from '../../src/lib/motion-graphics/code-authored/sample-scenes/arabic-explainer-10s';
import { MotionGraphicsToRemotionAdapter } from '../../src/remotion/adapters/MotionGraphicsToRemotionAdapter';
import { ProjectToRemotionAdapter } from '../../src/remotion/adapters/ProjectToRemotionAdapter';

console.log('=== RUNNING PHASE 3 DYNAMIC SCENE REGENERATION TEST SUITE ===');

// --- TEST A ---
console.log('\n[Scenario A] Testing "Muejam Studio — AI Video Editor" with Color #0062A8...');
const sceneA = createArabicExplainer10sScene({
  sceneId: 'test_a_scene',
  headline: 'Muejam Studio — AI Video Editor',
  primaryColor: '#0062A8',
  duration: 10.0,
});
const docA = sceneA.nativeDocument;
assert.strictEqual(docA.id, 'mg_test_a_scene');
assert.strictEqual(docA.styleTokens?.primaryColor, '#0062A8');

const headlineElA = docA.elements.find((el) => el.id === 'upper-headline-text');
assert.ok(headlineElA, 'Headline element must exist in scene A');
assert.strictEqual(headlineElA.content, 'Muejam Studio — AI Video Editor');
assert.ok(headlineElA.highlightColor?.includes('rgba'), 'Highlight color must be computed from primaryColor');

const remotionPropsA = MotionGraphicsToRemotionAdapter.adapt(docA);
assert.strictEqual(remotionPropsA.success, true);
assert.ok(
  remotionPropsA.props.background.includes('#0062A8') || remotionPropsA.props.background.includes('rgba'),
  'Remotion background must reflect primaryColor'
);

const projectPropsA = ProjectToRemotionAdapter.adapt({
  projectId: 'test-a',
  title: 'Muejam Studio — AI Video Editor',
  timelineItems: [],
  motionDoc: docA,
  settings: { width: 1920, height: 1080, fps: 30, duration: 10 },
});
assert.strictEqual(projectPropsA.visualItems.length, 1);
assert.strictEqual(projectPropsA.visualItems[0].type, 'motion');
console.log('✅ Scenario A verified: Title, PrimaryColor, Adaptations, and Project Props match.');

// --- TEST B ---
console.log('\n[Scenario B] Testing "Create Professional Videos with Remotion" with Color #E63946...');
const sceneB = createArabicExplainer10sScene({
  sceneId: 'test_b_scene',
  headline: 'Create Professional Videos with Remotion',
  primaryColor: '#E63946',
  duration: 10.0,
});
const docB = sceneB.nativeDocument;
assert.strictEqual(docB.id, 'mg_test_b_scene');
assert.strictEqual(docB.styleTokens?.primaryColor, '#E63946');

const headlineElB = docB.elements.find((el) => el.id === 'upper-headline-text');
assert.ok(headlineElB, 'Headline element must exist in scene B');
assert.strictEqual(headlineElB.content, 'Create Professional Videos with Remotion');

const remotionPropsB = MotionGraphicsToRemotionAdapter.adapt(docB);
assert.strictEqual(remotionPropsB.success, true);

const projectPropsB = ProjectToRemotionAdapter.adapt({
  projectId: 'test-b',
  title: 'Create Professional Videos with Remotion',
  timelineItems: [],
  motionDoc: docB,
  settings: { width: 1920, height: 1080, fps: 30, duration: 10 },
});
assert.strictEqual(projectPropsB.visualItems.length, 1);
assert.strictEqual(projectPropsB.visualItems[0].type, 'motion');
console.log('✅ Scenario B verified: Title, PrimaryColor, Adaptations, and Project Props match.');

// --- TEST C ---
console.log('\n[Scenario C] Testing "مستقبل صناعة الفيديو بالذكاء الاصطناعي" with Color #16A085...');
const sceneC = createArabicExplainer10sScene({
  sceneId: 'test_c_scene',
  headline: 'مستقبل صناعة الفيديو بالذكاء الاصطناعي',
  primaryColor: '#16A085',
  duration: 10.0,
});
const docC = sceneC.nativeDocument;
assert.strictEqual(docC.id, 'mg_test_c_scene');
assert.strictEqual(docC.styleTokens?.primaryColor, '#16A085');

const headlineElC = docC.elements.find((el) => el.id === 'upper-headline-text');
assert.ok(headlineElC, 'Headline element must exist in scene C');
assert.strictEqual(headlineElC.content, 'مستقبل صناعة الفيديو بالذكاء الاصطناعي');
assert.strictEqual(headlineElC.textAlign, 'right', 'Arabic headline must be right aligned');

const remotionPropsC = MotionGraphicsToRemotionAdapter.adapt(docC);
assert.strictEqual(remotionPropsC.success, true);

const projectPropsC = ProjectToRemotionAdapter.adapt({
  projectId: 'test-c',
  title: 'مستقبل صناعة الفيديو بالذكاء الاصطناعي',
  timelineItems: [],
  motionDoc: docC,
  settings: { width: 1920, height: 1080, fps: 30, duration: 10 },
});
assert.strictEqual(projectPropsC.visualItems.length, 1);
assert.strictEqual(projectPropsC.visualItems[0].type, 'motion');
console.log('✅ Scenario C verified: Arabic Title, RTL alignment, PrimaryColor match.');

// --- CROSS-VERIFICATION ---
console.log('\n[Cross-Verification] Comparing scenes across all three scenarios...');
assert.notStrictEqual(docA.id, docB.id, 'Scenario A and B must have different scene IDs');
assert.notStrictEqual(docB.id, docC.id, 'Scenario B and C must have different scene IDs');
assert.notStrictEqual(headlineElA.content, headlineElB.content, 'Headlines A and B must differ');
assert.notStrictEqual(headlineElB.content, headlineElC.content, 'Headlines B and C must differ');
assert.notStrictEqual(docA.styleTokens?.primaryColor, docB.styleTokens?.primaryColor, 'Colors A and B must differ');
assert.notStrictEqual(docB.styleTokens?.primaryColor, docC.styleTokens?.primaryColor, 'Colors B and C must differ');
assert.notStrictEqual(remotionPropsA.props.background, remotionPropsB.props.background, 'Backgrounds A and B must differ');
assert.notStrictEqual(remotionPropsB.props.background, remotionPropsC.props.background, 'Backgrounds B and C must differ');

console.log('✅ All three scenarios produce visually and structurally distinct Remotion compositions!');
console.log('=== ALL PHASE 3 REGENERATION TESTS PASSED (3/3) ===\n');
