'use client';

import { FC, useEffect, useState } from 'react';
import Link from 'next/link';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useT } from '@gitroom/react/translation/get.transation.service.client';

// "This wasn't me" page of the new-device email: signs every device out and
// sends the password reset link.
export const SecureAccount: FC<{ token: string }> = ({ token }) => {
  const t = useT();
  const fetchData = useFetch();
  const [state, setState] = useState<'working' | 'done' | 'failed'>('working');

  useEffect(() => {
    (async () => {
      const res = await fetchData('/auth/secure-account', {
        method: 'POST',
        body: JSON.stringify({ token }),
      });
      const body = res.status < 400 ? await res.json().catch(() => null) : null;
      setState(body?.done ? 'done' : 'failed');
    })();
  }, []);

  return (
    <div className="flex flex-col flex-1 gap-[16px]">
      <h1 className="text-[32px] font-[500] -tracking-[0.6px] text-start">
        {t('sec_secure_title', 'Secure your account')}
      </h1>
      {state === 'working' && (
        <p>{t('sec_secure_working', 'Signing out every device...')}</p>
      )}
      {state === 'done' && (
        <>
          <p>
            {t(
              'sec_secure_done',
              'Every device has been signed out. If your account has a password, we have emailed you a link to choose a new one.'
            )}
          </p>
          <Link href="/auth/login" className="underline">
            {t('sec_back_to_login', 'Back to sign in')}
          </Link>
        </>
      )}
      {state === 'failed' && (
        <p>
          {t(
            'sec_secure_failed',
            'This link has expired or is not valid. Use Forgot password on the sign-in page to reset your password.'
          )}
        </p>
      )}
    </div>
  );
};
