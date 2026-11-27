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

/** A key pressed on its own, with no modifier held. */
export const isPlainKey = (e) => !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey;

/** Whether typing belongs to `element` itself: a text field or editable text. */
export const isEditable = (element) =>
  Boolean(element?.closest?.('input, textarea, select, [contenteditable=""], [contenteditable="true"]'));

const shown = (element) => !element.closest('[hidden], [inert]');

/**
 * Move focus into the main pane: onto the email list's current row, or
 * else the heading of whatever is showing there (a message, an empty list).
 */
export function focusMainPane() {
  const main = document.querySelector('main');
  if (!main) return false;
  const target = [...main.querySelectorAll('li[data-uid] button[data-row-main][tabindex="0"]')].find(shown)
    ?? [...main.querySelectorAll('h1[tabindex], h2[tabindex]')].find(shown);
  target?.focus();
  return Boolean(target);
}

/**
 * Move focus into the sidebar: onto what is open there (the mailbox, folder
 * or email being shown), or else its first control. Does nothing while the
 * sidebar is a closed drawer.
 */
export function focusSidebar() {
  const sidebar = document.getElementById('sidebar');
  if (!sidebar || !shown(sidebar)) return false;
  const target = sidebar.querySelector('nav [aria-current]') ?? sidebar.querySelector('nav button');
  target?.focus();
  return Boolean(target);
}
