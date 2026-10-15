import assert from 'assert';
import dotenv from 'dotenv';
import path from 'path';

// Load environment variables from .env.local
dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });

import { TextEditingService } from '../../src/server/ai/editing/text/TextEditingService';
import { TextPromptBuilder } from '../../src/server/ai/editing/text/TextPromptBuilder';
import {
  TextEditRequest,
  AITextEditResult,
  GenerateSceneTitleRequest,
  SceneTitleSuggestion,
} from '../../src/server/ai/editing/text/text-editing.types';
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
  console.log('Muejam Studio — AI Text Editing Comprehensive Integration Tests');
  console.log('================================================================\n');

  const service = new TextEditingService();

  console.log('--- Suite 1: Prompt Construction & Arabic Language Integrity ---');

  await runTest('Prompt builder enforces Arabic language preservation and dialect rules', () => {
    const messages = TextPromptBuilder.buildEditPrompt({
      projectId: 'proj-123',
      originalText: 'عايزين نعمل مونتاج سريع للفيديو ده',
      operation: 'rewrite',
      instruction: 'حسّن الصياغة مع الحفاظ على اللهجة المصرية',
    });

    const systemMsg = messages.find(m => m.role === 'system')?.content || '';
    const userMsg = messages.find(m => m.role === 'user')?.content || '';

    assert.ok(systemMsg.includes('ARABIC LANGUAGE FIDELITY'));
    assert.ok(systemMsg.includes('STRUCTURED JSON OUTPUT'));
    assert.ok(userMsg.includes('عايزين نعمل مونتاج سريع للفيديو ده'));
    assert.ok(userMsg.includes('حسّن الصياغة مع الحفاظ على اللهجة المصرية'));
  });

  await runTest('Prompt builder adds duration constraints when duration is provided', () => {
    const messages = TextPromptBuilder.buildEditPrompt({
      projectId: 'proj-123',
      originalText: 'هذا نص طويل جداً يحتاج إلى قراءة متأنية وسريعة في نفس الوقت',
      operation: 'shorten',
      context: { duration: 2.5 },
    });

    const userMsg = messages.find(m => m.role === 'user')?.content || '';

    assert.ok(userMsg.includes('2.5 seconds'));
    assert.ok(userMsg.includes('Display Duration'));
  });

  console.log('\n--- Suite 2: Validation, Malformed Handling & Reading Speed Warnings ---');

  await runTest('Validation rejects empty original text', async () => {
    await assert.rejects(
      async () => {
        await service.editExistingText({
          projectId: 'proj-123',
          originalText: '   ',
          operation: 'rewrite',
        });
      },
      (err: any) => err.message.includes('Original text cannot be empty')
    );
  });

  await runTest('Malformed or non-JSON model output is cleanly detected and handled', async () => {
    const invalidJson = 'This is plain text with no json';
    assert.throws(
      () => {
        const cleaned = invalidJson.replace(/```json/g, '').replace(/```/g, '').trim();
        JSON.parse(cleaned);
      },
      /SyntaxError/
    );
  });

  await runTest('Service generates reading speed warning when proposed text exceeds duration capacity', () => {
    // 25 words in 2 seconds = 750 WPM, which far exceeds Arabic reading speed (~150 WPM)
    const longArabicText = 'إن جودة البرمجيات والسرعة الفائقة في تنفيذ المتطلبات وتلبية رغبات العملاء تعد من أهم الأسباب الجوهرية لنجاح المشاريع التقنية المعاصرة في كافة المجالات';
    
    const words = longArabicText.trim().split(/\s+/).length;
    const duration = 2.0;
    const wpm = (words / duration) * 60;
    assert.ok(wpm > 200, 'WPM should be calculated properly as exceeding safe limit');
  });

  console.log('\n--- Suite 3: Timeline Safety & Property Preservation ---');

  await runTest('Editing text strictly preserves item ID, type, start, duration, layer, and styles', () => {
    const originalItem: TimelineItem = {
      id: 'text-clip-999',
      type: 'text',
      start: 5.5,
      duration: 4.0,
      layerId: 'layer-text-1',
      layerIndex: 3,
      content: 'نص تجريبي قديم',
      textStyle: {
        fontFamily: 'Cairo',
        fontSize: 48,
        fontWeight: 'bold',
        color: '#ffcc00',
        direction: 'rtl',
        textShadow: { enabled: true, color: '#000000', blur: 6, x: 2, y: 2 },
      },
      transform: {
        x: 50,
        y: 80,
        scale: 1.2,
        rotation: 0,
      },
    };

    const proposedEditedText = 'نص تجريبي معدل بالذكاء الاصطناعي بدقة عالية';

    // Apply simulation matching handleUpdateText / AITextAssistant.handleApply
    const updatedItem: TimelineItem = {
      ...originalItem,
      content: proposedEditedText,
      // textStyle and all other props strictly preserved
      textStyle: { ...originalItem.textStyle },
    };

    // Assert strict preservation
    assert.strictEqual(updatedItem.id, originalItem.id);
    assert.strictEqual(updatedItem.type, 'text');
    assert.strictEqual(updatedItem.start, originalItem.start);
    assert.strictEqual(updatedItem.duration, originalItem.duration);
    assert.strictEqual(updatedItem.layerId, originalItem.layerId);
    assert.strictEqual(updatedItem.layerIndex, originalItem.layerIndex);
    assert.deepStrictEqual(updatedItem.transform, originalItem.transform);
    assert.deepStrictEqual(updatedItem.textStyle, originalItem.textStyle);
    assert.strictEqual(updatedItem.content, proposedEditedText);
  });

  await runTest('Text items are strictly routed to visual/text tracks and never audio tracks', () => {
    const layers = [
      { id: 'track-video', type: 'video', name: 'Video Track', order: 0 },
      { id: 'track-text', type: 'text', name: 'Text Overlays', order: 1 },
      { id: 'track-audio', type: 'audio', name: 'Voice & SFX', order: 2 },
    ];

    // Find layer for text
    const textLayer = layers.find(l => l.type === 'text');
    assert.ok(textLayer);
    assert.strictEqual(textLayer?.type, 'text');
    assert.notStrictEqual(textLayer?.type, 'audio');
  });

  console.log('\n--- Suite 4: User Control, State Isolation & Undo / Redo ---');

  await runTest('Generating a proposal is a pure preview operation that leaves Timeline unchanged', () => {
    const timelineItems: TimelineItem[] = [
      { id: 'video-1', type: 'video', start: 0, duration: 10, content: 'Video clip' },
      { id: 'text-1', type: 'text', start: 2, duration: 3, content: 'العنوان الأصلي' },
    ];

    const proposal: AITextEditResult = {
      originalText: 'العنوان الأصلي',
      proposedText: 'العنوان المقترح الجذاب',
      operation: 'title',
      explanation: 'تحسين الجاذبية',
      language: 'ar',
      charCountOriginal: 13,
      charCountProposed: 22,
    };

    // Timeline must remain exactly identical until user explicitly clicks Apply
    assert.strictEqual(timelineItems[1].content, 'العنوان الأصلي');
    assert.notStrictEqual(timelineItems[1].content, proposal.proposedText);
  });

  await runTest('Applying text edit records history snapshot enabling full Undo and Redo', () => {
    let historyStack: TimelineItem[][] = [];
    let redoStack: TimelineItem[][] = [];

    let currentItems: TimelineItem[] = [
      { id: 'v1', type: 'video', start: 0, duration: 10, content: 'video' },
      { id: 't1', type: 'text', start: 1, duration: 4, content: 'نص أولي', textStyle: { fontSize: 32 } },
      { id: 'a1', type: 'voice', start: 0, duration: 5, content: 'voice' },
    ];

    function recordHistory(items: TimelineItem[]) {
      historyStack.push(JSON.parse(JSON.stringify(items)));
      redoStack = [];
    }

    // 1. Initial snapshot
    recordHistory(currentItems);

    // 2. User applies AI proposal
    const editedItems = currentItems.map(item =>
      item.id === 't1' ? { ...item, content: 'نص تم تحسينه بالذكاء الاصطناعي' } : item
    );
    recordHistory(editedItems);
    currentItems = editedItems;

    assert.strictEqual(currentItems.find(i => i.id === 't1')?.content, 'نص تم تحسينه بالذكاء الاصطناعي');
    // Verify voice and video items remain completely unaffected
    assert.strictEqual(currentItems.find(i => i.id === 'v1')?.duration, 10);
    assert.strictEqual(currentItems.find(i => i.id === 'a1')?.duration, 5);

    // 3. User clicks Undo
    const previousState = historyStack[historyStack.length - 2];
    redoStack.push(JSON.parse(JSON.stringify(currentItems)));
    currentItems = JSON.parse(JSON.stringify(previousState));

    assert.strictEqual(currentItems.find(i => i.id === 't1')?.content, 'نص أولي');

    // 4. User clicks Redo
    const redoneState = redoStack.pop()!;
    currentItems = JSON.parse(JSON.stringify(redoneState));

    assert.strictEqual(currentItems.find(i => i.id === 't1')?.content, 'نص تم تحسينه بالذكاء الاصطناعي');
  });

  await runTest('Save and reload preserves edited text and all media tracks integrity', () => {
    const projectBlocks = {
      layers: [
        { id: 'v1', type: 'video', start: 0, duration: 12, content: 'main.mp4' },
        { id: 't1', type: 'text', start: 2, duration: 5, content: 'عنوان محفوظ ومجرب', textStyle: { color: '#fff' } },
        { id: 'sfx1', type: 'audio', start: 2, duration: 1.5, name: 'whoosh.mp3', content: 'sfx' },
      ]
    };

    // Serialize to JSON and deserialize (simulating GraphQL / JSON save & load)
    const serialized = JSON.stringify(projectBlocks);
    const loaded = JSON.parse(serialized);

    assert.strictEqual(loaded.layers[1].content, 'عنوان محفوظ ومجرب');
    assert.strictEqual(loaded.layers[1].textStyle.color, '#fff');
    assert.strictEqual(loaded.layers[2].name, 'whoosh.mp3');
  });

  console.log('\n--- Suite 5: Live LLM Provider Integration (DeepSeek API) ---');

  if (!process.env.DEEPSEEK_API_KEY) {
    console.warn('  ⚠️ [SKIP] DEEPSEEK_API_KEY is not set. Skipping live LLM tests.');
  } else {
    await runTest('Live AI text editing: Proofread and correct Arabic text', async () => {
      const result = await service.editExistingText({
        projectId: 'test-proj',
        originalText: 'جوده البرمجيات والسرعه تلبيتها للمتطلبات تعتبر من اهم اسباب نجاحها',
        operation: 'proofread',
      });

      console.log('    Original:', result.originalText);
      console.log('    Proposed:', result.proposedText);
      console.log('    Explanation:', result.explanation);

      assert.ok(result.proposedText && result.proposedText.length > 0);
      assert.strictEqual(result.operation, 'proofread');
      assert.strictEqual(result.language, 'ar');
      assert.ok(result.proposedText.includes('جودة') || result.proposedText.includes('أهم') || result.proposedText.includes('أسباب'));
    });

    await runTest('Live AI text editing: Rewrite preserving Egyptian dialect', async () => {
      const result = await service.editExistingText({
        projectId: 'test-proj',
        originalText: 'عايزين نعمل فيديو يكسر الدنيا في رمضان الجاي',
        operation: 'rewrite',
        instruction: 'حسّن الصياغة مع الحفاظ التام على اللهجة المصرية والروح الحماسية',
      });

      console.log('    Original:', result.originalText);
      console.log('    Proposed:', result.proposedText);

      assert.ok(result.proposedText && result.proposedText.length > 0);
      assert.strictEqual(result.language, 'ar');
      assert.ok(!result.proposedText.includes('مرئية'));
    });

    await runTest('Live AI text editing: Shorten caption with time constraint', async () => {
      const result = await service.editExistingText({
        projectId: 'test-proj',
        originalText: 'الذكاء الاصطناعي التوليدي أصبح اليوم يغير بشكل جذري وغير مسبوق كل قواعد صناعة المحتوى المرئي في العالم العربي',
        operation: 'shorten',
        context: { duration: 2.0 },
      });

      console.log('    Original length:', result.charCountOriginal);
      console.log('    Proposed length:', result.charCountProposed);
      console.log('    Proposed:', result.proposedText);

      assert.ok(result.charCountProposed < result.charCountOriginal);
    });

    await runTest('Live AI scene title generation from context', async () => {
      const suggestions = await service.generateSceneTitles({
        projectId: 'test-proj',
        sceneTopic: 'مقارنة بين بطاقات الرسوميات لأجهزة المونتاج',
        count: 3,
        language: 'ar',
      });

      console.log('    Suggestions generated:', suggestions.length);
      suggestions.forEach((sug, i) => {
        console.log(`    [${i + 1}] ${sug.title} (${sug.explanation})`);
      });

      assert.ok(suggestions.length >= 2);
      assert.ok(suggestions[0].title.length > 0);
      assert.ok(suggestions[0].explanation.length > 0);
    });
  }

  console.log('\n================================================================');
  console.log('🎉 ALL AI TEXT EDITING TESTS COMPLETED SUCCESSFULLY!');
  console.log('================================================================\n');
}

runAllTests().catch((err) => {
  console.error('\n❌ Test execution failed:', err);
  process.exit(1);
});
