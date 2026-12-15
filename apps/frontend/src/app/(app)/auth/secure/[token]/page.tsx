import { Metadata } from 'next';
import { SecureAccount } from '@gitroom/frontend/components/auth/secure.account';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: `${'ViralGenHub'} Secure your account`,
  description: '',
};
export default async function Page(props: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await props.params;
  return <SecureAccount token={token} />;
}
