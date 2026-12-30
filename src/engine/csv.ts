import type { InterestCheck } from './audit.ts';
import { dayText } from './calendar.ts';
import { toRupees } from './money.ts';
import type { Schedule } from './schedule.ts';

const HEADER =
  'Instalment,Month,Rate %,Opening balance,EMI,Interest,Principal,Prepayment,Prepayment charge,Closing balance';

/** Plain numbers in rupees, with no currency signs or commas, so any spreadsheet can add them up. */
const money = (paise: number): string => toRupees(paise).toFixed(2);

export function scheduleToCsv(schedule: Schedule): string {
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

const CHECK_HEADER =
  'Interest added on,Days,Balance it was counted on,Interest,Rate charged %,Lowest rate agreed %,Highest rate agreed %,Too much';

export function checkToCsv(check: InterestCheck): string {
  const lines = check.periods.map((period) =>
    [
      dayText(period.to),
      period.to - period.from,
      money(period.balance),
      money(period.interest),
      period.ratePct.toFixed(3),
      period.agreed.low.toFixed(3),
      period.agreed.high.toFixed(3),
      money(period.excess),
    ].join(','),
  );
  return [CHECK_HEADER, ...lines].join('\r\n') + '\r\n';
}
