'use client';

import { FC, useCallback, useEffect, useState } from 'react';
import useSWR from 'swr';
import { startAuthentication } from '@simplewebauthn/browser';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { Button } from '@gitroom/react/form/button';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { showModalEmitter } from '@gitroom/frontend/components/layout/new-modal';
import {
  errorText,
  passkeysSupported,
} from '@gitroom/frontend/components/security/security.api';

// Security phase B5a, item 8: a sensitive action (rotate the API key, delete
// the account, billing, team changes) answered 403 STEP_UP_REQUIRED. The fetch
// wrapper calls this, waits for it, and retries the request once on true.
const StepUpForm: FC<{ onDone: () => void }> = ({ onDone }) => {
  const t = useT();
  const fetchData = useFetch();
  const { data } = useSWR('step-up-status', async () =>
    (await fetchData('/security/status')).json()
  );
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [canPasskey, setCanPasskey] = useState(false);
  useEffect(() => setCanPasskey(passkeysSupported()), []);

  const hasPassword = !!data?.hasPassword;
  const hasTotp = !!data?.totpEnabled;
  const hasPasskeys = (data?.passkeys?.length || 0) > 0;

  const send = useCallback(async (body: any) => {
    setLoading(true);
    setError('');
    const res = await fetchData('/security/step-up', {
      method: 'POST',
      body: JSON.stringify(body),
    });
    if (res.status === 200 || res.status === 201) {
      onDone();
      return;
    }
    setError(
      await errorText(res, t('sec_stepup_failed', 'That did not match. Try again.'))
    );
    setLoading(false);
  }, []);

  const passkey = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const optRes = await fetchData('/security/step-up/passkey-options', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      const { options, challengeId } = await optRes.json();
      const response = await startAuthentication({ optionsJSON: options });
      await send({ passkey: { challengeId, response } });
    } catch (e: any) {
      setError(
        e?.name === 'NotAllowedError'
          ? t('sec_passkey_cancelled', 'The passkey prompt was cancelled.')
          : t('sec_passkey_failed', 'That passkey was not accepted.')
      );
      setLoading(false);
    }
  }, []);

  if (!data) {
    return <div className="p-[24px]">{t('sec_loading', 'Loading...')}</div>;
  }

  const nothing = !hasPassword && !hasTotp && !hasPasskeys;

  return (
    <div className="flex flex-col gap-[14px] p-[24px] w-[min(420px,90vw)]">
      <div className="text-[14px] text-textItemBlur">
        {t(
          'sec_stepup_help',
          'This is a sensitive change. Confirm it is you to continue.'
        )}
      </div>
      {nothing && (
        <div className="text-[14px]">
          {t(
            'sec_stepup_signin_again',
            'Sign out and sign in again with your provider, then repeat this action.'
          )}
        </div>
      )}
      {hasPassword && (
        <input
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder={t('label_password', 'Password')}
          aria-label={t('label_password', 'Password')}
          className="h-[44px] rounded-[8px] bg-newBgColorInner border border-newTableBorder px-[12px] outline-none"
        />
      )}
      {hasTotp && (
        <input
          inputMode="numeric"
          autoComplete="one-time-code"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder={t('sec_code_from_app', 'Code from your authenticator app')}
          aria-label={t('sec_code_label', 'Code')}
          className="h-[44px] rounded-[8px] bg-newBgColorInner border border-newTableBorder px-[12px] outline-none"
        />
      )}
      {!!error && (
        <div role="alert" className="text-red-600 dark:text-red-400 text-[14px]">
          {error}
        </div>
      )}
      {(hasPassword || hasTotp) && (
        <Button
          loading={loading}
          onClick={() =>
            send(code.trim() ? { code } : { password })
          }
          className="rounded-[8px]"
        >
          {t('sec_confirm', 'Confirm')}
        </Button>
      )}
      {hasPasskeys && canPasskey && (
        <Button secondary disabled={loading} onClick={passkey} className="rounded-[8px]">
          {t('sec_use_passkey_short', 'Use a passkey')}
        </Button>
      )}
    </div>
  );
};

const StepUpTitle: FC = () => {
  const t = useT();
  return <>{t('sec_stepup_title', 'Confirm it is you')}</>;
};

// Resolves true when the person confirmed, false when they closed the dialog.
export const requestStepUp = () =>
  new Promise<boolean>((resolve) => {
    let done = false;
    showModalEmitter({
      title: <StepUpTitle />,
      withCloseButton: true,
      closeOnClickOutside: false,
      onClose: () => {
        if (!done) {
          resolve(false);
        }
      },
      children: (close: () => void) => (
        <StepUpForm
          onDone={() => {
            done = true;
            resolve(true);
            close();
          }}
        />
      ),
    } as any);
  });
