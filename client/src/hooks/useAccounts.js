import { useState, useEffect, useCallback, useRef } from 'react';
import * as api from '../api';

const ACTIVE_KEY = 'inboxmax_active_account';

function readActive() {
  try {
    return localStorage.getItem(ACTIVE_KEY);
  } catch {
    return null;
  }
}

function writeActive(id) {
  try {
    if (id) localStorage.setItem(ACTIVE_KEY, id);
    else localStorage.removeItem(ACTIVE_KEY);
  } catch {
    // Remembering the last mailbox is only a convenience.
  }
}

/**
 * The user's mailboxes and which one is showing. An account is `connected`
 * when its password is available; others need reconnecting before use.
 */
export function useAccounts() {
  const [accounts, setAccounts] = useState(null); // null until first load
  const [error, setError] = useState(null);
  const [preferredId, setPreferredId] = useState(readActive);
  const preferredIdRef = useRef(preferredId);
  const refreshRequestRef = useRef(0);

  /** Reload the list. Resolves to the accounts, or null if loading failed. */
  const refresh = useCallback(async () => {
    const requestId = ++refreshRequestRef.current;
    try {
      const list = await api.listAccounts();
      if (requestId !== refreshRequestRef.current) return null;
      setError(null);
      setAccounts(list);
      return list;
    } catch (caught) {
      if (requestId !== refreshRequestRef.current) return null;
      setError(caught);
      setAccounts((current) => current ?? []);
      return null;
    }
  }, []);

  useEffect(() => {
    // refresh() only sets state after awaiting the request, so this cannot
    // cause a synchronous re-render loop.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    refresh();
  }, [refresh]);

  // The remembered choice if it still exists, else the first connected
  // mailbox, else the first one.
  const list = accounts ?? [];
  const active =
    list.find((a) => a.id === preferredId) ??
    list.find((a) => a.connected) ??
    list[0] ??
    null;

  const selectAccount = useCallback((id) => {
    preferredIdRef.current = id;
    setPreferredId(id);
    writeActive(id);
  }, []);

  const connectWith = useCallback(async (connect) => {
    const result = await connect();
    await refresh();
    selectAccount(result.account.id);
    return result;
  }, [refresh, selectAccount]);

  /** Verify and add (or reconnect) a mailbox, then show it. */
  const connectAccount = useCallback(
    (details) => connectWith(() => api.connectAccount(details)),
    [connectWith],
  );

  /** Add (or reopen) the demo mailbox, then show it. */
  const connectDemo = useCallback(() => connectWith(api.connectDemo), [connectWith]);

  const removeAccount = useCallback(async (id) => {
    await api.removeAccount(id);
    if (id === preferredIdRef.current) selectAccount(null);
    await refresh();
  }, [refresh, selectAccount]);

  return {
    accounts: list,
    loaded: accounts !== null,
    error,
    active,
    selectAccount,
    connectAccount,
    connectDemo,
    removeAccount,
    refresh,
  };
}
