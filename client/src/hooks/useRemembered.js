import { useState, useEffect, useCallback, useRef } from 'react';
import * as api from '../api';

const NONE = [];

/** Remembered (bookmarked) emails for one mailbox. */
export function useRemembered(accountId) {
  // Results are tagged with their mailbox so a switch never shows another
  // mailbox's bookmarks while the new ones load.
  const [loaded, setLoaded] = useState({ accountId: null, items: NONE });
  const [failure, setFailure] = useState({ accountId: null, message: null });
  const remembered = loaded.accountId === accountId ? loaded.items : NONE;
  const error = failure.accountId === accountId ? failure.message : null;
  const activeRef = useRef(accountId);
  const requestRef = useRef(0);

  useEffect(() => {
    activeRef.current = accountId;
    requestRef.current += 1;
  }, [accountId]);

  const fetchRemembered = useCallback(async () => {
    if (!accountId) return;
    const requestId = ++requestRef.current;
    try {
      setFailure({ accountId, message: null });
      const items = await api.getRemembered(accountId);
      if (requestId === requestRef.current && activeRef.current === accountId) {
        setLoaded({ accountId, items });
      }
    } catch (caught) {
      if (requestId === requestRef.current && activeRef.current === accountId) {
        setFailure({ accountId, message: caught.message });
      }
    }
  }, [accountId]);

  const remember = useCallback(async (email) => {
    if (!accountId) return;
    try {
      setFailure({ accountId, message: null });
      const data = {
        subject: email.subject,
        sender: email.from,
        date: email.date ? new Date(email.date).getTime() : null,
      };
      await api.rememberEmail(accountId, email.uid, data);
      if (activeRef.current === accountId) await fetchRemembered();
    } catch (caught) {
      if (activeRef.current === accountId) {
        setFailure({ accountId, message: `Could not remember the message: ${caught.message}` });
      }
    }
  }, [accountId, fetchRemembered]);

  const forget = useCallback(async (uid) => {
    if (!accountId) return;
    try {
      setFailure({ accountId, message: null });
      await api.forgetEmail(accountId, uid);
      if (activeRef.current === accountId) await fetchRemembered();
    } catch (caught) {
      if (activeRef.current === accountId) {
        setFailure({ accountId, message: `Could not forget the message: ${caught.message}` });
      }
    }
  }, [accountId, fetchRemembered]);

  const isRemembered = useCallback((uid) => {
    return remembered.some((r) => r.email_uid === uid);
  }, [remembered]);

  useEffect(() => {
    if (!accountId) return undefined;
    const requestId = ++requestRef.current;
    let cancelled = false;
    api.getRemembered(accountId)
      .then((items) => {
        if (!cancelled && requestId === requestRef.current) {
          setFailure({ accountId, message: null });
          setLoaded({ accountId, items });
        }
      })
      .catch((caught) => {
        if (!cancelled && requestId === requestRef.current) {
          setFailure({ accountId, message: caught.message });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [accountId]);

  return { remembered, remember, forget, isRemembered, fetchRemembered, error };
}
