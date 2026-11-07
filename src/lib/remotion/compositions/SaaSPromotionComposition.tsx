'use client';

import React from 'react';
import { useCurrentFrame, useVideoConfig, spring, interpolate, AbsoluteFill } from '../core';
import { RemotionCompositionProps } from '../types';
import { Sparkles, Zap, Shield, Rocket, BarChart3, Video, CheckCircle2 } from 'lucide-react';

const ICON_MAP = {
  sparkles: Sparkles,
  zap: Zap,
  shield: Shield,
  rocket: Rocket,
  chart: BarChart3,
  video: Video,
};

export const SaaSPromotionComposition: React.FC<RemotionCompositionProps> = ({
  headline,
  subheadline,
  badgeText,
  cards,
  counter,
  progress,
  callout,
  styleTokens,
  assetSlots,
  animationParams = {},
}) => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames, width, height } = useVideoConfig();

  const stiffness = animationParams.springStiffness ?? 120;
  const damping = animationParams.springDamping ?? 14;
  const staggerFrames = animationParams.cardStaggerFrames ?? 15;

  // 1. Kinetic Header Animation
  const headerSpring = spring({
    frame,
    fps,
    config: { stiffness, damping },
  });

  const headerOpacity = interpolate(frame, [0, 20], [0, 1], { extrapolateRight: 'clamp' });
  const headerY = interpolate(headerSpring, [0, 1], [40, 0]);

  // 2. Metric Counter Animation (Frame 35 to 110)
  const counterValue = interpolate(
    frame,
    [35, 110],
    [counter.startValue, counter.endValue],
    { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }
  );

  const displayCounter = counter.decimals
    ? counterValue.toFixed(counter.decimals)
    : Math.round(counterValue).toLocaleString('ar-EG');

  // 3. Progress Bar Fill
  const progressRatio = interpolate(
    frame,
    [40, 120],
    [progress.startPercent, progress.endPercent],
    { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }
  );

  // 4. End Card Outro Transition (Last 70 frames)
  const outroStartFrame = Math.max(120, durationInFrames - 70);
  const outroProgress = spring({
    frame: frame - outroStartFrame,
    fps,
    config: { stiffness: 100, damping: 16 },
  });

  const showOutro = frame >= outroStartFrame;

  // Background floating orb pulses
  const orb1X = Math.sin(frame / 45) * 50;
  const orb2Y = Math.cos(frame / 40) * 40;

  return (
    <AbsoluteFill
      style={{
        backgroundColor: styleTokens.backgroundColor,
        fontFamily: styleTokens.fontFamily,
        color: styleTokens.textColor,
      }}
      className="relative overflow-hidden select-none flex flex-col justify-between p-12 md:p-16"
      dir="rtl"
    >
      {/* Dynamic Background Ambient Orbs */}
      <div
        className="absolute w-[600px] h-[600px] rounded-full blur-[140px] pointer-events-none opacity-25"
        style={{
          background: styleTokens.primaryColor,
          top: `-100px`,
          right: `${-100 + orb1X}px`,
        }}
      />
      <div
        className="absolute w-[500px] h-[500px] rounded-full blur-[130px] pointer-events-none opacity-20"
        style={{
          background: styleTokens.secondaryColor,
          bottom: `-80px`,
          left: `${-80 + orb2Y}px`,
        }}
      />

      {/* Grid Pattern Overlay */}
      <div
        className="absolute inset-0 pointer-events-none opacity-10"
        style={{
          backgroundImage:
            'linear-gradient(to right, #ffffff 1px, transparent 1px), linear-gradient(to bottom, #ffffff 1px, transparent 1px)',
          backgroundSize: '48px 48px',
        }}
      />

      {/* Main Content Area */}
      {!showOutro ? (
        <div className="relative z-10 flex flex-col h-full justify-between">
          {/* Top Row: Badge & Header */}
          <div
            style={{
              opacity: headerOpacity,
              transform: `translateY(${headerY}px)`,
            }}
            className="space-y-4 max-w-4xl"
          >
            {/* Category Badge */}
            <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full border backdrop-blur-md shadow-sm"
              style={{
                backgroundColor: `${styleTokens.primaryColor}15`,
                borderColor: `${styleTokens.primaryColor}40`,
                color: styleTokens.accentColor || styleTokens.primaryColor,
              }}
            >
              <Sparkles className="w-4 h-4 animate-pulse" />
              <span className="text-xs font-bold tracking-wide">{badgeText}</span>
            </div>

            {/* Arabic Kinetic Headline */}
            <h1 className="text-4xl md:text-5xl lg:text-6xl font-black leading-[1.25] tracking-tight">
              <span className="text-white">{headline.split(' ')[0]} </span>
              <span
                style={{
                  background: `linear-gradient(135deg, ${styleTokens.primaryColor}, ${styleTokens.accentColor})`,
                  WebkitBackgroundClip: 'text',
                  WebkitTextFillColor: 'transparent',
                }}
              >
                {headline.split(' ').slice(1).join(' ')}
              </span>
            </h1>

            {/* Subheadline */}
            <p
              className="text-base md:text-lg max-w-2xl font-normal leading-relaxed"
              style={{ color: styleTokens.subtextColor }}
            >
              {subheadline}
            </p>
          </div>

          {/* Middle Row: 3 Sequential Feature Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 my-auto pt-6 pb-4">
            {cards.slice(0, 3).map((card, idx) => {
              const cardStart = 25 + idx * staggerFrames;
              const cardSpring = spring({
                frame: frame - cardStart,
                fps,
                config: { stiffness, damping },
              });
              const cardOpacity = interpolate(
                frame,
                [cardStart, cardStart + 15],
                [0, 1],
                { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }
              );
              const cardTranslateY = interpolate(cardSpring, [0, 1], [50, 0]);
              const cardScale = interpolate(cardSpring, [0, 1], [0.9, 1.0]);

              const IconComponent = ICON_MAP[card.icon] || Sparkles;

              return (
                <div
                  key={card.id || idx}
                  style={{
                    opacity: cardOpacity,
                    transform: `translateY(${cardTranslateY}px) scale(${cardScale})`,
                    backgroundColor: styleTokens.cardBackgroundColor,
                    borderRadius: `${styleTokens.borderRadius}px`,
                    borderColor: `${styleTokens.primaryColor}25`,
                  }}
                  className="p-6 border backdrop-blur-xl flex flex-col justify-between shadow-xl relative overflow-hidden group"
                >
                  {/* Subtle Card Accent Light */}
                  <div
                    className="absolute top-0 right-0 w-24 h-24 rounded-full blur-2xl opacity-20 pointer-events-none"
                    style={{ background: styleTokens.primaryColor }}
                  />

                  <div>
                    <div className="flex items-center justify-between mb-4">
                      <div
                        className="w-12 h-12 rounded-xl flex items-center justify-center shadow-md"
                        style={{
                          backgroundColor: `${styleTokens.primaryColor}20`,
                          color: styleTokens.primaryColor,
                          border: `1px solid ${styleTokens.primaryColor}40`,
                        }}
                      >
                        <IconComponent className="w-6 h-6" />
                      </div>
                      {card.tag && (
                        <span
                          className="text-[11px] font-bold px-2.5 py-0.5 rounded-full"
                          style={{
                            backgroundColor: `${styleTokens.accentColor}20`,
                            color: styleTokens.accentColor,
                          }}
                        >
                          {card.tag}
                        </span>
                      )}
                    </div>

                    <h3 className="text-xl font-bold text-white mb-2 leading-snug">
                      {card.title}
                    </h3>
                    <p
                      className="text-xs md:text-sm leading-relaxed"
                      style={{ color: styleTokens.subtextColor }}
                    >
                      {card.description}
                    </p>
                  </div>

                  <div className="mt-5 pt-3 border-t border-white/5 flex items-center gap-1.5 text-xs text-white/60">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                    <span>ميزة متوافقة ومفعلة</span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Bottom Row: Stats Counter & Progress Bar */}
          <div
            className="p-5 rounded-2xl border backdrop-blur-lg flex flex-col md:flex-row items-center justify-between gap-6 shadow-2xl"
            style={{
              backgroundColor: 'rgba(5, 12, 26, 0.75)',
              borderColor: `${styleTokens.primaryColor}30`,
            }}
          >
            {/* Animated Numeric Counter */}
            <div className="flex items-center gap-4">
              <div
                className="w-14 h-14 rounded-2xl flex items-center justify-center font-black text-2xl shadow-inner"
                style={{
                  backgroundColor: `${styleTokens.primaryColor}20`,
                  color: styleTokens.accentColor,
                  border: `1px solid ${styleTokens.primaryColor}50`,
                }}
              >
                {counter.suffix}
              </div>
              <div>
                <div className="text-xs text-white/60 mb-0.5">{counter.label}</div>
                <div className="text-3xl font-black text-white tracking-wider flex items-baseline gap-1 font-mono">
                  <span>{displayCounter}</span>
                  <span className="text-lg text-emerald-400 font-bold">{counter.suffix}</span>
                </div>
              </div>
            </div>

            {/* Dynamic Progress Indicator */}
            <div className="flex-1 max-w-md w-full space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-white/70 font-medium">{progress.label}</span>
                <span className="font-mono font-bold" style={{ color: styleTokens.primaryColor }}>
                  {Math.round(progressRatio)}%
                </span>
              </div>
              <div className="w-full h-3 rounded-full bg-white/10 overflow-hidden p-0.5 border border-white/10">
                <div
                  className="h-full rounded-full transition-all duration-75 relative"
                  style={{
                    width: `${progressRatio}%`,
                    background: `linear-gradient(90deg, ${styleTokens.primaryColor}, ${styleTokens.accentColor})`,
                    boxShadow: `0 0 12px ${styleTokens.primaryColor}`,
                  }}
                >
                  <div className="absolute left-0 top-0 bottom-0 w-2 bg-white rounded-full animate-ping opacity-60" />
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* Outro / End-Card Element (Kinetic Outro Sequence) */
        <div
          className="relative z-10 flex flex-col items-center justify-center h-full text-center space-y-8"
          style={{
            opacity: interpolate(outroProgress, [0, 1], [0, 1]),
            transform: `scale(${interpolate(outroProgress, [0, 1], [0.85, 1.0])})`,
          }}
        >
          {/* Logo Element or Avatar Slot */}
          <div
            className="w-24 h-24 rounded-3xl p-1 shadow-2xl flex items-center justify-center relative overflow-hidden"
            style={{
              background: `linear-gradient(135deg, ${styleTokens.primaryColor}, ${styleTokens.secondaryColor})`,
              boxShadow: `0 0 40px ${styleTokens.primaryColor}50`,
            }}
          >
            {assetSlots.logoUrl ? (
              <img
                src={assetSlots.logoUrl}
                alt="Logo"
                className="w-full h-full object-contain rounded-2xl"
              />
            ) : (
              <div className="w-full h-full bg-[#070F1E] rounded-2xl flex items-center justify-center text-white">
                <Rocket className="w-10 h-10" style={{ color: styleTokens.accentColor }} />
              </div>
            )}
          </div>

          <div className="space-y-3 max-w-2xl">
            <div
              className="text-xs font-bold uppercase tracking-widest px-4 py-1 rounded-full border inline-block"
              style={{
                backgroundColor: `${styleTokens.primaryColor}20`,
                borderColor: `${styleTokens.primaryColor}40`,
                color: styleTokens.accentColor,
              }}
            >
              {callout.badgeText}
            </div>
            <h2 className="text-4xl md:text-5xl font-black text-white leading-tight">
              {callout.headline}
            </h2>
            {callout.subheadline && (
              <p className="text-base text-white/70 max-w-xl mx-auto">
                {callout.subheadline}
              </p>
            )}
          </div>

          {/* CTA Action Element */}
          <div className="pt-2">
            <div
              className="px-8 py-3.5 rounded-xl font-bold text-sm text-black shadow-2xl flex items-center gap-2 transform hover:scale-105 transition-all"
              style={{
                background: `linear-gradient(90deg, ${styleTokens.accentColor}, ${styleTokens.primaryColor})`,
                boxShadow: `0 0 25px ${styleTokens.primaryColor}60`,
              }}
            >
              <span>{callout.ctaButtonText || 'ابدأ الآن مجاناً'}</span>
              <Sparkles className="w-4 h-4" />
            </div>
          </div>
        </div>
      )}
    </AbsoluteFill>
  );
};
