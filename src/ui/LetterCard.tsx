import { useId, useState } from 'react';

/** A message that is ready to send, and where to go if the lender does not help. */
export function LetterCard({ letter, rows }: { letter: string; rows: number }) {
  const [message, setMessage] = useState('');
  const id = useId();
  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(letter);
      setMessage('Copied');
    } catch {
      setMessage('Copying is blocked here. Select the text instead.');
    }
    setTimeout(() => setMessage(''), 6000);
  };
  return (
    <section className="card">
      <h2 id={id}>Message to your lender</h2>
      <textarea readOnly rows={rows} aria-labelledby={id} value={letter} />
      <div className="row">
        <button type="button" onClick={() => void copy()}>
          Copy message
        </button>
        <span role="status" className="note">
          {message}
        </span>
      </div>
      <p className="note">
        If a bank or finance company has not answered in 30 days, or you do not accept its answer,
        you have 90 days to complain to the{' '}
        <a href="https://www.rbi.org.in/Scripts/FS_FAQs.aspx?Id=153">RBI Ombudsman</a>, free of
        charge. For a housing finance company, go to the{' '}
        <a href="https://www.nhb.org.in/grievance-redressal-officer/">National Housing Bank</a>.
      </p>
    </section>
  );
}
