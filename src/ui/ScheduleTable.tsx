import { Fragment, useMemo, useState } from 'react';
import { financialYear, financialYearLabel, type Row, type Schedule } from '../engine/index.ts';
import { inr, monthLabel, pct } from '../state/format.ts';

/** One line per financial year. Opening a year shows its months. */
export function ScheduleTable({ schedule }: { schedule: Schedule }) {
  const [open, setOpen] = useState<ReadonlySet<number>>(new Set());
  const years = useMemo(() => {
    const groups = new Map<number, Row[]>();
    for (const row of schedule.rows) {
      const year = financialYear(row.date);
      const rows = groups.get(year);
      if (rows) rows.push(row);
      else groups.set(year, [row]);
    }
    return [...groups];
  }, [schedule]);

  const toggle = (year: number): void =>
    setOpen((now) => {
      const next = new Set(now);
      if (!next.delete(year)) next.add(year);
      return next;
    });
  const sum = (rows: Row[], pick: (r: Row) => number): string =>
    inr(rows.reduce((t, r) => t + pick(r), 0));

  return (
    <div className="scroll tall" tabIndex={0} role="region" aria-label="Repayment schedule">
      <table>
        <thead>
          <tr>
            <th scope="col">Year</th>
            <th scope="col">EMI</th>
            <th scope="col">Interest</th>
            <th scope="col">Principal</th>
            <th scope="col">Prepaid</th>
            <th scope="col">Still owed</th>
          </tr>
        </thead>
        <tbody>
          {years.map(([year, rows]) => (
            <Fragment key={year}>
              <tr>
                <th scope="row">
                  <button
                    type="button"
                    className="expand"
                    aria-expanded={open.has(year)}
                    onClick={() => toggle(year)}
                  >
                    {financialYearLabel(year)}
                  </button>
                </th>
                <td>{sum(rows, (r) => r.emi)}</td>
                <td>{sum(rows, (r) => r.interest)}</td>
                <td>{sum(rows, (r) => r.principal)}</td>
                <td>{sum(rows, (r) => r.prepayment)}</td>
                <td>{inr(rows.at(-1)?.closing ?? 0)}</td>
              </tr>
              {open.has(year) &&
                rows.map((r) => (
                  <tr key={r.month} className="monthrow">
                    <th scope="row">
                      {monthLabel(r.date)} <span className="note">{pct(r.annualRatePct)}</span>
                    </th>
                    <td>{inr(r.emi)}</td>
                    <td>{inr(r.interest)}</td>
                    <td>{inr(r.principal)}</td>
                    <td>{inr(r.prepayment)}</td>
                    <td>{inr(r.closing)}</td>
                  </tr>
                ))}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}
