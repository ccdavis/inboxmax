import SearchBox from './SearchBox';
import AccountList from './AccountList';
import RememberedList from './RememberedList';
import DraftsList from './DraftsList';
import FoldersList from './FoldersList';
import DayGroup from './DayGroup';
import { groupByDay } from '../utils/dates';
import { focusMainPane, isPlainKey } from '../utils/focus';

const TOOL_BUTTON =
  'flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm text-ink-soft hover:bg-hover hover:text-ink transition focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500';

/**
 * Sidebar content: search, the user's mailboxes, the address book and
 * signature, drafts, the server's folders, remembered emails, and the
 * inbox browsable by day.
 * `accounts` is optional so the panel also works without mailbox switching;
 * `folders` is FoldersList's props.
 *
 * Up and Down move through the panel's controls, Right opens a folded
 * section or else moves to the email list, and Left folds a section.
 */
export default function SidePanel({
  accounts,
  onOpenAddressBook,
  onOpenSignature,
  drafts = [],
  onOpenDraft,
  folders,
  emails,
  remembered,
  selectedUid,
  searchResetKey = 0,
  onSearch,
  onClearSearch,
  onForget,
  onSelectEmail,
  onSelectRemembered,
}) {
  const dayGroups = groupByDay(emails);

  const handleKeyDown = (e) => {
    if (e.defaultPrevented || !isPlainKey(e)) return;
    const target = e.target;
    const inField = target.matches('input, textarea, select');
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      // The search box, then each control; a row's own ✕ is passed over.
      const stops = [...e.currentTarget.querySelectorAll('input, button:not([data-row-action]):not(:disabled)')];
      let at = stops.indexOf(target);
      // From a row's ✕, carry on from the row it belongs to.
      if (at === -1) {
        at = stops.findLastIndex((stop) => stop.compareDocumentPosition(target) & Node.DOCUMENT_POSITION_FOLLOWING);
      }
      const next = stops[at + (e.key === 'ArrowDown' ? 1 : -1)];
      if (!next) return;
      e.preventDefault();
      next.focus();
      next.scrollIntoView?.({ block: 'nearest' });
    } else if (e.key === 'ArrowRight' && !inField) {
      e.preventDefault();
      if (target.getAttribute('aria-expanded') === 'false') target.click();
      else focusMainPane();
    } else if (e.key === 'ArrowLeft' && !inField && target.getAttribute('aria-expanded') === 'true') {
      e.preventDefault();
      target.click();
    }
  };

  return (
    <div className="flex flex-col flex-1 min-h-0" onKeyDown={handleKeyDown}>
      <SearchBox key={searchResetKey} onSearch={onSearch} onClear={onClearSearch} />

      <nav className="flex-1 overflow-y-auto" aria-label="Browse emails">
        {accounts && <AccountList {...accounts} />}

        {(onOpenAddressBook || onOpenSignature) && (
          <div className="border-b border-line px-1 py-1">
            {onOpenAddressBook && (
              <button type="button" data-closes-sidebar onClick={onOpenAddressBook} className={TOOL_BUTTON}>
                <span aria-hidden="true">📇</span> Address book
              </button>
            )}
            {onOpenSignature && (
              <button type="button" data-closes-sidebar onClick={onOpenSignature} className={TOOL_BUTTON}>
                <span aria-hidden="true">✍</span> Signature
              </button>
            )}
          </div>
        )}

        {onOpenDraft && <DraftsList drafts={drafts} onOpen={onOpenDraft} />}

        {folders && <FoldersList {...folders} />}

        <RememberedList
          remembered={remembered}
          selectedUid={selectedUid}
          onForget={onForget}
          onSelect={onSelectRemembered}
        />

        {dayGroups.map((group) => (
          <DayGroup
            key={group.key}
            label={group.label}
            emails={group.emails}
            selectedUid={selectedUid}
            onSelectEmail={onSelectEmail}
          />
        ))}
      </nav>
    </div>
  );
}
