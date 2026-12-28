'use client';

/**
 * Muejam Studio — Frame-Driven Procedural Motion Layer Renderer
 *
 * WebCodecs-safe (@remotion/web-renderer compatible) deterministic visual primitives.
 * Engineered specifically for clean, authoritative enterprise technology production:
 * - Zero Math.random()
 * - Zero backdrop-filter, WebGL/Three.js, or <iframe>
 * - Zero party/wedding bokeh, confetti dots, or random decorative circles
 * - Precision sequential hardware illumination, thermal PCB traces, chaos-to-clarity
 *   structural formation, laminar liquid cooling, and progressive cloud routing.
 */

import React from 'react';
import { interpolate } from 'remotion';
import { deterministicSignedNoise } from '../motion/cameraAndKeyframeEvaluator';

export interface ProceduralMotionLayerViewProps {
  fxKind: string;
  fxConfig?: Record<string, any>;
  width: number;
  height: number;
  localFrame: number;
  totalFrames: number;
  fps: number;
  sceneTimeSec: number;
  primaryColor?: string;
  secondaryColor?: string;
  accentColor?: string;
}

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpHex(hexA: string, hexB: string, t: number): string {
  const c = clamp01(t);
  const parse = (h: string) => {
    const clean = h.replace('#', '');
    const full = clean.length === 3 ? clean.split('').map((x) => x + x).join('') : clean;
    const n = parseInt(full, 16) || 0;
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };
  const [r1, g1, b1] = parse(hexA);
  const [r2, g2, b2] = parse(hexB);
  const r = Math.round(lerp(r1, r2, c));
  const g = Math.round(lerp(g1, g2, c));
  const b = Math.round(lerp(b1, b2, c));
  return `rgb(${r}, ${g}, ${b})`;
}

function pseudo01(index: number, channel: number): number {
  return (deterministicSignedNoise(index + 1, channel) + 1) * 0.5;
}

export const ProceduralMotionLayerView: React.FC<ProceduralMotionLayerViewProps> = ({
  fxKind,
  fxConfig = {},
  width,
  height,
  localFrame,
  totalFrames,
  fps,
  primaryColor = '#06B6D4',
  secondaryColor = '#0284C7',
  accentColor = '#10B981',
}) => {
  const safeFps = Math.max(1, fps);
  const safeTotal = Math.max(2, totalFrames);
  const localTimeSec = localFrame / safeFps;
  const p = clamp01(localFrame / safeTotal);
  const intensity = Math.max(0.25, Math.min(1.6, Number(fxConfig.intensity ?? 1.0)));

  const primary = fxConfig.primaryColor || primaryColor || '#06B6D4';
  const secondary = fxConfig.secondaryColor || secondaryColor || '#0284C7';
  const accent = fxConfig.accentColor || accentColor || '#10B981';

  const w = Math.max(100, Math.round(width));
  const h = Math.max(100, Math.round(height));
  const uid = String(fxConfig.seedId || fxKind).replace(/[^a-zA-Z0-9_-]/g, '_');

  switch (fxKind) {
    case 'server_rack_lights': {
      // Scene 1: Dark graphite/deep navy enterprise data-center corridor
      // Server status bars & optical rail buses activate sequentially along depth aisle as camera dollies forward
      const vpX = w * 0.5;
      const vpY = h * 0.44;
      const elements: React.ReactNode[] = [];
      const depthSteps = 10;

      for (let side = -1; side <= 1; side += 2) {
        for (let d = 0; d < depthSteps; d++) {
          const depthFrac = d / (depthSteps - 1); // 0 = near foreground, 1 = deep corridor horizon
          const persp = 0.16 + 0.82 * Math.pow(1 - depthFrac, 1.25);
          const rackX = vpX + side * (w * 0.43) * persp;
          const rackTopY = vpY - h * 0.34 * persp;
          const rackBottomY = vpY + h * 0.36 * persp;
          const rackH = rackBottomY - rackTopY;

          // Sequential activation wave traveling down the corridor (near -> far, synced to camera dolly)
          const waveFront = clamp01((p - d * 0.065) / 0.16);
          const railW = Math.max(2, 3.5 * persp);

          // Precision vertical optical bus line inside cabinet stile
          elements.push(
            <line
              key={`rail_${side}_${d}`}
              x1={rackX.toFixed(1)}
              y1={rackTopY.toFixed(1)}
              x2={rackX.toFixed(1)}
              y2={rackBottomY.toFixed(1)}
              stroke={primary}
              strokeWidth={railW.toFixed(1)}
              strokeOpacity={(0.12 + 0.38 * waveFront * (0.4 + 0.6 * (1 - depthFrac))).toFixed(3)}
            />
          );

          // Crisp horizontal blade status micro-bars (NOT round polka dots)
          const bladeCount = 6;
          for (let b = 0; b < bladeCount; b++) {
            const bladeFrac = (b + 0.5) / bladeCount;
            const by = rackTopY + rackH * bladeFrac;
            const bladeActivation = clamp01((p - d * 0.055 - b * 0.025) / 0.12);
            if (bladeActivation <= 0.02) continue;

            const idx = (side > 0 ? 100 : 0) + d * 8 + b;
            const pulse =
              0.55 +
              0.45 * Math.sin(localTimeSec * (2.6 + pseudo01(idx, 3) * 3.8) + pseudo01(idx, 7) * 9);
            const alpha = bladeActivation * pulse * (0.35 + 0.55 * (1 - depthFrac));
            const barW = Math.max(6, (10 + 18 * persp) * Math.sqrt(intensity));
            const barH = Math.max(1.8, 3.4 * persp);
            const barX = side < 0 ? rackX + 4 * persp : rackX - barW - 4 * persp;
            const color = b % 5 === 0 ? accent : '#38BDF8';

            elements.push(
              <rect
                key={`blade_${side}_${d}_${b}`}
                x={barX.toFixed(1)}
                y={(by - barH / 2).toFixed(1)}
                width={barW.toFixed(1)}
                height={barH.toFixed(1)}
                rx="1"
                fill={color}
                opacity={(alpha * 0.85).toFixed(3)}
              />
            );
          }

          // Subtle floor reflection shimmer beneath active front racks
          if (d < 6) {
            elements.push(
              <line
                key={`floor_ref_${side}_${d}`}
                x1={rackX.toFixed(1)}
                y1={rackBottomY.toFixed(1)}
                x2={(rackX - side * 14 * persp).toFixed(1)}
                y2={(rackBottomY + 26 * persp).toFixed(1)}
                stroke={primary}
                strokeWidth={(railW * 0.9).toFixed(1)}
                strokeOpacity={(waveFront * 0.24).toFixed(3)}
                strokeLinecap="round"
              />
            );
          }
        }
      }

      // Bridge into Scene 2: final 16% gently introduces deep warm crimson glint at far vanishing indicator
      const handoffHeat = clamp01((p - 0.84) / 0.16);

      return (
        <svg
          width="100%"
          height="100%"
          viewBox={`0 0 ${w} ${h}`}
          style={{ display: 'block', pointerEvents: 'none' }}
        >
          <defs>
            <radialGradient id={`rack_horizon_${uid}`} cx="50%" cy="44%" r="38%">
              <stop offset="0%" stopColor={handoffHeat > 0.15 ? lerpHex('#38BDF8', '#EF4444', handoffHeat * 0.75) : '#E0F7FA'} stopOpacity={0.38 * clamp01(0.25 + p * 0.8)} />
              <stop offset="45%" stopColor={primary} stopOpacity={0.18 * clamp01(0.3 + p * 0.7)} />
              <stop offset="100%" stopColor={primary} stopOpacity="0" />
            </radialGradient>
          </defs>
          {/* Architectural aisle perspective vanishing guides */}
          <line x1={vpX} y1={vpY} x2={w * 0.06} y2={h * 0.94} stroke={primary} strokeOpacity="0.16" strokeWidth="1.2" />
          <line x1={vpX} y1={vpY} x2={w * 0.94} y2={h * 0.94} stroke={primary} strokeOpacity="0.16" strokeWidth="1.2" />
          <circle cx={vpX} cy={vpY} r={Math.min(w, h) * 0.24} fill={`url(#rack_horizon_${uid})`} />
          {elements}
        </svg>
      );
    }

    case 'heat_stress_pulse': {
      const surge = clamp01(0.18 + p * 0.82);
      const cx = w * 0.5;
      const cy = h * 0.5;
      const thermalPulse = 0.5 + 0.5 * Math.sin(localTimeSec * (3.2 + p * 4.5));

      if (fxConfig?.variant === 'radial_tension_pulse') {
        const ringColor = fxConfig.primaryColor || primary || '#EF4444';
        const glareColor = fxConfig.accentColor || accent || '#F8FAFC';
        const maxR = Math.min(w, h) * 0.42;
        return (
          <svg
            width="100%"
            height="100%"
            viewBox={`0 0 ${w} ${h}`}
            style={{ display: 'block', pointerEvents: 'none' }}
          >
            <defs>
              <radialGradient id={`tension_glare_${uid}`} cx="50%" cy="50%" r="45%">
                <stop offset="0%" stopColor={glareColor} stopOpacity={0.28 * (0.5 + 0.5 * thermalPulse)} />
                <stop offset="45%" stopColor={ringColor} stopOpacity={0.16 * surge} />
                <stop offset="100%" stopColor={ringColor} stopOpacity="0" />
              </radialGradient>
            </defs>
            <circle cx={cx} cy={cy} r={maxR * 0.65} fill={`url(#tension_glare_${uid})`} />
            {[0, 1, 2].map((ri) => {
              const wave = (localTimeSec * (0.9 + p * 0.8) + ri * 0.33) % 1;
              const r = Math.max(12, wave * maxR);
              const alpha = (1 - wave) * (0.48 + 0.35 * surge);
              return (
                <circle
                  key={`ring_${ri}`}
                  cx={cx}
                  cy={cy}
                  r={r.toFixed(1)}
                  fill="none"
                  stroke={ri % 2 === 0 ? glareColor : ringColor}
                  strokeOpacity={alpha.toFixed(3)}
                  strokeWidth="2.4"
                />
              );
            })}
          </svg>
        );
      }

      // Scene 2: Macro thermal buildup around processor core
      // Precision 45/90-degree PCB circuit trace surges + subtle die heat-shimmer bands (ZERO concentric circles!)
      const stressColor = fxConfig.stressColor || '#EF4444';
      const heatAmber = fxConfig.amberColor || '#F59E0B';

      const pcbTraces = [
        `M ${cx - 60} ${cy - 45} L ${w * 0.28} ${cy - 45} L ${w * 0.18} ${h * 0.24} L ${w * 0.04} ${h * 0.24}`,
        `M ${cx - 75} ${cy + 20} L ${w * 0.30} ${cy + 20} L ${w * 0.20} ${h * 0.68} L ${w * 0.05} ${h * 0.68}`,
        `M ${cx + 60} ${cy - 45} L ${w * 0.72} ${cy - 45} L ${w * 0.82} ${h * 0.24} L ${w * 0.96} ${h * 0.24}`,
        `M ${cx + 75} ${cy + 20} L ${w * 0.70} ${cy + 20} L ${w * 0.80} ${h * 0.68} L ${w * 0.95} ${h * 0.68}`,
        `M ${cx - 28} ${cy - 70} L ${cx - 28} ${h * 0.18} L ${w * 0.38} ${h * 0.06}`,
        `M ${cx + 28} ${cy - 70} L ${cx + 28} ${h * 0.18} L ${w * 0.62} ${h * 0.06}`,
        `M ${cx - 28} ${cy + 70} L ${cx - 28} ${h * 0.82} L ${w * 0.38} ${h * 0.94}`,
        `M ${cx + 28} ${cy + 70} L ${cx + 28} ${h * 0.82} L ${w * 0.62} ${h * 0.94}`,
      ];

      // Subtle rising convective thermal bands above the processor die
      const shimmerBands = [0, 1, 2].map((bi) => {
        const yPos = ((1 - ((localTimeSec * 0.22 + bi * 0.33) % 1)) * h * 0.65) + h * 0.1;
        const driftX = Math.sin(localTimeSec * 2.8 + bi * 1.9) * 16 * surge;
        return (
          <rect
            key={`convect_${bi}`}
            x={(cx - w * 0.28 + driftX).toFixed(1)}
            y={yPos.toFixed(1)}
            width={(w * 0.56).toFixed(1)}
            height={Math.round(h * 0.035)}
            fill={`url(#thermal_shimmer_${uid})`}
            opacity={(0.12 + 0.20 * surge * thermalPulse).toFixed(3)}
          />
        );
      });

      // Restrained corner thermal load hairline indicator (builds cleanly left -> right with pressure)
      const gaugeW = Math.round(w * 0.14);
      const gaugeX = Math.round(w * 0.79);
      const gaugeY = Math.round(h * 0.10);
      const loadColor = lerpHex(heatAmber, stressColor, surge);

      return (
        <svg
          width="100%"
          height="100%"
          viewBox={`0 0 ${w} ${h}`}
          style={{ display: 'block', pointerEvents: 'none' }}
        >
          <defs>
            <radialGradient id={`die_heat_${uid}`} cx="50%" cy="50%" r="36%">
              <stop offset="0%" stopColor={heatAmber} stopOpacity={0.34 * surge * (0.65 + 0.35 * thermalPulse)} />
              <stop offset="50%" stopColor={stressColor} stopOpacity={0.18 * surge} />
              <stop offset="100%" stopColor={stressColor} stopOpacity="0" />
            </radialGradient>
            <linearGradient id={`thermal_shimmer_${uid}`} x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor={stressColor} stopOpacity="0" />
              <stop offset="50%" stopColor={heatAmber} stopOpacity="0.28" />
              <stop offset="100%" stopColor={stressColor} stopOpacity="0" />
            </linearGradient>
          </defs>

          <circle cx={cx} cy={cy} r={Math.min(w, h) * 0.34} fill={`url(#die_heat_${uid})`} />
          {shimmerBands}

          {pcbTraces.map((d, idx) => {
            const speed = 220 + (idx % 4) * 55 + p * 140;
            const dashOffset = -(localTimeSec * speed);
            return (
              <g key={`pcb_${idx}`}>
                <path d={d} fill="none" stroke={stressColor} strokeOpacity="0.18" strokeWidth="2.0" />
                <path
                  d={d}
                  fill="none"
                  stroke={idx % 2 === 0 ? stressColor : heatAmber}
                  strokeOpacity={(0.45 + 0.45 * surge).toFixed(2)}
                  strokeWidth="2.8"
                  strokeDasharray="42 136"
                  strokeDashoffset={dashOffset.toFixed(1)}
                  strokeLinecap="square"
                />
              </g>
            );
          })}

          {/* Subtle machined thermal load meter hairline top-right */}
          <line x1={gaugeX} y1={gaugeY} x2={gaugeX + gaugeW} y2={gaugeY} stroke="rgba(255,255,255,0.16)" strokeWidth="3" />
          <line
            x1={gaugeX}
            y1={gaugeY}
            x2={(gaugeX + gaugeW * (0.28 + 0.72 * surge)).toFixed(1)}
            y2={gaugeY}
            stroke={loadColor}
            strokeWidth="3"
          />
          <rect
            x={(gaugeX + gaugeW - 6).toFixed(1)}
            y={(gaugeY - 11).toFixed(1)}
            width="6"
            height="6"
            fill={stressColor}
            opacity={(0.35 + 0.65 * thermalPulse * surge).toFixed(3)}
          />
        </svg>
      );
    }

    case 'energy_storm_transform': {
      // Scene 3: Genuine visible transformation from crimson digital chaos -> aligned cyan cloud infrastructure
      const cx = w * 0.5;
      const cy = h * 0.46;

      // Phase 1 (0..0.48): scattered angular crimson vectors -> align & morph color (0.28..0.72) -> cyan cloud structure (0.52..1.0)
      const alignProgress = interpolate(p, [0.22, 0.70], [0, 1], {
        extrapolateLeft: 'clamp',
        extrapolateRight: 'clamp',
      });
      const structureProgress = interpolate(p, [0.45, 0.92], [0, 1], {
        extrapolateLeft: 'clamp',
        extrapolateRight: 'clamp',
      });

      const shards: React.ReactNode[] = [];
      const shardCount = 24;
      for (let i = 0; i < shardCount; i++) {
        // Chaotic starting offset (deterministic per shard)
        const chaoticAngle = pseudo01(i, 3) * Math.PI * 2 + localTimeSec * (0.65 * (1 - alignProgress));
        const chaoticRad = 0.14 + pseudo01(i, 5) * 0.36;
        const rawX = cx + Math.cos(chaoticAngle) * w * chaoticRad;
        const rawY = cy + Math.sin(chaoticAngle) * h * chaoticRad;

        // Organized target position: structured enterprise bus grid flanking central cloud architecture
        const laneIdx = i % 6;
        const side = i < shardCount / 2 ? -1 : 1;
        const targetX = cx + side * w * (0.14 + (i % 4) * 0.08);
        const targetY = cy + (laneIdx - 2.5) * (h * 0.085);

        const curX = lerp(rawX, targetX, alignProgress);
        const curY = lerp(rawY, targetY, alignProgress);
        const segLen = lerp(28, 72, alignProgress);
        const segAngle = lerp(pseudo01(i, 9) * Math.PI, side > 0 ? 0 : Math.PI, alignProgress);
        const endX = curX + Math.cos(segAngle) * segLen;
        const endY = curY + Math.sin(segAngle) * segLen;

        const color = lerpHex('#EF4444', i % 4 === 0 ? accent : primary, alignProgress);
        const alpha = lerp(0.75, 0.48, structureProgress * 0.6);

        shards.push(
          <line
            key={`morph_vec_${i}`}
            x1={curX.toFixed(1)}
            y1={curY.toFixed(1)}
            x2={endX.toFixed(1)}
            y2={endY.toFixed(1)}
            stroke={color}
            strokeWidth={(2.4 + (1 - alignProgress) * 1.2).toFixed(1)}
            strokeLinecap="round"
            opacity={alpha.toFixed(3)}
          />
        );
      }

      // Organized Cloud Structure Topology forming progressively (0.45 -> 1.0)
      const nodeCoords = [
        { x: cx, y: cy - h * 0.11 }, // Top Apex Hub
        { x: cx - w * 0.13, y: cy - h * 0.04 }, // Upper-Left Cluster
        { x: cx + w * 0.13, y: cy - h * 0.04 }, // Upper-Right Cluster
        { x: cx - w * 0.18, y: cy + h * 0.09 }, // Base-Left Edge
        { x: cx, y: cy + h * 0.09 }, // Base-Core Orchestrator
        { x: cx + w * 0.18, y: cy + h * 0.09 }, // Base-Right Edge
      ];
      const edges: Array<[number, number]> = [
        [0, 1], [0, 2], [1, 3], [1, 4], [2, 4], [2, 5], [3, 4], [4, 5], [0, 4],
      ];

      return (
        <svg
          width="100%"
          height="100%"
          viewBox={`0 0 ${w} ${h}`}
          style={{ display: 'block', pointerEvents: 'none' }}
        >
          <defs>
            <radialGradient id={`clarity_core_${uid}`} cx="50%" cy="46%" r="42%">
              <stop offset="0%" stopColor={lerpHex('#EF4444', '#E0F7FA', alignProgress)} stopOpacity={0.28 * clamp01(0.35 + structureProgress * 0.65)} />
              <stop offset="50%" stopColor={lerpHex('#991B1B', primary, alignProgress)} stopOpacity={0.2 * clamp01(0.25 + structureProgress * 0.75)} />
              <stop offset="100%" stopColor={primary} stopOpacity="0" />
            </radialGradient>
          </defs>

          <circle cx={cx} cy={cy} r={Math.min(w, h) * 0.36} fill={`url(#clarity_core_${uid})`} />
          {shards}

          {structureProgress > 0.02 && (
            <g opacity={structureProgress.toFixed(3)}>
              {/* Subtle orthogonal enterprise grid forming behind cloud core */}
              {[-2, -1, 0, 1, 2].map((gx) => (
                <line
                  key={`grid_v_${gx}`}
                  x1={(cx + gx * w * 0.09).toFixed(1)}
                  y1={(cy - h * 0.22).toFixed(1)}
                  x2={(cx + gx * w * 0.09).toFixed(1)}
                  y2={(cy + h * 0.22).toFixed(1)}
                  stroke={primary}
                  strokeOpacity={(0.12 * structureProgress).toFixed(3)}
                  strokeWidth="1"
                />
              ))}

              {/* Cloud structure edges drawing cleanly */}
              {edges.map(([aIdx, bIdx], ei) => {
                const a = nodeCoords[aIdx];
                const b = nodeCoords[bIdx];
                const edgeProg = clamp01((structureProgress - ei * 0.06) / 0.4);
                return (
                  <g key={`c_edge_${ei}`}>
                    <line
                      x1={a.x.toFixed(1)}
                      y1={a.y.toFixed(1)}
                      x2={lerp(a.x, b.x, edgeProg).toFixed(1)}
                      y2={lerp(a.y, b.y, edgeProg).toFixed(1)}
                      stroke={primary}
                      strokeOpacity="0.65"
                      strokeWidth="2.2"
                    />
                    {edgeProg > 0.8 && (
                      <line
                        x1={a.x.toFixed(1)}
                        y1={a.y.toFixed(1)}
                        x2={b.x.toFixed(1)}
                        y2={b.y.toFixed(1)}
                        stroke="#E0F7FA"
                        strokeWidth="2.5"
                        strokeDasharray="16 80"
                        strokeDashoffset={(-localTimeSec * 150).toFixed(1)}
                        strokeLinecap="round"
                      />
                    )}
                  </g>
                );
              })}

              {/* Precision octagonal / diamond compute nodes (no cheesy polka dots) */}
              {nodeCoords.map((pt, ni) => {
                const nAppear = clamp01((structureProgress - ni * 0.07) / 0.25);
                const sz = ni === 4 || ni === 0 ? 9 : 6.5;
                return (
                  <rect
                    key={`c_node_${ni}`}
                    x={(pt.x - sz).toFixed(1)}
                    y={(pt.y - sz).toFixed(1)}
                    width={(sz * 2).toFixed(1)}
                    height={(sz * 2).toFixed(1)}
                    rx="3"
                    fill="#091526"
                    stroke={ni === 4 ? accent : '#38BDF8'}
                    strokeWidth="2.2"
                    opacity={nAppear.toFixed(3)}
                  />
                );
              })}
            </g>
          )}
        </svg>
      );
    }

    case 'data_streams': {
      // Scene 4: Precision engineered laminar liquid cooling & data stream flow (left -> right)
      // Zero bokeh circles, zero golden sparkles — clean cobalt/cyan cooling channels and photon streaks
      const streams: React.ReactNode[] = [];
      const channels = [0.24, 0.38, 0.50, 0.62, 0.76];

      channels.forEach((yFrac, ci) => {
        const baseY = h * yFrac;
        const amp = h * (0.012 + (ci % 2) * 0.008);
        const speed = 260 + ci * 45;
        const phase = localTimeSec * 1.9 + ci * 1.25;
        const yCtrl1 = baseY + Math.sin(phase) * amp;
        const yCtrl2 = baseY - Math.sin(phase) * amp;
        const pathD = `M -40 ${baseY.toFixed(1)} C ${(w * 0.33).toFixed(1)} ${yCtrl1.toFixed(1)}, ${(w * 0.66).toFixed(1)} ${yCtrl2.toFixed(1)}, ${w + 40} ${baseY.toFixed(1)}`;
        const dashOff = -(localTimeSec * speed);

        streams.push(
          <g key={`coolant_ch_${ci}`}>
            {/* Subtle glass-manifold channel housing */}
            <path d={pathD} fill="none" stroke={secondary} strokeOpacity="0.18" strokeWidth="10" />
            <path d={pathD} fill="none" stroke={primary} strokeOpacity="0.34" strokeWidth="3.2" />
            {/* Moving laminar fluid/photon streaks */}
            <path
              d={pathD}
              fill="none"
              stroke={ci % 2 === 0 ? '#7DD3FC' : '#E0F7FA'}
              strokeOpacity="0.72"
              strokeWidth="2.4"
              strokeDasharray="78 165"
              strokeDashoffset={dashOff.toFixed(1)}
              strokeLinecap="round"
            />
            <path
              d={pathD}
              fill="none"
              stroke={accent}
              strokeOpacity="0.45"
              strokeWidth="1.6"
              strokeDasharray="24 190"
              strokeDashoffset={(dashOff * 1.35 - 90).toFixed(1)}
              strokeLinecap="round"
            />
          </g>
        );
      });

      // Restraint clean specular shimmer band moving gently left -> right across cooling manifold glass
      const sweepX = ((localTimeSec * 0.24) % 1) * (w * 1.35) - w * 0.2;

      return (
        <svg
          width="100%"
          height="100%"
          viewBox={`0 0 ${w} ${h}`}
          style={{ display: 'block', pointerEvents: 'none' }}
        >
          <defs>
            <linearGradient id={`manifold_sweep_${uid}`} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#38BDF8" stopOpacity="0" />
              <stop offset="50%" stopColor="#BAE6FD" stopOpacity="0.09" />
              <stop offset="100%" stopColor="#38BDF8" stopOpacity="0" />
            </linearGradient>
          </defs>
          <polygon
            points={`${sweepX.toFixed(1)},0 ${(sweepX + w * 0.16).toFixed(1)},0 ${(sweepX + w * 0.08).toFixed(1)},${h} ${(sweepX - w * 0.08).toFixed(1)},${h}`}
            fill={`url(#manifold_sweep_${uid})`}
          />
          {streams}
        </svg>
      );
    }

    case 'network_expansion': {
      // Scene 5: Progressive connected enterprise cloud topology (ZERO giant ellipses or scattered squares!)
      // 12 realistic infrastructure nodes illuminate sequentially with drawn routes and traveling data packets.
      const cx = w * 0.5;
      const horizonY = h * 0.34;
      const hubs = [
        { x: cx, y: h * 0.56, tier: 0 }, // Primary regional core
        { x: cx - w * 0.15, y: h * 0.51, tier: 1 },
        { x: cx + w * 0.14, y: h * 0.49, tier: 1 },
        { x: cx - w * 0.04, y: h * 0.69, tier: 1 },
        { x: cx - w * 0.27, y: h * 0.62, tier: 2 },
        { x: cx + w * 0.26, y: h * 0.61, tier: 2 },
        { x: cx - w * 0.20, y: h * 0.42, tier: 2 },
        { x: cx + w * 0.21, y: h * 0.41, tier: 2 },
        { x: cx + w * 0.12, y: h * 0.72, tier: 2 },
        { x: cx - w * 0.36, y: h * 0.50, tier: 3 },
        { x: cx + w * 0.36, y: h * 0.51, tier: 3 },
        { x: cx - w * 0.31, y: h * 0.75, tier: 3 },
      ];

      const routes: Array<[number, number]> = [
        [0, 1], [0, 2], [0, 3],
        [1, 4], [1, 6], [1, 3],
        [2, 5], [2, 7], [2, 8],
        [3, 4], [3, 8],
        [4, 9], [4, 11], [6, 9],
        [5, 10], [7, 10],
        [6, 7], // Trans-regional horizon link
      ];

      // Bridge into Scene 6 center brand axis during final 16%
      const convergeBrand = clamp01((p - 0.84) / 0.16);

      return (
        <svg
          width="100%"
          height="100%"
          viewBox={`0 0 ${w} ${h}`}
          style={{ display: 'block', pointerEvents: 'none' }}
        >
          <defs>
            <linearGradient id={`horizon_atm_${uid}`} x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#0284C7" stopOpacity="0" />
              <stop offset="65%" stopColor={primary} stopOpacity={0.14 * clamp01(0.3 + p * 0.7)} />
              <stop offset="100%" stopColor="#06B6D4" stopOpacity="0" />
            </linearGradient>
          </defs>

          <rect x="0" y={horizonY - 40} width={w} height={h * 0.22} fill={`url(#horizon_atm_${uid})`} />

          {/* Sequential connecting routes with animated packet pulses */}
          {routes.map(([fromIdx, toIdx], ri) => {
            const a = hubs[fromIdx];
            const b = hubs[toIdx];
            const tierStart = Math.max(a.tier, b.tier) * 0.14 + (ri % 3) * 0.04;
            const drawProg = clamp01((p - tierStart) / 0.24);
            if (drawProg <= 0.02) return null;

            const ctrlX = (a.x + b.x) / 2;
            const ctrlY = Math.min(a.y, b.y) - h * 0.045;
            const pathD = `M ${a.x.toFixed(1)} ${a.y.toFixed(1)} Q ${ctrlX.toFixed(1)} ${ctrlY.toFixed(1)} ${b.x.toFixed(1)} ${b.y.toFixed(1)}`;

            return (
              <g key={`route_${ri}`} opacity={drawProg.toFixed(3)}>
                <path d={pathD} fill="none" stroke={primary} strokeOpacity="0.34" strokeWidth="1.8" />
                {drawProg > 0.45 && (
                  <path
                    d={pathD}
                    fill="none"
                    stroke={ri % 4 === 0 ? accent : '#BAE6FD'}
                    strokeWidth="2.4"
                    strokeDasharray="18 96"
                    strokeDashoffset={(-(localTimeSec * (170 + (ri % 3) * 35))).toFixed(1)}
                    strokeLinecap="round"
                  />
                )}
              </g>
            );
          })}

          {/* Crisp precision enterprise hub markers activating sequentially by tier */}
          {hubs.map((hub, hi) => {
            const appear = clamp01((p - hub.tier * 0.15 - (hi % 3) * 0.03) / 0.14);
            if (appear <= 0.02) return null;
            const isCore = hub.tier === 0;
            const r = (isCore ? 8 : hub.tier === 1 ? 5.5 : 4) * appear;
            return (
              <g key={`hub_${hi}`} opacity={appear.toFixed(3)}>
                <circle
                  cx={hub.x.toFixed(1)}
                  cy={hub.y.toFixed(1)}
                  r={(r * 2.2).toFixed(1)}
                  fill="none"
                  stroke={isCore ? accent : primary}
                  strokeOpacity="0.45"
                  strokeWidth="1.4"
                />
                <circle
                  cx={hub.x.toFixed(1)}
                  cy={hub.y.toFixed(1)}
                  r={r.toFixed(1)}
                  fill={isCore ? '#E0F7FA' : '#38BDF8'}
                />
              </g>
            );
          })}

          {/* Closing handoff: upper network vectors draw cleanly toward top-center brand focal axis */}
          {convergeBrand > 0.04 && (
            <g opacity={convergeBrand.toFixed(3)}>
              {hubs.slice(0, 5).map((hub, ci) => (
                <line
                  key={`conv_logo_${ci}`}
                  x1={hub.x.toFixed(1)}
                  y1={hub.y.toFixed(1)}
                  x2={lerp(hub.x, cx, convergeBrand).toFixed(1)}
                  y2={lerp(hub.y, h * 0.34, convergeBrand).toFixed(1)}
                  stroke="#38BDF8"
                  strokeOpacity="0.55"
                  strokeWidth="2"
                />
              ))}
            </g>
          )}
        </svg>
      );
    }

    case 'logo_reveal_stage': {
      // Scene 6: Clean architectural brand reveal framing the transparent official Ghaymah Cloud logo
      // Optical network lines converge smoothly onto brand axis -> restrained rim glow -> symmetrical hairline rule & specular sweep
      const cx = w * 0.5;
      const logoCy = h * 0.33;
      const convergeFade = interpolate(p, [0, 0.22, 0.38], [0.85, 0.45, 0], {
        extrapolateLeft: 'clamp',
        extrapolateRight: 'clamp',
      });
      const convergeProgress = clamp01(p / 0.24);
      const auraReveal = clamp01((p - 0.12) / 0.35);
      const auraBreath = 0.85 + 0.15 * Math.sin(localTimeSec * 1.8);
      const ruleDraw = clamp01((p - 0.24) / 0.28);
      const sweepFrac = clamp01((p - 0.28) / 0.55);
      const sweepX = lerp(-w * 0.2, w * 1.2, sweepFrac);

      const convergeOrigins = [
        [w * 0.08, h * 0.72],
        [w * 0.24, h * 0.85],
        [w * 0.76, h * 0.85],
        [w * 0.92, h * 0.72],
      ];

      return (
        <svg
          width="100%"
          height="100%"
          viewBox={`0 0 ${w} ${h}`}
          style={{ display: 'block', pointerEvents: 'none' }}
        >
          <defs>
            <radialGradient id={`brand_halo_${uid}`} cx="50%" cy="33%" r="32%">
              <stop offset="0%" stopColor={primary} stopOpacity={0.26 * auraReveal * auraBreath} />
              <stop offset="52%" stopColor={secondary} stopOpacity={0.11 * auraReveal * auraBreath} />
              <stop offset="100%" stopColor={primary} stopOpacity="0" />
            </radialGradient>
            <linearGradient id={`brand_sheen_${uid}`} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0" />
              <stop offset="50%" stopColor="#BAE6FD" stopOpacity="0.11" />
              <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
            </linearGradient>
            <linearGradient id={`rule_grad_${uid}`} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor={primary} stopOpacity="0" />
              <stop offset="50%" stopColor="#38BDF8" stopOpacity="0.82" />
              <stop offset="100%" stopColor={accent} stopOpacity="0" />
            </linearGradient>
          </defs>

          {/* Subtle optical studio halo behind official transparent logo */}
          <ellipse cx={cx} cy={logoCy} rx={w * 0.28} ry={h * 0.24} fill={`url(#brand_halo_${uid})`} />

          {/* Clean bridge lines converging into brand mark axis during opening 1.6s */}
          {convergeFade > 0.02 &&
            convergeOrigins.map(([ox, oy], idx) => (
              <line
                key={`br_conv_${idx}`}
                x1={lerp(ox, cx, convergeProgress * 0.55).toFixed(1)}
                y1={lerp(oy, logoCy, convergeProgress * 0.55).toFixed(1)}
                x2={lerp(ox, cx, convergeProgress).toFixed(1)}
                y2={lerp(oy, logoCy, convergeProgress).toFixed(1)}
                stroke={idx % 2 === 0 ? primary : accent}
                strokeWidth="2"
                strokeLinecap="round"
                opacity={convergeFade.toFixed(3)}
              />
            ))}

          {/* Symmetrical hairline divider beneath brand reveal */}
          {ruleDraw > 0.02 && (
            <line
              x1={(cx - w * 0.16 * ruleDraw).toFixed(1)}
              y1={(h * 0.49).toFixed(1)}
              x2={(cx + w * 0.16 * ruleDraw).toFixed(1)}
              y2={(h * 0.49).toFixed(1)}
              stroke={`url(#rule_grad_${uid})`}
              strokeWidth="2"
            />
          )}

          {/* Controlled diagonal architectural light sheen */}
          {sweepFrac > 0.02 && sweepFrac < 0.98 && (
            <polygon
              points={`${sweepX.toFixed(1)},0 ${(sweepX + w * 0.14).toFixed(1)},0 ${(sweepX + w * 0.04).toFixed(1)},${h} ${(sweepX - w * 0.10).toFixed(1)},${h}`}
              fill={`url(#brand_sheen_${uid})`}
            />
          )}
        </svg>
      );
    }

    case 'kinetic_underline_sweep': {
      // Clean hairline enterprise accent rule beneath centered headline/CTA (NO floating glowing dot!)
      const barW = Math.round(w * 0.24);
      const cx = Math.round(w * 0.5);
      const barY = Math.round(h * 0.72);
      const delayFrac = Math.min(0.45, Math.max(0, Number(fxConfig.delaySec ?? 1.4) / Math.max(1, safeTotal / safeFps)));
      const drawProgress = clamp01((p - delayFrac) / 0.24);

      return (
        <svg
          width="100%"
          height="100%"
          viewBox={`0 0 ${w} ${h}`}
          style={{ display: 'block', pointerEvents: 'none' }}
        >
          <defs>
            <linearGradient id={`cta_rule_${uid}`} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor={primary} stopOpacity="0" />
              <stop offset="50%" stopColor={accent} stopOpacity="0.9" />
              <stop offset="100%" stopColor={primary} stopOpacity="0" />
            </linearGradient>
          </defs>
          {drawProgress > 0.02 && (
            <line
              x1={(cx - (barW * 0.5 * drawProgress)).toFixed(1)}
              y1={barY}
              x2={(cx + (barW * 0.5 * drawProgress)).toFixed(1)}
              y2={barY}
              stroke={`url(#cta_rule_${uid})`}
              strokeWidth="2.5"
              strokeLinecap="round"
            />
          )}
        </svg>
      );
    }

    case 'volumetric_light_rays': {
      // Restrained cold architectural overhead light cone (zero bright horizontal flare bars)
      const sway = Math.sin(localTimeSec * 0.55) * (w * 0.025);
      const breathe = 0.75 + 0.25 * Math.sin(localTimeSec * 1.2);

      return (
        <svg
          width="100%"
          height="100%"
          viewBox={`0 0 ${w} ${h}`}
          style={{ display: 'block', pointerEvents: 'none' }}
        >
          <defs>
            <linearGradient id={`ray_${uid}`} x1="0%" y1="0%" x2="15%" y2="100%">
              <stop offset="0%" stopColor="#BAE6FD" stopOpacity={0.14 * breathe * intensity} />
              <stop offset="60%" stopColor={primary} stopOpacity={0.05 * breathe * intensity} />
              <stop offset="100%" stopColor={primary} stopOpacity="0" />
            </linearGradient>
          </defs>
          {[0.32, 0.50, 0.68].map((rxFrac, idx) => {
            const topX = w * rxFrac + sway * (idx % 2 === 0 ? 1 : -0.7);
            const rayW = w * 0.08;
            return (
              <polygon
                key={`ray_${idx}`}
                points={`${topX.toFixed(1)},0 ${(topX + rayW).toFixed(1)},0 ${(topX + rayW * 2.1).toFixed(1)},${h} ${(topX - rayW * 0.5).toFixed(1)},${h}`}
                fill={`url(#ray_${uid})`}
              />
            );
          })}
        </svg>
      );
    }

    case 'particle_field': {
      // Ultra-restrained faint drifting micro dust motes (strictly subtle, never confetti)
      const count = Math.min(12, Math.max(6, Number(fxConfig.count || 10)));
      const elements: React.ReactNode[] = [];
      for (let i = 0; i < count; i++) {
        const bx = pseudo01(i, 1);
        const by = (pseudo01(i, 2) - (localTimeSec * 0.06) + 10) % 1;
        const xFrac = bx + Math.sin(localTimeSec * 0.9 + i) * 0.012;
        const alpha = Math.sin(clamp01(by) * Math.PI) * 0.24;
        elements.push(
          <circle
            key={`mote_${i}`}
            cx={(xFrac * w).toFixed(1)}
            cy={(by * h).toFixed(1)}
            r="1.6"
            fill={primary}
            opacity={alpha.toFixed(3)}
          />
        );
      }
      return (
        <svg
          width="100%"
          height="100%"
          viewBox={`0 0 ${w} ${h}`}
          style={{ display: 'block', pointerEvents: 'none' }}
        >
          {elements}
        </svg>
      );
    }

    default:
      return null;
  }
};
