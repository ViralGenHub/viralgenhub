export const dynamic = 'force-dynamic';
import { Metadata } from 'next';
import { CommentsPage } from '@gitroom/frontend/components/engine/comments/comments.page';
export const metadata: Metadata = {
  title: `${'ViralGenHub'} Comments`,
  description: '',
};
export default async function Index() {
  return (
    <div className="bg-newBgColorInner flex-1 flex-col flex p-[20px] gap-[12px] rounded-[12px]">
      <CommentsPage />
    </div>
  );
}
