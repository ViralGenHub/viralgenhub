'use client';

import { PlatformIcon } from '@gitroom/frontend/components/launches/platform.icon';
import { stashExtensionCode } from '@gitroom/frontend/components/launches/extension.code.stash';
import { useModals } from '@gitroom/frontend/components/layout/new-modal';
import React, { FC, useCallback, useEffect, useMemo, useState } from 'react';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { Input } from '@gitroom/react/form/input';
import { ConnectHelpLink } from '@gitroom/frontend/components/launches/connect-help-link';
import { getCustomFieldPlaceholder } from '@gitroom/frontend/components/launches/custom-field-placeholders';
import { FieldValues, FormProvider, useForm } from 'react-hook-form';
import { Button } from '@gitroom/react/form/button';
import { classValidatorResolver } from '@hookform/resolvers/class-validator';
import { ApiKeyDto } from '@gitroom/nestjs-libraries/dtos/integrations/api.key.dto';
import { useRouter } from 'next/navigation';
import { TopTitle } from '@gitroom/frontend/components/launches/helpers/top.title.component';
import { useVariables } from '@gitroom/react/helpers/variable.context';
import { useBrowserExtension } from '@gitroom/frontend/components/launches/helpers/use.browser.extension';
import { browserLabel } from '@gitroom/helpers/utils/browser.extension';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { object, string } from 'yup';
import { yupResolver } from '@hookform/resolvers/yup';
import { MoltbookConnect } from '@gitroom/frontend/components/launches/moltbook.connect';
import { web3List } from '@gitroom/frontend/components/launches/web3/web3.list';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import clsx from 'clsx';
import copy from 'copy-to-clipboard';
import { capitalize } from 'lodash';
import {
  EarlyAccessBadges,
  isLockedTile,
  useOpenEarlyAccess,
} from '@gitroom/frontend/components/launches/early-access.dialog';
import {
  browserStore,
  clearEarlyIntent,
  decideEarlyIntent,
  peekEarlyIntent,
  takeEarlyIntent,
} from '@gitroom/helpers/utils/early.access.intent';
const resolver = classValidatorResolver(ApiKeyDto);

// The platforms the current organization may connect: /integrations leaves out
// HIDDEN_PROVIDERS, /integrations/preview adds back the hidden ones this
// organization may still connect (PREVIEW_PROVIDERS). Every "connect a channel"
// surface (add-channel dialog, onboarding) loads its list through here so a
// hidden platform never shows up anywhere.
export const loadConnectableProviders = async (
  fetch: ReturnType<typeof useFetch>
) => {
  const data = await (await fetch('/integrations')).json();
  const preview = await (await fetch('/integrations/preview')).json();
  data.social = [
    ...(data.social || []),
    ...(preview?.social || []).map((p: any) => ({ ...p, preview: true })),
  ];
  return data as {
    social: any[];
    article: any[];
  };
};

// autoOpenEarly: act on a stashed "Join the waitlist" link (see
// early-access.intent.tsx) once the list is on screen.
export const useAddProvider = (
  update?: () => void,
  invite?: boolean,
  autoOpenEarly?: boolean
) => {
  const modal = useModals();
  const fetch = useFetch();
  return useCallback(async () => {
    const data = await loadConnectableProviders(fetch);
    // A waitlist link for a platform this server does not list: drop it and
    // do not open anything.
    if (
      autoOpenEarly &&
      decideEarlyIntent(peekEarlyIntent(browserStore()), data.social).kind ===
        'none'
    ) {
      clearEarlyIntent(browserStore());
      return;
    }
    modal.openModal({
      title: 'Add Channel',
      withCloseButton: true,
      children: (
        <AddProviderComponent
          invite={!!invite}
          update={update}
          autoOpenEarly={autoOpenEarly}
          {...data}
        />
      ),
    });
  }, []);
};
export const AddProviderButton: FC<{
  update?: () => void;
}> = (props) => {
  const { update } = props;
  const add = useAddProvider(update);
  const invite = useAddProvider(update, true);
  const t = useT();

  return (
    <div className="flex group-[.sidebar]:block gap-[8px]">
      <button
        className="flex-1 group-[.sidebar]:w-[100%] group-[.sidebar]:flex-none text-btnText bg-btnSimple h-[44px] pt-[12px] pb-[14px] ps-[16px] pe-[20px] justify-center items-center flex rounded-[8px] gap-[8px]"
        onClick={add}
      >
        <div>
          <svg
            xmlns="http://www.w3.org/2000/svg"
            width="20"
            height="20"
            viewBox="0 0 20 20"
            fill="none"
          >
            <path
              d="M1.66675 10.0417C3.35907 10.2299 4.93698 10.9884 6.14101 12.1924C7.34504 13.3964 8.10353 14.9743 8.29175 16.6667M1.66675 13.4167C2.46749 13.58 3.20253 13.9751 3.7804 14.553C4.35827 15.1309 4.75344 15.8659 4.91675 16.6667M1.66675 16.6667H1.67508M11.6667 17.5H14.3334C15.7335 17.5 16.4336 17.5 16.9684 17.2275C17.4388 16.9878 17.8212 16.6054 18.0609 16.135C18.3334 15.6002 18.3334 14.9001 18.3334 13.5V6.5C18.3334 5.09987 18.3334 4.3998 18.0609 3.86502C17.8212 3.39462 17.4388 3.01217 16.9684 2.77248C16.4336 2.5 15.7335 2.5 14.3334 2.5H5.66675C4.26662 2.5 3.56655 2.5 3.03177 2.77248C2.56137 3.01217 2.17892 3.39462 1.93923 3.86502C1.66675 4.3998 1.66675 5.09987 1.66675 6.5V6.66667"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>
        <div className="text-start text-[14px] group-[.sidebar]:hidden">
          {t('add_channel', 'Add Channel')}
        </div>
      </button>
      <button
        onClick={invite}
        data-tooltip-id="tooltip"
        data-tooltip-content={t(
          'invite_link',
          'Send Invite Link to a customer to add channel'
        )}
        className="group-[.sidebar]:hidden min-h-[44px] min-w-[44px] bg-btnSimple justify-center items-center flex rounded-[8px] cursor-pointer"
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width="20"
          height="20"
          viewBox="0 0 16 16"
          fill="none"
        >
          <g clipPath="url(#clip0_2452_193804)">
            <path
              d="M6.6668 8.66599C6.9531 9.04875 7.31837 9.36545 7.73783 9.59462C8.1573 9.82379 8.62114 9.96007 9.0979 9.99422C9.57466 10.0284 10.0532 9.95957 10.501 9.79251C10.9489 9.62546 11.3555 9.36404 11.6935 9.02599L13.6935 7.02599C14.3007 6.39732 14.6366 5.55531 14.629 4.68132C14.6215 3.80733 14.2709 2.97129 13.6529 2.35326C13.0348 1.73524 12.1988 1.38467 11.3248 1.37708C10.4508 1.36948 9.60881 1.70547 8.98013 2.31266L7.83347 3.45266M9.33347 7.33266C9.04716 6.94991 8.68189 6.6332 8.26243 6.40403C7.84297 6.17486 7.37913 6.03858 6.90237 6.00444C6.4256 5.97029 5.94708 6.03908 5.49924 6.20614C5.0514 6.3732 4.64472 6.63461 4.3068 6.97266L2.3068 8.97266C1.69961 9.60133 1.36363 10.4433 1.37122 11.3173C1.37881 12.1913 1.72938 13.0274 2.3474 13.6454C2.96543 14.2634 3.80147 14.614 4.67546 14.6216C5.54945 14.6292 6.39146 14.2932 7.02013 13.686L8.16013 12.546"
              stroke="currentColor"
              strokeWidth="1.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            ></path>
          </g>
          <defs>
            <clipPath id="clip0_2452_193804">
              <rect width="16" height="16" fill="textColor"></rect>
            </clipPath>
          </defs>
        </svg>
      </button>
    </div>
  );
};

export const UrlModal: FC<{
  gotoUrl(url: string): void;
}> = (props) => {
  const { gotoUrl } = props;
  const methods = useForm({
    mode: 'onChange',
  });

  const t = useT();

  const submit = useCallback(async (data: FieldValues) => {
    gotoUrl(data.url);
  }, []);
  return (
    <div className="rounded-[4px] border border-customColor6 bg-sixth px-[16px] pb-[16px] relative">
      <TopTitle title={`Instance URL`} />
      <button
        onClick={close}
        className="outline-none absolute end-[20px] top-[20px] mantine-UnstyledButton-root mantine-ActionIcon-root hover:bg-tableBorder cursor-pointer mantine-Modal-close mantine-1dcetaa"
        type="button"
      >
        <svg
          viewBox="0 0 15 15"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          width="16"
          height="16"
        >
          <path
            d="M11.7816 4.03157C12.0062 3.80702 12.0062 3.44295 11.7816 3.2184C11.5571 2.99385 11.193 2.99385 10.9685 3.2184L7.50005 6.68682L4.03164 3.2184C3.80708 2.99385 3.44301 2.99385 3.21846 3.2184C2.99391 3.44295 2.99391 3.80702 3.21846 4.03157L6.68688 7.49999L3.21846 10.9684C2.99391 11.193 2.99391 11.557 3.21846 11.7816C3.44301 12.0061 3.80708 12.0061 4.03164 11.7816L7.50005 8.31316L10.9685 11.7816C11.193 12.0061 11.5571 12.0061 11.7816 11.7816C12.0062 11.557 12.0062 11.193 11.7816 10.9684L8.31322 7.49999L11.7816 4.03157Z"
            fill="currentColor"
            fillRule="evenodd"
            clipRule="evenodd"
          ></path>
        </svg>
      </button>
      <FormProvider {...methods}>
        <form
          className="gap-[8px] flex flex-col"
          onSubmit={methods.handleSubmit(submit)}
        >
          <div className="pt-[10px]">
            <Input
              label="URL"
              name="url"
              placeholder={getCustomFieldPlaceholder('mastodon-custom', 'url')}
              className="[&_input::placeholder]:text-newTextColor/50"
            />
          </div>
          <ConnectHelpLink identifier="mastodon-custom" />
          <div>
            <Button type="submit">{t('connect', 'Connect')}</Button>
          </div>
        </form>
      </FormProvider>
    </div>
  );
};
export const CustomVariables: FC<{
  variables: Array<{
    key: string;
    label: string;
    defaultValue?: string;
    validation: string;
    type: 'text' | 'password';
    hint?: string;
    note?: string;
    optional?: boolean;
    placeholder?: string;
  }>;
  close?: () => void;
  identifier: string;
  gotoUrl(url: string): void;
  onboarding?: boolean;
}> = (props) => {
  const { close, gotoUrl, identifier, variables, onboarding } = props;
  const fetch = useFetch();
  const modals = useModals();
  const schema = useMemo(() => {
    return object({
      ...variables.reduce((aIcc, item) => {
        const splitter = item.validation.split('/');
        const regex = new RegExp(
          splitter.slice(1, -1).join('/'),
          splitter.pop()
        );
        return {
          ...aIcc,
          [item.key]: item.optional
            ? string().matches(regex, {
                message: `${item.label} is invalid`,
                excludeEmptyString: true,
              })
            : string().matches(regex, `${item.label} is invalid`).required(),
        };
      }, {}),
    });
  }, [variables]);
  const methods = useForm({
    mode: 'onChange',
    resolver: yupResolver(schema),
    values: variables.reduce(
      (acc, item) => ({
        ...acc,
        ...(item.defaultValue
          ? {
              [item.key]: item.defaultValue,
            }
          : {}),
      }),
      {}
    ),
  });
  const submit = useCallback(
    async (data: FieldValues) => {
      const response = await fetch(
        `/integrations/social/${identifier}${
          onboarding ? '?onboarding=true' : ''
        }`
      );
      if (response.status === 402) {
        return;
      }
      const { url } = await response.json();
      modals.closeAll();
      gotoUrl(
        `/integrations/social/${identifier}?state=${url}&code=${Buffer.from(
          JSON.stringify(data)
        ).toString('base64')}${onboarding ? '&onboarding=true' : ''}`
      );
    },
    [variables, onboarding]
  );

  const t = useT();

  return (
    <div className="rounded-[4px] relative">
      <FormProvider {...methods}>
        <form
          className="gap-[8px] flex flex-col pt-[10px]"
          onSubmit={methods.handleSubmit(submit)}
        >
          {variables.map((variable) => (
            <div key={variable.key}>
              {variable.hint ? (
                <div className="flex flex-col gap-[6px]">
                  <div className="text-[14px] flex items-center gap-[6px]">
                    <span>{variable.label}</span>
                    <span
                      data-tooltip-id="tooltip"
                      data-tooltip-content={variable.hint}
                      className="w-[16px] h-[16px] rounded-full border border-textColor/60 text-textColor/60 flex items-center justify-center text-[11px] leading-none cursor-help select-none"
                    >
                      i
                    </span>
                  </div>
                  <Input
                    label=""
                    name={variable.key}
                    placeholder={getCustomFieldPlaceholder(
                      identifier,
                      variable.key,
                      variable.placeholder
                    )}
                    className="[&_input::placeholder]:text-newTextColor/50"
                    type={variable.type == 'text' ? 'text' : 'password'}
                  />
                </div>
              ) : (
                <Input
                  label={variable.label}
                  name={variable.key}
                  placeholder={getCustomFieldPlaceholder(
                    identifier,
                    variable.key,
                    variable.placeholder
                  )}
                  className="[&_input::placeholder]:text-newTextColor/50"
                  type={variable.type == 'text' ? 'text' : 'password'}
                />
              )}
              {variable.note ? (
                <p className="mt-[8px] text-[12px] leading-[1.5] text-textColor/70">
                  {variable.note}
                </p>
              ) : null}
            </div>
          ))}
          <div>
            <ConnectHelpLink identifier={identifier} />
            <Button type="submit">{t('connect', 'Connect')}</Button>
          </div>
        </form>
      </FormProvider>
    </div>
  );
};
const ExtensionNotFound: FC = () => {
  const modals = useModals();
  const { install, browser } = useBrowserExtension();
  const t = useT();
  return (
    <div className="flex flex-col gap-[16px] pt-[8px]">
      {install ? (
        <>
          <p className="text-[14px] text-textColor/80">
            {t(
              'extension_not_available',
              'The ViralGenHub browser extension is not installed. You need to install it before connecting this channel.'
            )}
          </p>
          <p className="text-[13px] text-textColor/70">
            {t(
              'vgh_extension_install_from',
              'Install it from the {{store}}, then click the channel again.',
              { store: install.storeName }
            )}{' '}
            <a
              href="https://viralgenhub.com/help/connect/skool"
              target="_blank"
              rel="noopener noreferrer"
              className="underline hover:font-bold"
            >
              {t('vgh_extension_supported_browsers', 'Supported browsers')}
            </a>
          </p>
          {browser === 'safari' && (
            <p className="text-[13px] text-textColor/70">
              {t(
                'vgh_extension_safari_steps',
                'Safari: open the ViralGenHub app once after installing, turn the extension on in Safari > Settings > Extensions, then click Edit Websites and allow skool.com and app.viralgenhub.com.'
              )}
            </p>
          )}
        </>
      ) : (
        <p className="text-[14px] text-textColor/80">
          {t(
            'vgh_extension_not_for_browser',
            'The ViralGenHub extension is not available for {{browser}} yet. Connect this channel from Chrome or Microsoft Edge; once it is connected you can schedule posts from any browser.',
            { browser: browserLabel(browser) }
          )}{' '}
          <a
            href="https://viralgenhub.com/help/connect/skool"
            target="_blank"
            rel="noopener noreferrer"
            className="underline hover:font-bold"
          >
            {t('vgh_extension_supported_browsers', 'Supported browsers')}
          </a>
        </p>
      )}
      <div className="flex gap-[10px]">
        {install && (
          <Button
            type="button"
            className="flex-1"
            onClick={() => {
              window.open(install.url, '_blank');
              modals.closeCurrent();
            }}
          >
            {t('install_extension', 'Install Extension')}
          </Button>
        )}
        <Button
          type="button"
          className="flex-1 !bg-transparent border border-tableBorder text-textColor"
          onClick={() => modals.closeCurrent()}
        >
          {t('cancel', 'Cancel')}
        </Button>
      </div>
    </div>
  );
};

const ChromeExtensionWarning: FC<{
  onConfirm: () => void;
  onCancel: () => void;
}> = ({ onConfirm, onCancel }) => {
  const modals = useModals();
  const t = useT();
  return (
    <div className="flex flex-col gap-[16px] pt-[8px]">
      <p className="text-[14px] text-textColor/80">
        {t(
          'chrome_extension_warning_intro',
          'This channel connects via the browser extension. Please be aware of the following:'
        )}
      </p>
      <ul className="flex flex-col gap-[8px] list-disc ps-[20px] text-[14px] text-textColor/80">
        <li>
          {t(
            'chrome_extension_warning_tos',
            'Using a browser extension to interact with a platform may violate its terms of service and could result in your account being suspended or banned.'
          )}
        </li>
        <li>
          {t(
            'chrome_extension_warning_unstable',
            'This method is not as reliable as native integrations and may experience random disconnections.'
          )}
        </li>
        <li>
          {t(
            'chrome_extension_warning_reconnect',
            'You may need to reconnect periodically if the session expires.'
          )}
        </li>
        <li>
          We will store your cookies securely to facilitate the connection.
        </li>
        <li>
          ViralGenHub does not take responsibility for any issues arising or
          account termination due to the use of this method.
        </li>
      </ul>
      <div className="flex gap-[10px] mt-[8px]">
        <Button
          type="button"
          className="flex-1"
          onClick={() => {
            modals.closeCurrent();
            onConfirm();
          }}
        >
          {t('i_understand_continue', 'I understand, continue')}
        </Button>
        <Button
          type="button"
          className="flex-1 !bg-transparent border border-tableBorder text-textColor"
          onClick={() => {
            modals.closeCurrent();
            onCancel();
          }}
        >
          {t('cancel', 'Cancel')}
        </Button>
      </div>
    </div>
  );
};

export const AddProviderComponent: FC<{
  social: Array<{
    identifier: string;
    name: string;
    toolTip?: string;
    isExternal: boolean;
    isWeb3: boolean;
    isChromeExtension?: boolean;
    // a hidden platform this workspace may connect (PREVIEW_PROVIDERS)
    preview?: boolean;
    // early access tiers (see early-access.dialog.tsx)
    testerAccess?: boolean;
    comingSoon?: boolean;
    // a staff-only platform this workspace may connect (STAFF_PROVIDERS)
    staff?: boolean;
    waiting?: number;
    myRequest?: string;
    extensionCookies?: Array<{
      name: string;
      domain: string;
    }>;
    customFields?: Array<{
      key: string;
      label: string;
      validation: string;
      type: 'text' | 'password';
      hint?: string;
      note?: string;
      optional?: boolean;
    }>;
  }>;
  article: Array<{
    identifier: string;
    name: string;
  }>;
  invite: boolean;
  update?: () => void;
  onboarding?: boolean;
  isMobile?: boolean;
  autoOpenEarly?: boolean;
}> = (props) => {
  const { update, social, article, onboarding, isMobile, autoOpenEarly } =
    props;
  const { isGeneral } = useVariables();
  const extension = useBrowserExtension();
  const toaster = useToaster();
  const router = useRouter();
  const fetch = useFetch();
  const modal = useModals();
  const [requested, setRequested] = useState<string[]>([]);
  const openEarlyAccess = useOpenEarlyAccess(
    useCallback((provider: string) => setRequested((r) => [...r, provider]), [])
  );
  const t = useT();
  // The platform a "Join the waitlist" link pointed at, when it can already be
  // connected: the tile is outlined and focused, the user still clicks it.
  const [highlight, setHighlight] = useState('');
  useEffect(() => {
    if (!autoOpenEarly || props.invite) {
      return;
    }
    const action = decideEarlyIntent(takeEarlyIntent(browserStore()), social);
    if (action.kind === 'request' || action.kind === 'status') {
      openEarly(action.item);
    } else if (action.kind === 'connect') {
      setHighlight(action.item.identifier);
      toaster.show(
        t(
          'vgh_early_connect_now',
          '{{name}} is ready to connect: click it to add your account',
          { name: action.item.name }
        ),
        'success'
      );
    }
  }, []);
  useEffect(() => {
    if (highlight) {
      const tile = document.querySelector<HTMLElement>(
        `[data-provider-tile="${highlight}"]`
      );
      tile?.scrollIntoView({ block: 'center' });
      tile?.focus();
    }
  }, [highlight]);
  const getSocialLink = useCallback(
    (
        invite: boolean,
        identifier: string,
        isExternal: boolean,
        isWeb3: boolean,
        isChromeExtension?: boolean,
        customFields?: Array<{
          key: string;
          label: string;
          validation: string;
          defaultValue?: string;
          type: 'text' | 'password';
          hint?: string;
          note?: string;
          optional?: boolean;
        }>
      ) =>
      async () => {
        const onboardingParam = onboarding ? 'onboarding=true' : '';
        const openWeb3 = async () => {
          const { component: Web3Providers } = web3List.find(
            (item) => item.identifier === identifier
          )!;
          const response = await fetch(
            `/integrations/social/${identifier}${
              onboarding ? '?onboarding=true' : ''
            }`
          );
          if (response.status === 402) {
            return;
          }
          const { url } = await response.json();
          modal.openModal({
            title: `Add ${capitalize(identifier)}`,
            withCloseButton: true,
            ...(isMobile ? { removeLayout: true, fullScreen: true } : {}),
            classNames: {
              modal: 'bg-transparent text-textColor',
            },
            children: (
              <div
                {...(isMobile ? { className: 'h-full bg-black p-[20px]' } : {})}
              >
                <Web3Providers
                  onComplete={(code, newState) => {
                    window.location.href = `/integrations/social/${identifier}?code=${encodeURIComponent(
                      code
                    )}&state=${newState}${
                      onboarding ? '&onboarding=true' : ''
                    }`;
                  }}
                  nonce={url}
                />
              </div>
            ),
          });
          return;
        };
        const gotoIntegration = async (externalUrl?: string) => {
          // Mobile WebView: reuse the existing `externalUrl` param to
          // carry the `postiz://` deep link so the backend redirects
          // back to the iOS/Android app after OAuth completes, instead
          // of the default web redirect.
          const params = [
            `externalUrl=${encodeURIComponent(externalUrl)}`,
            onboardingParam,
            isMobile
              ? `redirectUrl=${encodeURIComponent('postiz://integrations')}`
              : '',
          ]
            .filter(Boolean)
            .join('&');
          const response = await fetch(
            `/integrations/social/${identifier}${params ? `?${params}` : ''}`
          );
          if (response.status === 402) {
            return;
          }
          const { url, err } = await response.json();
          if (err) {
            toaster.show(
              t(
                'could_not_connect_to_platform',
                'Could not connect to the platform'
              ),
              'warning'
            );
            return;
          }

          if (invite) {
            toaster.show(
              'Invite link copied to clipboard, link will be available for 1 hour',
              'success'
            );
            modal.closeAll();
            copy(url);
            return;
          }

          if (isMobile) {
            // In the mobile WebView the OAuth provider (Google, Facebook,
            // etc.) typically refuses in-WebView sign-in. Post the URL
            // out to React Native so it can open the system browser;
            // `window.open`/`location.href` aren't reliable here because
            // RN WebView doesn't always route them through the native
            // navigation intercept. The backend redirects back to the
            // app via `postiz://` once OAuth completes.
            const rn = (window as any).ReactNativeWebView;
            if (rn && typeof rn.postMessage === 'function') {
              rn.postMessage(JSON.stringify({ type: 'open-external', url }));
              return;
            }
            window.open(url, '_blank');
            return;
          }

          window.location.href = url;
        };
        if (isWeb3) {
          openWeb3();
          return;
        }
        if (isChromeExtension) {
          const confirmed = await new Promise<boolean>((resolve) => {
            modal.openModal({
              title: t('chrome_extension_notice', 'Browser Extension Notice'),
              withCloseButton: true,
              onClose: () => resolve(false),
              children: (
                <ChromeExtensionWarning
                  onConfirm={() => {
                    resolve(true);
                  }}
                  onCancel={() => {
                    resolve(false);
                  }}
                />
              ),
            });
          });
          if (!confirmed) {
            return;
          }
          const notFound = () =>
            modal.openModal({
              title: t('extension_not_available_title', 'Extension Not Found'),
              withCloseButton: true,
              children: <ExtensionNotFound />,
            });
          if (!extension.configured) {
            notFound();
            return;
          }
          try {
            // Chromium/Safari by extension ID, Firefox via the extension's
            // page bridge; a short wait is enough for a local extension.
            const pong = await extension.client.send({ type: 'PING' }, 2500);
            if (!pong?.status) {
              throw new Error('Extension not reachable');
            }
          } catch {
            notFound();
            return;
          }
          try {
            const cookieResponse = await extension.client.send({
              type: 'GET_COOKIES',
              provider: identifier,
            });
            if (!cookieResponse.success) {
              toaster.show(
                cookieResponse.error ||
                  t(
                    'extension_cookies_missing',
                    'Could not get cookies. Please log in to the platform first.'
                  ),
                'warning'
              );
              return;
            }
            const response = await fetch(
              `/integrations/social/${identifier}${
                onboarding ? '?onboarding=true' : ''
              }`
            );
            if (response.status === 402) {
              return;
            }
            const { url } = await response.json();
            // Cookies never go in the URL: stash them for the next page, which
            // POSTs them in the request body.
            if (
              !stashExtensionCode(
                url,
                Buffer.from(JSON.stringify(cookieResponse.cookies)).toString(
                  'base64'
                )
              )
            ) {
              toaster.show(
                t(
                  'extension_communication_error',
                  'Failed to communicate with the browser extension.'
                ),
                'warning'
              );
              return;
            }
            modal.closeAll();
            window.location.href = `/integrations/social/${identifier}?state=${url}${
              onboarding ? '&onboarding=true' : ''
            }`;
          } catch {
            toaster.show(
              t(
                'extension_communication_error',
                'Failed to communicate with the browser extension.'
              ),
              'warning'
            );
          }
          return;
        }
        if (isExternal) {
          modal.openModal({
            title: 'URL',
            withCloseButton: true,
            ...(isMobile ? { removeLayout: true, fullScreen: true } : {}),
            classNames: {
              modal: 'bg-transparent text-textColor',
            },
            children: <UrlModal gotoUrl={gotoIntegration} />,
          });
          return;
        }
        if (customFields) {
          modal.openModal({
            title: t('add_provider_title', 'Add Provider'),
            withCloseButton: true,
            ...(isMobile ? { removeLayout: true, fullScreen: true } : {}),
            classNames: {
              modal: 'bg-transparent text-textColor',
            },
            children: (
              <div
                {...(isMobile ? { className: 'h-full bg-black p-[20px]' } : {})}
              >
                {identifier === 'moltbook' ? (
                  <MoltbookConnect
                    gotoUrl={(url: string) => router.push(url)}
                    onboarding={onboarding}
                    haveKey={
                      <CustomVariables
                        identifier={identifier}
                        gotoUrl={(url: string) => router.push(url)}
                        variables={customFields}
                        onboarding={onboarding}
                      />
                    }
                  />
                ) : (
                  <CustomVariables
                    identifier={identifier}
                    gotoUrl={(url: string) => router.push(url)}
                    variables={customFields}
                    onboarding={onboarding}
                  />
                )}
              </div>
            ),
          });
          return;
        }
        await gotoIntegration();
      },
    [onboarding, extension]
  );

  // After a waitlist / tester request, offer a few platforms that can be
  // connected right now; picking one runs the same connect flow as its tile.
  const openEarly = (item: (typeof social)[number]) => {
    const live = social.filter(
      (p) =>
        !p.preview &&
        !isLockedTile(p) &&
        (!p.isChromeExtension || extension.configured)
    );
    openEarlyAccess(item, {
      suggest: live.slice(0, 4).map((p) => ({
        identifier: p.identifier,
        name: p.name,
      })),
      onConnect: (identifier: string) => {
        const p = live.find((l) => l.identifier === identifier);
        if (p) {
          getSocialLink(
            false,
            p.identifier,
            p.isExternal,
            p.isWeb3,
            p.isChromeExtension,
            p.customFields
          )();
        }
      },
    });
  };

  return (
    <div className="w-full flex flex-col gap-[20px] rounded-[4px] relative]">
      <div className="flex flex-col">
        <div
          className={clsx(
            isMobile && 'gap-[20px] flex flex-col',
            !isMobile &&
              'grid grid-cols-5 gap-[10px] justify-items-center justify-center mobile:!grid-cols-3',
            isMobile ? {} : onboarding ? 'grid-cols-9' : 'grid-cols-5'
          )}
        >
          {social
            .filter((item) => {
              // Extension-based channels need the ViralGenHub browser
              // extension; until one is published (EXTENSION_ID unset) the
              // tile would only lead to an install prompt that cannot work.
              // Locked (coming-soon / early-access) tiles stay.
              if (
                item.isChromeExtension &&
                !extension.configured &&
                !isLockedTile(item)
              ) {
                return false;
              }

              if (!props.invite) {
                return true;
              }

              return (
                !isLockedTile(item) &&
                !item.isExternal &&
                !item.isWeb3 &&
                !item.isChromeExtension &&
                !item.customFields
              );
            })
            .map((item) => {
              const open = isLockedTile(item)
                ? () => openEarly(item)
                : getSocialLink(
                    props.invite,
                    item.identifier,
                    item.isExternal,
                    item.isWeb3,
                    item.isChromeExtension,
                    item.customFields
                  );
              return (
                <div
                  key={item.identifier}
                  data-provider-tile={item.identifier}
                  role="button"
                  tabIndex={0}
                  onClick={open}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      open();
                    }
                  }}
                  {...(!!item.toolTip
                    ? {
                        'data-tooltip-id': 'tooltip',
                        'data-tooltip-content': item.toolTip,
                      }
                    : {})}
                  className={clsx(
                    isMobile
                      ? 'flex-row h-[72px] p-[16px]'
                      : 'flex-col p-[10px] h-[100px] justify-center mobile:text-[13px] mobile:leading-[1.2]',
                    'w-full text-[14px] rounded-[8px] bg-newTableHeader text-textColor relative items-center flex gap-[10px] cursor-pointer',
                    isLockedTile(item) && 'opacity-60',
                    // global.scss removes every outline, so focus and the highlight use a ring
                    'focus-visible:ring-2 focus-visible:ring-btnPrimary',
                    highlight === item.identifier && 'ring-2 ring-btnPrimary'
                  )}
                >
                  <div>
                    <PlatformIcon
                      identifier={item.identifier}
                      size={32}
                      alt={item.name}
                      className={clsx(
                        'w-[32px] h-[32px]',
                        item.identifier !== 'google_my_business' &&
                          'rounded-full'
                      )}
                    />
                  </div>
                  <div
                    className={clsx(
                      isMobile ? '' : 'whitespace-pre-wrap',
                      'text-center'
                    )}
                  >
                    {item.name}
                    {isLockedTile(item) && (
                      <EarlyAccessBadges
                        item={item}
                        isMobile={isMobile}
                        requested={
                          !!item.myRequest ||
                          requested.includes(item.identifier)
                        }
                      />
                    )}
                    {!!item.preview && !isLockedTile(item) && (
                      <div
                        className={clsx(
                          isMobile
                            ? 'ms-[8px] inline-block'
                            : 'absolute top-[8px] start-[8px]',
                          'text-[10px] rounded-[4px] px-[6px] py-[1px] bg-btnSimple'
                        )}
                        data-tooltip-id="tooltip"
                        data-tooltip-content={t(
                          'preview_platform_tooltip',
                          'Only workspaces in the preview can connect this platform while it is being tested'
                        )}
                      >
                        {item.staff
                          ? t('vgh_staff', 'Staff')
                          : t('preview', 'Preview')}
                      </div>
                    )}
                    {!!item.toolTip && !isMobile && (
                      <svg
                        width="15"
                        height="15"
                        viewBox="0 0 26 26"
                        fill="none"
                        xmlns="http://www.w3.org/2000/svg"
                        className="absolute top-[10px] end-[10px]"
                      >
                        <path
                          d="M13 0C10.4288 0 7.91543 0.762437 5.77759 2.1909C3.63975 3.61935 1.97351 5.64968 0.989572 8.02512C0.0056327 10.4006 -0.251811 13.0144 0.249797 15.5362C0.751405 18.0579 1.98953 20.3743 3.80762 22.1924C5.6257 24.0105 7.94208 25.2486 10.4638 25.7502C12.9856 26.2518 15.5995 25.9944 17.9749 25.0104C20.3503 24.0265 22.3807 22.3603 23.8091 20.2224C25.2376 18.0846 26 15.5712 26 13C25.9964 9.5533 24.6256 6.24882 22.1884 3.81163C19.7512 1.37445 16.4467 0.00363977 13 0ZM13 21C12.7033 21 12.4133 20.912 12.1667 20.7472C11.92 20.5824 11.7277 20.3481 11.6142 20.074C11.5007 19.7999 11.471 19.4983 11.5288 19.2074C11.5867 18.9164 11.7296 18.6491 11.9393 18.4393C12.1491 18.2296 12.4164 18.0867 12.7074 18.0288C12.9983 17.9709 13.2999 18.0007 13.574 18.1142C13.8481 18.2277 14.0824 18.42 14.2472 18.6666C14.412 18.9133 14.5 19.2033 14.5 19.5C14.5 19.8978 14.342 20.2794 14.0607 20.5607C13.7794 20.842 13.3978 21 13 21ZM14 14.91V15C14 15.2652 13.8946 15.5196 13.7071 15.7071C13.5196 15.8946 13.2652 16 13 16C12.7348 16 12.4804 15.8946 12.2929 15.7071C12.1054 15.5196 12 15.2652 12 15V14C12 13.7348 12.1054 13.4804 12.2929 13.2929C12.4804 13.1054 12.7348 13 13 13C14.6538 13 16 11.875 16 10.5C16 9.125 14.6538 8 13 8C11.3463 8 10 9.125 10 10.5V11C10 11.2652 9.89465 11.5196 9.70711 11.7071C9.51958 11.8946 9.26522 12 9.00001 12C8.73479 12 8.48044 11.8946 8.2929 11.7071C8.10536 11.5196 8.00001 11.2652 8.00001 11V10.5C8.00001 8.01875 10.2425 6 13 6C15.7575 6 18 8.01875 18 10.5C18 12.6725 16.28 14.4913 14 14.91Z"
                          fill="currentColor"
                        />
                      </svg>
                    )}
                  </div>
                </div>
              );
            })}
        </div>
      </div>
    </div>
  );
};
