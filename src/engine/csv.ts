import { toRupees } from './money.ts';
import type { Schedule } from './schedule.ts';

const HEADER =
  'Instalment,Month,Rate %,Opening balance,EMI,Interest,Principal,Prepayment,Prepayment charge,Closing balance';

/** Plain numbers in rupees, with no currency signs or commas, so any spreadsheet can add them up. */
export function scheduleToCsv(schedule: Schedule): string {
  const money = (paise: number): string => toRupees(paise).toFixed(2);
  const lines = schedule.rows.map((row) =>
    [
      row.month,
      row.date,
      row.annualRatePct,
      money(row.opening),
      money(row.emi),
      money(row.interest),
      money(row.principal),
      money(row.prepayment),
      money(row.charge),
      money(row.closing),
    ].join(','),
  );
  return [HEADER, ...lines].join('\r\n') + '\r\n';
}
