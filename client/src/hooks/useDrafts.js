import { useCallback, useEffect, useRef, useState } from 'react';
import * as api from '../api';

const NONE = [];
// A list, whatever the response; the sidebar must not break over drafts.
const asList = (items) => (Array.isArray(items) ? items : NONE);

/** The drafts of one mailbox, most recently changed first. */
export function useDrafts(accountId) {
  // Tagged with their mailbox so a switch never shows another's drafts.
  const [loaded, setLoaded] = useState({ accountId: null, items: NONE });
  const drafts = loaded.accountId === accountId ? loaded.items : NONE;
  const activeRef = useRef(accountId);
  const requestRef = useRef(0);

  useEffect(() => {
    activeRef.current = accountId;
    requestRef.current += 1;
  }, [accountId]);

  const refresh = useCallback(async () => {
    if (!accountId) return;
    const requestId = ++requestRef.current;
    try {
      const items = asList(await api.listDrafts(accountId));
      if (requestId === requestRef.current && activeRef.current === accountId) {
        setLoaded({ accountId, items });
      }
    } catch {
      // The list is a convenience; drafts are still saved.
    }
  }, [accountId]);

  useEffect(() => {
    if (!accountId) return undefined;
    const requestId = ++requestRef.current;
    let cancelled = false;
    api.listDrafts(accountId)
      .then((items) => {
        if (!cancelled && requestId === requestRef.current) {
          setLoaded({ accountId, items: asList(items) });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [accountId]);

  return { drafts, refresh };
}
