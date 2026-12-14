'use client';

import { FC, useCallback, useEffect, useState } from 'react';
import { startAuthentication } from '@simplewebauthn/browser';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { Button } from '@gitroom/react/form/button';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import {
  errorText,
  passkeysSupported,
} from '@gitroom/frontend/components/security/security.api';

export type TwoFactorChallengeData = {
  challenge: string;
  methods: { totp: boolean; passkeys: number };
};

// Step 2 of sign-in (security phase B5a): shown after the password or a social
// sign-in when the account has two-factor on. No session exists yet; the
// challenge token is good for 5 minutes. On success the backend sets the
// session cookie and answers with the `reload` header, which the fetch wrapper
// turns into a page reload (or the return url).
export const TwoFactorChallenge: FC<
  TwoFactorChallengeData & { onCancel: () => void }
> = ({ challenge, methods, onCancel }) => {
  const t = useT();
  const fetchData = useFetch();
  const [mode, setMode] = useState<'code' | 'recovery'>(
    methods.totp ? 'code' : 'recovery'
  );
  const [code, setCode] = useState('');
  const [trust, setTrust] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [canPasskey, setCanPasskey] = useState(false);
  useEffect(() => setCanPasskey(passkeysSupported()), []);

  const submit = useCallback(async () => {
    if (!code.trim()) {
      return;
    }
    setLoading(true);
    setError('');
    const res = await fetchData('/auth/2fa/verify', {
      method: 'POST',
      body: JSON.stringify({
        challenge,
        trustDevice: trust,
        ...(mode === 'code' ? { code } : { recoveryCode: code }),
      }),
    });
    if (res.status !== 200) {
      setError(
        await errorText(res, t('sec_wrong_code', 'That code is not right.'))
      );
      setLoading(false);
    }
  }, [challenge, code, trust, mode]);

  const usePasskey = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const optRes = await fetchData('/auth/2fa/passkey/options', {
        method: 'POST',
        body: JSON.stringify({ challenge }),
      });
      if (optRes.status !== 201 && optRes.status !== 200) {
        throw new Error(await errorText(optRes, ''));
      }
      const { options, challengeId } = await optRes.json();
      const response = await startAuthentication({ optionsJSON: options });
      const res = await fetchData('/auth/2fa/passkey/verify', {
        method: 'POST',
        body: JSON.stringify({
          challenge,
          challengeId,
          response,
          trustDevice: trust,
        }),
      });
      if (res.status !== 200) {
        throw new Error(await errorText(res, ''));
      }
    } catch (e: any) {
      setError(
        e?.name === 'NotAllowedError'
          ? t('sec_passkey_cancelled', 'The passkey prompt was cancelled.')
          : e?.message ||
              t('sec_passkey_failed', 'That passkey was not accepted.')
      );
      setLoading(false);
    }
  }, [challenge, trust]);

  return (
    <div className="flex flex-col flex-1 gap-[16px]">
      <h1 className="text-[32px] font-[500] -tracking-[0.6px] text-start">
        {t('sec_two_step_title', 'Two-step sign-in')}
      </h1>
      <p className="text-[14px] text-textItemBlur">
        {mode === 'code'
          ? t(
              'sec_enter_code_help',
              'Enter the 6-digit code from your authenticator app.'
            )
          : t(
              'sec_enter_recovery_help',
              'Enter one of your recovery codes. Each one works once.'
            )}
      </p>
      <input
        autoFocus
        inputMode={mode === 'code' ? 'numeric' : 'text'}
        autoComplete="one-time-code"
        value={code}
        maxLength={mode === 'code' ? 7 : 16}
        onChange={(e) => setCode(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && submit()}
        placeholder={
          mode === 'code'
            ? t('sec_code_placeholder', '123456')
            : t('sec_recovery_placeholder', 'xxxxx-xxxxx')
        }
        aria-label={t('sec_code_label', 'Code')}
        className="h-[52px] rounded-[10px] bg-newBgColorInner border border-newTableBorder px-[16px] text-[20px] tracking-[4px] outline-none"
      />
      <label className="flex items-center gap-[8px] text-[14px] cursor-pointer">
        <input
          type="checkbox"
          checked={trust}
          onChange={(e) => setTrust(e.target.checked)}
        />
        {t('sec_trust_device', 'Trust this device for 30 days')}
      </label>
      {!!error && (
        <div role="alert" className="text-red-400 text-[14px]">
          {error}
        </div>
      )}
      <Button
        onClick={submit}
        loading={loading}
        className="rounded-[10px] !h-[52px]"
      >
        {t('sec_verify', 'Verify')}
      </Button>
      {methods.passkeys > 0 && canPasskey && (
        <Button
          secondary
          onClick={usePasskey}
          disabled={loading}
          className="rounded-[10px] !h-[48px]"
        >
          {t('sec_use_passkey', 'Use a passkey instead')}
        </Button>
      )}
      <div className="flex gap-[16px] text-[14px]">
        {methods.totp && (
          <button
            type="button"
            className="underline"
            onClick={() => {
              setCode('');
              setError('');
              setMode(mode === 'code' ? 'recovery' : 'code');
            }}
          >
            {mode === 'code'
              ? t('sec_use_recovery', 'Use a recovery code')
              : t('sec_use_app', 'Use my authenticator app')}
          </button>
        )}
        <button type="button" className="underline" onClick={onCancel}>
          {t('sec_back_to_login', 'Back to sign in')}
        </button>
      </div>
    </div>
  );
};

// "Sign in with a passkey" (password-less) button for the login page
export const PasskeyLoginButton: FC = () => {
  const t = useT();
  const fetchData = useFetch();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [supported, setSupported] = useState(false);
  useEffect(() => setSupported(passkeysSupported()), []);

  const go = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const optRes = await fetchData('/auth/passkey/login/options', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      if (optRes.status !== 201 && optRes.status !== 200) {
        throw new Error(await errorText(optRes, ''));
      }
      const { options, challengeId } = await optRes.json();
      const response = await startAuthentication({ optionsJSON: options });
      const res = await fetchData('/auth/passkey/login/verify', {
        method: 'POST',
        body: JSON.stringify({ challengeId, response }),
      });
      if (res.status !== 200) {
        throw new Error(await errorText(res, ''));
      }
    } catch (e: any) {
      setError(
        e?.name === 'NotAllowedError'
          ? t('sec_passkey_cancelled', 'The passkey prompt was cancelled.')
          : e?.message ||
              t('sec_passkey_failed', 'That passkey was not accepted.')
      );
      setLoading(false);
    }
  }, []);

  if (!supported) {
    return null;
  }
  return (
    <div className="flex flex-col gap-[6px]">
      <Button
        secondary
        onClick={go}
        loading={loading}
        className="rounded-[10px] !h-[48px]"
      >
        {t('sec_sign_in_passkey', 'Sign in with a passkey')}
      </Button>
      {!!error && (
        <div role="alert" className="text-red-400 text-[14px]">
          {error}
        </div>
      )}
    </div>
  );
};
