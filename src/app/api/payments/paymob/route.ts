import { NextResponse } from 'next/server';

export async function POST() {
  return NextResponse.json(
    {
      error: 'Direct Paymob checkout has been disabled. Use /api/payments/central/initiate via Muejam Pay.',
    },
    { status: 410 }
  );
}
