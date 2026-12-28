import React from 'react';
import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import { isVoiceLedDemoSurfaceEnabled } from '@/lib/voice-led-demo/feature-flag';
import { VoiceLedDemoWorkspace } from '@/components/demo/VoiceLedDemoWorkspace';

export const dynamic = 'force-dynamic';

export default async function VoiceLedDemoPage() {
  if (!isVoiceLedDemoSurfaceEnabled()) {
    notFound();
  }
  const cookieStore = await cookies();
  const hasAuthSession = Boolean(cookieStore.get('token')?.value);
  return <VoiceLedDemoWorkspace initialAuthenticated={hasAuthSession} />;
}
