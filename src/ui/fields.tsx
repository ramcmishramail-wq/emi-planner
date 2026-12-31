import { useId, useState, type ReactNode } from 'react';
import { inrShort, MONTH_NAMES, parseAmount } from '../state/format.ts';

interface NumberFieldProps {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
  kind?: 'money' | 'percent' | 'number' | 'count';
  hint?: ReactNode;
}

const grouped = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });

/** Text box for a number. Only valid values reach the planner; leaving the box restores the last one. */
export function NumberField(props: NumberFieldProps) {
  const { label, value, onChange, min, max, kind = 'number', hint } = props;
  const id = useId();
  /** What is being typed, and the value the planner had after the last keystroke. */
  const [draft, setDraft] = useState<{ text: string; value: number } | null>(null);
  // If the value has changed since, something else changed it, and the typed text is out of date.
  const typed = draft !== null && draft.value === value ? draft.text : null;

  const check = (text: string): number | string => {
    const parsed = parseAmount(text);
    if (parsed === null) return kind === 'money' ? 'Enter an amount in rupees' : 'Enter a number';
    if (kind === 'count' && !Number.isInteger(parsed)) return 'Enter a whole number';
    if (parsed >= min && parsed <= max) return parsed;
    const show = (x: number): string => (kind === 'money' ? inrShort(x * 100) : String(x));
    return `Enter ${show(min)} to ${show(max)}`;
  };
  const checked = typed === null ? null : check(typed);
  const error = typeof checked === 'string' ? checked : null;
  const note = error ?? hint ?? (kind === 'money' && value >= 1e5 ? inrShort(value * 100) : null);

  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="box" data-invalid={error !== null}>
        {kind === 'money' && <span aria-hidden="true">₹</span>}
        <input
          id={id}
          type="text"
          // The number pad of an iPhone has no minus sign.
          inputMode={min < 0 ? 'text' : 'decimal'}
          autoComplete="off"
          value={typed ?? grouped.format(value)}
          aria-invalid={error !== null}
          aria-describedby={note ? `${id}-note` : undefined}
          onFocus={(e) => e.target.select()}
          onChange={(e) => {
            const text = e.target.value;
            const next = check(text);
            setDraft({ text, value: typeof next === 'number' ? next : value });
            if (typeof next === 'number') onChange(next);
          }}
          onBlur={() => setDraft(null)}
        />
        {kind === 'percent' && <span aria-hidden="true">%</span>}
      </div>
      {note && (
        <p id={`${id}-note`} className={error ? 'note error' : 'note'}>
          {note}
        </p>
      )}
    </div>
  );
}

/** Tenure typed in years and months, held as months. */
export function TenureField(props: {
  label: string;
  value: number;
  /** The longest one, in whole years. */
  maxYears?: number;
  /** The shortest one, in months. */
  least?: number;
  onChange: (months: number) => void;
}) {
  const { label, value, maxYears = 40, least = 1 } = props;
  const onChange = (total: number): void =>
    props.onChange(Math.min(maxYears * 12, Math.max(least, total)));
  const years = Math.floor(value / 12);
  const months = value % 12;
  return (
    <fieldset className="pair">
      <legend>{label}</legend>
      <NumberField
        label="Years"
        kind="count"
        value={years}
        min={0}
        max={maxYears}
        onChange={(y) => onChange(y * 12 + months)}
      />
      <NumberField
        label="Months"
        kind="count"
        value={months}
        min={0}
        max={11}
        onChange={(m) => onChange(years * 12 + m)}
      />
    </fieldset>
  );
}

/** Month and year as two lists, because Safari and Firefox have no month picker on desktop. */
export function MonthField(props: {
  label: string;
  value: string;
  fromYear: number;
  toYear: number;
  onChange: (month: string) => void;
}) {
  const { label, value, onChange } = props;
  const id = useId();
  const year = Number(value.slice(0, 4));
  const from = Math.min(props.fromYear, year);
  const to = Math.max(props.toYear, year);
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="month">
        <select
          id={id}
          value={value.slice(5)}
          onChange={(e) => onChange(`${value.slice(0, 4)}-${e.target.value}`)}
        >
          {MONTH_NAMES.map((name, i) => (
            <option key={name} value={String(i + 1).padStart(2, '0')}>
              {name}
            </option>
          ))}
        </select>
        <select
          aria-label={`${label}: year`}
          value={year}
          onChange={(e) => onChange(`${e.target.value}-${value.slice(5)}`)}
        >
          {Array.from({ length: to - from + 1 }, (_, i) => from + i).map((y) => (
            <option key={y}>{y}</option>
          ))}
        </select>
      </div>
    </div>
  );
}

export function Select<T extends string | number>(props: {
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (value: T) => void;
}) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{props.label}</label>
      <select
        id={id}
        value={String(props.value)}
        onChange={(e) => {
          const chosen = props.options.find(([v]) => String(v) === e.target.value);
          if (chosen) props.onChange(chosen[0]);
        }}
      >
        {props.options.map(([v, text]) => (
          <option key={v} value={String(v)}>
            {text}
          </option>
        ))}
      </select>
    </div>
  );
}

export function Stat(props: {
  label: string;
  value: string;
  note?: string | undefined;
  hero?: boolean;
}) {
  return (
    <div className={props.hero ? 'stat hero' : 'stat'}>
      <dt>{props.label}</dt>
      <dd>
        <span className="value">{props.value}</span>
        {props.note && <span className="note">{props.note}</span>}
      </dd>
    </div>
  );
}

export function NameField(props: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{props.label}</label>
      <div className="box">
        <input
          id={id}
          value={props.value}
          maxLength={40}
          onChange={(e) => props.onChange(e.target.value)}
        />
      </div>
    </div>
  );
}
