'use client';

import { FC, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { parseConnectStart } from '@gitroom/frontend/components/mobile/connect.path';

// Opened by the app in the phone's browser (after the redeem route signed this
// browser in): asks the server for the provider's sign-in URL, the same call
// the web "add channel" button makes, and goes there.
export const MobileConnect: FC = () => {
  const t = useT();
  const fetch = useFetch();
  const params = useSearchParams();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    (async () => {
      const start = parseConnectStart(params.get('start'));
      if (!start) {
        setFailed(true);
        return;
      }
      try {
        const res = await fetch(start);
        const { url, err } = await res.json();
        if (!res.ok || err || typeof url !== 'string') {
          setFailed(true);
          return;
        }
        window.location.href = url;
      } catch {
        setFailed(true);
      }
    })();
  }, []);

  return (
    <div className="flex flex-1 min-h-screen items-center justify-center p-[24px] text-newTextColor">
      <div className="flex flex-col items-center gap-[16px] max-w-[420px] text-center">
        <div className="text-[24px] font-[600]">
          {t('mobile_connect_title', 'Connecting your channel')}
        </div>
        {failed ? (
          <div className="text-[14px]">
            {t(
              'mobile_connect_failed',
              'We could not start the connection. Return to the app and try again.'
            )}
          </div>
        ) : (
          <div className="w-[32px] h-[32px] border-[3px] border-[#612BD3] border-t-transparent rounded-full animate-spin" />
        )}
      </div>
    </div>
  );
};
