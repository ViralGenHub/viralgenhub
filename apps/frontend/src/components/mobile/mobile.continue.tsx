'use client';

import { FC, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { safeNextPath } from '@gitroom/helpers/utils/mobile.app';
import { returnToAppUrl } from '@gitroom/frontend/components/mobile/connect.path';

type State =
  | { kind: 'loading' }
  | { kind: 'ready'; email: string; workspace: string }
  | { kind: 'working' }
  | { kind: 'invalid' };

const button =
  'inline-flex h-[44px] px-[20px] items-center rounded-[8px] text-[15px] font-[600]';

// Opened in the phone's browser from the app's "connect a channel" link:
// /mobile/continue?code=<code>&next=<relative path>. The link is a bearer link,
// so nothing happens until the person has seen who it signs in and tapped
// Continue (the code is only looked at, not used, until then).
export const MobileContinue: FC<{ signedIn: boolean }> = ({ signedIn }) => {
  const t = useT();
  const fetch = useFetch();
  const params = useSearchParams();
  const code = params.get('code') || '';
  const next = safeNextPath(params.get('next'));
  const [state, setState] = useState<State>({ kind: 'loading' });

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch('/auth/mobile/peek', {
          method: 'POST',
          headers: { 'x-vgh-mobile': '1' },
          body: JSON.stringify({ code }),
        });
        const body = await res.json().catch(() => null);
        if (!res.ok || !body?.email) {
          setState({ kind: 'invalid' });
          return;
        }
        setState({ kind: 'ready', email: body.email, workspace: body.workspace || '' });
      } catch {
        setState({ kind: 'invalid' });
      }
    })();
  }, []);

  const doContinue = async () => {
    const was = state;
    setState({ kind: 'working' });
    try {
      const res = await fetch('/auth/mobile/continue', {
        method: 'POST',
        headers: { 'x-vgh-mobile': '1' },
        body: JSON.stringify({ code, next }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok || typeof body?.next !== 'string') {
        setState({ kind: 'invalid' });
        return;
      }
      window.location.href = safeNextPath(body.next);
    } catch {
      setState(was);
    }
  };

  const cancel = () => {
    window.close();
    // window.close does nothing in a tab the person opened themselves
    window.setTimeout(() => {
      window.location.href = '/';
    }, 200);
  };

  return (
    <div className="flex flex-1 min-h-screen items-center justify-center p-[24px] text-newTextColor">
      <div className="flex flex-col items-center gap-[16px] max-w-[420px] text-center">
        <div className="text-[24px] font-[600]">
          {t('mobile_continue_title', 'Connect a channel')}
        </div>
        {(state.kind === 'loading' || state.kind === 'working') && (
          <div className="w-[32px] h-[32px] border-[3px] border-[#612BD3] border-t-transparent rounded-full animate-spin" />
        )}
        {state.kind === 'ready' && (
          <>
            <div className="text-[14px]">
              {t('mobile_continue_as', 'Continue as')}{' '}
              <b>{state.email}</b>
              {state.workspace ? (
                <>
                  {' '}
                  {t('mobile_continue_in', 'in')} <b>{state.workspace}</b>
                </>
              ) : null}{' '}
              {t('mobile_continue_to_connect', 'to connect a channel')}
            </div>
            {signedIn && (
              <div className="text-[13px] text-textColor">
                {t(
                  'mobile_continue_switch',
                  'This browser is already signed in. Continuing will switch it to this account.'
                )}
              </div>
            )}
            <div className="flex gap-[12px]">
              <button
                type="button"
                onClick={doContinue}
                className={`${button} bg-btnPrimary text-white`}
              >
                {t('mobile_continue_button', 'Continue')}
              </button>
              <button
                type="button"
                onClick={cancel}
                className={`${button} border border-fifth`}
              >
                {t('mobile_continue_cancel', 'Cancel')}
              </button>
            </div>
          </>
        )}
        {state.kind === 'invalid' && (
          <>
            <div className="text-[14px]">
              {t(
                'mobile_continue_invalid',
                'This link has expired or was already used. Go back to the app and try again.'
              )}
            </div>
            <a
              href={returnToAppUrl('connect')}
              className={`${button} bg-btnPrimary text-white`}
            >
              {t('mobile_return_button', 'Return to the app')}
            </a>
          </>
        )}
      </div>
    </div>
  );
};
