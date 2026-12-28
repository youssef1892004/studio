/**
 * Muejam Studio — Configurable Pacing Intelligence Engine
 *
 * Allocates narration-locked, role-weighted, format-aware scene durations and
 * redistributes timeline slack across core narrative beats without dumping
 * surplus time onto closing/CTA end cards or emitting flat uniform slabs.
 */

export type PacingNarrativeRole =
  | 'hook'
  | 'setup'
  | 'problem'
  | 'demo'
  | 'proof'
  | 'climax'
  | 'cta'
  | 'outro'
  | 'other';

export interface PacingBeatInput {
  sceneNumber: number;
  narrativeRole: string;
  spokenWordCount?: number;
  voiceoverDurationSec?: number;
  visualComplexity?: number; // 1..10
  intensityLevel?: number; // 1..10
  requestedDurationSec?: number;
  allowStaticHold?: boolean;
}

export interface PacingAllocationConfig {
  totalDurationSec: number;
  aspectRatio?: '9:16' | '16:9' | '1:1' | '4:5' | string;
  platform?:
    | 'tiktok'
    | 'reels'
    | 'shorts'
    | 'youtube'
    | 'web'
    | 'presentation'
    | 'brand_film'
    | string;
  creativeIntent?:
    | 'product_ad'
    | 'brand_story'
    | 'tutorial'
    | 'saas_demo'
    | 'creator_promo'
    | string;
  language?: 'ar' | 'en' | string;
  hasVoiceover?: boolean;
}

export interface PacingAllocationResult {
  durationsSec: number[];
  rationales: string[];
  ctaMaxSec: number;
  uniformSlabPrevented: boolean;
}

export interface ResolvedPacingProfile {
  profileName: 'short_form_social' | 'mid_form_commercial' | 'long_form_demo' | 'brand_film';
  hookMinSec: number;
  hookMaxSec: number;
  coreMinSec: number;
  coreMaxSec: number;
  ctaMinSec: number;
  ctaMaxSec: number;
  wordsPerSec: number;
  breathPadSec: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/**
 * Maps free-form AI narrative role strings to canonical pacing roles.
 */
export function normalizePacingRole(
  rawRole: string | undefined,
  sceneIndex?: number,
  totalScenes?: number
): PacingNarrativeRole {
  const lower = String(rawRole || '').trim().toLowerCase();

  if (/\b(cta|call[- ]?to[- ]?action|outro|closing|brand_reveal|brand_lockup|end\s*card|signature|finale)\b|خاتم|ختام|دعوة/.test(lower)) {
    return /\b(outro|closing|end\s*card)\b/.test(lower) ? 'outro' : 'cta';
  }
  if (/\b(hook|opening|attention|antagonist|teaser|intro)\b|خطاف|مقدمة|افتتاح/.test(lower)) {
    return 'hook';
  }
  if (/\b(problem|pain|frustration|tension|challenge|struggle|escalat|bottleneck)\b|مشكلة|ألم|تحدي/.test(lower)) {
    return 'problem';
  }
  if (/\b(demo|showcase|product|solution|walkthrough|feature|awaken|workflow|tutorial|how)\b|عرض|منتج|حل|شرح/.test(lower)) {
    return 'demo';
  }
  if (/\b(proof|metric|result|evidence|testimonial|data|benchmark|case|impact|materialize)\b|دليل|نتائج|إثبات/.test(lower)) {
    return 'proof';
  }
  if (/\b(climax|peak|crescendo|turn|breakthrough|reveal|payoff)\b|ذروة|تحول/.test(lower)) {
    return 'climax';
  }
  if (/\b(setup|context|pause|reset|bridge|premise|story|world)\b|تمهيد|سياق/.test(lower)) {
    return 'setup';
  }

  if (typeof sceneIndex === 'number' && typeof totalScenes === 'number' && totalScenes >= 2) {
    if (sceneIndex === 0) return 'hook';
    if (sceneIndex === totalScenes - 1) return 'cta';
  }

  return 'other';
}

export function isClosingRole(role: PacingNarrativeRole): boolean {
  return role === 'cta' || role === 'outro';
}

/**
 * Derives configurable pacing bounds & CTA budget from duration, aspect ratio,
 * platform, creative intent, and language — avoiding universal short-form caps.
 */
export function resolvePacingProfile(config: PacingAllocationConfig): ResolvedPacingProfile {
  const totalSec = Math.max(5, Number(config.totalDurationSec) || 30);
  const aspect = String(config.aspectRatio || '16:9').trim().toLowerCase();
  const platform = String(config.platform || '').trim().toLowerCase();
  const intent = String(config.creativeIntent || '').trim().toLowerCase();
  const lang = String(config.language || 'en').trim().toLowerCase();

  const wordsPerSec = lang === 'ar' ? 1.9 : 2.1;
  const breathPadSec = 0.25;

  const isVerticalSocial =
    aspect === '9:16' ||
    platform === 'tiktok' ||
    platform === 'reels' ||
    platform === 'shorts';
  const isTutorialOrDemo =
    intent === 'tutorial' ||
    intent === 'saas_demo' ||
    platform === 'presentation';
  const isBrandStory =
    intent === 'brand_story' ||
    platform === 'brand_film';

  if (isTutorialOrDemo || (totalSec >= 55 && !isBrandStory && !isVerticalSocial)) {
    // Long-form SaaS demos / YouTube tutorials: generous demo/explanation space & proportional CTA
    const ctaMaxSec = round2(clamp(totalSec * 0.085, 4.0, 6.5));
    return {
      profileName: 'long_form_demo',
      hookMinSec: 2.4,
      hookMaxSec: Math.min(5.5, round2(totalSec * 0.1)),
      coreMinSec: 3.0,
      coreMaxSec: Math.min(18.0, round2(totalSec * 0.28)),
      ctaMinSec: Math.min(2.6, ctaMaxSec),
      ctaMaxSec,
      wordsPerSec,
      breathPadSec: 0.3,
    };
  }

  if (isBrandStory) {
    // Cinematic brand films allow breathing room & an authoritative brand resolution
    const ctaMaxSec = round2(clamp(totalSec * 0.105, 3.8, 6.2));
    return {
      profileName: 'brand_film',
      hookMinSec: 2.2,
      hookMaxSec: Math.min(5.0, round2(totalSec * 0.13)),
      coreMinSec: 2.8,
      coreMaxSec: Math.min(14.0, round2(totalSec * 0.26)),
      ctaMinSec: Math.min(2.5, ctaMaxSec),
      ctaMaxSec,
      wordsPerSec,
      breathPadSec: 0.3,
    };
  }

  if (isVerticalSocial && totalSec <= 45) {
    // Brisk short-form vertical social ads: immediate hook + crisp CTA <= min(3.6s, 15% of total)
    const pctCap = totalSec * 0.148;
    const ctaMaxSec = round2(clamp(pctCap, Math.min(2.0, pctCap), 3.6));
    return {
      profileName: 'short_form_social',
      hookMinSec: totalSec <= 18 ? 1.5 : 1.6,
      hookMaxSec: totalSec <= 18 ? 2.4 : 2.8,
      coreMinSec: totalSec <= 18 ? 1.6 : 2.0,
      coreMaxSec: Math.min(6.0, round2(totalSec * 0.28)),
      ctaMinSec: Math.min(1.6, ctaMaxSec),
      ctaMaxSec,
      wordsPerSec,
      breathPadSec: 0.22,
    };
  }

  // Standard 16:9 / 1:1 / 4:5 commercial & YouTube product ads
  const ctaMaxSec = round2(clamp(totalSec * 0.145, 2.4, 4.5));
  return {
    profileName: 'mid_form_commercial',
    hookMinSec: 1.8,
    hookMaxSec: Math.min(3.8, round2(totalSec * 0.15)),
    coreMinSec: 2.2,
    coreMaxSec: Math.min(9.5, round2(totalSec * 0.28)),
    ctaMinSec: Math.min(2.0, ctaMaxSec),
    ctaMaxSec,
    wordsPerSec,
    breathPadSec,
  };
}

function getRoleBaseWeight(role: PacingNarrativeRole): number {
  switch (role) {
    case 'hook':
      return 0.78;
    case 'setup':
      return 0.96;
    case 'problem':
      return 1.02;
    case 'demo':
      return 1.24;
    case 'proof':
      return 1.16;
    case 'climax':
      return 1.08;
    case 'cta':
    case 'outro':
      return 0.68;
    case 'other':
    default:
      return 1.0;
  }
}

function getRoleBounds(
  role: PacingNarrativeRole,
  profile: ResolvedPacingProfile,
  beat?: PacingBeatInput
): { minSec: number; maxSec: number } {
  const voDur =
    typeof beat?.voiceoverDurationSec === 'number' &&
    Number.isFinite(beat.voiceoverDurationSec) &&
    beat.voiceoverDurationSec > 0
      ? beat.voiceoverDurationSec
      : 0;
  const wordCount =
    typeof beat?.spokenWordCount === 'number' &&
    Number.isFinite(beat.spokenWordCount) &&
    beat.spokenWordCount > 0
      ? beat.spokenWordCount
      : 0;
  const estNarrationSec =
    voDur > 0
      ? voDur + profile.breathPadSec
      : wordCount > 0
        ? wordCount / profile.wordsPerSec + profile.breathPadSec
        : 0;

  if (role === 'hook') {
    const maxSec = Math.max(profile.hookMaxSec, estNarrationSec > 0 ? Math.min(estNarrationSec + 0.35, profile.coreMaxSec) : 0);
    return {
      minSec: Math.min(profile.hookMinSec, maxSec),
      maxSec,
    };
  }

  if (isClosingRole(role)) {
    const voAllowedMax =
      voDur > 0
        ? Math.max(profile.ctaMaxSec, round2(voDur + profile.breathPadSec + 0.15))
        : estNarrationSec > profile.ctaMaxSec
          ? Math.min(round2(estNarrationSec + 0.2), round2(profile.ctaMaxSec * 1.35))
          : profile.ctaMaxSec;
    const holdBonus = beat?.allowStaticHold ? 1.5 : 0;
    const maxSec = round2(voAllowedMax + holdBonus);
    return {
      minSec: Math.min(profile.ctaMinSec, maxSec),
      maxSec,
    };
  }

  const minSec = estNarrationSec > 0 ? Math.max(profile.coreMinSec, round2(estNarrationSec * 0.92)) : profile.coreMinSec;
  const maxSec = Math.max(profile.coreMaxSec, estNarrationSec > 0 ? round2(estNarrationSec + 0.8) : 0);
  return {
    minSec: Math.min(minSec, maxSec),
    maxSec,
  };
}

function isNearUniform(durations: number[]): boolean {
  if (durations.length < 4) return false;
  const minVal = Math.min(...durations);
  const maxVal = Math.max(...durations);
  if (maxVal - minVal < 0.45) return true;
  const mean = durations.reduce((a, b) => a + b, 0) / durations.length;
  const variance = durations.reduce((sum, d) => sum + (d - mean) ** 2, 0) / durations.length;
  return Math.sqrt(variance) < 0.22;
}

/**
 * Redistributes positive or negative timeline duration slack across scenes to hit
 * `targetTotalSec` cleanly WITHOUT dumping surplus time onto closing/CTA end cards.
 */
export function redistributeDurationSlack(
  currentDurationsSec: number[],
  roles: string[],
  targetTotalSec: number,
  config?: Partial<PacingAllocationConfig>
): number[] {
  const count = currentDurationsSec.length;
  if (count === 0) return [];

  const safeTarget = Math.max(1.0, round3(Number(targetTotalSec) || 30));
  if (count === 1) {
    return [round2(safeTarget)];
  }

  const profile = resolvePacingProfile({
    totalDurationSec: safeTarget,
    aspectRatio: config?.aspectRatio,
    platform: config?.platform,
    creativeIntent: config?.creativeIntent,
    language: config?.language,
    hasVoiceover: config?.hasVoiceover,
  });

  const normalizedRoles: PacingNarrativeRole[] = currentDurationsSec.map((_, idx) =>
    normalizePacingRole(roles[idx], idx, count)
  );

  // Sanitize incoming durations
  const durations = currentDurationsSec.map((d) =>
    typeof d === 'number' && Number.isFinite(d) && d > 0 ? round3(d) : round3(safeTarget / count)
  );

  // Enforce CTA / closing cap upfront when other scenes can hold the redistributed time
  const coreIndices = normalizedRoles
    .map((r, i) => ({ r, i }))
    .filter(({ r, i }) => !isClosingRole(r) && !(i === count - 1 && count >= 3 && r === 'other'))
    .map(({ i }) => i);

  const nonClosingIndices = normalizedRoles
    .map((r, i) => ({ r, i }))
    .filter(({ r, i }) => !isClosingRole(r) && i < count - 1)
    .map(({ i }) => i);

  const slackReceivers =
    coreIndices.length > 0
      ? coreIndices
      : nonClosingIndices.length > 0
        ? nonClosingIndices
        : Array.from({ length: count - 1 }, (_, i) => i);

  // Cap closing scenes to profile.ctaMaxSec unless there is no room elsewhere
  for (let i = 0; i < count; i++) {
    const isFinalClosing = isClosingRole(normalizedRoles[i]) || (i === count - 1 && count >= 3);
    if (isFinalClosing && durations[i] > profile.ctaMaxSec && slackReceivers.length > 0) {
      // Only cap down if the current duration wasn't explicitly tiny; keep proportional
      durations[i] = Math.min(durations[i], profile.ctaMaxSec);
    }
  }

  const currentSum = durations.reduce((a, b) => a + b, 0);
  let delta = round3(safeTarget - currentSum);

  if (Math.abs(delta) > 0.005) {
    if (delta > 0) {
      // Positive slack: distribute strictly across core/non-CTA beats weighted by role importance,
      // keeping hook beats within profile.hookMaxSec when middle core scenes can absorb slack.
      const nonHookCore = slackReceivers.filter((idx) => normalizedRoles[idx] !== 'hook');
      const primaryPool = nonHookCore.length > 0 ? nonHookCore : slackReceivers;

      const receiverWeights = primaryPool.map((idx) => {
        const role = normalizedRoles[idx];
        const baseW = role === 'hook' ? 0.45 : getRoleBaseWeight(role);
        return Math.max(0.25, baseW * Math.max(1.0, durations[idx]));
      });
      const weightSum = receiverWeights.reduce((a, b) => a + b, 0);

      for (let k = 0; k < primaryPool.length; k++) {
        const idx = primaryPool[k];
        const share = weightSum > 0 ? (delta * receiverWeights[k]) / weightSum : delta / primaryPool.length;
        durations[idx] = round3(durations[idx] + share);
      }
    } else {
      // Negative slack (excess duration): trim excess proportionally above role minimums
      const excess = Math.abs(delta);
      const mins = normalizedRoles.map((r) => {
        const b = getRoleBounds(r, profile);
        const scaledFloor = Math.min(b.minSec, Math.max(0.8, (safeTarget / count) * 0.65));
        return scaledFloor;
      });
      const trimmable = durations.map((d, i) => Math.max(0, d - mins[i]));
      const totalTrimmable = trimmable.reduce((a, b) => a + b, 0);

      if (totalTrimmable >= excess && totalTrimmable > 0.01) {
        for (let i = 0; i < count; i++) {
          const take = (excess * trimmable[i]) / totalTrimmable;
          durations[i] = Math.max(0.8, round3(durations[i] - take));
        }
      } else {
        // Scale proportionally if even minimums exceed targetTotalSec
        const scale = safeTarget / Math.max(0.1, currentSum);
        for (let i = 0; i < count; i++) {
          durations[i] = Math.max(0.6, round3(durations[i] * scale));
        }
      }
    }
  }

  // Round to 0.01s and absorb rounding remainder on the largest eligible core beat (NEVER CTA/last scene)
  const rounded = durations.map((d) => Math.max(0.5, round2(d)));
  const roundedSum = round2(rounded.reduce((a, b) => a + b, 0));
  const residual = round2(safeTarget - roundedSum);

  if (Math.abs(residual) > 0) {
    let anchorIdx = slackReceivers[0] ?? 0;
    let bestDur = -1;
    for (const idx of slackReceivers) {
      if (rounded[idx] > bestDur) {
        bestDur = rounded[idx];
        anchorIdx = idx;
      }
    }
    rounded[anchorIdx] = Math.max(0.5, round2(rounded[anchorIdx] + residual));
  }

  return rounded;
}

/**
 * Allocates non-uniform, narration-locked, format-configured scene durations across beats.
 */
export function allocateSceneDurations(
  beats: PacingBeatInput[],
  config: PacingAllocationConfig
): PacingAllocationResult {
  const safeTarget = Math.max(5, round2(Number(config.totalDurationSec) || 30));
  const profile = resolvePacingProfile({ ...config, totalDurationSec: safeTarget });

  if (!Array.isArray(beats) || beats.length === 0) {
    return {
      durationsSec: [],
      rationales: [],
      ctaMaxSec: profile.ctaMaxSec,
      uniformSlabPrevented: false,
    };
  }

  const count = beats.length;
  const roles = beats.map((b, i) => normalizePacingRole(b.narrativeRole, i, count));

  // Detect if incoming requested durations are a flat uniform slab
  const incomingRequested = beats.map((b) =>
    typeof b.requestedDurationSec === 'number' &&
    Number.isFinite(b.requestedDurationSec) &&
    b.requestedDurationSec > 0
      ? b.requestedDurationSec
      : 0
  );
  const allHaveRequested = incomingRequested.every((d) => d > 0);
  const incomingWasUniform = allHaveRequested && isNearUniform(incomingRequested);

  const boundsPerBeat = beats.map((b, i) => getRoleBounds(roles[i], profile, b));
  const hasExplicitVoPerBeat = beats.map(
    (b) =>
      typeof b.voiceoverDurationSec === 'number' &&
      Number.isFinite(b.voiceoverDurationSec) &&
      b.voiceoverDurationSec > 0
  );
  const hasAnyExplicitVo = hasExplicitVoPerBeat.some(Boolean);

  // Step 1: Compute natural target duration for each beat
  const rawDurations: number[] = [];
  const rawSources: string[] = [];

  for (let i = 0; i < count; i++) {
    const beat = beats[i];
    const role = roles[i];
    const bounds = boundsPerBeat[i];
    const complexity = clamp(Number(beat.visualComplexity ?? 5) || 5, 1, 10);
    const intensity = clamp(Number(beat.intensityLevel ?? 5) || 5, 1, 10);

    if (hasExplicitVoPerBeat[i]) {
      const voDur = beat.voiceoverDurationSec!;
      const locked = clamp(round2(voDur + profile.breathPadSec), bounds.minSec, bounds.maxSec);
      rawDurations.push(locked);
      rawSources.push(`VO-locked (${voDur.toFixed(2)}s + ${profile.breathPadSec}s breath)`);
      continue;
    }

    if (typeof beat.spokenWordCount === 'number' && beat.spokenWordCount > 0) {
      const spokenEst = beat.spokenWordCount / profile.wordsPerSec + profile.breathPadSec;
      const clampedSpoken = clamp(round2(spokenEst), bounds.minSec, bounds.maxSec);
      rawDurations.push(clampedSpoken);
      rawSources.push(`word-budget (${beat.spokenWordCount}w @ ${profile.wordsPerSec}w/s)`);
      continue;
    }

    // Visual/role/intensity/complexity driven allocation
    const baseAvg = safeTarget / count;
    const roleW = getRoleBaseWeight(role);
    // Higher visual complexity needs slightly more reading time; very high intensity cuts slightly tighter
    const complexityMod = 1 + (complexity - 5) * 0.045;
    const intensityMod = role === 'climax' ? 1 + (intensity - 5) * 0.02 : 1 - (intensity - 5) * 0.025;
    const roleDriven = baseAvg * roleW * complexityMod * intensityMod;

    let candidate: number;
    if (incomingRequested[i] > 0 && !incomingWasUniform) {
      // Honor non-uniform AI creative timing while steering within role bounds
      candidate = incomingRequested[i] * 0.68 + roleDriven * 0.32;
      rawSources.push(`role+intent (${role}, profile=${profile.profileName})`);
    } else {
      candidate = roleDriven;
      rawSources.push(`role-weighted (${role}, intensity=${intensity}, complexity=${complexity})`);
    }

    rawDurations.push(clamp(round2(candidate), bounds.minSec, bounds.maxSec));
  }

  // Step 2: Reconcile sum to exact safeTarget while respecting per-beat VO floors & CTA caps
  let durations = [...rawDurations];
  const minFloors = beats.map((b, i) => {
    if (hasExplicitVoPerBeat[i]) {
      // Never cut VO shorter than 1.15x natural cadence
      return Math.max(1.2, round2(b.voiceoverDurationSec! / 1.15 + 0.08));
    }
    return Math.min(boundsPerBeat[i].minSec, Math.max(0.9, (safeTarget / count) * 0.55));
  });
  const maxCeils = beats.map((b, i) => {
    if (isClosingRole(roles[i]) && !hasExplicitVoPerBeat[i] && !b.allowStaticHold) {
      return profile.ctaMaxSec;
    }
    if (roles[i] === 'hook' && !b.allowStaticHold) {
      return boundsPerBeat[i].maxSec;
    }
    return Math.max(boundsPerBeat[i].maxSec, round2(safeTarget * 0.4));
  });

  // Iterative bounded water-filling reconciliation (max 4 passes)
  for (let pass = 0; pass < 4; pass++) {
    const sum = durations.reduce((a, b) => a + b, 0);
    const diff = round3(safeTarget - sum);
    if (Math.abs(diff) <= 0.02) break;

    if (diff > 0) {
      // Positive slack: prefer non-closing, non-hook core beats first so hook stays brisk & CTA stays bounded
      const corePreferred = durations
        .map((_, idx) => idx)
        .filter((idx) => {
          const isClosing = isClosingRole(roles[idx]) || (idx === count - 1 && count >= 3 && !beats[idx].allowStaticHold);
          return !isClosing && roles[idx] !== 'hook' && durations[idx] < maxCeils[idx] - 0.01;
        });
      const preferred = durations
        .map((_, idx) => idx)
        .filter((idx) => {
          const isClosing = isClosingRole(roles[idx]) || (idx === count - 1 && count >= 3 && !beats[idx].allowStaticHold);
          return !isClosing && durations[idx] < maxCeils[idx] - 0.01;
        });
      const fallback = durations
        .map((_, idx) => idx)
        .filter((idx) => durations[idx] < maxCeils[idx] - 0.01);
      const pool = corePreferred.length > 0 ? corePreferred : preferred.length > 0 ? preferred : fallback;
      if (pool.length === 0) break;

      const weights = pool.map((idx) => {
        const w = roles[idx] === 'hook' ? 0.55 : getRoleBaseWeight(roles[idx]);
        const voDamp = hasAnyExplicitVo && hasExplicitVoPerBeat[idx] ? 0.75 : 1.0;
        const headroom = Math.max(0.05, maxCeils[idx] - durations[idx]);
        return Math.min(headroom, Math.max(0.1, w * voDamp));
      });
      const wTotal = weights.reduce((a, b) => a + b, 0);
      for (let k = 0; k < pool.length; k++) {
        const idx = pool[k];
        const add = wTotal > 0 ? (diff * weights[k]) / wTotal : diff / pool.length;
        durations[idx] = clamp(round3(durations[idx] + add), minFloors[idx], maxCeils[idx]);
      }
    } else {
      // Negative slack: trim above minFloors, trimming non-VO and over-budget closing beats freely
      const excess = Math.abs(diff);
      const slackPool = durations
        .map((d, idx) => ({ idx, slack: Math.max(0, d - minFloors[idx]) }))
        .filter((entry) => entry.slack > 0.01);
      const totalSlack = slackPool.reduce((s, e) => s + e.slack, 0);

      if (totalSlack >= 0.02) {
        const ratio = Math.min(1, excess / totalSlack);
        for (const entry of slackPool) {
          durations[entry.idx] = round3(durations[entry.idx] - entry.slack * ratio);
        }
      } else {
        const scale = safeTarget / Math.max(0.1, sum);
        for (let i = 0; i < count; i++) {
          durations[i] = Math.max(0.6, round3(durations[i] * scale));
        }
        break;
      }
    }
  }

  // Step 3: Anti-uniform-slab guarantee (when >= 4 beats still ended near-uniform and not VO-locked)
  let uniformSlabPrevented = incomingWasUniform;
  if (count >= 4 && !hasAnyExplicitVo && isNearUniform(durations)) {
    uniformSlabPrevented = true;
    // Apply deterministic rhythmic cadence modulation: brisk hook & CTA, rich middle beats
    const mean = safeTarget / count;
    const modulated = durations.map((d, idx) => {
      const role = roles[idx];
      let mult = 1.0;
      if (role === 'hook' || idx === 0) mult = 0.76;
      else if (isClosingRole(role) || idx === count - 1) mult = 0.72;
      else if (role === 'demo' || role === 'proof') mult = 1.22;
      else if (idx % 2 === 1) mult = 1.14;
      else mult = 0.96;
      return clamp(round2(mean * mult), minFloors[idx], maxCeils[idx]);
    });
    durations = redistributeDurationSlack(modulated, roles, safeTarget, config);
  } else {
    // Final exact rounding with remainder absorbed on largest non-closing beat
    const rounded = durations.map((d) => Math.max(0.5, round2(d)));
    const sum = round2(rounded.reduce((a, b) => a + b, 0));
    const residual = round2(safeTarget - sum);
    if (Math.abs(residual) > 0) {
      const eligible = rounded
        .map((d, idx) => ({ d, idx }))
        .filter(({ idx }) => !isClosingRole(roles[idx]) && !(idx === count - 1 && count >= 3));
      const candidates = eligible.length > 0 ? eligible : rounded.map((d, idx) => ({ d, idx }));
      candidates.sort((a, b) => b.d - a.d);
      const anchorIdx = candidates[0].idx;
      rounded[anchorIdx] = Math.max(0.5, round2(rounded[anchorIdx] + residual));
    }
    durations = rounded;
  }

  const rationales = durations.map((dur, idx) => {
    const role = roles[idx];
    const pct = Math.round((dur / safeTarget) * 100);
    return `S${beats[idx].sceneNumber} (${role}): ${dur.toFixed(2)}s (${pct}%) via ${rawSources[idx]}${
      isClosingRole(role) ? ` [ctaMax=${profile.ctaMaxSec.toFixed(2)}s]` : ''
    }`;
  });

  return {
    durationsSec: durations,
    rationales,
    ctaMaxSec: profile.ctaMaxSec,
    uniformSlabPrevented,
  };
}
