import { NextResponse } from 'next/server';

export async function POST() {
  return NextResponse.json(
    {
      error: 'Direct Paymob webhook is disabled. Paymob webhooks are handled by https://pay.muejam.com/api/v1/paymob/webhook and forwarded to /api/payments/central/webhook.',
    },
    { status: 410 }
  );
}
