import { Suspense } from 'react';
import { MobileConnect } from '@gitroom/frontend/components/mobile/mobile.connect';

export const dynamic = 'force-dynamic';

export default function Page() {
  return (
    <Suspense>
      <MobileConnect />
    </Suspense>
  );
}
