import { addMonths, financialYearLabel } from '../engine/index.ts';
import { monthLabel } from '../state/format.ts';

/** A label under a chart, at the data point it belongs to. */
export interface Tick {
  index: number;
  text: string;
}

const MONTH_STEPS = [1, 2, 3, 6, 12, 24, 36, 60, 120, 240];
const YEAR_STEPS = [1, 2, 3, 5, 10, 20];

/** Smallest step from `steps` that needs no more than `most` labels. */
const pickStep = (steps: readonly number[], count: number, most: number): number =>
  steps.find((step) => Math.ceil(count / step) <= Math.max(1, most)) ?? count;

const every = (step: number, from: number, count: number, text: (i: number) => string): Tick[] => {
  const result: Tick[] = [];
  for (let index = from; index < count; index += step) result.push({ index, text: text(index) });
  return result;
};

/**
 * Labels for a chart whose point `i` is the month `i` months after `first`.
 * Once labels are a year or more apart they show the year alone, and sit on its January.
 */
export function calendarTicks(first: string, count: number, most: number): Tick[] {
  const step = pickStep(MONTH_STEPS, count, most);
  if (step % 12 !== 0) return every(step, 0, count, (i) => monthLabel(addMonths(first, i)));
  const january = (13 - Number(first.slice(5))) % 12;
  return every(step, january, count, (i) => addMonths(first, i).slice(0, 4));
}

/** Labels for a chart whose point `i` is `i` months from now, in months or in whole years. */
export function elapsedTicks(count: number, most: number): Tick[] {
  const step = pickStep(MONTH_STEPS, count, most);
  return every(step, 0, count, (i) => {
    if (i === 0) return '0';
    return step % 12 === 0 ? `${i / 12} yr` : `${i} mo`;
  });
}

/** Labels for a chart whose point `i` is `i` years from now. */
export const wholeYearTicks = (count: number, most: number): Tick[] =>
  every(pickStep(YEAR_STEPS, count, most), 0, count, (i) => (i === 0 ? '0' : `${i} yr`));

/** Labels for a chart whose point `i` is the financial year `startYear + i`. */
export const yearTicks = (startYear: number, count: number, most: number): Tick[] =>
  every(pickStep(YEAR_STEPS, count, most), 0, count, (i) => financialYearLabel(startYear + i));

/**
 * Round values that cover [min, max], for the vertical axis. A value may pass the last one by a
 * fiftieth of a step, which is a pixel. Without that, a tiny loss would add a whole step below zero.
 */
export function valueTicks(min: number, max: number, count = 4): number[] {
  if (max <= min) return [min];
  const raw = (max - min) / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 2.5, 5, 10].find((m) => m * power >= raw) ?? 10) * power;
  const start = Math.floor(min / step + 0.02);
  const end = Math.ceil(max / step - 0.02);
  return Array.from({ length: end - start + 1 }, (_, i) => (start + i) * step);
}
