'use client';

import React, {
  FC,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import useSWR from 'swr';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import clsx from 'clsx';
import { createPortal } from 'react-dom';
import { Z } from '@gitroom/frontend/components/layout/z';
import { workspaceRoleLabel } from '@gitroom/helpers/utils/workspace.roles';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useIdeaWorkspaces } from '@gitroom/frontend/components/engine/ideas/use.ideas';

type Org = {
  name: string;
  id: string;
  users?: { role: 'SUPERADMIN' | 'ADMIN' | 'USER' }[];
};

// Workspace role in words: Owner / Admin / Member (never "Super-Admin": that
// is the workspace creator's role, not the platform admin flag).
const roleLabel = (role?: string) => workspaceRoleLabel(role);

const WorkspaceIcon: FC<{ className?: string }> = ({ className }) => (
  <svg
    className={className}
    width="24"
    height="24"
    viewBox="0 0 26 26"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
  >
    <path d="M13 0.25C10.4783 0.25 8.01321 0.997774 5.91648 2.39876C3.81976 3.79975 2.18556 5.79103 1.22054 8.12079C0.255524 10.4505 0.00303191 13.0141 0.494993 15.4874C0.986955 17.9607 2.20127 20.2325 3.98439 22.0156C5.76751 23.7987 8.03935 25.0131 10.5126 25.505C12.9859 25.997 15.5495 25.7445 17.8792 24.7795C20.209 23.8144 22.2003 22.1802 23.6012 20.0835C25.0022 17.9868 25.75 15.5217 25.75 13C25.746 9.61971 24.4015 6.379 22.0112 3.98877C19.621 1.59854 16.3803 0.25397 13 0.25ZM5.93001 21.75C6.66349 20.5303 7.70003 19.5212 8.93889 18.8206C10.1777 18.12 11.5768 17.7518 13 17.7518C14.4232 17.7518 15.8223 18.12 17.0611 18.8206C18.3 19.5212 19.3365 20.5303 20.07 21.75C18.0705 23.3714 15.5743 24.2563 13 24.2563C10.4257 24.2563 7.92955 23.3714 5.93001 21.75ZM8.75001 12C8.75001 11.1594 8.99926 10.3377 9.46626 9.63883C9.93326 8.93992 10.597 8.39518 11.3736 8.07351C12.1502 7.75184 13.0047 7.66768 13.8291 7.83166C14.6536 7.99565 15.4108 8.40042 16.0052 8.9948C16.5996 9.58917 17.0044 10.3464 17.1683 11.1709C17.3323 11.9953 17.2482 12.8498 16.9265 13.6264C16.6048 14.403 16.0601 15.0668 15.3612 15.5337C14.6623 16.0007 13.8406 16.25 13 16.25C11.8728 16.25 10.7918 15.8022 9.9948 15.0052C9.19777 14.2082 8.75001 13.1272 8.75001 12ZM21.1888 20.705C20.0103 18.8727 18.2489 17.4908 16.1888 16.7825C17.216 16.0983 17.9959 15.1016 18.413 13.9399C18.8301 12.7783 18.8623 11.5132 18.5049 10.3318C18.1475 9.15035 17.4194 8.11531 16.4282 7.37968C15.4371 6.64404 14.2356 6.24686 13.0013 6.24686C11.767 6.24686 10.5654 6.64404 9.57429 7.37968C8.58316 8.11531 7.85505 9.15035 7.49762 10.3318C7.14019 11.5132 7.17241 12.7783 7.58952 13.9399C8.00662 15.1016 8.78647 16.0983 9.81376 16.7825C7.75358 17.4908 5.99217 18.8727 4.81376 20.705C3.30729 19.1064 2.30179 17.1017 1.92131 14.9382C1.54082 12.7748 1.80201 10.5474 2.67264 8.53066C3.54327 6.51396 4.98524 4.79624 6.82066 3.58946C8.65609 2.38267 10.8046 1.7396 13.0013 1.7396C15.1979 1.7396 17.3464 2.38267 19.1818 3.58946C21.0173 4.79624 22.4592 6.51396 23.3299 8.53066C24.2005 10.5474 24.4617 12.7748 24.0812 14.9382C23.7007 17.1017 22.6952 19.1064 21.1888 20.705Z" fill="currentColor" />
  </svg>
);

export const OrganizationSelector: FC<{ asOpenSelect?: boolean }> = ({
  asOpenSelect,
}) => {
  const fetch = useFetch();
  const user = useUser();
  const t = useT();
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [menuPos, setMenuPos] = useState<React.CSSProperties>({});

  // The menu is portalled to document.body (so no parent stacking context, such
  // as the calendar toolbar, can draw over it) and placed from the trigger.
  const placeMenu = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) {
      return;
    }
    const r = trigger.getBoundingClientRect();
    const rtl = getComputedStyle(trigger).direction === 'rtl';
    setMenuPos(
      rtl
        ? { top: r.bottom + 8, left: Math.max(8, r.left) }
        : { top: r.bottom + 8, right: Math.max(8, window.innerWidth - r.right) }
    );
  }, []);
  const load = useCallback(async () => {
    return await (await fetch('/user/organizations')).json();
  }, []);
  const { isLoading, data } = useSWR('organizations', load, {
    revalidateIfStale: false,
    revalidateOnFocus: false,
    refreshWhenOffline: false,
    refreshWhenHidden: false,
    revalidateOnReconnect: false,
  });
  // new ideas per workspace, only fetched while the menu is open
  const { data: ideaSpaces } = useIdeaWorkspaces(open && data?.length > 1);
  const current: Org | undefined = useMemo(() => {
    return data?.find((d: any) => d.id === user?.orgId);
  }, [data, user?.orgId]);
  const withoutCurrent = useMemo(() => {
    return data?.filter((d: any) => d.id !== user?.orgId);
  }, [current, data]);
  const changeOrg = useCallback(
    (org: { name: string; id: string }) => async () => {
      await fetch('/user/change-org', {
        method: 'POST',
        body: JSON.stringify({
          id: org.id,
        }),
      });
      window.location.reload();
    },
    []
  );

  // Close on click outside and on Escape while the menu is open.
  // (The shared useClickOutside helper is hard-wired to the Mantine modal root,
  // so it cannot be reused for a top-bar dropdown.)
  useEffect(() => {
    if (!open) {
      return;
    }
    const onDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (
        !wrapperRef.current?.contains(target) &&
        !menuRef.current?.contains(target)
      ) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('touchstart', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', placeMenu);
    window.addEventListener('scroll', placeMenu, true);
    return () => {
      window.removeEventListener('resize', placeMenu);
      window.removeEventListener('scroll', placeMenu, true);
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('touchstart', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, placeMenu]);

  const onMenuKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') {
      return;
    }
    e.preventDefault();
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ||
        []
    );
    if (!items.length) {
      return;
    }
    const idx = items.indexOf(document.activeElement as HTMLElement);
    const next =
      e.key === 'ArrowDown'
        ? items[(idx + 1) % items.length]
        : items[(idx - 1 + items.length) % items.length];
    next.focus();
  }, []);

  if (isLoading || !data) {
    return null;
  }

  if (asOpenSelect) {
    if (data.length <= 1) {
      return null;
    }
    return (
      <div className="hover:text-newTextColor">
        <div className="text-[12px] relative">
          <div className="bg-btnPrimary !flex !relative max-w-[500px] mx-auto py-[12px] px-[12px]">
            Select Organization
          </div>
          <div className="py-[12px] px-[12px] w-max max-w-[500px] bg-third border-tableBorder border gap-[12px] cursor-pointer flex flex-col relative mx-auto mb-[10px]">
            {withoutCurrent?.map((org: Org) => (
              <div
                key={org?.id}
                onClick={changeOrg(org)}
                className="whitespace-nowrap truncate"
              >
                {org?.name}
                {!!org?.users?.[0]?.role && (
                  <span className="text-customColor18">
                    {' '}({roleLabel(org.users[0].role)})
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  const label = current?.name || 'Workspace';

  return (
    <>
      <div ref={wrapperRef} className="relative text-[12px]">
        <button
          ref={triggerRef}
          type="button"
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label={`Switch workspace, current: ${label}`}
          title="Switch workspace"
          onClick={() => {
            placeMenu();
            setOpen((o) => !o);
          }}
          className="flex items-center gap-[6px] hover:text-newTextColor cursor-pointer outline-none focus-visible:ring-1 focus-visible:ring-newTextColor rounded-[4px]"
        >
          <WorkspaceIcon
            className={
              user?.tier.current === 'FREE' ? 'animate-bounce drop-shadow-glow' : ''
            }
          />
          <span className="max-w-[240px] truncate mobile:hidden">{label}</span>
          <svg
            className={clsx(
              'transition-transform shrink-0',
              open && 'rotate-180'
            )}
            width="12"
            height="12"
            viewBox="0 0 12 12"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
          >
            <path
              d="M2 4.5L6 8.5L10 4.5"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
        {open &&
          typeof document !== 'undefined' &&
          createPortal(
          <div
            ref={menuRef}
            role="menu"
            aria-label="Workspaces"
            onKeyDown={onMenuKeyDown}
            style={{ ...menuPos, position: 'fixed', zIndex: Z.menu }}
            className="w-max min-w-[200px] max-w-[min(400px,calc(100vw-32px))] bg-third border-tableBorder border rounded-[8px] py-[6px] flex flex-col"
          >
            {data.map((org: Org) => {
              const isCurrent = org.id === user?.orgId;
              const role = roleLabel(org?.users?.[0]?.role);
              return (
                <button
                  key={org.id}
                  type="button"
                  role="menuitem"
                  aria-current={isCurrent ? 'true' : undefined}
                  onClick={isCurrent ? () => setOpen(false) : changeOrg(org)}
                  className="flex items-center gap-[8px] px-[12px] py-[8px] text-start text-newTextColor cursor-pointer hover:bg-boxHover focus-visible:bg-boxHover outline-none"
                >
                  <span className="w-[14px] shrink-0 flex items-center justify-center">
                    {isCurrent && (
                      <svg
                        width="14"
                        height="14"
                        viewBox="0 0 14 14"
                        fill="none"
                        xmlns="http://www.w3.org/2000/svg"
                        aria-label="Current workspace"
                        role="img"
                      >
                        <path
                          d="M2.5 7.5L5.5 10.5L11.5 3.5"
                          stroke="currentColor"
                          strokeWidth="1.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                    )}
                  </span>
                  <span className="truncate">{org.name}</span>
                  {!!role && (
                    <span className="text-customColor18 whitespace-nowrap">
                      ({role})
                    </span>
                  )}
                  {!!ideaSpaces?.workspaces?.find((w) => w.id === org.id)
                    ?.newIdeas && (
                    <span className="ms-auto ps-[8px] text-textItemBlur whitespace-nowrap">
                      {t('ideas_count_new', '{{count}} new', {
                        count: ideaSpaces.workspaces.find(
                          (w) => w.id === org.id
                        )!.newIdeas,
                      })}{' '}
                      <span className="sr-only">
                        {t('ideas_ws_new_ideas_sr', 'ideas')}
                      </span>
                    </span>
                  )}
                </button>
              );
            })}
          </div>,
          document.body
        )}
      </div>
      <div className="w-[1px] h-[20px] bg-blockSeparator mobile:hidden" />
    </>
  );
};
