import { TimelineNormalizer, FrameEvaluator } from '../src/lib/composition';
import { TimelineItem } from '../src/lib/types';

async function testCoordinateMath() {
  console.log('Testing Canonical Coordinate Math...');

  const volcanoItems: TimelineItem[] = [
    {
      id: 'v_main_volcano',
      type: 'video',
      content: 'https://storage.muejam.com/volcano_1080p.mp4',
      url: 'https://storage.muejam.com/volcano_1080p.mp4',
      start: 0,
      duration: 86.7,
      volume: 1.0,
    },
    {
      id: 'sub_arabic_volcano',
      type: 'text',
      content: 'استوديو معجم — فكرة قوية إن فصيلتك قادرة على التحمل والابتكار',
      start: 1.0,
      duration: 84.0,
      textStyle: { color: '#FACC15', fontSize: 52, fontWeight: 'bold', fontFamily: 'Cairo' },
    },
  ];

  const comp = TimelineNormalizer.normalize({
    projectId: 'test_canvas',
    timelineItems: volcanoItems,
    customDimensions: { width: 1080, height: 1920 },
    fps: 30,
  });

  const evaluated = FrameEvaluator.evaluate(comp, 180);

  for (const visual of evaluated.activeVisualLayers) {
    const layer = visual.layer;
    const tf = layer.transform;

    const posX = tf.x;
    const posY = tf.y;
    const drawX = -tf.width * (tf.anchorX ?? 0.5);
    const drawY = -tf.height * (tf.anchorY ?? 0.5);

    const canvasBounds = {
      left: posX + drawX,
      top: posY + drawY,
      right: posX + drawX + tf.width,
      bottom: posY + drawY + tf.height,
      width: tf.width,
      height: tf.height,
    };

    console.log(`Layer [${layer.id}] (${layer.type}):`, {
      tf_x: tf.x,
      tf_y: tf.y,
      tf_w: tf.width,
      tf_h: tf.height,
      anchor: `(${tf.anchorX}, ${tf.anchorY})`,
      canvasBounds,
    });
  }
}

testCoordinateMath().catch(console.error);
