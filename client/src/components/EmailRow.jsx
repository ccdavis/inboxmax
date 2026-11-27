import { formatTime } from '../utils/dates';
import { senderColor, senderInitial, senderName } from '../utils/senders';
import { ArchiveIcon, TrashIcon } from './icons';

// Each state styles the whole row: its band, its text, and its avatar.
const ROW_STATES = {
  // New since the last visit: the plain list background, full-strength text.
  unseen: {
    row: 'bg-canvas hover:bg-hover border-l-marker-line border-b border-b-line-subtle',
    avatar: '',
    sender: 'font-semibold text-ink',
    subject: 'text-ink',
    time: 'font-medium text-ink-soft',
    icon: 'text-ink-faint',
    iconHover: 'hover:text-ink',
    dangerHover: 'hover:text-danger-ink',
    starHover: 'hover:text-star',
    star: 'text-star',
    markHover: 'hover:text-marker-line',
    ring: 'focus-visible:ring-indigo-500',
  },
  // Already scanned: a recessed grey band with washed-out text.
  seen: {
    row: 'bg-seen hover:bg-seen-hover border-l-transparent border-b border-b-canvas',
    avatar: 'opacity-40 grayscale',
    sender: 'font-normal text-seen-ink',
    subject: 'text-seen-ink',
    time: 'text-seen-ink',
    icon: 'text-seen-ink',
    iconHover: 'hover:text-ink',
    dangerHover: 'hover:text-danger-ink',
    starHover: 'hover:text-star',
    star: 'text-star',
    markHover: 'hover:text-marker-line',
    ring: 'focus-visible:ring-indigo-500',
  },
  // The highlighted row, where the keyboard is: one solid band across the
  // list, the same whether the email is new or seen, so it cannot be missed.
  cursor: {
    row: 'bg-cursor hover:bg-cursor-hover border-l-cursor border-b border-b-cursor',
    avatar: 'ring-2 ring-on-cursor/70',
    sender: 'font-semibold text-on-cursor',
    subject: 'text-on-cursor',
    time: 'font-medium text-on-cursor',
    icon: 'text-on-cursor/80',
    iconHover: 'hover:text-on-cursor',
    dangerHover: 'hover:text-on-cursor',
    starHover: 'hover:text-on-cursor',
    // Amber would vanish on the highlight, so a saved star goes white there.
    star: 'text-on-cursor',
    markHover: 'hover:text-on-cursor',
    ring: 'focus-visible:ring-on-cursor',
  },
};

// Row actions stay hidden until hover on wide screens, but always show for
// keyboard focus and on touch-sized layouts.
const ACTION_BUTTON =
  'w-9 h-9 md:w-7 md:h-7 flex items-center justify-center rounded leading-none transition focus:outline-none focus-visible:ring-2';
const REVEAL_ON_HOVER = 'md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100';

/**
 * One inbox header. New rows are plain and seen rows are a greyed-out band;
 * the highlighted row (`isHighlighted`: where keyboard focus is) is a solid
 * band. `isCurrent` marks the list's current row: the one the arrow keys
 * move from, the only one in the Tab order, and outlined while focus is
 * elsewhere. `onMove(email, 'archive' | 'trash')` offers Archive and Delete;
 * `onSetWatermark` offers to put the last-seen line here, unless this row
 * already is the last one seen (`isWatermark`).
 */
export default function EmailRow({
  email, onClick, isRemembered, onToggleRemember, isSeen, isWatermark, isCurrent, isHighlighted, onSetWatermark, onMove,
}) {
  const state = ROW_STATES[isHighlighted ? 'cursor' : isSeen ? 'seen' : 'unseen'];
  const subject = email.subject || '(no subject)';
  const tabIndex = isCurrent ? 0 : -1;

  return (
    <li
      data-uid={email.uid}
      className={`flex items-center border-l-[3px] pr-1 group transition ${state.row} ${
        isCurrent && !isHighlighted ? 'outline-2 -outline-offset-2 outline-marker-line' : ''
      }`}
    >
      <button
        type="button"
        data-row-main
        tabIndex={tabIndex}
        onClick={() => onClick(email)}
        // No ring of its own: with focus here the whole row is the highlight.
        className="flex min-w-0 flex-1 items-center gap-2.5 py-2 pl-2.5 pr-2 text-left focus:outline-none"
      >
        <span
          className={`${senderColor(email.from)} w-7 h-7 rounded-full flex items-center justify-center text-white text-xs font-semibold shrink-0 ${state.avatar}`}
          aria-hidden="true"
        >
          {senderInitial(email.from)}
        </span>
        <span className="min-w-0 flex-1">
          <span className={`block text-xs truncate ${state.sender}`}>
            {senderName(email.from)}
          </span>
          <span className={`block text-xs truncate ${state.subject}`}>
            {subject}
          </span>
        </span>
        <span className={`text-[11px] shrink-0 ${state.time}`}>
          {formatTime(email.date)}
        </span>
      </button>

      <div className="flex items-center shrink-0">
        {onMove && (
          <>
            <button
              type="button"
              onClick={() => onMove(email, 'archive')}
              tabIndex={tabIndex}
              className={`${ACTION_BUTTON} ${state.ring} ${state.icon} ${state.iconHover} ${REVEAL_ON_HOVER}`}
              title="Archive"
              aria-label={`Archive “${subject}”`}
            >
              <ArchiveIcon />
            </button>
            <button
              type="button"
              onClick={() => onMove(email, 'trash')}
              tabIndex={tabIndex}
              className={`${ACTION_BUTTON} ${state.ring} ${state.icon} ${state.dangerHover} ${REVEAL_ON_HOVER}`}
              title="Delete"
              aria-label={`Delete “${subject}”`}
            >
              <TrashIcon />
            </button>
          </>
        )}
        <button
          type="button"
          onClick={() => onToggleRemember(email)}
          tabIndex={tabIndex}
          className={`${ACTION_BUTTON} ${state.ring} text-base ${
            isRemembered ? `${state.star} hover:opacity-80` : `${state.icon} ${state.starHover} ${REVEAL_ON_HOVER}`
          }`}
          title={isRemembered ? 'Forget this' : 'Remember this'}
          aria-label={isRemembered ? `Forget “${subject}”` : `Remember “${subject}”`}
          aria-pressed={isRemembered}
        >
          <span aria-hidden="true">{isRemembered ? '★' : '☆'}</span>
        </button>
        {isWatermark ? (
          // Keeps the other buttons in line with the rows around it.
          <span className="w-9 md:w-7 shrink-0" aria-hidden="true" />
        ) : onSetWatermark ? (
          <button
            type="button"
            onClick={() => onSetWatermark(email.uid)}
            tabIndex={tabIndex}
            className={`${ACTION_BUTTON} ${state.ring} text-sm ${state.icon} ${state.markHover} ${REVEAL_ON_HOVER}`}
            title="Mark as last seen"
            aria-label={`Mark “${subject}” as the last one seen`}
          >
            <span aria-hidden="true">▾</span>
          </button>
        ) : null}
      </div>
    </li>
  );
}
