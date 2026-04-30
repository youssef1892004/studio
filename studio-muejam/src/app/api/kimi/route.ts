import { NextResponse } from 'next/server';

// Standard OpenAI-compatible endpoint URL for Kimi AI (Moonshot)
// Fallback to the default endpoint if an environment variable isn't set.
const KIMI_API_URL = process.env.KIMI_API_URL || 'https://api.moonshot.cn/v1/chat/completions';

export async function POST(request: Request) {
  try {
    // Extract JSON body
    const body = await request.json();
    const { transcript } = body;

    // Validate the transcript
    if (!transcript || typeof transcript !== 'string') {
      return NextResponse.json(
        { error: 'Invalid or missing transcript in request body.' },
        { status: 400 }
      );
    }

    const apiKey = process.env.KIMI_API_KEY;

    if (!apiKey) {
      console.error('Missing KIMI_API_KEY environment variable.');
      return NextResponse.json(
        { error: 'Server configuration error.' },
        { status: 500 }
      );
    }

    // Set up an AbortController for timeout handling (e.g., 60 seconds)
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 60000);

    try {
      // Make a secure fetch POST request to the external Kimi AI API endpoint
      const response = await fetch(KIMI_API_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: 'moonshot-v1-8k', // Standard model for Kimi
          messages: [
            {
              role: 'system',
              content: 'You are a helpful AI assistant tasked with processing, summarizing, or formatting transcripts.'
            },
            {
              role: 'user',
              content: `Please process the following transcript:\n\n${transcript}`
            }
          ],
          temperature: 0.3,
        }),
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      // Handle non-200 responses from the AI provider
      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        console.error('Kimi API error:', errorData);
        return NextResponse.json(
          { error: `Kimi API responded with status: ${response.status}`, details: errorData },
          { status: response.status }
        );
      }

      // Parse and return the structured AI response
      const data = await response.json();
      return NextResponse.json(data, { status: 200 });

    } catch (fetchError: any) {
      clearTimeout(timeoutId);
      
      // Handle timeout specifically
      if (fetchError.name === 'AbortError') {
        console.error('Kimi API request timed out.');
        return NextResponse.json(
          { error: 'Request to Kimi AI timed out.' },
          { status: 504 }
        );
      }
      
      // Re-throw to be caught by the outer catch block
      throw fetchError;
    }
  } catch (error) {
    console.error('Error in Kimi API route:', error);
    return NextResponse.json(
      { error: 'An unexpected error occurred while processing your request.' },
      { status: 500 }
    );
  }
}
