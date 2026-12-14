export const dynamic = 'force-dynamic';
import { redirect } from 'next/navigation';

// Results now lives on the Analytics page, "Posts" tab.
export default async function Index() {
  redirect('/analytics?tab=posts');
}
