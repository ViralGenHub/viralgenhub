'use client';

import React, { useCallback } from 'react';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useModals } from '@gitroom/frontend/components/layout/new-modal';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { AddEditModal } from '@gitroom/frontend/components/new-launch/add.edit.modal';
import { ExistingDataContextProvider } from '@gitroom/frontend/components/launches/helpers/use.existing.data';

dayjs.extend(utc);

// Opens an existing post group in the same editor the calendar uses (the
// calendar's own helper needs the calendar context, which this page has not).
export const useOpenDraft = (onMutate: () => void) => {
  const fetch = useFetch();
  const modal = useModals();
  const toaster = useToaster();
  const t = useT();

  const open = useCallback(
    async (group: string, onMissing?: () => void) => {
      const data = await (await fetch(`/posts/group/${group}`)).json();
      if (!data?.posts?.length) {
        if (onMissing) {
          onMissing();
          return;
        }
        toaster.show(t('post_not_found', 'Post not found'), 'warning');
        onMutate();
        return;
      }
      const integrations: any[] =
        (await (await fetch('/integrations/list')).json()).integrations || [];
      modal.openModal({
        id: 'add-edit-modal',
        closeOnClickOutside: false,
        removeLayout: true,
        closeOnEscape: false,
        withCloseButton: false,
        askClose: true,
        fullScreen: true,
        classNames: {
          modal: 'w-[100%] max-w-[1400px] text-textColor',
        },
        children: (
          <ExistingDataContextProvider value={data}>
            <AddEditModal
              allIntegrations={integrations.map((p) => ({ ...p }))}
              reopenModal={() => {
                open(group);
              }}
              mutate={onMutate}
              integrations={integrations
                .filter((f) => f.id === data.integration)
                .map((p) => ({ ...p, picture: data.integrationPicture }))}
              date={dayjs.utc(data.posts[0].publishDate).local()}
            />
          </ExistingDataContextProvider>
        ),
        size: '80%',
        title: ``,
      });
    },
    [fetch, modal, toaster, t, onMutate]
  );
  return open;
};
