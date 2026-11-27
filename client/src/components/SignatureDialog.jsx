import { useId, useState } from 'react';
import Dialog from './Dialog';
import Spinner from './Spinner';

// As the server allows.
const MAX_SIGNATURE_CHARS = 2000;

const PRIMARY_BUTTON =
  'rounded-lg bg-gradient-to-r from-indigo-500 to-violet-500 px-3 py-1.5 text-sm font-medium text-white hover:from-indigo-600 hover:to-violet-600 disabled:opacity-50 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500';
const SECONDARY_BUTTON =
  'rounded-lg border border-line px-3 py-1.5 text-sm text-ink-soft hover:bg-hover hover:text-ink disabled:opacity-50 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500';

function SignatureForm({ email, signature, onSave, onClose, busy, setBusy }) {
  const [text, setText] = useState(signature);
  const [error, setError] = useState(null);
  const fieldId = useId();
  const hintId = useId();
  const length = [...text].length;
  const over = length - MAX_SIGNATURE_CHARS;
  const tooLong = over > 0;

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onSave(text);
      onClose();
    } catch (caught) {
      setError(`Could not save the signature: ${caught.message}`);
      setBusy(false);
    }
  };

  return (
    <form onSubmit={save} className="flex min-h-0 flex-1 flex-col gap-2 px-4 py-3">
      <label htmlFor={fieldId} className="text-sm text-ink-soft">
        Added below new messages, replies and forwards from <span className="font-medium text-ink">{email}</span>
      </label>
      <textarea
        id={fieldId}
        autoFocus
        rows={6}
        value={text}
        onChange={(e) => setText(e.target.value)}
        aria-describedby={hintId}
        aria-invalid={tooLong || undefined}
        placeholder={'Your name\nTitle, company\nPhone'}
        className="min-h-[8rem] flex-1 resize-y rounded-lg border border-line bg-field px-3 py-2 font-sans text-sm text-ink placeholder-ink-faint focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
      />
      <p id={hintId} className={`text-xs ${tooLong ? 'text-danger-ink' : 'text-ink-muted'}`}>
        {tooLong
          ? `${over} ${over === 1 ? 'character' : 'characters'} over the limit of ${MAX_SIGNATURE_CHARS}.`
          : 'Leave it empty for no signature.'}
      </p>
      {error && <p role="alert" className="text-sm text-danger-ink">{error}</p>}
      <div className="flex justify-end gap-2 pt-1">
        <button type="button" onClick={onClose} disabled={busy} className={SECONDARY_BUTTON}>Cancel</button>
        <button type="submit" disabled={busy || tooLong} className={PRIMARY_BUTTON}>Save</button>
      </div>
    </form>
  );
}

/**
 * Edit the signature of the mailbox `email`. `onSave(text)` stores it and
 * rejects with the reason if it cannot; the dialog closes once it has.
 */
export default function SignatureDialog({ email, signature, loaded = true, onSave, onClose }) {
  const [busy, setBusy] = useState(false);

  return (
    <Dialog title="Signature" onClose={onClose} closeDisabled={busy} className="sm:max-w-xl">
      {loaded ? (
        <SignatureForm
          email={email}
          signature={signature}
          onSave={onSave}
          onClose={onClose}
          busy={busy}
          setBusy={setBusy}
        />
      ) : (
        <div className="flex justify-center py-10">
          <Spinner label="Loading signature" />
        </div>
      )}
    </Dialog>
  );
}
