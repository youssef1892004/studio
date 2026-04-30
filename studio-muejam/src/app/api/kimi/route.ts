/**
 * /api/kimi/route.ts
 *
 * Server-side translation of the kimi Go microservice:
 *   - ai/client.go      → buildOpenAIClient() + callGhaymahAI()
 *   - handler/ingest.go → request validation and response shaping
 *   - worker/worker.go  → processJob() core logic (minus Redis / S3; the
 *                         transcript now arrives directly in the request body)
 *
 * SECURITY: All AI credentials are read from environment variables at
 * request-time on the server. They are never sent to the client.
 */

import { NextRequest, NextResponse } from 'next/server';

// ─── Types ────────────────────────────────────────────────────────────────────
// Mirrors Go's models/job.go JobStatus constants

type JobStatus = 'processing' | 'done' | 'failed';

/** Shape of the successful JSON response — mirrors Go's resultPayload */
interface KimiSuccessResponse {
  status: JobStatus;
  result: string;
  model: string;
  completedAt: string;
}

/** Shape of all error responses */
interface KimiErrorResponse {
  status: JobStatus;
  error: string;
}

// ─── OpenAI-compatible chat completion types ──────────────────────────────────
// Mirrors github.com/sashabaranov/go-openai ChatCompletionRequest

interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

interface ChatCompletionRequest {
  model: string;
  messages: ChatMessage[];
}

interface ChatCompletionChoice {
  message: {
    content: string;
  };
}

interface ChatCompletionResponse {
  choices: ChatCompletionChoice[];
}

// ─── Config helpers ───────────────────────────────────────────────────────────
// Mirrors kimi/internal/config/config.go Load()

function getConfig() {
  const apiKey   = process.env.GHAYMAH_API_KEY   ?? '';
  const baseURL  = process.env.GHAYMAH_BASE_URL  ?? 'https://genai.ghaymah.systems';
  const model    = process.env.GHAYMAH_MODEL      ?? 'Kimi-K2-Instruct';

  if (!apiKey) {
    throw new Error('GHAYMAH_API_KEY environment variable is not set.');
  }

  // Ensure base URL ends with /v1 — the OpenAI-compatible endpoint path
  const normalizedBaseURL = baseURL.replace(/\/$/, '') + (baseURL.includes('/v1') ? '' : '/v1');

  return { apiKey, baseURL: normalizedBaseURL, model };
}

// ─── AI Client ────────────────────────────────────────────────────────────────
// Mirrors kimi/internal/ai/client.go — Client.ProcessTranscript()
//
// Uses the native fetch API instead of the go-openai library because:
//  1. The openai npm package is already in package.json but we call the
//     Ghaymah-compatible endpoint directly to keep this route dependency-free.
//  2. fetch() is available natively in Next.js 13+ server components / routes.

async function processTranscript(
  transcript: string,
  signal: AbortSignal,
): Promise<string> {
  const { apiKey, baseURL, model } = getConfig();

  const body: ChatCompletionRequest = {
    model,
    messages: [
      {
        // Mirrors the system prompt in client.go line 34
        role:    'system',
        content: 'You are a helpful assistant that analyzes video transcripts.',
      },
      {
        role:    'user',
        content: transcript,
      },
    ],
  };

  const response = await fetch(`${baseURL}/chat/completions`, {
    method:  'POST',
    signal,
    headers: {
      'Content-Type':  'application/json',
      'Authorization': `Bearer ${apiKey}`,
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => response.statusText);
    throw new Error(
      `Ghaymah AI API responded with ${response.status}: ${errorText}`,
    );
  }

  const data: ChatCompletionResponse = await response.json();

  // Mirrors client.go lines 48-50 — guard against empty choices
  if (!data.choices || data.choices.length === 0) {
    throw new Error('No choices returned from Ghaymah AI.');
  }

  return data.choices[0].message.content;
}

// ─── POST Handler ─────────────────────────────────────────────────────────────
// Mirrors the combined logic of:
//   handler/ingest.go  — ProcessJob() (validation, response shape)
//   worker/worker.go   — processJob() (AI call, result packaging)

export async function POST(request: NextRequest) {
  // ── 1. Parse and validate request body ──────────────────────────────────────
  // Mirrors ingest.go lines 52-61 (Decode + field guard)
  let transcript: string;

  try {
    const body = await request.json();
    transcript = body?.transcript;
  } catch {
    return NextResponse.json<KimiErrorResponse>(
      { status: 'failed', error: 'Invalid JSON in request body.' },
      { status: 400 },
    );
  }

  if (!transcript || typeof transcript !== 'string' || transcript.trim() === '') {
    return NextResponse.json<KimiErrorResponse>(
      { status: 'failed', error: 'Request body must contain a non-empty "transcript" string.' },
      { status: 400 },
    );
  }

  // ── 2. Call the Ghaymah / Kimi AI API (server-side only) ────────────────────
  // Mirrors worker.go processJob() steps 3–5 (call AI, package result)
  // Uses the request's AbortSignal so the upstream fetch is cancelled if
  // the client disconnects — mirrors Go's context propagation.
  try {
    const { model } = getConfig();

    const aiResult = await processTranscript(transcript.trim(), request.signal);

    // Mirrors worker.go lines 116-120 — resultPayload structure
    const responsePayload: KimiSuccessResponse = {
      status:      'done',
      result:      aiResult,
      model,
      completedAt: new Date().toISOString(),
    };

    return NextResponse.json<KimiSuccessResponse>(responsePayload, { status: 200 });

  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('[/api/kimi] AI processing failed:', message);

    // Distinguish configuration errors (500) from AI errors (502)
    const isConfigError = message.includes('environment variable');
    const statusCode    = isConfigError ? 500 : 502;

    return NextResponse.json<KimiErrorResponse>(
      { status: 'failed', error: message },
      { status: statusCode },
    );
  }
}
