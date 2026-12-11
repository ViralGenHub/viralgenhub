'use client';

import { FC } from 'react';
import {
  PostComment,
  withProvider,
} from '@gitroom/frontend/components/new-launch/providers/high.order.provider';
import { MoltbookDto } from '@gitroom/nestjs-libraries/dtos/posts/providers-settings/moltbook.dto';
import { useSettings } from '@gitroom/frontend/components/launches/helpers/use.values';
import { Input } from '@gitroom/react/form/input';
import { useT } from '@gitroom/react/translation/get.transation.service.client';

const MoltbookSettings: FC = () => {
  const form = useSettings();
  const t = useT();

  return (
    <div className="flex flex-col gap-[8px]">
      <Input
        label={t('submolt', 'Submolt')}
        placeholder="general"
        {...form.register('submolt')}
      />
      <Input
        label={t('moltbook_title', 'Title (optional, defaults to the first line)')}
        placeholder=""
        {...form.register('title')}
      />
      <Input
        label={t('moltbook_link', 'Link (optional, makes it a link post)')}
        placeholder="https://"
        {...form.register('url')}
      />
      <div className="text-[12px] opacity-70">
        {t(
          'moltbook_terms_note',
          "Moltbook's Terms restrict promotional use and you are responsible for what your agent posts. New agents can post once every 2 hours."
        )}
      </div>
    </div>
  );
};

export default withProvider({
  postComment: PostComment.COMMENT,
  minimumCharacters: [],
  SettingsComponent: MoltbookSettings,
  CustomPreviewComponent: undefined,
  dto: MoltbookDto,
  maximumCharacters: 40000,
});
