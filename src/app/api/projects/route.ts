import { NextResponse } from 'next/server';

export async function GET() {
    return NextResponse.json(
        { error: 'Method Not Allowed. Projects are fetched via GraphQL directly.' },
        { status: 405 }
    );
}
