import { NextResponse } from 'next/server';

// Define the Kimi AI endpoint (Moonshot AI compatible URL fallback)
const KIMI_API_URL = process.env.KIMI_API_URL || 'https://api.moonshot.cn/v1/chat/completions';

export async function POST(request: Request) {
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

    // Handle missing API key to prevent exposing server errors to the client
    if (!apiKey) {
      console.error('CRITICAL: Missing KIMI_API_KEY environment variable. Ensure it is set in .env.local');
      return NextResponse.json(
        { error: 'Server configuration error. API key is missing.' },
        { status: 500 }
      );
    }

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
          model: 'moonshot-v1-8k', // Standard Kimi AI model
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
        const errorData = await response.json().catch(() => ({}));
        console.error('Kimi API provider error:', response.status, errorData);
        return NextResponse.json(
          { error: `Kimi API responded with status: ${response.status}`, details: errorData },
          { status: response.status >= 500 ? 502 : response.status } 
        );
      }

      // Parse the successful AI response
      const data = await response.json();
      
      // Return the structured AI response to the frontend client
      return NextResponse.json(data, { status: 200 });

    } catch (fetchError: any) {
      clearTimeout(timeoutId);
      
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
    console.error('Internal Server Error in Kimi API route:', error);
    return NextResponse.json(
      { error: 'An unexpected internal server error occurred while processing the request.' },
      { status: 500 }
    );
  }
}
