'use client';

import { useHeartbeat } from '@/hooks/useHeartbeat';

interface SessionTrackerProps {
  product?: 'studio' | 'library';
}

export default function SessionTracker({ product = 'studio' }: SessionTrackerProps) {
  useHeartbeat({ product });
  return null;
}
