import { NextRequest, NextResponse } from 'next/server';
import { getPostHogClient } from '@/lib/posthog-server';

export async function POST(request: NextRequest) {
    try {
        const body = await request.json();

        const posthog = getPostHogClient();
        posthog.capture({
            distinctId: body.user_id || 'anonymous',
            event: 'video_render_started',
            properties: {
                project_id: body.project_id,
                preset: body.preset,
            },
        });

        // Forward to Rust Media Engine
        const response = await fetch('http://localhost:8080/render', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(body),
        });

        if (!response.ok) {
            const errorText = await response.text();
            return NextResponse.json({ error: `Media Engine Error: ${errorText}` }, { status: response.status });
        }

        const data = await response.json();
        return NextResponse.json(data);

    } catch (error: any) {
        console.error('Render Proxy Error:', error);
        return NextResponse.json({ error: 'Failed to connect to Media Engine' }, { status: 500 });
    }
}
