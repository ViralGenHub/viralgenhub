'use client';

import { FC, useState } from 'react';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useIntegrationList } from '@gitroom/frontend/components/launches/helpers/use.integration.list';
import { useJsonRequest } from '@gitroom/frontend/components/engine/comments/use.comments';

interface Check {
  middle: number | null;
  checked: number;
  batch: number;
  hidden: string[];
  candidates: {
    id: string;
    message: string;
    url: string | null;
    createdAt: string;
    reasons: string[];
  }[];
}

const button = 'h-[32px] px-[12px] rounded-[8px] border border-newTableBorder text-[13px] disabled:opacity-50';

export const PageTidyPanel: FC = () => {
  const t = useT();
  const request = useJsonRequest();
  const { data: integrations } = useIntegrationList();
  const pages = (integrations || []).filter((i: any) => i.identifier === 'facebook');
  const [pageId, setPageId] = useState('');
  const [result, setResult] = useState<Check | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  if (!pages.length) {
    return null;
  }

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setMessage('');
    try {
      await action();
    } catch (e) {
      setMessage((e as Error).message);
    }
    setBusy(false);
  };
  const load = async (id: string) => {
    setResult(await request(`/page-tidy?integrationId=${encodeURIComponent(id)}`));
    setPicked([]);
  };
  const change = (path: string, postIds: string[]) =>
    run(async () => {
      const res = await request(path, { integrationId: pageId, postIds });
      await load(pageId);
      if (res.stopped) {
        setMessage(res.stopped);
      }
    });

  return (
    <details className="rounded-[12px] border border-newTableBorder p-[16px]">
      <summary className="cursor-pointer text-[16px]">{t('tidy_title', 'Page tidy-up')}</summary>
      <div className="flex flex-col gap-[8px] mt-[10px] text-[14px]">
        <div className="text-textItemBlur">
          {t('tidy_about', 'Old Facebook posts far below your Page’s middle result. You choose; they are hidden, never deleted.')}
        </div>
        <div className="flex gap-[8px]">
          <select
            className="h-[32px] rounded-[8px] border border-newTableBorder bg-newBgColor px-[8px]"
            value={pageId}
            onChange={(e) => {
              setPageId(e.target.value);
              setResult(null);
            }}
          >
            <option value="">{t('tidy_choose', 'Choose a Page')}</option>
            {pages.map((p: any) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <button className={button} disabled={!pageId || busy} onClick={() => run(() => load(pageId))}>
            {t('tidy_check', 'Check')}
          </button>
        </div>
        {!!message && <div className="text-red-400">{message}</div>}
        {result && !result.candidates.length && (
          <div>{t('tidy_none', 'Nothing to tidy from {{count}} posts read.', { count: result.checked })}</div>
        )}
        {result?.candidates.map((c) => (
          <label key={c.id} className="flex gap-[8px]">
            <input
              type="checkbox"
              checked={picked.includes(c.id)}
              disabled={!picked.includes(c.id) && picked.length >= result.batch}
              onChange={() =>
                setPicked(picked.includes(c.id) ? picked.filter((id) => id !== c.id) : [...picked, c.id])
              }
            />
            <span className="flex flex-col">
              <span>{c.message || c.id}</span>
              <span className="text-[12px] text-textItemBlur">{c.reasons.join(' · ')}</span>
              {c.url && (
                <a href={c.url} target="_blank" rel="noreferrer" className="text-[12px]">
                  {t('comments_open_post', 'Open post')}
                </a>
              )}
            </span>
          </label>
        ))}
        {!!picked.length && (
          <div>
            <button
              className={button}
              disabled={busy}
              onClick={() => {
                if (window.confirm(t('tidy_confirm', 'Hide {{count}} posts from the Page?', { count: picked.length }))) {
                  change('/page-tidy/hide', picked);
                }
              }}
            >
              {t('tidy_hide', 'Hide {{count}} posts', { count: picked.length })}
            </button>
          </div>
        )}
        {!!result?.hidden.length && (
          <div>
            <button
              className={button}
              disabled={busy}
              onClick={() => change('/page-tidy/unhide', result.hidden.slice(-result.batch))}
            >
              {t('tidy_undo', 'Show the last hidden posts again ({{count}})', {
                count: Math.min(result.hidden.length, result.batch),
              })}
            </button>
          </div>
        )}
      </div>
    </details>
  );
};
