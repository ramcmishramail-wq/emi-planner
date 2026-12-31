import { dayText, type Paise } from '../engine/index.ts';
import type { LoanPlan } from './planner.ts';

const whole = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
const LAKH = 1e5;
const CRORE = 1e7;
/** Keeps a figure and its unit on one line. */
const NBSP = '\u00a0';
/** A minus sign and an invisible joiner. Without that, a line can break between − and ₹. */
const MINUS = '−\u2060';

/** Full amount with Indian digit grouping: ₹12,34,567. */
export function inr(paise: Paise): string {
  const rupees = Math.round(paise / 100);
  return `${rupees < 0 ? MINUS : ''}₹${whole.format(Math.abs(rupees))}`;
}

/** Whether an amount would be shown as ₹0. */
export const isZero = (paise: Paise): boolean => Math.round(paise / 100) === 0;

const trim = (value: number, digits: number): string => String(Number(value.toFixed(digits)));
const grouped = (value: number): string => Number(value.toFixed(2)).toLocaleString('en-IN');

/** Short form for headlines: ₹52.4 lakh, ₹1.25 crore. */
export function inrShort(paise: Paise): string {
  const rupees = Math.abs(paise / 100);
  const sign = paise < 0 ? MINUS : '';
  // The cut-off sits below one crore so that 99.996 lakh is not shown as "100 lakh".
  if (rupees >= CRORE - 500) return `${sign}₹${grouped(rupees / CRORE)}${NBSP}crore`;
  if (rupees >= LAKH) return `${sign}₹${trim(rupees / LAKH, 2)}${NBSP}lakh`;
  return inr(paise);
}

/** Axis labels: 25L, 1.5Cr. */
export function axisMoney(paise: Paise): string {
  const rupees = Math.abs(paise / 100);
  const sign = paise < 0 ? '−' : '';
  if (rupees >= CRORE) return `${sign}${trim(rupees / CRORE, 2)}Cr`;
  if (rupees >= LAKH) return `${sign}${trim(rupees / LAKH, 1)}L`;
  if (rupees >= 1000) return `${sign}${trim(rupees / 1000, 1)}K`;
  return `${sign}${rupees}`;
}

export const pct = (value: number, digits = 2): string => `${trim(value, digits)}%`;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const MONTH_NAMES: readonly string[] = MONTHS;

export const monthLabel = (month: string): string =>
  `${MONTHS[Number(month.slice(5)) - 1] ?? ''} ${month.slice(0, 4)}`;

/** '5 Apr 2026'. */
export function dayLabel(day: number): string {
  const text = dayText(day);
  return `${Number(text.slice(8))} ${monthLabel(text.slice(0, 7))}`;
}

/** "1 year 10 months", or "1 yr 10 mo" where there is little room. */
export function duration(months: number, short = false): string {
  const years = Math.floor(months / 12);
  const rest = months % 12;
  const part = (count: number, unit: string, abbreviated: string): string =>
    `${count}${NBSP}${short ? abbreviated : count === 1 ? unit : `${unit}s`}`;
  const y = years ? part(years, 'year', 'yr') : '';
  const m = rest || !years ? part(rest, 'month', 'mo') : '';
  return [y, m].filter(Boolean).join(' ');
}

const OFTEN: Record<number, string> = { 0: 'once', 1: 'every month', 12: 'every year' };

/** What a plan does beyond the usual EMI: "₹1 lakh every year, EMI up 5% a year". */
export function describePlan(plan: LoanPlan): string {
  const parts = plan.prepayments
    .filter((p) => p.amount > 0)
    .map(
      (p) =>
        `${inrShort(p.amount * 100)} ${OFTEN[p.everyMonths]}${p.adjust === 'emi' ? ' to lower the EMI' : ''}`,
    );
  if (plan.stepUpPct > 0) parts.push(`EMI up ${pct(plan.stepUpPct)} a year`);
  if (parts.length === 0) parts.push('No extra payments');
  const changes = plan.rateChanges.length;
  if (changes > 0) parts.push(`${changes} rate change${changes === 1 ? '' : 's'}`);
  return parts.join(', ');
}

const UNITS = new Map([
  ['', 1],
  ['k', 1e3],
  ['thousand', 1e3],
  ['l', LAKH],
  ['lac', LAKH],
  ['lacs', LAKH],
  ['lakh', LAKH],
  ['lakhs', LAKH],
  ['cr', CRORE],
  ['crore', CRORE],
  ['crores', CRORE],
]);

/** Reads what people type: "Rs. 50,000/-", "₹50L", "50 lakh", "1.2cr", "-3". Null if it isn't a number. */
export function parseAmount(text: string): number | null {
  const plain = text
    .toLowerCase()
    .replace(/[₹,\s%\u2060]/g, '')
    .replace(/^(rs\.?|inr)|\/-$/g, '')
    .replace('−', '-');
  const match = /^(-?(?:\d+(?:\.\d*)?|\.\d+))([a-z]*)$/.exec(plain);
  if (!match) return null;
  const unit = UNITS.get(match[2] ?? '');
  if (unit === undefined) return null;
  // Rounding to paise hides binary noise such as 1.1 x 1e7 = 11000000.000000002.
  return Math.round(Number(match[1]) * unit * 100) / 100;
}
