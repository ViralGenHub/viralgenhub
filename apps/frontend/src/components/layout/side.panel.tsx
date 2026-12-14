'use client';

import React, {
  FC,
  ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import clsx from 'clsx';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { Z } from '@gitroom/frontend/components/layout/z';

export const SIDE_PANEL_MIN = 360;
export const SIDE_PANEL_DEFAULT = 420;
// at or above this width the panel sits beside the content, below it overlays
export const SIDE_PANEL_DOCK_QUERY = '(min-width: 1440px)';

const storageKey = (pageKey: string) => `vgh.sidepanel.${pageKey}`;

export const clampPanelWidth = (width: number, viewport: number) =>
  Math.round(
    Math.min(Math.max(width, SIDE_PANEL_MIN), Math.max(SIDE_PANEL_MIN, viewport / 2))
  );

const readState = (pageKey: string) => {
  try {
    const raw = window.localStorage.getItem(storageKey(pageKey));
    const parsed = raw ? JSON.parse(raw) : {};
    return {
      open: !!parsed.open,
      width: Number(parsed.width) || SIDE_PANEL_DEFAULT,
    };
  } catch {
    return { open: false, width: SIDE_PANEL_DEFAULT };
  }
};

const FOCUSABLE =
  'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

// Right-side panel. Wide screens (>= 1440px): sits beside the content and the
// content shrinks. Narrower: overlays with a backdrop and traps focus. Open state
// and width are remembered per page key.
//
//   <SidePanel pageKey="calendar" title="Details" open={open} onOpenChange={setOpen}>
//     ...
//   </SidePanel>
// Pass `open`/`onOpenChange` to control it; leave them out to let the panel keep
// its own remembered state.
export const SidePanel: FC<{
  pageKey: string;
  title?: string;
  children: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}> = ({ pageKey, title, children, open: openProp, onOpenChange }) => {
  const t = useT();
  const [state, setState] = useState({ open: false, width: SIDE_PANEL_DEFAULT });
  const [docked, setDocked] = useState(false);
  const [dragging, setDragging] = useState(false);
  const panelRef = useRef<HTMLElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);

  const controlled = openProp !== undefined;
  const open = controlled ? !!openProp : state.open;

  useEffect(() => {
    setState(readState(pageKey));
  }, [pageKey]);

  useEffect(() => {
    const mq = window.matchMedia(SIDE_PANEL_DOCK_QUERY);
    const update = () => setDocked(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  const persist = useCallback(
    (next: { open: boolean; width: number }) => {
      setState(next);
      try {
        window.localStorage.setItem(storageKey(pageKey), JSON.stringify(next));
      } catch {
        /* storage may be blocked; the panel still works for this visit */
      }
    },
    [pageKey]
  );

  const setOpen = useCallback(
    (value: boolean) => {
      persist({ ...state, open: value });
      onOpenChange?.(value);
    },
    [persist, state, onOpenChange]
  );

  // remember the open state when the parent controls it
  useEffect(() => {
    if (controlled && openProp !== state.open) {
      persist({ ...state, open: !!openProp });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openProp]);

  // Esc closes
  useEffect(() => {
    if (!open) {
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, setOpen]);

  // focus: move in on open, trap while overlaying, give back on close
  useEffect(() => {
    if (!open) {
      return;
    }
    returnFocus.current = document.activeElement as HTMLElement | null;
    panelRef.current?.focus();
    return () => returnFocus.current?.focus?.();
  }, [open]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (docked || e.key !== 'Tab' || !panelRef.current) {
      return;
    }
    const items = Array.from(
      panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)
    );
    if (!items.length) {
      e.preventDefault();
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (e.shiftKey && (active === first || active === panelRef.current)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && active === last) {
      e.preventDefault();
      first.focus();
    }
  };

  // drag the left edge to resize
  const onDragStart = (e: React.PointerEvent) => {
    e.preventDefault();
    setDragging(true);
    const move = (ev: PointerEvent) =>
      setState((s) => ({
        ...s,
        width: clampPanelWidth(window.innerWidth - ev.clientX, window.innerWidth),
      }));
    const up = (ev: PointerEvent) => {
      setDragging(false);
      persist({
        open: true,
        width: clampPanelWidth(window.innerWidth - ev.clientX, window.innerWidth),
      });
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  if (!open) {
    return null;
  }

  const width = clampPanelWidth(state.width, window.innerWidth);

  return (
    <>
      {!docked && (
        <div
          aria-hidden="true"
          onClick={() => setOpen(false)}
          style={{ zIndex: Z.menu }}
          className="fixed inset-0 bg-black/50"
        />
      )}
      <aside
        ref={panelRef}
        tabIndex={-1}
        role={docked ? 'complementary' : 'dialog'}
        aria-modal={docked ? undefined : true}
        aria-label={title || t('side_panel', 'Side panel')}
        onKeyDown={onKeyDown}
        style={{ width, zIndex: Z.menu }}
        className={clsx(
          'bg-newBgColorInner flex flex-col outline-none max-w-full',
          docked
            ? 'relative shrink-0 self-stretch border-s border-tableBorder'
            : 'fixed top-0 bottom-0 end-0 shadow-menu',
          dragging && 'select-none'
        )}
      >
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label={t('side_panel_resize', 'Resize panel')}
          onPointerDown={onDragStart}
          className="absolute start-0 top-0 bottom-0 w-[6px] -ms-[3px] cursor-col-resize hover:bg-[#612BD3]/50 z-10"
        />
        <div className="flex items-center gap-[12px] px-[16px] py-[12px] border-b border-tableBorder">
          <div className="flex-1 min-w-0 truncate text-[16px] font-[600]">
            {title}
          </div>
          <button
            type="button"
            aria-label={t('side_panel_close', 'Close panel')}
            onClick={() => setOpen(false)}
            className="w-[32px] h-[32px] rounded-[8px] flex items-center justify-center hover:bg-newBgColor cursor-pointer"
          >
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
              <path d="M1 1l12 12M13 1L1 13" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-[16px]">{children}</div>
      </aside>
    </>
  );
};

// Beside-the-content layout helper: put the page content and the panel in one
// of these so the content shrinks when the panel docks.
export const WithSidePanel: FC<{ children: ReactNode; panel: ReactNode }> = ({
  children,
  panel,
}) => (
  <div className="flex flex-1 min-w-0">
    <div className="flex-1 min-w-0 flex flex-col">{children}</div>
    {panel}
  </div>
);
