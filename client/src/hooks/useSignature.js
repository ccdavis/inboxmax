import { useCallback, useEffect, useRef, useState } from 'react';
import * as api from '../api';

/** The signature of one mailbox, and a way to change it. */
export function useSignature(accountId) {
  // Tagged with its mailbox so a switch never uses another's signature.
  const [loaded, setLoaded] = useState({ accountId: null, signature: '' });
  const ready = loaded.accountId === accountId;
  const signature = ready ? loaded.signature : '';
  const activeRef = useRef(accountId);
  const requestRef = useRef(0);

  useEffect(() => {
    activeRef.current = accountId;
    requestRef.current += 1;
  }, [accountId]);

  useEffect(() => {
    if (!accountId) return undefined;
    const requestId = ++requestRef.current;
    let cancelled = false;
    api.getSignature(accountId)
      .then((result) => {
        if (!cancelled && requestId === requestRef.current) {
          setLoaded({ accountId, signature: result?.signature ?? '' });
        }
      })
      // Without it, messages simply start unsigned.
      .catch(() => {
        if (!cancelled && requestId === requestRef.current) {
          setLoaded({ accountId, signature: '' });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [accountId]);

  /** Save a new signature; rejects with the reason if it cannot be. */
  const save = useCallback(async (text) => {
    const requestId = ++requestRef.current;
    const result = await api.setSignature(accountId, text);
    if (requestId === requestRef.current && activeRef.current === accountId) {
      setLoaded({ accountId, signature: result.signature });
    }
    return result.signature;
  }, [accountId]);

  return { signature, loaded: ready, save };
}
