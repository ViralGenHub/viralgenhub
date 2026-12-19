'use client';

import { FC, useEffect, useState } from 'react';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import {
  clearMobileMarker,
  readMobileChallenge,
  readMobileMarker,
} from '@gitroom/frontend/components/mobile/native.app';
import { returnToAppUrl } from '@gitroom/frontend/components/mobile/connect.path';

type State =
  | { kind: 'working' }
  | { kind: 'ready'; url: string; connected: boolean }
  | { kind: 'nothing' }
  | { kind: 'failed' }
  | { kind: 'nochallenge' };

// Shown in the phone's ordinary browser when a sign-in or a channel connect
// that the app started has finished there. Login: trades the session for a
// one-time code and opens viralgenhub://auth?code=. Connect: opens
// viralgenhub://return?path=/launches. Browsers can block the automatic
// redirect, so the button is always there.
export const MobileReturn: FC = () => {
  const t = useT();
  const fetch = useFetch();
  const [state, setState] = useState<State>({ kind: 'working' });

  useEffect(() => {
    (async () => {
      const marker = readMobileMarker();
      if (!marker) {
        setState({ kind: 'nothing' });
        return;
      }
      try {
        let url: string;
        if (marker === 'login') {
          // no challenge, no code: a sign-in that did not start in the app
          // cannot be handed to it
          const challenge = readMobileChallenge();
          if (!challenge) {
            clearMobileMarker();
            setState({ kind: 'nochallenge' });
            return;
          }
          const res = await fetch('/user/mobile/handoff', {
            method: 'POST',
            body: JSON.stringify({ purpose: 'login', challenge }),
          });
          const body = await res.json().catch(() => null);
          if (!res.ok || !body?.code) {
            setState({ kind: 'failed' });
            return;
          }
          url = returnToAppUrl('login', body.code);
        } else {
          url = returnToAppUrl('connect');
        }
        clearMobileMarker();
        setState({ kind: 'ready', url, connected: marker === 'connect' });
        window.location.href = url;
      } catch {
        setState({ kind: 'failed' });
      }
    })();
  }, []);

  return (
    <div className="flex flex-1 min-h-screen items-center justify-center p-[24px] text-newTextColor">
      <div className="flex flex-col items-center gap-[16px] max-w-[420px] text-center">
        <div className="text-[24px] font-[600]">
          {t('mobile_return_title', 'Back to the app')}
        </div>
        {state.kind === 'working' && (
          <div className="w-[32px] h-[32px] border-[3px] border-[#612BD3] border-t-transparent rounded-full animate-spin" />
        )}
        {state.kind === 'ready' && (
          <>
            <div className="text-[14px]">
              {state.connected
                ? t(
                    'mobile_return_connected',
                    'Your channel is connected. Tap the button if the app does not open by itself.'
                  )
                : t(
                    'mobile_return_signed_in',
                    'You are signed in. Tap the button if the app does not open by itself.'
                  )}
            </div>
            <a
              href={state.url}
              className="inline-flex h-[44px] px-[20px] items-center rounded-[8px] bg-btnPrimary text-white text-[15px] font-[600]"
            >
              {t('mobile_return_button', 'Return to the app')}
            </a>
          </>
        )}
        {state.kind === 'nothing' && (
          <div className="text-[14px]">
            {t('mobile_return_nothing', 'There is nothing to return to here.')}
          </div>
        )}
        {state.kind === 'nochallenge' && (
          <>
            <div className="text-[14px]">
              {t(
                'mobile_return_nochallenge',
                'This sign-in did not start in the app, so it cannot be handed back to it. Open the app and try again.'
              )}
            </div>
            <a
              href={returnToAppUrl('connect')}
              className="inline-flex h-[44px] px-[20px] items-center rounded-[8px] bg-btnPrimary text-white text-[15px] font-[600]"
            >
              {t('mobile_return_button', 'Return to the app')}
            </a>
          </>
        )}
        {state.kind === 'failed' && (
          <div className="text-[14px]">
            {t(
              'mobile_return_failed',
              'We could not finish signing you in. Open the app and try again.'
            )}
          </div>
        )}
        <a
          href="/launches"
          className="text-[14px] underline text-textColor"
        >
          {t('mobile_return_continue_browser', 'Continue in this browser')}
        </a>
      </div>
    </div>
  );
};
