export const dynamic = 'force-dynamic';
import { Metadata } from 'next';
import { IdeasViews } from '@gitroom/frontend/components/engine/ideas/ideas.view.switch';
export const metadata: Metadata = {
  title: `${'ViralGenHub'} Ideas`,
  description: '',
};
export default async function Index() {
  return (
    <div className="bg-newBgColorInner flex-1 flex-col flex p-[20px] gap-[12px] rounded-[12px]">
      <IdeasViews />
    </div>
  );
}
