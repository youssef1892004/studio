/**
 * Muejam Studio — Phase 7D: Code-Authored Motion Scene Validator & Sandbox Guardian
 *
 * Enforces strict security bounds, deterministic time requirements, and
 * prevents arbitrary script execution or diagnostic warning leaks.
 */

import { CodeAuthoredSourceBundle, CodeAuthoredValidationReport } from './types';

export interface ValidationOptions {
  maxDuration?: number;
  maxElements?: number;
  allowedAspectRatios?: string[];
}

export class CodeAuthoredSceneValidator {
  private static readonly DISALLOWED_PATTERNS = [
    /<script[^>]*src=/i,                       // External script tags
    /\beval\s*\(/i,                             // Arbitrary eval
    /\bnew\s+Function\s*\(/i,                   // Dynamic function constructor
    /\bdocument\.cookie\b/i,                    // Cookie theft
    /\blocalStorage\b/i,                        // Local storage access
    /\bsessionStorage\b/i,                      // Session storage access
    /\bfetch\s*\(/i,                            // Network fetching
    /\bXMLHttpRequest\b/i,                      // Network requests
    /\bWebSocket\b/i,                           // Sockets
    /\bwindow\.location\b/i,                    // Redirects
    /\bwindow\.parent\b(?!\.postMessage)/i,     // Parent escape (except postMessage)
    /\bprocess\.env\b/i,                        // Environment secrets leak
    /\bAPI_KEY\b/i,                             // Secret key leak
    /⚠️ Missing Product Screenshot/i,           // Leaked developer warning
  ];

  /**
   * Validates a generated code bundle against security, determinism, and size bounds.
   */
  public static validate(
    source: CodeAuthoredSourceBundle,
    duration: number,
    elementCount: number,
    options: ValidationOptions = {}
  ): CodeAuthoredValidationReport {
    const errors: string[] = [];
    const warnings: string[] = [];
    const disallowedFound: string[] = [];
    const maxDur = options.maxDuration || 30.0;
    const maxEls = options.maxElements || 60;

    // 1. Duration & element boundaries
    if (duration <= 0 || duration > maxDur) {
      errors.push(`Scene duration (${duration}s) exceeds allowed limit [0.1s - ${maxDur}s]`);
    }

    if (elementCount > maxEls) {
      errors.push(`Scene element count (${elementCount}) exceeds maximum safe threshold (${maxEls})`);
    }

    // 2. Security scan on HTML, CSS, and JS
    const combinedSource = `${source.html}\n${source.css}\n${source.js}`;

    for (const pattern of this.DISALLOWED_PATTERNS) {
      if (pattern.test(combinedSource)) {
        disallowedFound.push(pattern.toString());
        errors.push(`Security Violation: Disallowed pattern detected: ${pattern.toString()}`);
      }
    }

    // 3. Determinism checks
    const hasRenderFrame = /window\.renderFrame\s*=|function\s+renderFrame/i.test(source.js);
    const hasSeekFrame = /window\.__SEEK_FRAME\s*=|function\s+__SEEK_FRAME/i.test(source.js);
    const hasDuration = /window\.DURATION\s*=/i.test(source.js);

    if (!hasRenderFrame && !hasSeekFrame) {
      errors.push(`Determinism Failure: Source missing 'window.renderFrame(timeSeconds)' entry point`);
    }

    if (!hasDuration) {
      warnings.push(`Warning: 'window.DURATION' not explicitly assigned in JavaScript source`);
    }

    // Check for wall-clock / non-deterministic timers
    if (/\bsetInterval\b/i.test(source.js)) {
      warnings.push(`Caution: 'setInterval' detected in JS. Seeking must override any asynchronous clock progression.`);
    }

    return {
      isValid: errors.length === 0,
      elementCount,
      hasScriptInjection: disallowedFound.length > 0,
      disallowedFeatures: disallowedFound,
      errors,
      warnings,
      sanitizedAt: new Date().toISOString(),
    };
  }

  /**
   * Cleanses raw text strings to prevent HTML tag injection
   */
  public static sanitizeText(str?: string): string {
    if (!str || typeof str !== 'string') return '';
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }
}
