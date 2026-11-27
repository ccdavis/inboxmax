import { useCallback, useEffect, useRef, useState } from 'react';
import { isEditable, isPlainKey } from '../utils/focus';

/**
 * Keyboard movement through a list of email rows, the way a mail client's
 * message list works: Up and Down move the highlight from row to row, Home
 * and End jump to the ends, Right (like Enter) opens the row, and Left
 * leaves the list.
 *
 * Rows are `li[data-uid]` inside `listRef`, each with its main button
 * first. Only the current row is in the Tab order, so Tab passes through
 * the list in one step and the arrows do the walking.
 *
 * `uids` are the rows in display order. `autoFocus` puts focus on the list
 * the first time it has rows, unless focus is in use elsewhere.
 *
 * Returns `cursorUid` (the current row), `focused` (whether focus is in the
 * list, so the current row is the highlighted one), `focusCursor()` to put
 * focus on the current row, `listProps` for the element holding the rows,
 * and `onKeyDown` for the pane around it (so the keys also work from the
 * pane's heading and buttons).
 */
export function useListCursor({ listRef, uids, onOpen, onLeft, autoFocus = true }) {
  const [cursor, setCursor] = useState(null);
  const [focused, setFocused] = useState(false);
  const cursorUid = uids.includes(cursor) ? cursor : uids[0] ?? null;

  const focusUid = useCallback((uid) => {
    const row = uid == null ? null : listRef.current?.querySelector(`li[data-uid="${uid}"]`);
    const button = row?.querySelector('button');
    if (!button) return false;
    button.focus();
    row.scrollIntoView?.({ block: 'nearest' });
    return true;
  }, [listRef]);

  // The latest values, for the listeners below that are set up once.
  const latest = useRef({ cursorUid, focusUid });
  useEffect(() => {
    latest.current = { cursorUid, focusUid };
  });

  const onKeyDown = (e) => {
    if (e.defaultPrevented || !isPlainKey(e) || isEditable(e.target)) return;
    if (e.key === 'ArrowLeft') {
      if (!onLeft) return;
      e.preventDefault();
      onLeft();
      return;
    }
    if (!uids.length) return;
    const row = e.target.closest?.('li[data-uid]');
    const at = uids.indexOf(row ? Number(row.dataset.uid) : cursorUid);
    let next;
    switch (e.key) {
      // From outside the rows (the heading, a button above them), the
      // first press lands on the current row rather than passing it.
      case 'ArrowDown':
        next = row ? Math.min(at + 1, uids.length - 1) : at;
        break;
      case 'ArrowUp':
        next = row ? Math.max(at - 1, 0) : at;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = uids.length - 1;
        break;
      case 'ArrowRight':
        // From the row itself, not from one of its action buttons.
        if (!row || e.target !== row.querySelector('button')) return;
        e.preventDefault();
        onOpen?.(uids[at]);
        return;
      default:
        return;
    }
    e.preventDefault();
    focusUid(uids[next]);
  };

  const onFocus = (e) => {
    setFocused(true);
    const row = e.target.closest?.('li[data-uid]');
    if (row) setCursor(Number(row.dataset.uid));
  };

  const onBlur = (e) => {
    if (!e.currentTarget.contains(e.relatedTarget)) setFocused(false);
  };

  // With nothing focused (at launch, or after the focused control went
  // away), the arrow keys still mean the list.
  useEffect(() => {
    const onDocumentKeyDown = (e) => {
      if (e.defaultPrevented || !isPlainKey(e)) return;
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      const active = document.activeElement;
      if (active && active !== document.body && active !== document.documentElement) return;
      if (!listRef.current || listRef.current.closest('[hidden], [inert]')) return;
      if (latest.current.focusUid(latest.current.cursorUid)) e.preventDefault();
    };
    document.addEventListener('keydown', onDocumentKeyDown);
    return () => document.removeEventListener('keydown', onDocumentKeyDown);
  }, [listRef]);

  // Start on the list, so the arrow keys work straight away.
  const hasRows = uids.length > 0;
  const started = useRef(false);
  useEffect(() => {
    if (started.current || !hasRows) return;
    started.current = true;
    if (!autoFocus) return;
    const active = document.activeElement;
    if (active && active !== document.body) return;
    if (listRef.current?.closest('[hidden], [inert]')) return;
    latest.current.focusUid(latest.current.cursorUid);
  }, [hasRows, autoFocus, listRef]);

  const focusCursor = () => focusUid(cursorUid);

  return { cursorUid, focused, focusCursor, onKeyDown, listProps: { onFocus, onBlur } };
}

/**
 * The keys that go back from what is showing in `rootRef`: Escape, and
 * (unless `leftArrow` is false) Left arrow alone or with Alt, Ctrl or
 * Command, the browser's and the system's Back keys. They count when focus
 * is inside `rootRef` or nowhere, and never while typing in a field or
 * behind an open dialog. Without an `onBack` there is nowhere to go.
 */
export function useBackKeys(rootRef, onBack, { leftArrow = true } = {}) {
  const latest = useRef(onBack);
  useEffect(() => {
    latest.current = onBack;
  });
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.defaultPrevented || e.shiftKey) return;
      const isBack = (leftArrow && e.key === 'ArrowLeft') || (e.key === 'Escape' && isPlainKey(e));
      if (!isBack || !latest.current) return;
      const root = rootRef.current;
      if (!root || root.closest('[hidden], [inert]')) return;
      const target = e.target;
      const nowhere = target === document.body || target === document.documentElement;
      if (!nowhere && !root.contains(target)) return;
      if (isEditable(target)) return;
      e.preventDefault();
      latest.current();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [rootRef, leftArrow]);
}
