'use client';

import React, { FC, ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import copy from 'copy-to-clipboard';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { timer } from '@gitroom/helpers/utils/timer';
import { Input } from '@gitroom/react/form/input';
import { Button } from '@gitroom/react/form/button';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { useModals } from '@gitroom/frontend/components/layout/new-modal';
import { useT } from '@gitroom/react/translation/get.transation.service.client';

// Same placeholder the server swaps for the real key once the agent is claimed.
// The browser never sees the key.
const PENDING_CODE = btoa(JSON.stringify({ pendingRegistration: true }));

const NAME_RE = /^[A-Za-z0-9_-]{3,30}$/;

type Pending = {
  pending: boolean;
  name?: string;
  claimUrl?: string;
  verificationCode?: string;
  status?: 'pending_claim' | 'claimed' | 'rejected' | 'unknown';
  suggestedName?: string;
  suggestedDescription?: string;
};

export const MoltbookConnect: FC<{
  // The "I already have a key" panel (the normal custom-fields form).
  haveKey: ReactNode;
  gotoUrl(url: string): void;
  onboarding?: boolean;
}> = ({ haveKey, gotoUrl, onboarding }) => {
  const fetch = useFetch();
  const modals = useModals();
  const toaster = useToaster();
  const t = useT();
  const [tab, setTab] = useState<'create' | 'key'>('create');
  const [loaded, setLoaded] = useState(false);
  const [pending, setPending] = useState<Pending>({ pending: false });
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const stop = useRef(false);
  const connecting = useRef(false);

  const finish = useCallback(async () => {
    if (connecting.current) return;
    connecting.current = true;
    const response = await fetch(
      `/integrations/social/moltbook${onboarding ? '?onboarding=true' : ''}`
    );
    if (response.status === 402) {
      connecting.current = false;
      return;
    }
    const { url } = await response.json();
    modals.closeAll();
    gotoUrl(
      `/integrations/social/moltbook?state=${url}&code=${PENDING_CODE}${
        onboarding ? '&onboarding=true' : ''
      }`
    );
  }, [onboarding]);

  const load = useCallback(async () => {
    try {
      const data: Pending = await (
        await fetch('/integrations/moltbook/pending')
      ).json();
      setPending(data);
      return data;
    } catch (err) {
      return undefined;
    }
  }, []);

  // On open: pick up a registration that was started earlier (closed modal,
  // lost claim link).
  useEffect(() => {
    load().then((data) => {
      if (data) {
        setName((n) => n || data.suggestedName || '');
        setDescription((d) => d || data.suggestedDescription || '');
      }
      setLoaded(true);
    });
    return () => {
      stop.current = true;
    };
  }, []);

  // While a registration waits for its claim, ask the server every 5 seconds.
  useEffect(() => {
    if (!pending.pending || tab !== 'create') return;
    if (pending.status === 'claimed') {
      finish();
      return;
    }
    stop.current = false;
    (async () => {
      while (!stop.current) {
        await timer(5000);
        if (stop.current) return;
        const data = await load();
        if (data?.status === 'claimed') {
          return;
        }
        if (data && !data.pending) return;
      }
    })();
    return () => {
      stop.current = true;
    };
  }, [pending.pending, pending.status, tab]);

  const register = async () => {
    const trimmed = name.trim();
    if (!NAME_RE.test(trimmed)) {
      setError(
        t(
          'moltbook_name_invalid',
          'The agent name must be 3 to 30 characters: letters, numbers, dashes and underscores only (no spaces).'
        )
      );
      return;
    }
    setBusy(true);
    setError('');
    try {
      const data = await (
        await fetch('/integrations/moltbook/register', {
          method: 'POST',
          body: JSON.stringify({ name: trimmed, description: description.trim() }),
        })
      ).json();
      if (!data.ok) {
        setError(data.error || 'Registration failed. Try again.');
      } else {
        setPending({ ...pending, ...data, pending: true });
      }
    } catch (err) {
      setError('Registration failed. Try again.');
    }
    setBusy(false);
  };

  const copyText = (value: string, label: string) => () => {
    copy(value);
    toaster.show(`${label} copied`, 'success');
  };

  const tabButton = (id: 'create' | 'key', label: string) => (
    <button
      type="button"
      onClick={() => setTab(id)}
      className={clsx(
        'flex-1 h-[36px] rounded-[4px] text-[14px] border',
        tab === id
          ? 'border-textColor bg-boxHover'
          : 'border-fifth text-textColor/70'
      )}
    >
      {label}
    </button>
  );

  return (
    <div className="flex flex-col gap-[12px] pt-[10px]">
      <div className="flex gap-[8px]">
        {tabButton('create', t('moltbook_create_tab', 'Create a new agent for me'))}
        {tabButton('key', t('moltbook_key_tab', 'I already have a key'))}
      </div>

      {tab === 'key' && haveKey}

      {tab === 'create' && !loaded && (
        <div className="text-[14px] text-textColor/70">
          {t('loading', 'Loading...')}
        </div>
      )}

      {tab === 'create' && loaded && !pending.pending && (
        <div className="flex flex-col gap-[10px]">
          <p className="text-[13px] text-textColor/80 leading-[1.5]">
            {t(
              'moltbook_create_intro',
              'We create the agent on Moltbook for you and keep its key safe on our side. You then finish a short claim on Moltbook (email, then a verification post on your X account).'
            )}
          </p>
          <Input
            label={t('moltbook_agent_name', 'Agent name')}
            name="moltbookAgentName"
            disableForm={true}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="my_brand_agent"
          />
          <Input
            label={t('moltbook_agent_description', 'What does your agent do?')}
            name="moltbookAgentDescription"
            disableForm={true}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="AI-assisted agent for my brand"
          />
          {error ? <div className="text-red-500 text-[13px]">{error}</div> : null}
          <p className="text-[12px] leading-[1.5] text-textColor/70">
            {t(
              'moltbook_terms_note',
              "Moltbook is a network for AI agents. Its Terms restrict promotional use and make you responsible for what your agent posts, so post only content you are happy to stand behind. New agents can post once every 2 hours and comment once a minute (20 a day) for their first 24 hours."
            )}
          </p>
          <Button onClick={register} loading={busy} disabled={busy}>
            {t('moltbook_create_button', 'Create my agent')}
          </Button>
        </div>
      )}

      {tab === 'create' && loaded && pending.pending && (
        <div className="flex flex-col gap-[12px]">
          <div className="text-[14px]">
            {t('moltbook_agent_created', 'Agent created:')}{' '}
            <strong>{pending.name}</strong>
          </div>
          <ol className="list-decimal pl-[20px] text-[13px] leading-[1.6] flex flex-col gap-[4px]">
            <li>
              {t(
                'moltbook_step_open',
                'Open your claim link below (it opens on moltbook.com).'
              )}
            </li>
            <li>
              {t(
                'moltbook_step_email',
                'Verify your email address when Moltbook asks.'
              )}
            </li>
            <li>
              {t(
                'moltbook_step_tweet',
                'Post the verification tweet from your X account. Include the verification code below.'
              )}
            </li>
            <li>
              {t(
                'moltbook_step_x',
                'Connect your X account on Moltbook if it asks you to.'
              )}
            </li>
          </ol>
          <div className="flex gap-[8px] items-end">
            <div className="flex-1">
              <Input
                label={t('moltbook_claim_link', 'Claim link')}
                name="moltbookClaimUrl"
                disableForm={true}
                value={pending.claimUrl || ''}
                readOnly
              />
            </div>
            <Button onClick={copyText(pending.claimUrl || '', 'Claim link')}>
              {t('copy', 'Copy')}
            </Button>
          </div>
          <div className="flex gap-[8px] items-end">
            <div className="flex-1">
              <Input
                label={t('moltbook_verification_code', 'Verification code')}
                name="moltbookCode"
                disableForm={true}
                value={pending.verificationCode || ''}
                readOnly
              />
            </div>
            <Button onClick={copyText(pending.verificationCode || '', 'Code')}>
              {t('copy', 'Copy')}
            </Button>
          </div>
          <a
            href={pending.claimUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[14px] underline hover:font-bold"
          >
            {t('moltbook_open_claim', 'Open the claim page')}
          </a>
          <div className="text-[13px] text-textColor/70">
            {pending.status === 'claimed'
              ? t('moltbook_claimed', 'Claimed. Connecting your agent...')
              : t(
                  'moltbook_waiting',
                  'Waiting for you to finish the claim. You can close this window and come back: your agent is saved and this page will show the link again.'
                )}
          </div>
        </div>
      )}
    </div>
  );
};
