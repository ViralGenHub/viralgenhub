'use client';

import { FC, ReactNode, useCallback, useEffect, useState } from 'react';
import useSWR, { useSWRConfig } from 'swr';
import { toDataURL } from 'qrcode';
import { startRegistration } from '@simplewebauthn/browser';
import clsx from 'clsx';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { Button } from '@gitroom/react/form/button';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useToaster } from '@gitroom/react/toaster/toaster';
import {
  downloadTextFile,
  errorText,
  passkeysSupported,
} from '@gitroom/frontend/components/security/security.api';

const Card: FC<{ title: string; help?: string; children: ReactNode }> = ({
  title,
  help,
  children,
}) => (
  <section className="flex flex-col gap-[12px] p-[20px] rounded-[12px] border border-newTableBorder bg-newBgColor">
    <div>
      <h2 className="text-[18px] font-[600]">{title}</h2>
      {!!help && <p className="text-[14px] text-textItemBlur mt-[4px]">{help}</p>}
    </div>
    {children}
  </section>
);

const Field: FC<{
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  type?: string;
  label: string;
  inputMode?: 'numeric' | 'text';
  autoComplete?: string;
}> = ({ value, onChange, placeholder, type, label, inputMode, autoComplete }) => (
  <input
    type={type || 'text'}
    inputMode={inputMode}
    autoComplete={autoComplete}
    value={value}
    onChange={(e) => onChange(e.target.value)}
    placeholder={placeholder}
    aria-label={label}
    className="h-[44px] rounded-[8px] bg-newBgColorInner border border-newTableBorder px-[12px] outline-none"
  />
);

const when = (d?: string | null) => (d ? new Date(d).toLocaleString() : '');

// ---- recovery codes, shown once -------------------------------------------------
const RecoveryCodes: FC<{ codes: string[]; onDone: () => void }> = ({
  codes,
  onDone,
}) => {
  const t = useT();
  const toast = useToaster();
  const text = codes.join('\n');
  return (
    <div className="flex flex-col gap-[12px]">
      <div className="text-[14px]">
        {t(
          'sec_recovery_help',
          'Save these recovery codes now. Each one works once if you lose your phone. You will not see them again.'
        )}
      </div>
      <div className="grid grid-cols-2 gap-[8px] font-mono text-[15px] bg-newBgColorInner rounded-[8px] p-[14px]">
        {codes.map((c) => (
          <div key={c}>{c}</div>
        ))}
      </div>
      <div className="flex flex-wrap gap-[8px]">
        <Button
          secondary
          onClick={() => {
            navigator.clipboard?.writeText(text);
            toast.show(t('sec_copied', 'Copied'));
          }}
          className="rounded-[8px]"
        >
          {t('sec_copy', 'Copy')}
        </Button>
        <Button
          secondary
          onClick={() => downloadTextFile('viralgenhub-recovery-codes.txt', text + '\n')}
          className="rounded-[8px]"
        >
          {t('sec_download_txt', 'Download .txt')}
        </Button>
        <Button onClick={onDone} className="rounded-[8px]">
          {t('sec_saved_them', 'I have saved them')}
        </Button>
      </div>
    </div>
  );
};

// ---- authenticator app -----------------------------------------------------------
const Totp: FC<{ status: any; reload: () => void }> = ({ status, reload }) => {
  const t = useT();
  const fetchData = useFetch();
  const toast = useToaster();
  const [setup, setSetup] = useState<{ secret: string; qr: string } | null>(null);
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState<string[] | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [disabling, setDisabling] = useState(false);
  const [password, setPassword] = useState('');
  const [offCode, setOffCode] = useState('');

  const begin = useCallback(async () => {
    setLoading(true);
    setError('');
    const res = await fetchData('/security/totp/begin', { method: 'POST' });
    if (res.status >= 400) {
      setError(await errorText(res, t('sec_failed', 'Something went wrong.')));
    } else {
      const { secret, otpauthUrl } = await res.json();
      setSetup({ secret, qr: await toDataURL(otpauthUrl, { margin: 1, width: 192 }) });
    }
    setLoading(false);
  }, []);

  const confirm = useCallback(async () => {
    setLoading(true);
    setError('');
    const res = await fetchData('/security/totp/confirm', {
      method: 'POST',
      body: JSON.stringify({ code }),
    });
    if (res.status >= 400) {
      setError(await errorText(res, t('sec_wrong_code', 'That code is not right.')));
    } else {
      const body = await res.json();
      setCodes(body.recoveryCodes);
      setSetup(null);
      setCode('');
      reload();
    }
    setLoading(false);
  }, [code]);

  const regenerate = useCallback(async () => {
    const res = await fetchData('/security/recovery-codes/regenerate', { method: 'POST' });
    if (res.status < 400) {
      setCodes((await res.json()).recoveryCodes);
      reload();
    }
  }, []);

  const disable = useCallback(async () => {
    setLoading(true);
    setError('');
    const res = await fetchData('/security/totp/disable', {
      method: 'POST',
      body: JSON.stringify({
        password: password || undefined,
        ...(offCode.replace(/\s/g, '').length > 6
          ? { recoveryCode: offCode }
          : { code: offCode }),
      }),
    });
    if (res.status >= 400) {
      setError(await errorText(res, t('sec_failed', 'Something went wrong.')));
    } else {
      toast.show(t('sec_totp_off', 'Authenticator app turned off'));
      setDisabling(false);
      setPassword('');
      setOffCode('');
      reload();
    }
    setLoading(false);
  }, [password, offCode]);

  if (codes) {
    return (
      <Card title={t('sec_recovery_title', 'Recovery codes')}>
        <RecoveryCodes codes={codes} onDone={() => setCodes(null)} />
      </Card>
    );
  }

  return (
    <Card
      title={t('sec_totp_title', 'Authenticator app')}
      help={t(
        'sec_totp_help',
        'Ask for a 6-digit code from an app like Google Authenticator, 1Password or Authy every time you sign in.'
      )}
    >
      {status.totpEnabled ? (
        <>
          <div className="text-[14px]">
            {t('sec_totp_on', 'On since {{date}}. Recovery codes left: {{n}}.', {
              date: when(status.enabledAt),
              n: status.recoveryCodesLeft,
              interpolation: { escapeValue: false },
            })}
          </div>
          {!disabling ? (
            <div className="flex flex-wrap gap-[8px]">
              <Button secondary onClick={regenerate} className="rounded-[8px]">
                {t('sec_new_recovery', 'Make new recovery codes')}
              </Button>
              <Button secondary onClick={() => setDisabling(true)} className="rounded-[8px]">
                {t('sec_turn_off', 'Turn off')}
              </Button>
            </div>
          ) : (
            <div className="flex flex-col gap-[10px] max-w-[360px]">
              {status.hasPassword && (
                <Field
                  type="password"
                  value={password}
                  onChange={setPassword}
                  placeholder={t('label_password', 'Password')}
                  label={t('label_password', 'Password')}
                  autoComplete="current-password"
                />
              )}
              <Field
                value={offCode}
                onChange={setOffCode}
                placeholder={t('sec_code_or_recovery', 'Current code or a recovery code')}
                label={t('sec_code_label', 'Code')}
                autoComplete="one-time-code"
              />
              {!!error && <div role="alert" className="text-red-600 dark:text-red-400 text-[14px]">{error}</div>}
              <div className="flex gap-[8px]">
                <Button loading={loading} onClick={disable} className="rounded-[8px]">
                  {t('sec_turn_off', 'Turn off')}
                </Button>
                <Button secondary onClick={() => setDisabling(false)} className="rounded-[8px]">
                  {t('cancel', 'Cancel')}
                </Button>
              </div>
            </div>
          )}
        </>
      ) : !setup ? (
        <div>
          <Button loading={loading} onClick={begin} className="rounded-[8px]">
            {t('sec_set_up_totp', 'Set up authenticator app')}
          </Button>
          {!!error && <div role="alert" className="text-red-600 dark:text-red-400 text-[14px] mt-[8px]">{error}</div>}
        </div>
      ) : (
        <div className="flex flex-col gap-[12px] max-w-[420px]">
          <div className="text-[14px]">
            {t('sec_scan_qr', 'Scan this code with your authenticator app, then enter the 6-digit code it shows.')}
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={setup.qr}
            width={192}
            height={192}
            alt={t('sec_qr_alt', 'QR code for your authenticator app')}
            className="rounded-[8px] bg-white p-[4px]"
          />
          <div className="text-[13px] text-textItemBlur break-all">
            {t('sec_cant_scan', "Can't scan? Enter this key by hand:")}{' '}
            <span className="font-mono text-textColor">{setup.secret}</span>
          </div>
          <Field
            value={code}
            onChange={setCode}
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder={t('sec_code_placeholder', '123456')}
            label={t('sec_code_label', 'Code')}
          />
          {!!error && <div role="alert" className="text-red-600 dark:text-red-400 text-[14px]">{error}</div>}
          <div className="flex gap-[8px]">
            <Button loading={loading} onClick={confirm} className="rounded-[8px]">
              {t('sec_confirm_turn_on', 'Confirm and turn on')}
            </Button>
            <Button secondary onClick={() => setSetup(null)} className="rounded-[8px]">
              {t('cancel', 'Cancel')}
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
};

// ---- passkeys ---------------------------------------------------------------------
const Passkeys: FC<{ status: any; reload: () => void }> = ({ status, reload }) => {
  const t = useT();
  const fetchData = useFetch();
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [supported, setSupported] = useState(false);
  useEffect(() => setSupported(passkeysSupported()), []);

  const add = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const optRes = await fetchData('/security/passkeys/options', { method: 'POST' });
      if (optRes.status >= 400) {
        throw new Error(await errorText(optRes, ''));
      }
      const { options, challengeId } = await optRes.json();
      const response = await startRegistration({ optionsJSON: options });
      const res = await fetchData('/security/passkeys/verify', {
        method: 'POST',
        body: JSON.stringify({ challengeId, response, name }),
      });
      if (res.status >= 400) {
        throw new Error(await errorText(res, ''));
      }
      setName('');
      reload();
    } catch (e: any) {
      setError(
        e?.name === 'NotAllowedError'
          ? t('sec_passkey_cancelled', 'The passkey prompt was cancelled.')
          : e?.message || t('sec_passkey_add_failed', 'Could not add the passkey.')
      );
    }
    setLoading(false);
  }, [name]);

  const remove = useCallback(async (id: string) => {
    await fetchData(`/security/passkeys/${id}`, { method: 'DELETE' });
    reload();
  }, []);

  return (
    <Card
      title={t('sec_passkeys_title', 'Passkeys')}
      help={t(
        'sec_passkeys_help',
        'Use your fingerprint, face or a security key. A passkey can also sign you in without a password.'
      )}
    >
      {status.passkeys.length === 0 && (
        <div className="text-[14px] text-textItemBlur">
          {t('sec_no_passkeys', 'No passkeys yet.')}
        </div>
      )}
      <ul className="flex flex-col gap-[8px]">
        {status.passkeys.map((p: any) => (
          <li
            key={p.id}
            className="flex items-center justify-between gap-[12px] bg-newBgColorInner rounded-[8px] px-[14px] py-[10px]"
          >
            <div>
              <div className="font-[600]">{p.name}</div>
              <div className="text-[12px] text-textItemBlur">
                {t('sec_added', 'Added {{date}}', { date: when(p.createdAt), interpolation: { escapeValue: false } })}
                {p.lastUsedAt
                  ? ' · ' + t('sec_last_used', 'Last used {{date}}', { date: when(p.lastUsedAt), interpolation: { escapeValue: false } })
                  : ''}
              </div>
            </div>
            <Button secondary onClick={() => remove(p.id)} className="rounded-[8px]">
              {t('sec_remove', 'Remove')}
            </Button>
          </li>
        ))}
      </ul>
      {supported ? (
        <div className="flex flex-col gap-[8px] max-w-[360px]">
          <Field
            value={name}
            onChange={setName}
            placeholder={t('sec_passkey_name', 'Name, e.g. MacBook or YubiKey')}
            label={t('sec_passkey_name_label', 'Passkey name')}
          />
          {!!error && <div role="alert" className="text-red-600 dark:text-red-400 text-[14px]">{error}</div>}
          <div>
            <Button loading={loading} onClick={add} className="rounded-[8px]">
              {t('sec_add_passkey', 'Add a passkey')}
            </Button>
          </div>
        </div>
      ) : (
        <div className="text-[14px] text-textItemBlur">
          {t('sec_passkeys_unsupported', 'This browser does not support passkeys.')}
        </div>
      )}
    </Card>
  );
};

// ---- sessions ----------------------------------------------------------------------
const Sessions: FC = () => {
  const t = useT();
  const fetchData = useFetch();
  const { data, mutate } = useSWR('security-sessions', async () =>
    (await fetchData('/security/sessions')).json()
  );

  const out = useCallback(async (id: string) => {
    await fetchData(`/security/sessions/${id}`, { method: 'DELETE' });
    mutate();
  }, []);
  const outOthers = useCallback(async () => {
    await fetchData('/security/sessions/revoke-others', { method: 'POST' });
    mutate();
  }, []);

  const list: any[] = data || [];
  return (
    <Card
      title={t('sec_sessions_title', 'Where you are signed in')}
      help={t(
        'sec_sessions_help',
        'Sign out any browser you do not recognise.'
      )}
    >
      <ul className="flex flex-col gap-[8px]">
        {list.map((s) => (
          <li
            key={s.id}
            className="flex items-center justify-between gap-[12px] bg-newBgColorInner rounded-[8px] px-[14px] py-[10px]"
          >
            <div>
              <div className="font-[600]">
                {s.device}
                {s.current && (
                  <span className="ms-[8px] text-[12px] text-green-700 dark:text-green-400">
                    {t('sec_this_device', 'This device')}
                  </span>
                )}
              </div>
              <div className="text-[12px] text-textItemBlur">
                {s.country ? s.country + ' · ' : ''}
                {t('sec_signed_in', 'Signed in {{date}}', { date: when(s.createdAt), interpolation: { escapeValue: false } })}
                {' · '}
                {t('sec_last_active', 'Last active {{date}}', { date: when(s.lastSeenAt), interpolation: { escapeValue: false } })}
              </div>
            </div>
            {!s.current && (
              <Button secondary onClick={() => out(s.id)} className="rounded-[8px]">
                {t('sec_sign_out', 'Sign out')}
              </Button>
            )}
          </li>
        ))}
      </ul>
      {list.some((s) => !s.current) && (
        <div>
          <Button secondary onClick={outOthers} className="rounded-[8px]">
            {t('sec_sign_out_others', 'Sign out everywhere else')}
          </Button>
        </div>
      )}
    </Card>
  );
};

// ---- workspace requirement -------------------------------------------------------------
const Workspace: FC<{ status: any; reload: () => void }> = ({ status, reload }) => {
  const t = useT();
  const fetchData = useFetch();
  const on = !!status.workspace.requireTwoFactorSince;
  const toggle = useCallback(async () => {
    await fetchData('/security/workspace/require-two-factor', {
      method: 'POST',
      body: JSON.stringify({ enabled: !on }),
    });
    reload();
  }, [on]);
  if (!status.workspace.canManage) {
    return null;
  }
  return (
    <Card
      title={t('sec_workspace_title', 'Require 2FA for everyone in this workspace')}
      help={t(
        'sec_workspace_help',
        'Members without two-step sign-in get 7 days to set it up, then are blocked until they do.'
      )}
    >
      <label className="flex items-center gap-[10px] cursor-pointer">
        <input type="checkbox" checked={on} onChange={toggle} />
        <span>
          {on
            ? t('sec_workspace_on', 'Required since {{date}}', {
                date: when(status.workspace.requireTwoFactorSince),
                interpolation: { escapeValue: false },
              })
            : t('sec_workspace_off', 'Not required')}
        </span>
      </label>
    </Card>
  );
};

export const SecuritySettings: FC = () => {
  const t = useT();
  const fetchData = useFetch();
  const { data: status, mutate } = useSWR('security-status', async () =>
    (await fetchData('/security/status')).json()
  );
  const { mutate: globalMutate } = useSWRConfig();
  // /user/self carries the `security` block the reminder banner reads
  // (security.notice.tsx): read it again so the banner follows at once
  const reload = useCallback(() => {
    mutate();
    globalMutate('/user/self');
  }, []);

  if (!status) {
    return <div className="p-[12px]">{t('sec_loading', 'Loading...')}</div>;
  }

  const policy = status.policy;
  return (
    <div className="flex flex-col gap-[16px]">
      <div>
        <h1 className="text-[22px] font-[600]">{t('sec_title', 'Security')}</h1>
      </div>
      {policy.forceSetup && (
        <div
          role="alert"
          className={clsx(
            'rounded-[10px] border p-[14px] text-[14px]',
            policy.blocked || policy.reason === 'staff'
              ? 'border-red-500/40 bg-red-500/10'
              : 'border-amber-500/40 bg-amber-500/10'
          )}
        >
          {policy.reason === 'staff'
            ? t('sec_must_staff_admin', 'Staff accounts need two-step sign-in to use the admin area. The rest of the app works without it.')
            : policy.blocked
            ? t('sec_must_blocked', 'Your workspace requires two-step sign-in. Set it up below to continue using the app.')
            : t('sec_must_grace', 'Your workspace requires two-step sign-in. You have {{n}} day(s) left to set it up.', {
                n: policy.graceDaysLeft,
              })}
        </div>
      )}
      <Totp status={status} reload={reload} />
      <Passkeys status={status} reload={reload} />
      <Sessions />
      <Workspace status={status} reload={reload} />
    </div>
  );
};
