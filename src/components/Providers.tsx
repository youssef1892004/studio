'use client';

import { useEffect, type ReactElement } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { pageview } from '@/lib/meta-pixel';

export function PageviewTracker(): ReactElement {
  const pathname = usePathname();
  const searchParams = useSearchParams();

  useEffect(() => {
    if (pathname) {
      pageview();
    }
  }, [pathname, searchParams]);

  return <></>;
}
