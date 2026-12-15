'use client';

import { useForm, SubmitHandler, FormProvider } from 'react-hook-form';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import Link from 'next/link';
import { Button } from '@gitroom/react/form/button';
import { Input } from '@gitroom/react/form/input';
import { useMemo, useState } from 'react';
import { classValidatorResolver } from '@hookform/resolvers/class-validator';
import { LoginUserDto } from '@gitroom/nestjs-libraries/dtos/auth/login.user.dto';
import { GithubProvider } from '@gitroom/frontend/components/auth/providers/github.provider';
import { OauthProvider } from '@gitroom/frontend/components/auth/providers/oauth.provider';
import { GoogleProvider } from '@gitroom/frontend/components/auth/providers/google.provider';
import { AppleProvider } from '@gitroom/frontend/components/auth/providers/apple.provider';
import { useVariables } from '@gitroom/react/helpers/variable.context';
import { FarcasterProvider } from '@gitroom/frontend/components/auth/providers/farcaster.provider';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import {
  responseErrorText,
  useTurnstile,
} from '@gitroom/frontend/components/auth/turnstile';
import {
  PasskeyLoginButton,
  TwoFactorChallenge,
  TwoFactorChallengeData,
} from '@gitroom/frontend/components/auth/two.factor';
type Inputs = {
  email: string;
  password: string;
  providerToken: '';
  provider: 'LOCAL';
};
export function Login() {
  const t = useT();
  const [loading, setLoading] = useState(false);
  const [notActivated, setNotActivated] = useState(false);
  // set when the password was right but a second factor is still owed
  const [challenge, setChallenge] = useState<TwoFactorChallengeData | null>(
    null
  );
  const {
    isGeneral,
    neynarClientId,
    appleClientId,
    genericOauth,
    googleLogin,
  } = useVariables();
  // ViralGenHub: show the "Continue with" block only when a provider is set up.
  // No wallet (crypto) login: upstream shows it whenever billing is on (#166).
  const hasProviders =
    (isGeneral && genericOauth) ||
    !isGeneral ||
    !!googleLogin ||
    !!appleClientId ||
    !!neynarClientId;
  const resolver = useMemo(() => {
    return classValidatorResolver(LoginUserDto);
  }, []);
  const form = useForm<Inputs>({
    resolver,
    defaultValues: {
      providerToken: '',
      provider: 'LOCAL',
    },
  });
  const fetchData = useFetch();
  const turnstile = useTurnstile();
  const onSubmit: SubmitHandler<Inputs> = async (data) => {
    if (turnstile.enabled && !turnstile.token) {
      form.setError('email', {
        message: t(
          'vgh_security_check_wait',
          'Please complete the security check first.'
        ),
      });
      return;
    }
    setLoading(true);
    setNotActivated(false);
    const login = await fetchData('/auth/login', {
      method: 'POST',
      headers: turnstile.headers(),
      body: JSON.stringify({
        ...data,
        provider: 'LOCAL',
      }),
    });
    if (login.status === 400) {
      const errorMessage = await responseErrorText(login);
      turnstile.reset();
      if (errorMessage === 'User is not activated') {
        setNotActivated(true);
      } else {
        form.setError('email', {
          message: errorMessage,
        });
      }
      setLoading(false);
    } else if (login.status === 200) {
      const body = await login
        .clone()
        .json()
        .catch(() => null);
      if (body?.twoFactor) {
        setChallenge({ challenge: body.challenge, methods: body.methods });
        setLoading(false);
      }
    }
  };
  if (challenge) {
    return (
      <TwoFactorChallenge
        {...challenge}
        onCancel={() => {
          setChallenge(null);
          turnstile.reset();
        }}
      />
    );
  }
  return (
    <FormProvider {...form}>
      <form className="flex-1 flex" onSubmit={form.handleSubmit(onSubmit)}>
        <div className="flex flex-col flex-1">
          <div>
            <h1 className="text-[40px] font-[500] -tracking-[0.8px] text-start cursor-pointer">
              {t('sign_in', 'Sign In')}
            </h1>
          </div>
          {hasProviders && (
            <div className="text-[14px] mt-[32px] mb-[12px]">
              {t('continue_with', 'Continue With')}
            </div>
          )}
          <div className={hasProviders ? 'flex flex-col' : 'flex flex-col mt-[32px]'}>
            {!hasProviders ? null : isGeneral && genericOauth ? (
              <OauthProvider />
            ) : !isGeneral ? (
              <GithubProvider />
            ) : (
              <div className="gap-[8px] flex">
                {!!googleLogin && <GoogleProvider />}
                {!!appleClientId && <AppleProvider />}
                {!!neynarClientId && <FarcasterProvider />}
              </div>
            )}
            {hasProviders && (
            <div className="h-[20px] mb-[24px] mt-[24px] relative">
              <div className="absolute w-full h-[1px] bg-fifth top-[50%] -translate-y-[50%]" />
              <div
                className={`absolute z-[1] justify-center items-center w-full start-0 -top-[4px] flex`}
              >
                <div className="px-[16px]">{t('or', 'or')}</div>
              </div>
            </div>
            )}
            <div className="flex flex-col gap-[12px]">
              <div className="text-textColor">
                <Input
                  label="Email"
                  translationKey="label_email"
                  {...form.register('email')}
                  type="email"
                  placeholder={t('email_address', 'Email Address')}
                />
                <Input
                  label="Password"
                  translationKey="label_password"
                  {...form.register('password')}
                  autoComplete="off"
                  type="password"
                  placeholder={t('label_password', 'Password')}
                />
              </div>
              {notActivated && (
                <div className="bg-amber-500/10 border border-amber-500/30 rounded-[10px] p-4 mb-4">
                  <p className="text-amber-400 text-sm mb-2">
                    {t(
                      'account_not_activated',
                      'Your account is not activated yet. Please check your email for the activation link.'
                    )}
                  </p>
                  <Link
                    href="/auth/activate"
                    className="text-amber-400 underline hover:font-bold text-sm"
                  >
                    {t('resend_activation_email', 'Resend Activation Email')}
                  </Link>
                </div>
              )}
              {turnstile.widget}
              <PasskeyLoginButton />
              <div className="text-center mt-6">
                <div className="w-full flex">
                  <Button
                    type="submit"
                    className="flex-1 rounded-[10px] !h-[52px]"
                    loading={loading}
                  >
                    {t('sign_in_1', 'Sign in')}
                  </Button>
                </div>
                <p className="mt-4 text-sm">
                  {t('don_t_have_an_account', "Don't Have An Account?")}&nbsp;
                  <Link href="/auth" className="underline cursor-pointer">
                    {t('sign_up', 'Sign Up')}
                  </Link>
                </p>
                <p className="mt-4 text-sm">
                  <Link
                    href="/auth/forgot"
                    className="underline hover:font-bold cursor-pointer"
                  >
                    {t('forgot_password', 'Forgot password')}
                  </Link>
                </p>
              </div>
            </div>
          </div>
        </div>
      </form>
    </FormProvider>
  );
}
