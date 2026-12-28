import { Suspense } from 'react';
import { cookies } from 'next/headers';
import { MobileContinue } from '@gitroom/frontend/components/mobile/mobile.continue';

export const dynamic = 'force-dynamic';

export default async function Page() {
  // the auth cookie is httpOnly, so only the server can tell if this browser
  // already holds a session
  const signedIn = !!(await cookies()).get('auth')?.value;
  return (
    <Suspense>
      <MobileContinue signedIn={signedIn} />
    </Suspense>
  );
}
