import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import EmailList from './EmailList';

const HOUR = 3600_000;
const hoursAgo = (h) => new Date(Date.now() - h * HOUR).toISOString();
const daysAgo = (d) => new Date(Date.now() - d * 24 * HOUR).toISOString();

// uid 5..3 are today (whatever the time of day, "0 hours ago" is today),
// 2 is an unseen email from two days ago, 1 is a seen email from two days ago.
const EMAILS = [
  { uid: 5, subject: 'Newest', from: 'Ann', date: hoursAgo(0) },
  { uid: 4, subject: 'Marker', from: 'Bob', date: hoursAgo(0) },
  { uid: 3, subject: 'Seen today', from: 'Cy', date: hoursAgo(0) },
  { uid: 6, subject: 'Unseen from earlier', from: 'Di', date: daysAgo(2) },
  { uid: 1, subject: 'Seen long ago', from: 'Ed', date: daysAgo(2) },
];

function renderList(props = {}) {
  const handlers = {
    onSelectEmail: vi.fn(),
    onToggleRemember: vi.fn(),
    onSetWatermark: vi.fn(),
    onMarkAllSeen: vi.fn(),
    onToggleHideSeen: vi.fn(),
    onRefresh: vi.fn(),
  };
  render(
    <EmailList
      emails={EMAILS}
      loading={false}
      refreshing={false}
      error={null}
      lastOpen={Date.now() - HOUR}
      isRemembered={() => false}
      searchQuery={null}
      watermarkUid={4}
      hideSeen={false}
      {...handlers}
      {...props}
    />,
  );
  return handlers;
}

const rowFor = (subject) => screen.getByText(subject).closest('li');

describe('EmailList', () => {
  afterEach(cleanup);

  it('shows unseen emails from any day plus the rest of today', () => {
    renderList();
    const subjects = screen.getAllByRole('listitem')
      .map((li) => EMAILS.find((email) => li.textContent.includes(email.subject)).subject);
    expect(subjects).toEqual(['Newest', 'Marker', 'Seen today', 'Unseen from earlier']);
    expect(screen.getByRole('heading', { name: '2 new' })).toBeInTheDocument();
    expect(screen.getByText(/1 earlier email you've already seen/)).toBeInTheDocument();
  });

  const follows = (a, b) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

  it('draws the last-seen line above the last email seen and greys out everything below it', () => {
    renderList();
    expect(rowFor('Unseen from earlier').className).toContain('bg-canvas');
    expect(rowFor('Marker').className).toContain('bg-seen');
    expect(rowFor('Seen today').className).toContain('bg-seen');
    const divider = screen.getByRole('separator', { name: /Already seen/ });
    expect(follows(rowFor('Newest'), divider)).toBe(true);
    expect(follows(divider, rowFor('Marker'))).toBe(true);
    // The line is already at that row, so it does not offer to put it there.
    expect(screen.queryByRole('button', { name: 'Mark “Marker” as the last one seen' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Mark “Seen today” as the last one seen' })).toBeInTheDocument();
  });

  it('keeps the last email seen in view when it is from an earlier day', () => {
    const emails = [
      { uid: 9, subject: 'New today', from: 'Ann', date: hoursAgo(0) },
      { uid: 8, subject: 'Seen yesterday', from: 'Bob', date: daysAgo(1.5) },
      { uid: 7, subject: 'Seen before that', from: 'Cy', date: daysAgo(2) },
    ];
    renderList({ emails, watermarkUid: 8 });
    expect(rowFor('Seen yesterday').className).toContain('bg-seen');
    expect(follows(screen.getByRole('separator', { name: /Already seen/ }), rowFor('Seen yesterday'))).toBe(true);
    expect(screen.queryByText('Seen before that')).toBeNull();
  });

  it('draws a divider where the marker would be when its email is not listed', () => {
    const emails = [
      { uid: 9, subject: 'New today', from: 'Ann', date: hoursAgo(0) },
      { uid: 7, subject: 'Seen today', from: 'Cy', date: hoursAgo(0) },
    ];
    renderList({ emails, watermarkUid: 8 });
    const divider = screen.getByRole('separator', { name: /Already seen/ });
    expect(follows(rowFor('New today'), divider)).toBe(true);
    expect(follows(divider, rowFor('Seen today'))).toBe(true);
    // Each list holds only emails; the divider sits between them.
    for (const list of screen.getAllByRole('list')) {
      expect([...list.children].every((child) => child.matches('li[data-uid]'))).toBe(true);
    }
  });

  it('greys out seen emails in search results too, without showing or moving the watermark', () => {
    renderList({ searchQuery: 'e' });
    expect(rowFor('Unseen from earlier').className).toContain('bg-canvas');
    expect(rowFor('Seen long ago').className).toContain('bg-seen');
    expect(screen.queryByRole('separator')).toBeNull();
    expect(screen.queryByRole('button', { name: /as the last one seen/ })).toBeNull();
  });

  it('shows everything as new when there is no marker yet', () => {
    renderList({ watermarkUid: null, lastOpen: null });
    expect(screen.getAllByRole('listitem')).toHaveLength(EMAILS.length);
    expect(screen.getByRole('heading', { name: '5 emails' })).toBeInTheDocument();
    expect(screen.queryByRole('separator')).toBeNull();
  });

  it('marks everything seen from the header', () => {
    const { onMarkAllSeen, onSetWatermark } = renderList();
    fireEvent.click(screen.getByRole('button', { name: 'Mark all seen' }));
    expect(onMarkAllSeen).toHaveBeenCalled();
    expect(onSetWatermark).not.toHaveBeenCalled();
  });

  it('offers no mark-all-seen when nothing is new', () => {
    renderList({ watermarkUid: 6 });
    expect(screen.getByRole('heading', { name: 'No new emails' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Mark all seen' })).toBeNull();
  });

  it('hides seen rows but keeps the marker when asked', () => {
    renderList({ hideSeen: true });
    expect(screen.queryByText('Seen today')).toBeNull();
    expect(screen.getByText('Marker')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hide seen' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('says so when a search finds nothing, without mentioning refresh', () => {
    renderList({ emails: [], searchQuery: 'zebra' });
    expect(screen.getByRole('heading', { name: '0 results for “zebra”' })).toBeInTheDocument();
    expect(screen.getByText('No emails match “zebra”')).toBeInTheDocument();
    expect(screen.queryByText(/refresh/i)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Refresh' })).toBeNull();
  });

  it('reports an empty inbox', () => {
    renderList({ emails: [] });
    expect(screen.getByRole('heading', { name: 'No new emails' })).toBeInTheDocument();
    expect(screen.getByText(/We check every 2 minutes/)).toBeInTheDocument();
  });

  it('opens an email from a keyboard-accessible row button', () => {
    const { onSelectEmail } = renderList();
    fireEvent.click(within(rowFor('Newest')).getAllByRole('button')[0]);
    expect(onSelectEmail).toHaveBeenCalledWith(EMAILS[0]);
  });

  describe('with the keyboard', () => {
    const mainButton = (subject) => within(rowFor(subject)).getAllByRole('button')[0];
    const press = (key, init = {}) => fireEvent.keyDown(document.activeElement, { key, ...init });

    it('starts on the first row, highlighted, so the arrow keys work straight away', () => {
      renderList();
      expect(mainButton('Newest')).toHaveFocus();
      expect(rowFor('Newest').className).toContain('bg-cursor');
      expect(rowFor('Marker').className).not.toContain('bg-cursor');
    });

    it('moves the highlight with Up, Down, Home and End, and leaves the marker alone', () => {
      const { onSetWatermark } = renderList();
      press('ArrowDown');
      expect(mainButton('Marker')).toHaveFocus();
      expect(rowFor('Marker').className).toContain('bg-cursor');
      expect(rowFor('Newest').className).not.toContain('bg-cursor');
      press('End');
      expect(mainButton('Unseen from earlier')).toHaveFocus();
      // The ends hold.
      press('ArrowDown');
      expect(mainButton('Unseen from earlier')).toHaveFocus();
      press('ArrowUp');
      expect(mainButton('Seen today')).toHaveFocus();
      press('Home');
      press('ArrowUp');
      expect(mainButton('Newest')).toHaveFocus();
      expect(onSetWatermark).not.toHaveBeenCalled();
    });

    it('leaves modified arrow keys to the system', () => {
      renderList();
      press('ArrowDown', { shiftKey: true });
      press('ArrowDown', { ctrlKey: true });
      expect(mainButton('Newest')).toHaveFocus();
    });

    it('keeps one row in the Tab order: the highlighted one, with its actions', () => {
      renderList();
      press('ArrowDown');
      expect(mainButton('Marker')).toHaveAttribute('tabindex', '0');
      expect(screen.getByRole('button', { name: 'Remember “Marker”' })).toHaveAttribute('tabindex', '0');
      expect(mainButton('Newest')).toHaveAttribute('tabindex', '-1');
      expect(screen.getByRole('button', { name: 'Remember “Newest”' })).toHaveAttribute('tabindex', '-1');
    });

    it('opens the highlighted email with Right arrow, but not from one of its action buttons', () => {
      const { onSelectEmail } = renderList();
      press('ArrowDown');
      screen.getByRole('button', { name: 'Remember “Marker”' }).focus();
      press('ArrowRight');
      expect(onSelectEmail).not.toHaveBeenCalled();
      mainButton('Marker').focus();
      press('ArrowRight');
      expect(onSelectEmail).toHaveBeenCalledWith(EMAILS[1]);
    });

    it('outlines the current row while focus is elsewhere, and takes the arrow keys back from nowhere', () => {
      renderList();
      press('ArrowDown');
      act(() => document.activeElement.blur());
      expect(document.body).toHaveFocus();
      expect(rowFor('Marker').className).not.toContain('bg-cursor');
      expect(rowFor('Marker').className).toContain('outline-marker-line');
      fireEvent.keyDown(document.body, { key: 'ArrowDown' });
      expect(mainButton('Marker')).toHaveFocus();
    });

    it('does not take focus that is in use elsewhere', () => {
      render(<input aria-label="Elsewhere" />);
      screen.getByLabelText('Elsewhere').focus();
      renderList();
      expect(screen.getByLabelText('Elsewhere')).toHaveFocus();
      fireEvent.keyDown(screen.getByLabelText('Elsewhere'), { key: 'ArrowDown' });
      expect(screen.getByLabelText('Elsewhere')).toHaveFocus();
    });

    it('leaves search results with Escape', () => {
      const onEscape = vi.fn();
      renderList({ searchQuery: 'e', onEscape });
      press('Escape');
      expect(onEscape).toHaveBeenCalledTimes(1);
    });
  });

  it('labels row actions for assistive technology', () => {
    const { onToggleRemember, onSetWatermark } = renderList();
    fireEvent.click(screen.getByRole('button', { name: 'Remember “Newest”' }));
    expect(onToggleRemember).toHaveBeenCalledWith(EMAILS[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Mark “Newest” as the last one seen' }));
    expect(onSetWatermark).toHaveBeenCalledWith(5);
  });
});
