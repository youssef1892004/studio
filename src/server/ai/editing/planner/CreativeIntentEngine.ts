import { 
  ProjectSignals, 
  SemanticScene, 
  EditSuggestion, 
  SilenceInterval 
} from '../editing-intelligence.types';

/**
 * Creative Intent Engine
 * Evaluates semantic scenes, detected silence gaps, and existing visual density
 * to conservatively identify high-value editing opportunities.
 * 
 * Guiding principle: "Helpful Editing, NOT Maximum Editing.
 * If there is no strong reason to edit, DO NOTHING."
 */
export class CreativeIntentEngine {
  public static evaluate(
    signals: ProjectSignals,
    scenes: SemanticScene[],
    density: 'minimal' | 'balanced' | 'dynamic' = 'balanced'
  ): EditSuggestion[] {
    const suggestions: EditSuggestion[] = [];

    // Configuration thresholds based on editorial density
    const config = {
      minimal: {
        minConfidence: 0.85,
        minSpacing: 10.0,
        maxVisualDensityForBroll: 0.30,
        enableTransitions: false,
      },
      balanced: {
        minConfidence: 0.72,
        minSpacing: 6.0,
        maxVisualDensityForBroll: 0.50,
        enableTransitions: true,
      },
      dynamic: {
        minConfidence: 0.60,
        minSpacing: 3.5,
        maxVisualDensityForBroll: 0.65,
        enableTransitions: true,
      },
    }[density];

    let lastEditTime = -999;
    let sfxCount = 0;
    const maxSFX = density === 'minimal' ? 2 : density === 'balanced' ? 4 : 8;

    // 1. Evaluate Dead Air Silences for Pacing Cuts (Highest Priority)
    signals.silences.forEach((silence, idx) => {
      if (silence.category === 'dead_air' && silence.duration >= 2.5) {
        suggestions.push({
          id: `cut_${idx + 1}_${Math.round(silence.start)}`,
          type: 'pacing_cut',
          start: Number(silence.start.toFixed(2)),
          duration: Number(silence.duration.toFixed(2)),
          intent: 'Remove excessive dead air to maintain viewer pacing and retention.',
          reason: silence.reason || `Detected ${silence.duration}s of inactive silence without narration or music.`,
          search: {
            queries: [],
            mediaType: 'video',
          },
          confidence: 0.95,
          priority: 'critical',
          status: 'suggested',
        });
      }
    });

    // 2. Evaluate Scenes for Visual B-Roll & Text Emphasis
    scenes.forEach((scene, sceneIdx) => {
      const sceneDuration = scene.end - scene.start;
      if (sceneDuration < 2.5) return; // Too brief for editing event

      // Rule: Visual B-Roll Opportunity
      const hasVisualOpportunity = scene.visualOpportunities && scene.visualOpportunities.length > 0;
      const isVisuallySparse = scene.currentVisualDensity <= config.maxVisualDensityForBroll;
      const isSpacingAdequate = (scene.start - lastEditTime) >= config.minSpacing;

      if (hasVisualOpportunity && isVisuallySparse && isSpacingAdequate) {
        // High-value narrative stages get higher priority & confidence
        const confidence = 
          scene.stage === 'hook' ? 0.92 : 
          scene.stage === 'climax' ? 0.88 : 
          (scene.currentVisualDensity === 0 ? 0.86 : 0.78);

        if (confidence >= config.minConfidence) {
          const brollDuration = Number(Math.min(4.5, Math.max(2.5, sceneDuration * 0.6)).toFixed(1));
          const searchQueries = [
            ...scene.visualOpportunities,
            ...scene.entities,
            scene.topic
          ].filter(Boolean).slice(0, 3);

          suggestions.push({
            id: `broll_${scene.id}_${Math.round(scene.start)}`,
            type: 'visual_broll',
            start: Number(scene.start.toFixed(2)),
            duration: brollDuration,
            intent: `Illustrate "${scene.topic}" with relevant visual footage to reinforce comprehension.`,
            reason: `This ${scene.stage.replace('_', ' ')} segment has low visual coverage (${Math.round(scene.currentVisualDensity * 100)}%) while introducing key concepts: ${scene.visualOpportunities.join(', ')}.`,
            search: {
              queries: searchQueries,
              mediaType: 'video',
              orientation: signals.aspectRatio === '9:16' ? 'vertical' : 'horizontal',
              targetDuration: brollDuration,
            },
            confidence,
            priority: scene.stage === 'hook' ? 'critical' : 'high',
            status: 'suggested',
          });

          lastEditTime = scene.start + brollDuration;
        }
      }

      // Rule: Hook Text Emphasis
      if (scene.stage === 'hook' && scene.entities.length > 0 && density !== 'minimal') {
        const textDuration = 2.0;
        suggestions.push({
          id: `text_emphasis_${scene.id}`,
          type: 'text_emphasis',
          start: Number((scene.start + 0.5).toFixed(2)),
          duration: textDuration,
          intent: `Display bold key phrase to hook scrolling viewers immediately.`,
          reason: `Early retention hook benefits from immediate on-screen textual anchor for the subject "${scene.entities[0]}".`,
          search: {
            queries: [scene.entities[0]],
            mediaType: 'image',
          },
          confidence: 0.82,
          priority: 'medium',
          status: 'suggested',
        });
      }
    });

    // 3. Evaluate Dramatic Pauses or Intro SFX for Subtle Audio Accent
    if (sfxCount < maxSFX) {
      // Intro impact sound for the hook if video starts from 0
      if (scenes.length > 0 && scenes[0].stage === 'hook' && density !== 'minimal') {
        suggestions.push({
          id: `sfx_intro_0`,
          type: 'sound_effect',
          start: 0.1,
          duration: 1.0,
          intent: 'Intro acoustic riser/whoosh to capture immediate audio attention.',
          reason: 'Beginning of the video benefits from subtle sound design to accentuate the opening visual.',
          search: {
            queries: ['subtle whoosh', 'cinematic riser', 'modern impact'],
            mediaType: 'audio',
            targetDuration: 1.0,
          },
          confidence: 0.88,
          priority: 'medium',
          status: 'suggested',
        });
        sfxCount++;
      }
      signals.silences.forEach((silence, idx) => {
        if (sfxCount >= maxSFX) return;

        if (silence.category === 'dramatic_pause' && (silence.start - lastEditTime) >= config.minSpacing) {
          const confidence = 0.84;
          if (confidence >= config.minConfidence) {
            suggestions.push({
              id: `sfx_${idx + 1}_${Math.round(silence.start)}`,
              type: 'sound_effect',
              start: Number(silence.start.toFixed(2)),
              duration: 1.2,
              intent: 'Add subtle acoustic punctuation to accentuate dramatic reveal.',
              reason: silence.reason || 'Dramatic pause following significant statement or key figure.',
              search: {
                queries: ['deep impact', 'subtle whoosh', 'cinematic riser'],
                mediaType: 'audio',
                targetDuration: 1.2,
              },
              confidence,
              priority: 'medium',
              status: 'suggested',
            });

            sfxCount++;
            lastEditTime = silence.start;
          }
        }
      });
    }

    // 4. Evaluate Topic Transitions for Scene Transitions
    if (config.enableTransitions && scenes.length >= 2) {
      for (let i = 0; i < scenes.length - 1; i++) {
        const boundaryTime = scenes[i].end;
        // Check if there is a silence interval near this boundary
        const matchingSilence = signals.silences.find(s => 
          Math.abs(s.start - boundaryTime) < 1.5 && s.category === 'topic_transition'
        );

        if (matchingSilence && (boundaryTime - lastEditTime) >= config.minSpacing) {
          const confidence = 0.78;
          if (confidence >= config.minConfidence) {
            suggestions.push({
              id: `trans_${i + 1}_${Math.round(boundaryTime)}`,
              type: 'transition',
              start: Number(Math.max(0, boundaryTime - 0.3).toFixed(2)),
              duration: 0.6,
              intent: `Smooth transition between "${scenes[i].topic.slice(0, 20)}" and "${scenes[i + 1].topic.slice(0, 20)}".`,
              reason: `Clear narrative shift between scenes with a natural speech pause (${matchingSilence.duration}s).`,
              search: {
                queries: ['glitch', 'smooth whip pan', 'cross dissolve'],
                mediaType: 'video',
                targetDuration: 0.6,
              },
              confidence,
              priority: 'low',
              status: 'suggested',
            });

            lastEditTime = boundaryTime;
          }
        }
      }
    }

    // 5. Final Sort by Start Time
    return suggestions.sort((a, b) => a.start - b.start);
  }
}
