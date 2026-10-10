import { NextRequest, NextResponse } from 'next/server';
import { getPostHogClient } from '@/lib/posthog-server';
import { getUserId, verifyProjectOwnership } from '@/lib/project-auth';

export async function POST(request: NextRequest) {
    try {
        const userId = getUserId(request);
        if (!userId) {
            return NextResponse.json({ error: 'Unauthorized: Authentication required to render' }, { status: 401 });
        }

        const body = await request.json();

        if (body.project_id) {
            const ownership = await verifyProjectOwnership(request, body.project_id);
            if (!ownership.authorized) {
                return NextResponse.json({ error: ownership.error }, { status: ownership.status });
            }
        }

        const posthog = getPostHogClient();
        posthog.capture({
            distinctId: userId,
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
