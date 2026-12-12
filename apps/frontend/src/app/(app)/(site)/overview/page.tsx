export const dynamic = 'force-dynamic';
import { OverviewComponent } from '@gitroom/frontend/components/overview/overview.component';
import { Metadata } from 'next';

export const metadata: Metadata = {
  title: `${'ViralGenHub'} Overview`,
  description: '',
};

export default async function Page() {
  return (
    <div className="bg-newBgColorInner flex-1 flex-col flex p-[20px] gap-[12px]">
      <OverviewComponent />
    </div>
  );
}
