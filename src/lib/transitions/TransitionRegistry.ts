import {
  TransitionCategory,
  TransitionTemplate,
  TransitionDirection,
} from './transition-registry.types';
import { TransitionRenderer } from './TransitionRenderer';

export class TransitionRegistry {
  private static templates: Map<string, TransitionTemplate> = new Map();
  private static initialized: boolean = false;

  public static initialize(): void {
    if (this.initialized) return;

    // --- A. Basic Transitions ---
    this.register({
      id: 'hard_cut',
      name: 'Hard Cut',
      category: 'basic',
      description: 'Instantaneous clean cut at the boundary midpoint.',
      duration: 0.15,
      defaultParameters: {},
      supportedParameters: [],
      rendererType: 'canvas_2d',
      render: (ctx) => TransitionRenderer.hardCut(ctx),
    });

    this.register({
      id: 'cross_dissolve',
      name: 'Cross Dissolve',
      category: 'basic',
      description: 'Smooth, standard crossfade blend between adjacent clips.',
      duration: 0.5,
      defaultParameters: {},
      supportedParameters: [],
      rendererType: 'canvas_2d',
      render: (ctx) => TransitionRenderer.crossDissolve(ctx),
    });

    this.register({
      id: 'fade_black',
      name: 'Fade Through Black',
      category: 'basic',
      description: 'Fades outgoing clip to deep black, then emerges into incoming clip.',
      duration: 0.6,
      defaultParameters: {},
      supportedParameters: [],
      rendererType: 'canvas_2d',
      render: (ctx) => TransitionRenderer.fadeThroughBlack(ctx),
    });

    this.register({
      id: 'fade_white',
      name: 'Fade Through White',
      category: 'basic',
      description: 'Fades outgoing clip to clean white, then emerges into incoming clip.',
      duration: 0.5,
      defaultParameters: {},
      supportedParameters: [],
      rendererType: 'canvas_2d',
      render: (ctx) => TransitionRenderer.fadeThroughWhite(ctx),
    });

    this.register({
      id: 'dip_to_color',
      name: 'Dip to Color',
      category: 'basic',
      description: 'Dips the cut through a user-specified solid theme color.',
      duration: 0.6,
      defaultParameters: { color: '#000000' },
      supportedParameters: ['color'],
      parametersSchema: [
        {
          id: 'color',
          name: 'Dip Color',
          type: 'color',
          defaultValue: '#000000',
          description: 'Solid color to dip through at transition center.',
        },
      ],
      rendererType: 'canvas_2d',
      render: (ctx) => TransitionRenderer.dipToColor(ctx),
    });

    this.register({
      id: 'blur_dissolve',
      name: 'Blur Dissolve',
      category: 'basic',
      description: 'Crossfade with a dynamic optical defocus at the edit midpoint.',
      duration: 0.5,
      defaultParameters: { blurAmount: 16 },
      supportedParameters: ['blurAmount'],
      parametersSchema: [
        {
          id: 'blurAmount',
          name: 'Blur Amount',
          type: 'number',
          defaultValue: 16,
          min: 4,
          max: 40,
          step: 2,
          description: 'Maximum blur radius (px) at transition peak.',
        },
      ],
      rendererType: 'canvas_2d',
      render: (ctx) => TransitionRenderer.blurDissolve(ctx),
    });

    this.register({
      id: 'smooth_opacity',
      name: 'Smooth Opacity Blend',
      category: 'basic',
      description: 'S-curve cubic opacity crossfade for subtle scene changes.',
      duration: 0.5,
      defaultParameters: {},
      supportedParameters: [],
      rendererType: 'canvas_2d',
      render: (ctx) => TransitionRenderer.smoothOpacityBlend(ctx),
    });

    // --- B. Movement Transitions ---
    const movementConfigs: { id: string; name: string; dir: TransitionDirection; type: 'push' | 'slide' | 'reveal' }[] = [
      { id: 'push_left', name: 'Push Left', dir: 'left', type: 'push' },
      { id: 'push_right', name: 'Push Right', dir: 'right', type: 'push' },
      { id: 'push_up', name: 'Push Up', dir: 'up', type: 'push' },
      { id: 'push_down', name: 'Push Down', dir: 'down', type: 'push' },
      { id: 'slide_left', name: 'Slide Left', dir: 'left', type: 'slide' },
      { id: 'slide_right', name: 'Slide Right', dir: 'right', type: 'slide' },
      { id: 'slide_up', name: 'Slide Up', dir: 'up', type: 'slide' },
      { id: 'slide_down', name: 'Slide Down', dir: 'down', type: 'slide' },
      { id: 'reveal_left', name: 'Reveal Left', dir: 'left', type: 'reveal' },
      { id: 'reveal_right', name: 'Reveal Right', dir: 'right', type: 'reveal' },
    ];

    for (const mov of movementConfigs) {
      this.register({
        id: mov.id,
        name: mov.name,
        category: 'movement',
        description: `${mov.name} dynamic track transition.`,
        duration: 0.45,
        supportedDirections: [mov.dir],
        defaultParameters: { direction: mov.dir },
        supportedParameters: ['direction'],
        rendererType: 'canvas_2d',
        render: (ctx) => {
          if (mov.type === 'push') {
            TransitionRenderer.push({ ...ctx, direction: mov.dir });
          } else if (mov.type === 'slide') {
            TransitionRenderer.slide({ ...ctx, direction: mov.dir });
          } else {
            TransitionRenderer.reveal({ ...ctx, direction: mov.dir });
          }
        },
      });
    }

    this.register({
      id: 'whip_pan_left',
      name: 'Whip Pan Left',
      category: 'movement',
      description: 'High-speed camera pan left with directional motion blur.',
      duration: 0.35,
      supportedDirections: ['left'],
      defaultParameters: { blurAmount: 20 },
      supportedParameters: ['blurAmount'],
      rendererType: 'canvas_2d',
      render: (ctx) => TransitionRenderer.whipPan({ ...ctx, direction: 'left' }),
    });

    this.register({
      id: 'whip_pan_right',
      name: 'Whip Pan Right',
      category: 'movement',
      description: 'High-speed camera pan right with directional motion blur.',
      duration: 0.35,
      supportedDirections: ['right'],
      defaultParameters: { blurAmount: 20 },
      supportedParameters: ['blurAmount'],
      rendererType: 'canvas_2d',
      render: (ctx) => TransitionRenderer.whipPan({ ...ctx, direction: 'right' }),
    });

    // --- C. Zoom Transitions ---
    this.register({
      id: 'zoom_in',
      name: 'Zoom In',
      category: 'zoom',
      description: 'Scales incoming clip dynamically from the center outward.',
      duration: 0.5,
      defaultParameters: {},
      supportedParameters: [],
      rendererType: 'canvas_2d',
      render: (ctx) => TransitionRenderer.zoomIn(ctx),
    });

    this.register({
      id: 'zoom_out',
      name: 'Zoom Out',
      category: 'zoom',
      description: 'Scales outgoing clip downward into center to reveal incoming clip.',
      duration: 0.5,
      defaultParameters: {},
      supportedParameters: [],
      rendererType: 'canvas_2d',
      render: (ctx) => TransitionRenderer.zoomOut(ctx),
    });

    this.register({
      id: 'zoom_through',
      name: 'Zoom Through',
      category: 'zoom',
      description: 'Dives forward through the outgoing frame into the incoming scene.',
      duration: 0.55,
      defaultParameters: {},
      supportedParameters: [],
      rendererType: 'canvas_2d',
      render: (ctx) => TransitionRenderer.zoomThrough(ctx),
    });

    this.register({
      id: 'smooth_scale',
      name: 'Smooth Scale Transition',
      category: 'zoom',
      description: 'Elastic zoom transition maintaining visual momentum across clips.',
      duration: 0.5,
      defaultParameters: {},
      supportedParameters: [],
      rendererType: 'canvas_2d',
      render: (ctx) => TransitionRenderer.smoothScale(ctx),
    });

    this.register({
      id: 'zoom_blur',
      name: 'Zoom Blur',
      category: 'zoom',
      description: 'Radial focal blur spike synchronized with scale punch.',
      duration: 0.45,
      defaultParameters: { blurAmount: 18 },
      supportedParameters: ['blurAmount'],
      parametersSchema: [
        {
          id: 'blurAmount',
          name: 'Blur Peak',
          type: 'number',
          defaultValue: 18,
          min: 6,
          max: 35,
          step: 1,
        },
      ],
      rendererType: 'canvas_2d',
      render: (ctx) => TransitionRenderer.zoomBlur(ctx),
    });

    this.register({
      id: 'center_zoom',
      name: 'Center Zoom',
      category: 'zoom',
      description: 'Continuous center camera rush through the edit boundary.',
      duration: 0.5,
      defaultParameters: {},
      supportedParameters: [],
      rendererType: 'canvas_2d',
      render: (ctx) => TransitionRenderer.centerZoom(ctx),
    });

    // --- D. Cinematic Transitions ---
    this.register({
      id: 'cinematic_dissolve',
      name: 'Cinematic Dissolve',
      category: 'cinematic',
      description: 'Film-grade contrast-weighted crossfade with smooth shadow preservation.',
      duration: 0.65,
      defaultParameters: {},
      supportedParameters: [],
      rendererType: 'canvas_2d',
      render: (ctx) => TransitionRenderer.cinematicDissolve(ctx),
    });

    this.register({
      id: 'soft_blur',
      name: 'Soft Blur',
      category: 'cinematic',
      description: 'Cinematic rack-focus lens blur across the cut.',
      duration: 0.6,
      defaultParameters: { blurAmount: 22 },
      supportedParameters: ['blurAmount'],
      rendererType: 'canvas_2d',
      render: (ctx) => TransitionRenderer.softBlur(ctx),
    });

    this.register({
      id: 'film_fade',
      name: 'Film Fade',
      category: 'cinematic',
      description: 'Classic analog film emulsion dip with warm halation.',
      duration: 0.65,
      defaultParameters: {},
      supportedParameters: [],
      rendererType: 'canvas_2d',
      render: (ctx) => TransitionRenderer.filmFade(ctx),
    });

    this.register({
      id: 'light_leak',
      name: 'Light Leak',
      category: 'cinematic',
      description: 'Organic golden optical light flare overlay washed across the cut.',
      duration: 0.55,
      defaultParameters: { intensity: 0.85 },
      supportedParameters: ['intensity'],
      parametersSchema: [
        {
          id: 'intensity',
          name: 'Leak Intensity',
          type: 'number',
          defaultValue: 0.85,
          min: 0.2,
          max: 1.0,
          step: 0.05,
        },
      ],
      rendererType: 'canvas_2d',
      render: (ctx) => TransitionRenderer.lightLeak(ctx),
    });

    this.register({
      id: 'film_burn',
      name: 'Film Burn',
      category: 'cinematic',
      description: 'Overexposed film gate burn flash with incandescent edge glow.',
      duration: 0.45,
      defaultParameters: { intensity: 0.9 },
      supportedParameters: ['intensity'],
      rendererType: 'canvas_2d',
      render: (ctx) => TransitionRenderer.filmBurn(ctx),
    });

    this.register({
      id: 'iris_open',
      name: 'Iris Open',
      category: 'cinematic',
      description: 'Expanding circular lens iris reveal.',
      duration: 0.6,
      defaultParameters: {},
      supportedParameters: [],
      rendererType: 'canvas_2d',
      render: (ctx) => TransitionRenderer.irisOpen(ctx),
    });

    this.register({
      id: 'iris_close',
      name: 'Iris Close',
      category: 'cinematic',
      description: 'Contracting circular lens iris transition.',
      duration: 0.6,
      defaultParameters: {},
      supportedParameters: [],
      rendererType: 'canvas_2d',
      render: (ctx) => TransitionRenderer.irisClose(ctx),
    });

    // --- E. Light & Flash Transitions ---
    this.register({
      id: 'white_flash',
      name: 'White Flash',
      category: 'light',
      description: 'Energetic high-exposure pure white flash cut.',
      duration: 0.25,
      defaultParameters: { intensity: 1.0 },
      supportedParameters: ['intensity'],
      rendererType: 'canvas_2d',
      render: (ctx) => TransitionRenderer.whiteFlash(ctx),
    });

    this.register({
      id: 'soft_flash',
      name: 'Soft Flash',
      category: 'light',
      description: 'Gentle luminous exposure bloom over the boundary.',
      duration: 0.4,
      defaultParameters: { intensity: 0.65 },
      supportedParameters: ['intensity'],
      rendererType: 'canvas_2d',
      render: (ctx) => TransitionRenderer.softFlash(ctx),
    });

    this.register({
      id: 'exposure_flash',
      name: 'Exposure Flash',
      category: 'light',
      description: 'High-key exposure overblast with warm highlights.',
      duration: 0.35,
      defaultParameters: { intensity: 0.9 },
      supportedParameters: ['intensity'],
      rendererType: 'canvas_2d',
      render: (ctx) => TransitionRenderer.exposureFlash(ctx),
    });

    this.register({
      id: 'brightness_dip',
      name: 'Brightness Dip',
      category: 'light',
      description: 'Subtle highlight surge across the cut.',
      duration: 0.45,
      defaultParameters: { intensity: 0.5 },
      supportedParameters: ['intensity'],
      rendererType: 'canvas_2d',
      render: (ctx) => TransitionRenderer.brightnessDip(ctx),
    });

    this.register({
      id: 'color_flash',
      name: 'Color Flash',
      category: 'light',
      description: 'Vibrant stylized color flash wash across the cut.',
      duration: 0.3,
      defaultParameters: { color: '#3b82f6', intensity: 0.85 },
      supportedParameters: ['color', 'intensity'],
      parametersSchema: [
        {
          id: 'color',
          name: 'Flash Color',
          type: 'color',
          defaultValue: '#3b82f6',
        },
        {
          id: 'intensity',
          name: 'Intensity',
          type: 'number',
          defaultValue: 0.85,
          min: 0.2,
          max: 1.0,
          step: 0.05,
        },
      ],
      rendererType: 'canvas_2d',
      render: (ctx) => TransitionRenderer.colorFlash(ctx),
    });

    // --- F. Glitch & Digital Transitions ---
    this.register({
      id: 'digital_glitch',
      name: 'Digital Glitch',
      category: 'glitch',
      description: 'Random digital frame slicing and displacement bands.',
      duration: 0.35,
      defaultParameters: { intensity: 1.0 },
      supportedParameters: ['intensity'],
      rendererType: 'canvas_2d',
      render: (ctx) => TransitionRenderer.digitalGlitch(ctx),
    });

    this.register({
      id: 'rgb_split',
      name: 'RGB Split',
      category: 'glitch',
      description: 'Chromatic aberration separation of red and cyan color channels.',
      duration: 0.35,
      defaultParameters: { intensity: 1.0 },
      supportedParameters: ['intensity'],
      rendererType: 'canvas_2d',
      render: (ctx) => TransitionRenderer.rgbSplit(ctx),
    });

    this.register({
      id: 'horizontal_glitch',
      name: 'Horizontal Glitch',
      category: 'glitch',
      description: 'High-frequency horizontal scanline interference.',
      duration: 0.3,
      defaultParameters: { intensity: 1.0 },
      supportedParameters: ['intensity'],
      rendererType: 'canvas_2d',
      render: (ctx) => TransitionRenderer.horizontalGlitch(ctx),
    });

    this.register({
      id: 'pixel_dissolve',
      name: 'Pixel Dissolve',
      category: 'glitch',
      description: 'Pixelated block dissolve with dynamic resolution stepdown.',
      duration: 0.45,
      defaultParameters: { pixelSize: 24 },
      supportedParameters: ['pixelSize'],
      parametersSchema: [
        {
          id: 'pixelSize',
          name: 'Mosaic Block Size',
          type: 'number',
          defaultValue: 24,
          min: 8,
          max: 64,
          step: 4,
        },
      ],
      rendererType: 'canvas_2d',
      render: (ctx) => TransitionRenderer.pixelDissolve(ctx),
    });

    this.register({
      id: 'signal_distortion',
      name: 'Signal Distortion',
      category: 'glitch',
      description: 'CRT/VCR analog signal scan roll and noise bar.',
      duration: 0.4,
      defaultParameters: { intensity: 1.0 },
      supportedParameters: ['intensity'],
      rendererType: 'canvas_2d',
      render: (ctx) => TransitionRenderer.signalDistortion(ctx),
    });

    // --- G. Creative & Shape Transitions ---
    this.register({
      id: 'circular_wipe',
      name: 'Circular Wipe',
      category: 'creative',
      description: 'Radial circular iris mask sweep from center.',
      duration: 0.5,
      defaultParameters: {},
      supportedParameters: [],
      rendererType: 'canvas_2d',
      render: (ctx) => TransitionRenderer.circularWipe(ctx),
    });

    this.register({
      id: 'diagonal_wipe',
      name: 'Diagonal Wipe',
      category: 'creative',
      description: '45-degree angle diagonal split reveal.',
      duration: 0.5,
      defaultParameters: {},
      supportedParameters: [],
      rendererType: 'canvas_2d',
      render: (ctx) => TransitionRenderer.diagonalWipe(ctx),
    });

    this.register({
      id: 'radial_reveal',
      name: 'Radial Reveal',
      category: 'creative',
      description: 'Clockwise rotational fan blade sweep reveal.',
      duration: 0.55,
      defaultParameters: {},
      supportedParameters: [],
      rendererType: 'canvas_2d',
      render: (ctx) => TransitionRenderer.radialReveal(ctx),
    });

    this.register({
      id: 'geometric_wipe',
      name: 'Geometric Wipe',
      category: 'creative',
      description: 'Expanding diamond shape reveal from center.',
      duration: 0.5,
      defaultParameters: {},
      supportedParameters: [],
      rendererType: 'canvas_2d',
      render: (ctx) => TransitionRenderer.geometricWipe(ctx),
    });

    this.register({
      id: 'soft_mask_reveal',
      name: 'Soft Mask Reveal',
      category: 'creative',
      description: 'Linear horizontal mask curtain reveal.',
      duration: 0.5,
      defaultParameters: {},
      supportedParameters: [],
      rendererType: 'canvas_2d',
      render: (ctx) => TransitionRenderer.softMaskReveal(ctx),
    });

    this.initialized = true;
  }

  public static register(template: TransitionTemplate): void {
    this.templates.set(template.id, template);
  }

  public static get(id: string): TransitionTemplate | undefined {
    this.ensureInitialized();
    return this.templates.get(id);
  }

  public static getAll(): TransitionTemplate[] {
    this.ensureInitialized();
    return Array.from(this.templates.values());
  }

  public static getByCategory(category: TransitionCategory): TransitionTemplate[] {
    this.ensureInitialized();
    return Array.from(this.templates.values()).filter((t) => t.category === category);
  }

  public static getCategories(): { id: TransitionCategory; label: string }[] {
    return [
      { id: 'basic', label: 'Basic' },
      { id: 'cinematic', label: 'Cinematic' },
      { id: 'movement', label: 'Movement' },
      { id: 'zoom', label: 'Zoom' },
      { id: 'light', label: 'Light & Flash' },
      { id: 'glitch', label: 'Glitch & Digital' },
      { id: 'creative', label: 'Creative & Shape' },
    ];
  }

  private static ensureInitialized(): void {
    if (!this.initialized) {
      this.initialize();
    }
  }
}
