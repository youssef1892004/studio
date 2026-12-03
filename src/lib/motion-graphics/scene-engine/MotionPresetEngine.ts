/**
 * Muejam Studio — Motion Preset & Choreography Timing Engine
 *
 * Supplies reusable procedural entrance, exit, continuous, and transform animations
 * aligned with Remotion's deterministic frame evaluation and duration scaling.
 */

import { EasingType, MotionElement } from '../types';

export type AnimationConfigBlock = NonNullable<MotionElement['animation']>;

export class MotionPresetEngine {
  /**
   * Scales an absolute start time proportionally for arbitrary scene durations.
   * Baseline schedule authored around 10s, safely clamped to [0, totalDuration - 0.8].
   */
  public static scaleTime(baseTimeAt10s: number, totalDuration: number, minRemaining = 0.8): number {
    const ratio = Math.max(0.25, totalDuration / 10.0);
    const scaled = Number((baseTimeAt10s * ratio).toFixed(2));
    return Math.max(0, Math.min(Math.max(0, totalDuration - minRemaining), scaled));
  }

  /**
   * Computes remaining visible duration from a start time until scene end.
   */
  public static remainingDuration(startTime: number, totalDuration: number): number {
    return Math.max(0.5, Number((totalDuration - startTime).toFixed(2)));
  }

  public static createEntranceExit(
    entranceType: string,
    exitType: string,
    motionStyle: 'smooth' | 'snappy' | 'editorial',
    continuous?: AnimationConfigBlock['continuous']
  ): AnimationConfigBlock {
    const durMap: Record<'smooth' | 'snappy' | 'editorial', { ent: number; ex: number; ease: EasingType }> = {
      smooth: { ent: 0.65, ex: 0.45, ease: 'easeOutCubic' },
      snappy: { ent: 0.42, ex: 0.32, ease: 'easeOutBack' },
      editorial: { ent: 0.55, ex: 0.40, ease: 'easeOutQuad' },
    };

    const profile = durMap[motionStyle];
    return {
      entrance: {
        type: entranceType,
        startTime: 0,
        duration: profile.ent,
        easing: profile.ease,
        timeSpace: 'local',
      },
      exit: {
        type: exitType,
        duration: profile.ex,
        easing: 'easeInQuad',
      },
      ...(continuous ? { continuous } : {}),
    };
  }

  public static getDirectionalSlide(isArabic: boolean, motionStyle: 'smooth' | 'snappy' | 'editorial'): AnimationConfigBlock {
    const entranceType = isArabic ? 'slide_in_left' : 'slide_in_right';
    const exitType = isArabic ? 'slide_out_right' : 'slide_out_left';
    return this.createEntranceExit(entranceType, exitType, motionStyle);
  }

  public static getDividerDraw(fromRight = false): AnimationConfigBlock {
    return {
      entrance: {
        type: fromRight ? 'wipe_reveal_right' : 'divider_draw',
        startTime: 0,
        duration: 0.7,
        easing: 'easeOutCubic',
        timeSpace: 'local',
      },
      exit: {
        type: 'fade_out',
        duration: 0.35,
      },
    };
  }

  public static getCardChoreography(
    index: number,
    motionStyle: 'smooth' | 'snappy' | 'editorial',
    addFloat = true
  ): AnimationConfigBlock {
    const entrance =
      motionStyle === 'snappy'
        ? 'pop_in'
        : index % 2 === 0
        ? 'slide_in_up'
        : 'slide_in_down';

    return this.createEntranceExit(
      entrance,
      'fade_out',
      motionStyle,
      addFloat
        ? {
            type: 'float',
            duration: 3.4 + index * 0.4,
            intensity: 5,
          }
        : undefined
    );
  }

  public static getBadgeChoreography(motionStyle: 'smooth' | 'snappy' | 'editorial'): AnimationConfigBlock {
    return this.createEntranceExit(
      motionStyle === 'editorial' ? 'fade_in' : 'pop_in',
      'fade_out',
      motionStyle
    );
  }

  public static getAmbientOrbMotion(pulseSpeed = 4.2): AnimationConfigBlock {
    return {
      continuous: {
        type: 'pulse',
        duration: pulseSpeed,
        intensity: 1.4,
      },
    };
  }
}
