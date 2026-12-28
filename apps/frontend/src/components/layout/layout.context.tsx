'use client';

import { ReactNode, useCallback } from 'react';
import { FetchWrapperComponent } from '@gitroom/helpers/utils/custom.fetch';
import { deleteDialog } from '@gitroom/react/helpers/delete.dialog';
import { areYouSure } from '@gitroom/frontend/components/layout/new-modal';
import { useReturnUrl } from '@gitroom/frontend/app/(app)/auth/return.url.component';
import { useVariables } from '@gitroom/react/helpers/variable.context';
import {
  clearMobileMarker,
  isNativeAppRuntime,
  readMobileMarker,
} from '@gitroom/frontend/components/mobile/native.app';
import { requestStepUp } from '@gitroom/frontend/components/security/step.up.modal';
export default function LayoutContext(params: { children: ReactNode }) {
  if (params?.children) {
    // eslint-disable-next-line react/no-children-prop
    return <LayoutContextInner children={params.children} />;
  }
  return <></>;
}
export function setCookie(cname: string, cvalue: string, exdays: number) {
  if (typeof document === 'undefined') {
    return;
  }
  const d = new Date();
  d.setTime(d.getTime() + exdays * 24 * 60 * 60 * 1000);
  const expires = 'expires=' + d.toUTCString();
  document.cookie = cname + '=' + cvalue + ';' + expires + ';path=/';
}
function LayoutContextInner(params: { children: ReactNode }) {
  const returnUrl = useReturnUrl();
  const { backendUrl, isGeneral, isSecured, stripeClient } = useVariables();
  const afterRequest = useCallback(
    async (url: string, options: RequestInit, response: Response) => {
      if (
        typeof window !== 'undefined' &&
        (window.location.href.includes('/p/') ||
          window.location.pathname.startsWith('/provider/'))
      ) {
        return true;
      }
      const headerAuth =
        response?.headers?.get('auth') || response?.headers?.get('Auth');
      const showOrg =
        response?.headers?.get('showorg') || response?.headers?.get('Showorg');
      const impersonate =
        response?.headers?.get('impersonate') ||
        response?.headers?.get('Impersonate');
      const logout =
        response?.headers?.get('logout') || response?.headers?.get('Logout');
      if (headerAuth) {
        setCookie('auth', headerAuth, 365);
      }
      if (showOrg) {
        setCookie('showorg', showOrg, 365);
      }
      if (impersonate) {
        setCookie('impersonate', impersonate, 365);
      }
      if (logout && !isSecured) {
        setCookie('auth', '', -10);
        setCookie('showorg', '', -10);
        setCookie('impersonate', '', -10);
        window.location.href = '/';
        return true;
      }
      const reloadOrOnboarding =
        response?.headers?.get('reload') ||
        response?.headers?.get('onboarding');
      // the native app opened this sign-in in the phone's browser: when it is
      // done, hand the session back to the app
      if (
        reloadOrOnboarding &&
        !isNativeAppRuntime() &&
        readMobileMarker() === 'login'
      ) {
        window.location.href = '/mobile/return';
        return true;
      }
      // a normal sign-in that is not part of a mobile hand-off must not leave a
      // marker behind (it would send a later sign-in to the app)
      if (reloadOrOnboarding && readMobileMarker()) {
        clearMobileMarker();
      }
      if (reloadOrOnboarding) {
        const getAndClear = returnUrl.getAndClear();
        if (getAndClear) {
          window.location.href = getAndClear;
          return true;
        }
      }
      if (response?.headers?.get('onboarding')) {
        window.location.href = isGeneral
          ? '/launches?onboarding=true'
          : '/analytics?onboarding=true';
        return true;
      }

      if (response?.headers?.get('reload')) {
        window.location.reload();
        return true;
      }

      if (response.status === 401 || response?.headers?.get('logout')) {
        if (!isSecured) {
          setCookie('auth', '', -10);
          setCookie('showorg', '', -10);
          setCookie('impersonate', '', -10);
        }
        window.location.href = '/';
      }
      // inside the native app there is no purchase or upgrade path
      if (
        (response.status === 406 || response.status === 402) &&
        isNativeAppRuntime()
      ) {
        const { message = '' } = await response
          .clone()
          .json()
          .catch(() => ({}));
        areYouSure({
          title: 'Plan limit reached',
          description: `${String(message).replace(
            /\s*Please upgrade.*$/,
            ''
          )} Your plan is managed on the web.`.trim(),
          approveLabel: 'OK',
          onlyApprove: true,
        });
        return true;
      }
      if (response.status === 406) {
        if (
          await deleteDialog(
            'You are currently on trial, in order to use the feature you must finish the trial',
            'Finish the trial, charge me now',
            'Trial'
          )
        ) {
          window.open('/billing?finishTrial=true', '_blank');
          return false;
        }
        return false;
      }

      if (response.status === 402) {
        const { message = '' } = await response
          .clone()
          .json()
          .catch(() => ({}));
        // Paid plans open with live Stripe keys only (ViralGenHub #180). Until
        // then there is no plan to move to, so explain the limit without a
        // billing button (#189). Not awaited: closing it with the X never
        // resolves, and the caller already stops on a 402.
        if (stripeClient?.startsWith('pk_test_')) {
          areYouSure({
            title: 'Plan limit reached',
            description: `${message.replace(
              /\s*Please upgrade.*$/,
              ''
            )} Paid plans are coming soon.`.trim(),
            approveLabel: 'OK',
            onlyApprove: true,
          });
          return true;
        }
        if (
          await deleteDialog(message, 'Move to billing', 'Payment Required')
        ) {
          window.open('/billing', '_blank');
          return false;
        }
        return true;
      }
      return true;
    },
    [stripeClient]
  );
  return (
    <FetchWrapperComponent
      baseUrl={backendUrl}
      afterRequest={afterRequest}
      onStepUp={requestStepUp}
    >
      {params?.children || <></>}
    </FetchWrapperComponent>
  );
}
