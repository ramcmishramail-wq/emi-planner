import { useEffect, useEffectEvent, useId, useRef, useState } from 'react';
import { openFile } from '../files/open.ts';
import type { VisitProps } from './App.tsx';

function PasswordForm(props: {
  wrong: boolean;
  onSubmit: (password: string) => void;
  onCancel: () => void;
}) {
  const { wrong, onSubmit, onCancel } = props;
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [password, setPassword] = useState('');
  return (
    <form
      className="item"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(password);
        // Ready for another try, if it was wrong.
        setPassword('');
        input.current?.focus();
      }}
    >
      <div className="field">
        <label htmlFor={id}>Password of this file</label>
        <div className="box" data-invalid={wrong}>
          <input
            ref={input}
            id={id}
            type="password"
            autoComplete="off"
            autoFocus
            value={password}
            aria-invalid={wrong}
            aria-describedby={`${id}-note`}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>
        <p id={`${id}-note`} className="note">
          {wrong && (
            <span className="error" role="alert">
              That password does not open it.{' '}
            </span>
          )}
          Your bank’s email usually says what it is, such as your date of birth or customer number.
        </p>
      </div>
      <div className="row">
        <button type="submit">Open it</button>
        <button type="button" className="quiet" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/** Takes a file dropped anywhere on the page. Returns whether one is being held over it. */
function useFileDrop(open: (file: File) => void): boolean {
  const [over, setOver] = useState(false);
  const drop = useEffectEvent((e: DragEvent) => {
    setOver(false);
    const file = e.dataTransfer?.files[0];
    if (!file) return;
    // Without this, the browser would leave the page to show the file.
    e.preventDefault();
    open(file);
  });
  useEffect(() => {
    const hold = (e: DragEvent): void => {
      // Text can be dragged too, into the box for it.
      if (!e.dataTransfer?.types.includes('Files')) return;
      e.preventDefault();
      setOver(true);
    };
    // Moving from one part of the page to another also counts as leaving, but not to nowhere.
    const leave = (e: DragEvent): void => {
      if (!e.relatedTarget) setOver(false);
    };
    const listening = new AbortController();
    const { signal } = listening;
    window.addEventListener('dragover', hold, { signal });
    window.addEventListener('dragleave', leave, { signal });
    window.addEventListener('drop', drop, { signal });
    return () => listening.abort();
  }, []);
  return over;
}

/** Takes the statement as a file or as pasted text. */
export function StatementInput({
  statement,
  setStatement,
  example,
}: Pick<VisitProps, 'statement' | 'setStatement'> & { example: string }) {
  const id = useId();
  const picker = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [opening, setOpening] = useState(false);
  const [locked, setLocked] = useState<{ file: File; wrong: boolean } | null>(null);
  const [error, setError] = useState('');
  /** Counts the changes, since a file can still be opening when something else is asked for. */
  const latest = useRef(0);

  const change = (text: string | null): void => {
    latest.current += 1;
    setOpening(false);
    setLocked(null);
    setError('');
    setStatement(text);
  };
  const open = async (file: File, password?: string): Promise<void> => {
    latest.current += 1;
    const mine = latest.current;
    setOpening(true);
    setError('');
    const opened = await openFile(file, password);
    if (latest.current !== mine) return;
    // The form for the password is about to go away, and must not take the focus with it.
    if (locked && !('locked' in opened)) button.current?.focus();
    if ('text' in opened) {
      change(opened.text);
      return;
    }
    setOpening(false);
    setLocked('locked' in opened ? { file, wrong: opened.wrong } : null);
    if ('error' in opened) setError(opened.error);
  };
  const over = useFileDrop((file) => void open(file));

  return (
    <section className="card">
      <h2>Your statement</h2>
      <p className="note">
        Get the statement of your loan account from your bank’s website or app. It has to show the
        interest that was added, and what you owe after each entry.
      </p>
      <input
        ref={picker}
        className="hidden"
        type="file"
        tabIndex={-1}
        aria-hidden="true"
        accept=".pdf,.xlsx,.xls,.csv,.tsv,.txt"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void open(file);
        }}
      />
      <div className="field">
        <button
          ref={button}
          type="button"
          className={over ? 'drop' : undefined}
          onClick={() => picker.current?.click()}
        >
          {over
            ? 'Drop the file to open it'
            : opening
              ? 'Opening…'
              : 'Open a PDF, Excel or CSV file'}
        </button>
        <p className="note">It stays in this browser, and is forgotten when you close the page.</p>
      </div>
      {locked && (
        <PasswordForm
          wrong={locked.wrong && !opening}
          onSubmit={(password) => void open(locked.file, password)}
          onCancel={() => {
            button.current?.focus();
            change(statement);
          }}
        />
      )}
      {error && (
        <p className="warn" role="alert">
          {error}
        </p>
      )}
      <div className="field">
        <label htmlFor={id}>Or paste its text</label>
        <textarea
          id={id}
          rows={7}
          wrap="off"
          spellCheck={false}
          autoComplete="off"
          value={statement ?? example}
          aria-describedby={statement === null ? `${id}-note` : undefined}
          // The example is there to be replaced.
          onFocus={(e) => statement === null && e.target.select()}
          onChange={(e) => change(e.target.value)}
        />
        {statement === null && (
          <p id={`${id}-note`} className="note">
            This is a made-up example.
          </p>
        )}
      </div>
      {statement !== null && (
        <button type="button" className="quiet" onClick={() => change(null)}>
          Go back to the example
        </button>
      )}
    </section>
  );
}
