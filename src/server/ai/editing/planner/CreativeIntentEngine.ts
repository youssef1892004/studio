import { 
  ProjectSignals, 
  SemanticScene, 
  EditSuggestion, 
  SilenceInterval,
  VisualConceptCoverage,
  VisualTreatmentType,
  VisualAssetSource,
  TemporalConcept,
  TemporalConceptMention
} from '../editing-intelligence.types';
import { SemanticVisualClassifier } from '../signals/SemanticVisualClassifier';
import { PlacementCalculator } from '../execution/PlacementCalculator';

export interface CreativeEvaluationResult {
  suggestions: EditSuggestion[];
  temporalConceptMap: TemporalConcept[];
}

/**
 * Creative Intent Engine (Full-Video Grounded Architecture)
 * 
 * Guiding principle: "Helpful Editing, NOT Maximum Editing.
 * If there is no strong reason to edit, DO NOTHING.
 * Every edit must be strictly grounded to the exact timestamp where the concept is spoken."
 */
export class CreativeIntentEngine {
  public static evaluate(
    signals: ProjectSignals,
    scenes: SemanticScene[],
    density: 'minimal' | 'balanced' | 'dynamic' = 'balanced'
  ): EditSuggestion[] {
    const result = this.evaluateWithConcepts(signals, scenes, density);
    return result.suggestions;
  }

  public static evaluateWithConcepts(
    signals: ProjectSignals,
    scenes: SemanticScene[],
    density: 'minimal' | 'balanced' | 'dynamic' = 'balanced'
  ): CreativeEvaluationResult {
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
    
    // Concept Coverage Tracking & Diversity State
    const conceptCoverageMap = new Map<string, VisualConceptCoverage>();
    const recentTreatments: { type: VisualTreatmentType; time: number }[] = [];
    let lastTransitionTime = -999;

    // -------------------------------------------------------------------------
    // Phase 1: Build Authoritative Full-Transcript Temporal Concept Map
    // -------------------------------------------------------------------------
    const temporalConceptMap = this.buildTemporalConceptMap(signals);

    // -------------------------------------------------------------------------
    // Phase 2: Evaluate Long Gaps & Pauses (Safe, Non-Destructive Review Model)
    // -------------------------------------------------------------------------
    signals.silences.forEach((silence, idx) => {
      // Intentional demonstrations, screen walks, or background music MUST NEVER be cut!
      if (
        silence.category === 'intentional_visual_demo_candidate' ||
        silence.category === 'audio_present_no_speech' ||
        silence.category === 'natural_pause' ||
        silence.category === 'micro_pause'
      ) {
        return; // Preserved safely
      }

      // 1. Unverified Long Gap (> 2.5s) -> Non-destructive review suggestion
      if (silence.category === 'unverified_long_gap' && silence.duration >= 2.5) {
        suggestions.push({
          id: `review_gap_${idx + 1}_${Math.round(silence.start)}`,
          type: 'pacing_cut',
          start: Number(silence.start.toFixed(2)),
          duration: Number(silence.duration.toFixed(2)),
          intent: `مراجعة فاصل زمني محتمل (${silence.duration.toFixed(1)} ثانية) قبل اتخاذ قرار بالقص أو الإبقاء كعرض توضيحي`,
          reason: silence.assessment || `لم يتم رصد كلمات منطوقة في هذا الفاصل (${silence.duration.toFixed(1)}s). يوصى بالمعاينة أولاً للتأكد من عدم وجود عرض توضيحي للشاشة.`,
          evidence: {
            start: Number(silence.start.toFixed(2)),
            end: Number(silence.end.toFixed(2)),
            text: 'فاصل زمني بدون كلمات مسجلة في التفريغ الصوتي (Unverified Long Gap)',
            matchedConcept: 'unverified_long_gap',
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
          confidence: 0.65, // Reflects uncertainty without pretending certainty
          priority: 'medium',
          status: 'suggested',
          requiresConfirmation: true,
        });
      }
      // 2. Probable Dead Air or Explicit Dead Air (Clean sentence boundary, moderate pause 2.5s-8.0s, no media)
      else if ((silence.category === 'dead_air' || silence.category === 'probable_dead_air') && silence.duration >= 2.5 && silence.duration <= 8.0) {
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
          requiresConfirmation: true,
        });
      }
      // 3. Large missing transcript gap (> 8.0s or boundary)
      else if (silence.category === 'transcript_missing_or_uncertain' && silence.duration >= 3.0) {
        suggestions.push({
          id: `review_untranscribed_${idx + 1}_${Math.round(silence.start)}`,
          type: 'pacing_cut',
          start: Number(silence.start.toFixed(2)),
          duration: Number(silence.duration.toFixed(2)),
          intent: `مراجعة مقطع بدون تفريغ صوتي (${silence.duration.toFixed(1)} ثانية)`,
          reason: silence.assessment || `فاصل زمني بدون نص تفريغ (${silence.duration.toFixed(1)}s). قد يحتوي على لقطات صامتة أو تسجيل شاشة يحتاج مراجعة يدوية.`,
          evidence: {
            start: Number(silence.start.toFixed(2)),
            end: Number(silence.end.toFixed(2)),
            text: 'مقطع زمني غير مفرغ صوتياً (Transcript Missing / Uncertain)',
            matchedConcept: 'transcript_missing_or_uncertain',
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
          confidence: 0.60,
          priority: 'low',
          status: 'suggested',
          requiresConfirmation: true,
        });
      }
    });

    // -------------------------------------------------------------------------
    // Phase 3: Multi-Factor Visual B-Roll & Text Emphasis with Strict Temporal Grounding
    // -------------------------------------------------------------------------
    scenes.forEach((scene, sceneIdx) => {
      const sceneDuration = scene.end - scene.start;
      if (sceneDuration < 2.0) return; // Too brief for editing event

      const hasWordTimings = signals.words && signals.words.length > 0;
      const spokenWords = hasWordTimings
        ? signals.words
            .filter(w => w.start >= scene.start - 0.2 && w.end <= scene.end + 0.2)
            .map(w => w.word)
            .join(' ')
        : '';

      // If project has real word timings, and this scene has NO spoken words:
      // only evaluate if it's an explicit hook or cta
      if (hasWordTimings && !spokenWords && scene.stage !== 'hook' && scene.stage !== 'cta') {
        return; // Speech-free section; do not hallucinate unrelated suggestions
      }

      const sceneText = (spokenWords && spokenWords.length > 5)
        ? `${spokenWords} ${scene.visualOpportunities.join(' ')}`
        : `${scene.topic} ${scene.entities.join(' ')} ${scene.visualOpportunities.join(' ')}`;

      const visualAnalysis = SemanticVisualClassifier.analyze(sceneText, scene.visualOpportunities);

      // RULE 1: Conversational filler phrases NEVER generate B-roll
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

      // Deduplication & Treatment Diversity Gate
      const hasBeenVisualized = coverage.visualizedAt.length > 0;
      let selectedTreatment: VisualTreatmentType = visualAnalysis.treatmentType || 'abstract_visual';
      let isMateriallyDifferent = false;

      if (hasBeenVisualized) {
        const lastVisualizedTime = coverage.visualizedAt[coverage.visualizedAt.length - 1];
        const timeSinceLast = scene.start - lastVisualizedTime;
        const available = visualAnalysis.availableTreatments || [selectedTreatment];
        const unusedTreatments = available.filter(t => !coverage!.visualTreatmentTypes.includes(t));

        if (timeSinceLast < 60.0) {
          // Do not generate duplicate B-roll for the same concept within 60s
          return;
        } else {
          if (unusedTreatments.length > 0) {
            selectedTreatment = unusedTreatments[0];
          }
        }
      } else {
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
        sCov = 0.95;
      } else if (scene.currentVisualDensity <= 0.50) {
        sCov = 0.80;
      } else if (hasOverlayBrollAlready) {
        sCov = 0.15;
      } else {
        sCov = 0.50;
      }

      // Factor 4: Topic Novelty (0.0 to 1.0)
      let sNov = 1.0;
      if (hasBeenVisualized) {
        sNov = isMateriallyDifferent ? 0.75 : 0.20;
      }

      // Factor 5: Existing Visual Relevance (0.0 to 1.0)
      const sRel = hasOverlayBrollAlready ? 0.85 : 0.15;

      // Composite B-Roll Opportunity Score
      const brollScore = Number((
        0.40 * sVis +
        0.25 * sNarr +
        0.15 * sCov +
        0.10 * sNov +
        0.10 * (1.0 - sRel)
      ).toFixed(2));

      // ---------------------------------------------------------------------
      // Strict Temporal Evidence Grounding Gate
      // ---------------------------------------------------------------------
      const triggers = visualAnalysis.matchedTriggers || scene.visualOpportunities;
      const evidence = PlacementCalculator.extractEvidenceSpan(
        signals,
        triggers,
        visualAnalysis.primaryConcept || scene.topic,
        { start: scene.start, end: scene.end, text: spokenWords || scene.topic },
        { strictWindow: hasWordTimings }
      );

      // TEMPORAL GROUNDING VALIDATION:
      // If the project has real word timings and the concept trigger was NOT spoken in this scene window,
      // REJECT generating a suggestion for this concept here!
      if (hasWordTimings && (evidence.start < scene.start - 2.0 || evidence.end > scene.end + 2.0)) {
        return;
      }

      // Deterministic Safe Placement Window Calculation
      const placement = PlacementCalculator.calculatePlacement(evidence, {
        treatmentType: selectedTreatment,
        conceptId,
        projectDuration: signals.duration,
        lastEditTime,
        existingClips: signals.existingClips,
        minSpacing: config.minSpacing,
      });

      // Timing Validation Gate
      const timingVal = PlacementCalculator.validateTiming(placement, evidence);
      const finalPlacement = timingVal.valid ? placement : (timingVal.correctedPlacement || placement);

      const isSpacingAdequate = (finalPlacement.start - lastEditTime) >= config.minSpacing;

      // Decision Gate
      if (brollScore >= config.minBrollScore && isSpacingAdequate && !hasOverlayBrollAlready) {
        let assetSource: VisualAssetSource = visualAnalysis.assetSource || 'stock_visual';
        let searchQueries = visualAnalysis.searchQueries.length > 0
          ? [...visualAnalysis.searchQueries]
          : scene.visualOpportunities.slice(0, 3);
        let intentTitle = visualAnalysis.primaryConcept || `Illustrate "${scene.topic.slice(0, 35)}"`;
        let reasonText = visualAnalysis.reason;

        if (conceptId === 'sponsor_brand') {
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
            intentTitle = 'Insert official sponsor logo (شركة هلالي)';
            searchQueries = [];
            reasonText = 'Sponsor visual identity detected. Official brand asset required (stock search bypassed).';
          }
        }

        const brollId = `broll_${sceneIdx + 1}_${Math.round(finalPlacement.start)}`;
        suggestions.push({
          id: brollId,
          type: 'visual_broll',
          start: finalPlacement.start,
          duration: finalPlacement.duration,
          intent: intentTitle,
          reason: reasonText,
          evidence,
          placement: finalPlacement,
          search: {
            queries: searchQueries,
            mediaType: 'video',
            orientation: signals.aspectRatio === '9:16' ? 'vertical' : 'horizontal',
            targetDuration: finalPlacement.duration,
          },
          assetSource,
          treatmentType: selectedTreatment,
          visualTreatment: selectedTreatment,
          conceptId,
          sceneId: scene.id,
          confidence: Number(Math.min(0.98, brollScore + 0.05).toFixed(2)),
          priority: brollScore >= 0.85 ? 'high' : 'medium',
          status: 'suggested',
        });

        coverage.visualizedAt.push(finalPlacement.start);
        coverage.visualTreatmentTypes.push(selectedTreatment);
        recentTreatments.push({ type: selectedTreatment, time: finalPlacement.start });
        lastEditTime = finalPlacement.start + finalPlacement.duration;

        // Mark concept as visualized in temporal map
        const temporalEntry = temporalConceptMap.find(tc => tc.conceptId === conceptId);
        if (temporalEntry) {
          temporalEntry.hasVisualTreatment = true;
          temporalEntry.treatmentType = selectedTreatment;
        }

        // ---------------------------------------------------------------------
        // Narrative SFX Hook Integration
        // ---------------------------------------------------------------------
        if (sfxCount < maxSFX && (scene.stage === 'hook' || brollScore >= 0.82)) {
          const sfxStart = finalPlacement.start;
          if (sfxStart - lastEditTime >= 2.0 || sfxCount === 0) {
            const isWhoosh = selectedTreatment === 'abstract_visual' || selectedTreatment === 'diagram';
            const sfxQuery = isWhoosh ? 'cinematic whoosh transition' : 'digital tech notification';

            suggestions.push({
              id: `sfx_${sceneIdx + 1}_${Math.round(sfxStart)}`,
              type: 'sound_effect',
              start: Number(sfxStart.toFixed(2)),
              duration: 1.5,
              intent: `Subtle SFX emphasis (${isWhoosh ? 'whoosh' : 'tech chime'}) for ${intentTitle.slice(0, 30)}`,
              reason: 'Audio punctuation to emphasize visual cutaway and anchor viewer attention.',
              evidence,
              placement: {
                start: Number(sfxStart.toFixed(2)),
                duration: 1.5,
                mode: 'overlay',
              },
              search: {
                queries: [sfxQuery],
                mediaType: 'audio',
                targetDuration: 1.5,
              },
              confidence: 0.80,
              priority: 'low',
              status: 'suggested',
            });
            sfxCount++;
          }
        }
      }

      // -----------------------------------------------------------------------
      // Scene Transition Evaluation at Topic Boundaries
      // -----------------------------------------------------------------------
      const prevScene = sceneIdx > 0 ? scenes[sceneIdx - 1] : null;
      const isNarrativeShift = Boolean(prevScene && (
        prevScene.stage !== scene.stage ||
        prevScene.topic.toLowerCase() !== scene.topic.toLowerCase()
      ));

      if (
        config.enableTransitions && 
        isNarrativeShift &&
        sceneIdx > 0 && 
        scene.start - lastTransitionTime >= 8.0
      ) {
        const transSilence = signals.silences.find(s => 
          (s.category === 'topic_transition' || s.category === 'natural_pause' || s.category === 'micro_pause') && 
          Math.abs(s.start - scene.start) <= 1.5
        );

        if (transSilence) {
          // Select context-aware transition template based on scene topic and rhythm
          const topicLower = (scene.topic || '').toLowerCase();
          let presetId = 'cross_dissolve';
          let presetName = 'Cross Dissolve';
          let duration = 0.5;
          let direction = 'left';

          if (topicLower.includes('server') || topicLower.includes('code') || topicLower.includes('software') || topicLower.includes('tech') || topicLower.includes('system')) {
            presetId = 'push_left';
            presetName = 'Smooth Push Left';
            duration = 0.4;
            direction = 'left';
          } else if (topicLower.includes('data') || topicLower.includes('ai') || topicLower.includes('cloud')) {
            presetId = 'whip_pan_left';
            presetName = 'Whip Pan Left';
            duration = 0.35;
            direction = 'left';
          } else if (topicLower.includes('future') || topicLower.includes('intro') || topicLower.includes('vision') || topicLower.includes('summary')) {
            presetId = 'cinematic_dissolve';
            presetName = 'Cinematic Dissolve';
            duration = 0.65;
          } else if (topicLower.includes('deep') || topicLower.includes('detail') || topicLower.includes('focus')) {
            presetId = 'zoom_in';
            presetName = 'Smooth Zoom In';
            duration = 0.45;
          }

          suggestions.push({
            id: `trans_${sceneIdx + 1}_${Math.round(scene.start)}`,
            type: 'transition',
            start: Number(scene.start.toFixed(2)),
            duration,
            intent: `${presetName} (${scene.topic.slice(0, 30)})`,
            reason: `Topic shift at ${scene.start.toFixed(1)}s aligned with natural narrative boundary.`,
            evidence: {
              start: transSilence.start,
              end: transSilence.end,
              text: transSilence.reason || 'Topic boundary transition',
              matchedConcept: 'topic_transition',
            },
            placement: {
              start: Number(scene.start.toFixed(2)),
              duration,
              mode: 'overlay',
            },
            search: {
              queries: [`${presetName.toLowerCase()} transition`],
              mediaType: 'video',
              targetDuration: duration,
            },
            transitionPreset: {
              presetId,
              name: presetName,
              duration,
              direction,
            },
            confidence: 0.82,
            priority: 'low',
            status: 'suggested',
          });
          lastTransitionTime = scene.start;
        }
      }
    });

    return { suggestions, temporalConceptMap };
  }

  /**
   * Builds an authoritative, timestamped Temporal Concept Map across the entire transcript.
   * Maps every concrete concept to its exact spoken evidence spans without global topic drift.
   */
  public static buildTemporalConceptMap(signals: ProjectSignals): TemporalConcept[] {
    const conceptMap: TemporalConcept[] = [];
    const domainRules = SemanticVisualClassifier.getDomainRules ? SemanticVisualClassifier.getDomainRules() : [];

    // For each known domain rule, find all actual mentions across full video
    domainRules.forEach(rule => {
      const triggers = [...rule.triggersAr, ...rule.triggersEn];
      const spans = PlacementCalculator.findMentionSpans(signals, triggers, rule.conceptEn);

      if (spans.length > 0) {
        const mentions: TemporalConceptMention[] = spans.map(s => ({
          start: s.start,
          end: s.end,
          text: s.text,
        }));

        conceptMap.push({
          conceptId: rule.id,
          concept: rule.conceptEn,
          mentions,
          entities: [rule.conceptEn],
          treatmentType: rule.treatmentType,
          hasVisualTreatment: false,
          confidence: Number(rule.weight.toFixed(2)),
        });
      }
    });

    return conceptMap;
  }
}
