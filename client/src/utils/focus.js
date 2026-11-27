// Keeping keyboard and screen-reader users in place when a list changes.

/**
 * Focus the row matching `uid` inside `container` (`li[data-uid]`).
 * If that row is gone and `exact` is false, prefer the first remaining row in
 * `afterUids` (visual order after the removed row), else the first remaining
 * row with a lower UID, else the last row; otherwise focus `fallback`.
 */
export function focusRow(container, uid, fallback, { exact = false, afterUids } = {}) {
  const rows = uid == null ? [] : [...(container?.querySelectorAll('li[data-uid]') ?? [])];
  const at = (row) => Number(row.dataset.uid);
  const nextInOrder = () => {
    if (Array.isArray(afterUids)) {
      const byUid = new Map(rows.map((r) => [at(r), r]));
      for (const candidate of afterUids) {
        const match = byUid.get(candidate);
        if (match) return match;
      }
      return rows.at(-1);
    }
    return rows.find((r) => at(r) < uid) ?? rows.at(-1);
  };
  const row = rows.find((r) => at(r) === uid) ?? (exact ? undefined : nextInOrder());
  const target = row?.querySelector('button') ?? fallback;
  target?.focus();
}

/**
 * Whether a request to move focus into `container` should be carried out:
 * when it says so (`force`), or when focus has been lost to the page (the
 * control that had it went away) or is still in that container. Focus the
 * user has since taken elsewhere, into the search box say, stays there.
 */
export function mayMoveFocus(container, { force = false } = {}) {
  const current = document.activeElement;
  return force || !current || current === document.body || Boolean(container?.contains(current));
}
