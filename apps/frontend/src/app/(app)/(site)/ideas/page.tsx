export const dynamic = 'force-dynamic';
import { Metadata } from 'next';
import { IdeasBoard } from '@gitroom/frontend/components/engine/ideas/ideas.board';
export const metadata: Metadata = {
  title: `${'ViralGenHub'} Ideas`,
  description: '',
};
export default async function Index() {
  return <IdeasBoard />;
}
