export const dynamic = 'force-dynamic';
import { Metadata } from 'next';
import { ResultsPage } from '@gitroom/frontend/components/engine/results/results.page';
export const metadata: Metadata = {
  title: `${'ViralGenHub'} Results`,
  description: '',
};
export default async function Index() {
  return <ResultsPage />;
}
