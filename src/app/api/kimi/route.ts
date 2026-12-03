import { NextRequest, NextResponse } from 'next/server';
import { getUserId } from '@/lib/server-auth';
import { checkRateLimit } from '@/lib/rate-limiter';
import { calculateOperationCredits } from '@/server/credits/credits.pricing';
import { reserveCredits, settleCredits, releaseCredits } from '@/server/credits/credits.service';
import { recordAIUsage } from '@/server/ai/usage';

// Define the Kimi AI endpoint (Moonshot AI compatible URL fallback)
const KIMI_API_URL = process.env.KIMI_API_URL || 'https://api.moonshot.cn/v1/chat/completions';
const KIMI_MODEL = 'moonshot-v1-8k';

export async function POST(request: NextRequest) {
  const userId = getUserId(request);
  if (!userId) {
    return NextResponse.json(
      { error: 'Unauthorized: Authentication required.' },
      { status: 401 }
    );
  }

  const rateLimit = checkRateLimit(`kimi:${userId}`, {
    windowMs: 60 * 1000,
    max: 10,
  });
  if (!rateLimit.success) {
    const retryAfterSec = Math.max(1, Math.ceil((rateLimit.resetTime - Date.now()) / 1000));
    return NextResponse.json(
      { error: 'Too many requests. Please wait before trying again.' },
      {
        status: 429,
        headers: { 'Retry-After': String(retryAfterSec) },
      }
    );
  }

  const requiredCredits = calculateOperationCredits('analyze_transcript');
  let reservationId: string | undefined = undefined;

  try {
    // Attempt to parse the JSON body
    const body = await request.json().catch(() => null);
    
    // Validate the incoming transcript
    if (!body || typeof body.transcript !== 'string' || body.transcript.trim() === '') {
      return NextResponse.json(
        { error: 'Bad Request: A valid transcript string is required in the JSON body.' },
        { status: 400 }
      );
    }

    const { transcript } = body;
    
    // Securely read the API key from environment variables
    const apiKey = process.env.KIMI_API_KEY;

    // Handle missing API key before reserving credits; never expose secrets to the client
    if (!apiKey) {
      console.error('CRITICAL: Missing KIMI_API_KEY environment variable. Ensure it is set in .env.local');
      return NextResponse.json(
        { error: 'Server configuration error. API key is missing.' },
        { status: 500 }
      );
    }

    // Pre-flight Atomic Credit Reservation Guard (same pattern as protected AI routes)
    const reservation = await reserveCredits(userId, 'analyze_transcript', requiredCredits);
    if (!reservation.allowed) {
      return NextResponse.json(
        {
          error: 'CREDITS_LIMIT_REACHED',
          message: 'You have reached your monthly credit limit.',
          usage: reservation.status,
        },
        { status: 429 }
      );
    }
    reservationId = reservation.reservationId;

    // Initialize an AbortController to gracefully handle AI provider timeouts (60 seconds)
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 60000);

    try {
      // Execute the secure server-side fetch request to the Kimi AI endpoint
      const response = await fetch(KIMI_API_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: KIMI_MODEL, // Standard Kimi AI model
          messages: [
            {
              role: 'system',
              content: 'You are a professional AI assistant tasked with processing, summarizing, and formatting audio transcripts.'
            },
            {
              role: 'user',
              content: `Please analyze and process the following transcript:\n\n${transcript}`
            }
          ],
          temperature: 0.3,
        }),
        signal: controller.signal,
      });

      // Clear the timeout if the request resolves before 60 seconds
      clearTimeout(timeoutId);

      // Handle bad HTTP statuses returned by the AI provider
      if (!response.ok) {
        if (reservationId) {
          await releaseCredits(reservationId, 'kimi_provider_error');
          reservationId = undefined;
        }
        console.error('Kimi API provider error:', response.status);
        return NextResponse.json(
          { error: `Kimi API responded with status: ${response.status}` },
          { status: response.status >= 500 ? 502 : response.status } 
        );
      }

      // Parse the successful AI response
      const data = await response.json();

      if (reservationId) {
        await settleCredits(reservationId, requiredCredits, {
          operation: 'analyze_transcript',
          provider: 'kimi',
          model: KIMI_MODEL,
        });
        reservationId = undefined;
      }

      recordAIUsage({
        userId,
        projectId: typeof body.projectId === 'string' ? body.projectId : null,
        operation: 'analyze_transcript',
        model: KIMI_MODEL,
        usage: data?.usage || null,
      });
      
      // Return the structured AI response to the frontend client
      return NextResponse.json(data, { status: 200 });

    } catch (fetchError: any) {
      clearTimeout(timeoutId);

      if (reservationId) {
        await releaseCredits(
          reservationId,
          fetchError?.name === 'AbortError' ? 'kimi_timeout' : 'kimi_fetch_failed'
        );
        reservationId = undefined;
      }
      
      // Explicitly catch and handle timeout aborts
      if (fetchError.name === 'AbortError') {
        console.error('Kimi API request timed out after 60 seconds.');
        return NextResponse.json(
          { error: 'Gateway Timeout: Request to Kimi AI timed out.' },
          { status: 504 }
        );
      }
      
      // Re-throw other network errors to be caught by the outer catch block
      throw fetchError;
    }
  } catch (error) {
    if (reservationId) {
      await releaseCredits(reservationId, 'kimi_internal_error');
      reservationId = undefined;
    }
    console.error('Internal Server Error in Kimi API route:', error);
    return NextResponse.json(
      { error: 'An unexpected internal server error occurred while processing the request.' },
      { status: 500 }
    );
  }
}
