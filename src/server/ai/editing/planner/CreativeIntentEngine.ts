import { 
  ProjectSignals, 
  SemanticScene, 
  EditSuggestion, 
  SilenceInterval,
  VisualConceptCoverage,
  VisualTreatmentType,
  VisualAssetSource
} from '../editing-intelligence.types';
import { SemanticVisualClassifier } from '../signals/SemanticVisualClassifier';
import { PlacementCalculator } from '../execution/PlacementCalculator';

/**
 * Creative Intent Engine (V2 - Multi-Factor Intelligence)
 * 
 * Implements the holistic reasoning model:
 * Semantic Visualizability + Narrative Importance + Current Visual Coverage + Topic Novelty + Existing Visual Relevance
 * = B-roll Opportunity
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
        minBrollScore: 0.76,
        minConfidence: 0.85,
        minSpacing: 10.0,
        enableTransitions: false,
      },
      balanced: {
        minBrollScore: 0.65,
        minConfidence: 0.72,
        minSpacing: 5.5,
        enableTransitions: true,
      },
      dynamic: {
        minBrollScore: 0.55,
        minConfidence: 0.60,
        minSpacing: 3.5,
        enableTransitions: true,
      },
    }[density];

    let lastEditTime = -999;
    let sfxCount = 0;
    const maxSFX = density === 'minimal' ? 2 : density === 'balanced' ? 4 : 8;
    const recentVisualConcepts: { concept: string; time: number }[] = [];
    
    // Concept Coverage Tracking & Diversity State
    const conceptCoverageMap = new Map<string, VisualConceptCoverage>();
    const recentTreatments: { type: VisualTreatmentType; time: number }[] = [];
    let lastTransitionTime = -999;

    // -------------------------------------------------------------------------
    // 1. Evaluate Dead Air Silences for Pacing Cuts
    // -------------------------------------------------------------------------
    // Strictly applies ONLY when true awkward silence exists without active timeline media
    signals.silences.forEach((silence, idx) => {
      if (silence.category === 'dead_air' && silence.duration >= 2.5 && silence.duration <= 8.0) {
        suggestions.push({
          id: `cut_${idx + 1}_${Math.round(silence.start)}`,
          type: 'pacing_cut',
          start: Number(silence.start.toFixed(2)),
          duration: Number(silence.duration.toFixed(2)),
          intent: 'Remove excessive awkward silence to maintain viewer pacing and retention.',
          reason: silence.reason || `Detected ${silence.duration.toFixed(1)}s of inactive silence with no speech or visual media.`,
          evidence: {
            start: Number(silence.start.toFixed(2)),
            end: Number(silence.end.toFixed(2)),
            text: silence.reason || 'Detected dead air silence interval',
            matchedConcept: 'dead_air',
          },
          placement: {
            start: Number(silence.start.toFixed(2)),
            duration: Number(silence.duration.toFixed(2)),
            mode: 'full_screen',
          },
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

    // -------------------------------------------------------------------------
    // 2. Multi-Factor Visual B-Roll & Text Emphasis Evaluation with Diversity Gate
    // -------------------------------------------------------------------------
    scenes.forEach((scene, sceneIdx) => {
      const sceneDuration = scene.end - scene.start;
      if (sceneDuration < 2.0) return; // Too brief for editing event

      // Prioritize words actually spoken in this scene window to avoid premature global topic bias
      const spokenWords = signals.words
        .filter(w => w.start >= scene.start - 0.2 && w.end <= scene.end + 0.2)
        .map(w => w.word)
        .join(' ');

      const sceneText = (spokenWords && spokenWords.length > 5)
        ? `${spokenWords} ${scene.visualOpportunities.join(' ')}`
        : `${scene.topic} ${scene.entities.join(' ')} ${scene.visualOpportunities.join(' ')}`;

      const visualAnalysis = SemanticVisualClassifier.analyze(sceneText, scene.visualOpportunities);

      // RULE 1: Conversational filler phrases NEVER generate B-roll
      // e.g. "خلينا نرجع خطوة للخلف", "ممكن تسأل نفسك", "وبس", "زي ما شفت"
      if (visualAnalysis.isConversationalFiller) return;

      const conceptId = visualAnalysis.conceptId || 'generic_visual';
      let coverage = conceptCoverageMap.get(conceptId);
      if (!coverage) {
        coverage = {
          concept: conceptId,
          firstMention: scene.start,
          lastMention: scene.end,
          visualizedAt: [],
          visualTreatmentTypes: [],
        };
        conceptCoverageMap.set(conceptId, coverage);
      } else {
        coverage.lastMention = Math.max(coverage.lastMention, scene.end);
      }

      // -----------------------------------------------------------------------
      // Concept Deduplication & Visual Treatment Diversity Selection Layer
      // -----------------------------------------------------------------------
      const hasBeenVisualized = coverage.visualizedAt.length > 0;
      let selectedTreatment: VisualTreatmentType = visualAnalysis.treatmentType || 'abstract_visual';
      let isMateriallyDifferent = false;

      if (hasBeenVisualized) {
        const lastVisualizedTime = coverage.visualizedAt[coverage.visualizedAt.length - 1];
        const timeSinceLast = scene.start - lastVisualizedTime;
        const available = visualAnalysis.availableTreatments || [selectedTreatment];
        const unusedTreatments = available.filter(t => !coverage!.visualTreatmentTypes.includes(t));

        if (timeSinceLast < 60.0) {
          // Strict Concept Deduplication: Do NOT generate duplicate B-roll for the same concept within 60s
          return;
        } else {
          // Re-appeared after 60.0s (in a later narrative section): pick an alternate treatment
          if (unusedTreatments.length > 0) {
            selectedTreatment = unusedTreatments[0];
          }
        }
      } else {
        // First time visualization: choose treatment that contrasts with recent treatments
        const available = visualAnalysis.availableTreatments || [selectedTreatment];
        if (available.length > 1 && recentTreatments.length > 0) {
          const lastTreatment = recentTreatments[recentTreatments.length - 1];
          const contrasting = available.find(t => t !== lastTreatment.type);
          if (contrasting) {
            selectedTreatment = contrasting;
          }
        }
      }

      // Factor 1: Semantic Visualizability (0.0 to 1.0)
      const sVis = visualAnalysis.visualizabilityScore;

      // Factor 2: Narrative Importance (0.0 to 1.0)
      const sNarr = 
        scene.stage === 'hook' ? 0.95 :
        scene.stage === 'climax' ? 0.90 :
        scene.stage === 'core_explanation' ? 0.82 :
        scene.stage === 'setup' ? 0.72 : 0.55;

      // Factor 3: Current Visual Coverage & Format Need (0.0 to 1.0)
      const hasOverlayBrollAlready = signals.existingClips.some(c => 
        c.layerIndex > 0 &&
        (c.type === 'video' || c.type === 'image' || c.type === 'scene') &&
        c.start < scene.end && (c.start + c.duration) > scene.start
      );

      let sCov = 0.60;
      if (scene.currentVisualDensity <= 0.15) {
        sCov = 0.95; // Urgent visual need (audio-only / bare timeline)
      } else if (scene.currentVisualDensity <= 0.50) {
        sCov = 0.80; // Moderate coverage, high cutaway opportunity
      } else if (hasOverlayBrollAlready) {
        sCov = 0.15; // Already has custom B-roll on top; avoid stacking
      } else {
        sCov = 0.50; // Dense talking-head baseline (layer 0)
      }

      // Factor 4: Topic Novelty (0.0 to 1.0)
      const conceptKey = visualAnalysis.primaryConcept || scene.topic.slice(0, 20);
      let sNov = 1.0;
      if (hasBeenVisualized) {
        sNov = isMateriallyDifferent ? 0.75 : 0.20;
      }

      // Factor 5: Existing Visual Relevance (0.0 to 1.0)
      const sRel = hasOverlayBrollAlready ? 0.85 : 0.15;

      // Composite Multi-Factor B-Roll Opportunity Score
      const brollScore = Number((
        0.40 * sVis +
        0.25 * sNarr +
        0.15 * sCov +
        0.10 * sNov +
        0.10 * (1.0 - sRel)
      ).toFixed(2));

      // ---------------------------------------------------------------------
      // Phase 3: Evidence Grounding and Placement Window Calculation
      // ---------------------------------------------------------------------
      const triggers = visualAnalysis.matchedTriggers || scene.visualOpportunities;
      const evidence = PlacementCalculator.extractEvidenceSpan(
        signals,
        triggers,
        visualAnalysis.primaryConcept || scene.topic,
        { start: scene.start, end: scene.end, text: spokenWords || scene.topic }
      );

      // Deterministic Safe Placement Window Calculation
      const placement = PlacementCalculator.calculatePlacement(evidence, {
        treatmentType: selectedTreatment,
        conceptId,
        projectDuration: signals.duration,
        lastEditTime,
        existingClips: signals.existingClips,
        minSpacing: config.minSpacing,
      });

      // Timing Validation Gate (recalculates or corrects if drifting significantly before evidence)
      const timingVal = PlacementCalculator.validateTiming(placement, evidence);
      const finalPlacement = timingVal.valid ? placement : (timingVal.correctedPlacement || placement);

      const isSpacingAdequate = (finalPlacement.start - lastEditTime) >= config.minSpacing;

      // Decision Gate: Score exceeds density threshold AND spacing is respected
      if (brollScore >= config.minBrollScore && isSpacingAdequate && !hasOverlayBrollAlready) {
        // ---------------------------------------------------------------------
        // Sponsor / Brand Mentions vs Stock Visual Resolution
        // ---------------------------------------------------------------------
        let assetSource: VisualAssetSource = visualAnalysis.assetSource || 'stock_visual';
        let searchQueries = visualAnalysis.searchQueries.length > 0
          ? [...visualAnalysis.searchQueries]
          : scene.visualOpportunities.slice(0, 3);
        let intentTitle = visualAnalysis.primaryConcept || `Illustrate "${scene.topic.slice(0, 35)}"`;
        let reasonText = visualAnalysis.reason;

        if (conceptId === 'sponsor_brand') {
          // Check if matching logo exists in project existing clips or media layers
          const matchingAsset = signals.existingClips.find(c => 
            c.type === 'image' && 
            c.name && 
            /logo|hilali|هلالي|sponsor/i.test(c.name)
          );

          if (matchingAsset) {
            assetSource = 'existing_project_asset';
            intentTitle = 'Display sponsor logo (شركة هلالي) from project media assets';
            searchQueries = [];
            reasonText = 'Matching sponsor logo asset found in project. Using existing project media.';
          } else {
            assetSource = 'brand_asset';
            intentTitle = 'Add sponsor logo/visual: Hilali company brand asset (avoid generic stock media)';
            searchQueries = [];
            reasonText = 'Sponsor/brand mention detected. Requires official company brand asset rather than stock video.';
          }
        }

        const isStaticMedia = selectedTreatment === 'diagram' || selectedTreatment === 'brand_logo' || assetSource === 'brand_asset';

        suggestions.push({
          id: `broll_${scene.id}_${Math.round(finalPlacement.start)}`,
          type: 'visual_broll',
          start: finalPlacement.start,
          duration: finalPlacement.duration,
          evidence,
          placement: finalPlacement,
          intent: intentTitle,
          reason: reasonText,
          search: {
            queries: searchQueries,
            mediaType: isStaticMedia ? 'image' : 'video',
            orientation: signals.aspectRatio === '9:16' ? 'vertical' : 'horizontal',
            targetDuration: finalPlacement.duration,
          },
          assetSource,
          treatmentType: selectedTreatment,
          visualTreatment: selectedTreatment,
          conceptId,
          confidence: brollScore,
          priority: (scene.stage === 'hook' || brollScore >= 0.85) ? 'critical' : 'high',
          status: 'suggested',
        });

        // Update Coverage & Treatment History
        coverage.visualizedAt.push(finalPlacement.start);
        coverage.visualTreatmentTypes.push(selectedTreatment);
        recentTreatments.push({ type: selectedTreatment, time: finalPlacement.start });
        recentVisualConcepts.push({ concept: conceptKey, time: finalPlacement.start });
        lastEditTime = finalPlacement.start + finalPlacement.duration;
      }

      // Rule: Hook Text Emphasis
      if (scene.stage === 'hook' && scene.entities.length > 0 && density !== 'minimal') {
        const textDuration = 2.0;
        const textStart = Number((scene.start + 0.3).toFixed(2));
        suggestions.push({
          id: `text_emphasis_${scene.id}`,
          type: 'text_emphasis',
          start: textStart,
          duration: textDuration,
          evidence: {
            start: Number(scene.start.toFixed(2)),
            end: Number((scene.start + textDuration).toFixed(2)),
            text: scene.entities[0],
            matchedConcept: 'text_hook',
          },
          placement: {
            start: textStart,
            duration: textDuration,
            mode: 'overlay',
            position: { x: 0.1, y: 0.75 },
            size: { width: 0.8, height: 0.15 },
            fit: 'contain',
          },
          intent: `Display bold key subject anchor "${scene.entities[0]}" to hook viewer immediately.`,
          reason: `Early retention hook benefits from immediate on-screen textual anchor for the subject "${scene.entities[0]}".`,
          search: {
            queries: [scene.entities[0]],
            mediaType: 'image',
          },
          confidence: 0.84,
          priority: 'medium',
          status: 'suggested',
        });
      }
    });

    // -------------------------------------------------------------------------
    // 3. Evaluate Intro Sound Design & Subtle Acoustic Accents
    // -------------------------------------------------------------------------
    if (sfxCount < maxSFX) {
      // Intro impact sound for the hook if video starts from 0
      if (scenes.length > 0 && scenes[0].stage === 'hook' && density !== 'minimal') {
        suggestions.push({
          id: `sfx_intro_0`,
          type: 'sound_effect',
          start: 0.1,
          duration: 1.0,
          evidence: {
            start: 0.1,
            end: 1.1,
            text: 'Intro acoustic accent',
            matchedConcept: 'sound_effect',
          },
          placement: {
            start: 0.1,
            duration: 1.0,
            mode: 'overlay',
          },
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
              evidence: {
                start: Number(silence.start.toFixed(2)),
                end: Number(silence.end.toFixed(2)),
                text: silence.reason || 'Dramatic pause acoustic accent',
                matchedConcept: 'sound_effect',
              },
              placement: {
                start: Number(silence.start.toFixed(2)),
                duration: 1.2,
                mode: 'overlay',
              },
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

    // -------------------------------------------------------------------------
    // 4. Evaluate Justified Topic Transitions
    // -------------------------------------------------------------------------
    if (config.enableTransitions && scenes.length >= 2) {
      for (let i = 0; i < scenes.length - 1; i++) {
        const sceneA = scenes[i];
        const sceneB = scenes[i + 1];
        const boundaryTime = sceneA.end;

        const isNarrativeShift = 
          (sceneA.stage !== sceneB.stage) ||
          sceneB.topic.toLowerCase().includes('sponsor') ||
          sceneB.topic.toLowerCase().includes('شكر') ||
          sceneB.topic.toLowerCase().includes('راعي') ||
          sceneA.stage === 'hook' ||
          sceneB.stage === 'cta';

        // Check if there is a silence interval near this boundary
        const matchingSilence = signals.silences.find(s => 
          Math.abs(s.start - boundaryTime) < 1.5 && s.category === 'topic_transition' && s.duration >= 0.8
        );

        if (isNarrativeShift && matchingSilence && (boundaryTime - lastTransitionTime) >= config.minSpacing) {
          const confidence = 0.80;
          if (confidence >= config.minConfidence) {
            suggestions.push({
              id: `trans_${i + 1}_${Math.round(boundaryTime)}`,
              type: 'transition',
              start: Number(Math.max(0, boundaryTime - 0.3).toFixed(2)),
              duration: 0.6,
              evidence: {
                start: Number(boundaryTime.toFixed(2)),
                end: Number((boundaryTime + 0.6).toFixed(2)),
                text: `Transition between "${sceneA.topic.slice(0, 25)}" and "${sceneB.topic.slice(0, 25)}"`,
                matchedConcept: 'topic_transition',
              },
              placement: {
                start: Number(Math.max(0, boundaryTime - 0.3).toFixed(2)),
                duration: 0.6,
                mode: 'full_screen',
                fit: 'cover',
              },
              intent: `Smooth transition between "${sceneA.topic.slice(0, 25)}" and "${sceneB.topic.slice(0, 25)}".`,
              reason: `Narrative boundary shift from ${sceneA.stage} to ${sceneB.stage} with a natural thought pause (${matchingSilence.duration.toFixed(2)}s).`,
              search: {
                queries: ['glitch transition', 'smooth whip pan', 'cross dissolve'],
                mediaType: 'video',
                targetDuration: 0.6,
              },
              confidence,
              priority: 'low',
              status: 'suggested',
            });

            lastTransitionTime = boundaryTime;
          }
        }
      }
    }

    // 5. Final Sort by Start Time
    return suggestions.sort((a, b) => a.start - b.start);
  }
}
