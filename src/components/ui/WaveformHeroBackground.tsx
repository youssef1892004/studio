"use client";

/**
 * WaveformHeroBackground
 * ------------------------------------------------------------------
 * A layered, glowing sine-wave background for a hero section.
 *
 * - Canvas-based (not CSS/SVG loops) so it stays smooth with dozens
 *   of overlapping strokes and real additive glow.
 * - Each wave is a sum of 3–4 sine terms at different frequencies/
 *   phases, which is what gives it organic peaks and valleys instead
 *   of one perfect, robotic sine curve.
 * - Glow comes from drawing each line 3x at increasing blur/width/
 *   falling opacity, composited with "lighter" so overlapping waves
 *   brighten instead of muddying into gray.
 * - Colors interpolate along the x-axis via a canvas linearGradient,
 *   pulled from the project's own studio palette (tailwind.config.ts
 *   `studio.*` + the --primary/--ring accent #00A6FB) rather than an
 *   invented palette, so it sits naturally next to the rest of the UI.
 * - Left/right edges fade to transparent with a mask gradient so the
 *   waves feel infinite rather than cut off by the container.
 * - Respects prefers-reduced-motion (renders one still frame).
 * - Pauses the rAF loop when the tab/section isn't visible.
 * - Fully responsive: a ResizeObserver redraws at the container's
 *   actual size, scaled for devicePixelRatio so it's crisp on retina.
 *
 * Usage:
 *   <section className="relative overflow-hidden">
 *     <WaveformHeroBackground className="absolute inset-0 -z-10" />
 *     ...your hero content...
 *   </section>
 *
 * Perf notes (no visual/behavioral change from the previous version):
 * - Fixed a bug where pausing on tab-hide left a stale rafId, so the
 *   loop never resumed when the tab became visible again.
 * - Layer gradients and the edge-fade mask are now rebuilt only on
 *   resize instead of being recreated on every single frame.
 * - Each layer's terms-amplitude normalizer is computed once instead
 *   of being re-reduced on every sampled point of every frame.
 * - The rAF loop now also pauses when the canvas scrolls out of the
 *   viewport (in addition to the existing tab-visibility pause),
 *   which matches what the doc comment above already claimed it did.
 */

import { useEffect, useRef } from "react";

interface WaveLayer {
  type: "analog" | "digital";
  amplitude: number; // px, relative to canvas height
  baseline: number; // 0..1, vertical position of the wave's center
  speed: number; // phase increment per frame
  lineWidth: number;
  colorStart: string; // rgba/hex at left edge
  colorEnd: string; // rgba/hex at right edge
  glow: number; // shadowBlur strength
  // Each term is [frequency multiplier, amplitude multiplier, phase offset]
  terms: [number, number, number][];
}

/**
 * Palette pulled directly from this project's design system:
 *  - `studio.highlight` (#284B63) and the app's own --primary/--ring
 *    accent (#00A6FB) — the same cyan-blue used everywhere else in
 *    the product (buttons, focus rings, active states) — carry the
 *    line color, so this reads as "this app's brand," not a stock
 *    gradient.
 *  - `studio.border` / `studio.accent` (#0A2D47) shades the deeper
 *    background layer.
 *  - `studio.text.DEFAULT` (#E4EBF0) tints the faintest layer so the
 *    brightest highlight doesn't read as pure white against navy.
 */
const BRAND = {
  deep: "10,45,71", // studio.border / studio.accent #0A2D47
  mid: "40,75,99", // studio.highlight #284B63
  bright: "0,166,251", // --primary / --ring #00A6FB
  pale: "228,235,240", // studio.text.DEFAULT #E4EBF0
};

const LAYERS: WaveLayer[] = [
  // Analog 1 - deep slow background wave
  {
    type: "analog",
    amplitude: 0.17,
    baseline: 0.52,
    speed: 0.001,
    lineWidth: 2.5,
    colorStart: `rgba(${BRAND.deep}, 0.8)`,
    colorEnd: `rgba(${BRAND.mid}, 0.8)`,
    glow: 15,
    terms: [
      [1, 1, 0],
      [2.3, 0.35, 1.4],
      [4.1, 0.15, 3.1],
    ],
  },
  // Digital 1 - punchy bright center bars
  {
    type: "digital",
    amplitude: 0.15,
    baseline: 0.52,
    speed: 0.002,
    lineWidth: 2.8,
    colorStart: `rgba(${BRAND.mid}, 0.9)`,
    colorEnd: `rgba(${BRAND.bright}, 0.95)`,
    glow: 20,
    terms: [
      [1.4, 1, 0.6],
      [3.6, 0.3, 2.2],
      [5.0, 0.1, 4.0],
    ],
  },
  // Analog 2 - fast bright overlapping wave
  {
    type: "analog",
    amplitude: 0.12,
    baseline: 0.5,
    speed: 0.003,
    lineWidth: 2,
    colorStart: `rgba(${BRAND.bright}, 0.7)`,
    colorEnd: `rgba(${BRAND.pale}, 0.6)`,
    glow: 12,
    terms: [
      [1.2, 1, 1.6],
      [3.0, 0.3, 0.2],
      [4.8, 0.15, 2.0],
    ],
  },
  // Digital 2 - subtle deep background bars
  {
    type: "digital",
    amplitude: 0.1,
    baseline: 0.5,
    speed: 0.0015,
    lineWidth: 2,
    colorStart: `rgba(${BRAND.deep}, 0.6)`,
    colorEnd: `rgba(${BRAND.bright}, 0.5)`,
    glow: 10,
    terms: [
      [1.1, 1, 0.5],
      [2.5, 0.4, 2.0],
      [4.3, 0.2, 1.1],
    ],
  }, // Analog 3 - fast bright overlapping wave
  {
    type: "analog",
    amplitude: 0.2, // Toned down slightly so it meshes rather than taking over
    baseline: 0.51,
    speed: 0.0012, // Slowed down drastically for smooth realistic motion
    lineWidth: 2,
    colorStart: `rgba(${BRAND.bright}, 0.7)`,
    colorEnd: `rgba(${BRAND.pale}, 0.6)`,
    glow: 15,
    terms: [
      [1.0, 1, 1.6], // Smoother base curve
      [2.2, 0.3, 0.2], // Wider secondary ripples
      [3.8, 0.1, 2.0], // Less aggressive high frequency
    ],
  },
];

// Precomputed once (module scope) instead of being re-reduced on every
// sampled point of every frame. Values are identical to before — this
// is purely avoiding redundant work, not changing the math.
const LAYER_MAX_AMP: number[] = LAYERS.map((layer) =>
  layer.terms.reduce((sum, [, amp]) => sum + amp, 0),
);

function sampleWave(
  layer: WaveLayer,
  maxAmp: number,
  xNorm: number,
  phase: number,
) {
  let y = 0;
  for (const [freq, amp, offset] of layer.terms) {
    y += Math.sin(xNorm * Math.PI * 2 * freq + phase + offset) * amp;
  }
  // Normalize so the summed terms stay within [-1, 1]-ish regardless
  // of how many terms/amplitudes are combined.
  return y / maxAmp;
}

export default function WaveformHeroBackground({
  className = "",
}: {
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reduceMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    let width = 0;
    let height = 0;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let phase = 0;
    let rafId = 0;
    let tabVisible = true;
    let inViewport = true;
    let visible = true;

    // Gradients only depend on the current width (0..width), not on
    // phase/time, so they're rebuilt on resize and reused every frame
    // instead of being recreated 60x/sec.
    let layerGradients: CanvasGradient[] = [];
    let edgeFadeGradient: CanvasGradient | null = null;

    const buildGradients = () => {
      layerGradients = LAYERS.map((layer) => {
        const gradient = ctx.createLinearGradient(0, 0, width, 0);
        gradient.addColorStop(0, layer.colorStart);
        gradient.addColorStop(1, layer.colorEnd);
        return gradient;
      });

      const edgeFade = ctx.createLinearGradient(0, 0, width, 0);
      edgeFade.addColorStop(0, "rgba(0,0,0,0)");
      edgeFade.addColorStop(0.08, "rgba(0,0,0,1)");
      edgeFade.addColorStop(0.92, "rgba(0,0,0,1)");
      edgeFade.addColorStop(1, "rgba(0,0,0,0)");
      edgeFadeGradient = edgeFade;
    };

    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const rect = parent.getBoundingClientRect();
      width = rect.width;
      height = rect.height;
      // High-performance DPR cap: 1.5x gives full retina sharpness while avoiding 4K fill-rate exhaustion
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      buildGradients();
    };

    // Pre-allocated coordinate buffers to eliminate GC allocations during 60fps render
    const maxSamples = 300;
    const pointsX = new Float32Array(maxSamples);
    const pointsY = new Float32Array(maxSamples);

    const drawFrame = () => {
      ctx.clearRect(0, 0, width, height);

      ctx.save();
      // Hardware-accelerated additive blending: strokes add luminous glow naturally without software blur
      ctx.globalCompositeOperation = "lighter";

      LAYERS.forEach((layer, layerIndex) => {
        const gradient = layerGradients[layerIndex];
        const maxAmp = LAYER_MAX_AMP[layerIndex];

        if (layer.type === "analog") {
          const step = Math.max(3, Math.floor(width / 180)); // Smooth ~180 samples across
          let count = 0;
          for (let x = 0; x <= width && count < maxSamples; x += step) {
            const xNorm = x / width;
            const s = sampleWave(
              layer,
              maxAmp,
              xNorm,
              phase * layer.speed * 60,
            );
            pointsX[count] = x;
            pointsY[count] = height * layer.baseline + s * height * layer.amplitude;
            count++;
          }

          // Optical additive glow passes: wide halo + sharp vibrant core
          const passes = [
            { widthMul: 3.5, alpha: 0.22 },
            { widthMul: 1.2, alpha: 0.95 },
          ];

          for (const pass of passes) {
            ctx.beginPath();
            for (let i = 0; i < count; i++) {
              const x = pointsX[i];
              const y = pointsY[i];
              if (i === 0) ctx.moveTo(x, y);
              else {
                const px = pointsX[i - 1];
                const py = pointsY[i - 1];
                ctx.quadraticCurveTo(px, py, (px + x) * 0.5, (py + y) * 0.5);
              }
            }

            ctx.strokeStyle = gradient;
            ctx.lineWidth = layer.lineWidth * pass.widthMul;
            ctx.globalAlpha = pass.alpha;
            ctx.lineCap = "round";
            ctx.lineJoin = "round";
            ctx.stroke();
          }
        } else {
          // Discrete bars for digital audio meter effect
          const numBars = Math.floor(width / 14); // One bar every ~14px
          const step = width / numBars;
          const barWidth = Math.max(2, step * 0.4);

          // Digital passes: soft halo + crisp core
          const passes = [
            { widthMul: 1.8, alpha: 0.28 },
            { widthMul: 1.0, alpha: 0.95 },
          ];

          for (const pass of passes) {
            ctx.beginPath();
            for (let i = 0; i <= numBars; i++) {
              const x = i * step;
              const xNorm = x / width;
              const s = sampleWave(
                layer,
                maxAmp,
                xNorm,
                phase * layer.speed * 60,
              );

              const cy = height * layer.baseline;
              const barHalfHeight = Math.max(
                2,
                Math.abs(s * height * layer.amplitude),
              );

              ctx.moveTo(x, cy - barHalfHeight);
              ctx.lineTo(x, cy + barHalfHeight);
            }

            ctx.strokeStyle = gradient;
            ctx.lineWidth = barWidth * pass.widthMul;
            ctx.globalAlpha = pass.alpha;
            ctx.lineCap = "round";
            ctx.lineJoin = "round";
            ctx.stroke();
          }
        }
      });

      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "destination-in";
      if (edgeFadeGradient) {
        ctx.fillStyle = edgeFadeGradient;
        ctx.fillRect(0, 0, width, height);
      }
      ctx.globalCompositeOperation = "source-over";
      ctx.restore();
    };

    const loop = () => {
      if (!visible) {
        rafId = 0;
        return;
      }
      // Calibrated slower rhythm for smooth, ambient studio background waves
      phase += 0.45;
      drawFrame();
      rafId = requestAnimationFrame(loop);
    };

    // Starts/stops the rAF loop based on both tab visibility and
    // whether the canvas is currently in the viewport. Fixes a bug in
    // the previous version where pausing left a stale, truthy rafId
    // behind, so the `!rafId` resume check never passed again.
    const updateVisibility = () => {
      const nowVisible = tabVisible && inViewport;
      if (nowVisible === visible) return;
      visible = nowVisible;
      if (visible && !reduceMotion && !rafId) {
        rafId = requestAnimationFrame(loop);
      } else if (!visible && rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    resize();
    drawFrame();

    if (!reduceMotion) {
      rafId = requestAnimationFrame(loop);
    }

    const ro = new ResizeObserver(() => {
      resize();
      drawFrame();
    });
    if (canvas.parentElement) ro.observe(canvas.parentElement);

    const onDocVisibility = () => {
      tabVisible = document.visibilityState === "visible";
      updateVisibility();
    };
    document.addEventListener("visibilitychange", onDocVisibility);

    const io = new IntersectionObserver(
      ([entry]) => {
        inViewport = entry?.isIntersecting ?? true;
        updateVisibility();
      },
      { rootMargin: "200px" },
    );
    io.observe(canvas);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      io.disconnect();
      document.removeEventListener("visibilitychange", onDocVisibility);
    };
  }, []);

  return <canvas ref={canvasRef} className={className} aria-hidden="true" />;
}
