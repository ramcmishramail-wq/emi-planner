import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  buildSchedule,
  dayNumber,
  dayText,
  readStatement,
  toPaise,
  type Statement,
} from '../../src/engine/index.ts';
import { LAYOUTS, ledger, SCHEDULES, type Account } from '../ledger.ts';

const read = (text: string): Statement => {
  const statement = readStatement(text);
  if (typeof statement === 'string') throw new Error(statement);
  return statement;
};
const brief = (text: string) =>
  read(text).entries.map((e) => [dayText(e.day), e.kind, e.amount / 100, e.balance / 100]);

const account: fc.Arbitrary<Account> = fc
  .record({
    lent: fc.integer({ min: 1_00_000, max: 2_00_00_000 }),
    share: fc.double({ min: 0.009, max: 0.05, noNaN: true }),
    rates: fc.array(fc.integer({ min: 600, max: 1800 }), { minLength: 3, maxLength: 40 }),
    basis: fc.constantFrom('days' as const, 'months' as const),
    payDay: fc.integer({ min: 1, max: 27 }),
    extra: fc.array(
      fc.record({
        month: fc.integer({ min: 0, max: 39 }),
        day: fc.integer({ min: 1, max: 27 }),
        amount: fc.integer({ min: 5_000, max: 5_00_000 }).map((x) => x * 100),
      }),
      { maxLength: 3 },
    ),
  })
  .map(({ lent, share, rates, ...rest }) => ({
    ...rest,
    lent: lent * 100,
    emi: Math.round(lent * share) * 100,
    rates: rates.map((rate) => rate / 100),
  }));

describe('any bank account layout is read back exactly', () => {
  for (const [name, write] of Object.entries(LAYOUTS)) {
    it(name, async () => {
      await fc.assert(
        fc.property(account, (a) => {
          const lines = ledger(a);
          fc.pre(lines.some((l) => l.kind === 'interest'));
          const { entries, gaps } = read(write(lines));
          expect(gaps).toEqual([]);
          const seen = entries.map(({ day, kind, amount, balance }) => ({
            day,
            kind,
            amount,
            balance,
          }));
          // The first line is only a balance to start from.
          expect(seen).toEqual(lines.map((l, i) => (i === 0 ? { ...l, amount: 0 } : l)));
        }),
        { numRuns: 60 },
      );
    });
  }
});

describe('any repayment schedule is read back exactly', () => {
  for (const [name, write] of Object.entries(SCHEDULES)) {
    it(name, async () => {
      await fc.assert(
        fc.property(
          fc.integer({ min: 50_000, max: 2_00_00_000 }),
          fc.integer({ min: 200, max: 2400 }),
          fc.integer({ min: 4, max: 60 }),
          (amount, rate, months) => {
            const { rows } = buildSchedule({
              principal: toPaise(amount),
              annualRatePct: rate / 100,
              months,
              firstEmi: '2023-01',
            });
            const dated = rows.map((row) => {
              const [year = 0, month = 0] = row.date.split('-').map(Number);
              return { ...row, day: dayNumber(year, month, 1) ?? 0 };
            });
            const { entries, gaps } = read(write(dated));
            expect(gaps).toEqual([]);
            expect(entries[0]).toMatchObject({ kind: 'start', balance: rows[0]?.closing });
            const pairs = dated.slice(1).flatMap((row) => [
              { day: row.day, kind: 'interest', amount: row.interest },
              { day: row.day, kind: 'paid', amount: row.emi, balance: row.closing },
            ]);
            expect(entries.slice(1)).toMatchObject(pairs);
          },
        ),
        { numRuns: 60 },
      );
    });
  }
});

describe('what each entry is', () => {
  it('tells interest, charges, payments and money given back apart', () => {
    expect(
      brief(`
        31/03/2026 INT. FOR MARCH 8,000.00 10,08,000.00
        05/04/2026 EMI 12,000.00 9,96,000.00
        10/04/2026 PENAL INTEREST ON LATE EMI 590.00 9,96,590.00
        12/04/2026 INSURANCE PREMIUM 5,000.00 10,01,590.00
        20/04/2026 REVERSAL OF EXCESS INTEREST 1,000.00 10,00,590.00
        30/04/2026 TO INTT 7,900.00 10,08,490.00
        02/05/2026 INTERNET BANKING PAYMENT 50,000.00 9,58,490.00`),
    ).toEqual([
      ['2026-03-31', 'start', 0, 1008000],
      ['2026-04-05', 'paid', 12000, 996000],
      ['2026-04-10', 'added', 590, 996590],
      ['2026-04-12', 'added', 5000, 1001590],
      ['2026-04-20', 'refund', 1000, 1000590],
      ['2026-04-30', 'interest', 7900, 1008490],
      ['2026-05-02', 'paid', 50000, 958490],
    ]);
  });

  it('takes monthly additions to be interest when nothing is called that', () => {
    expect(
      brief(`
        05/04/2026 NACH 12,000.00 9,96,000.00
        30/04/2026 DR 7,900.00 10,03,900.00
        05/05/2026 NACH 12,000.00 9,91,900.00
        31/05/2026 DR 8,100.00 10,00,000.00`).map((e) => e[1]),
    ).toEqual(['unknown', 'interest', 'paid', 'interest']);
  });

  it('reads a prepayment inside a schedule', () => {
    expect(
      brief(`
        1 05/01/2026 50,00,000.00 43,392.00 7,975.00 35,417.00 49,92,025.00
        2 05/02/2026 49,92,025.00 43,392.00 8,032.00 35,360.00 49,83,993.00
        3 10/02/2026 49,83,993.00 1,00,000.00 1,00,000.00 0.00 48,83,993.00
        4 05/03/2026 48,83,993.00 43,392.00 8,797.00 34,595.00 48,75,196.00`),
    ).toEqual([
      ['2026-01-05', 'start', 0, 4992025],
      ['2026-02-05', 'interest', 35360, 5027385],
      ['2026-02-05', 'paid', 43392, 4983993],
      ['2026-02-10', 'paid', 100000, 4883993],
      ['2026-03-05', 'interest', 34595, 4918588],
      ['2026-03-05', 'paid', 43392, 4875196],
    ]);
  });

  it('starts again after a missing page, and says where', () => {
    const { entries, gaps } = read(`
      05/04/2026 EMI 26,500.00 29,94,845.00
      30/04/2026 INTEREST 21,205.00 30,16,050.00
      05/05/2026 EMI 26,500.00 29,89,550.00
      05/08/2026 EMI 26,500.00 29,54,950.00
      31/08/2026 INTEREST 21,900.00 29,76,850.00`);
    expect(gaps.map(dayText)).toEqual(['2026-08-05']);
    expect(entries.map((e) => e.kind)).toEqual([
      'unknown',
      'interest',
      'paid',
      'unknown',
      'interest',
    ]);
  });

  it('ignores an entry repeated where two pages overlap, and one that changes nothing', () => {
    expect(
      brief(`
        30/04/2026 INTEREST 21,205.00 30,16,050.00
        05/05/2026 EMI 26,500.00 29,89,550.00
        05/05/2026 EMI 26,500.00 29,89,550.00
        06/05/2026 ADDRESS CHANGED 0.00 29,89,550.00
        31/05/2026 INTEREST 21,900.00 30,11,450.00`).map((e) => e[1]),
    ).toEqual(['start', 'paid', 'interest']);
  });

  it('counts an entry that was put in late from the day it went in', () => {
    const days = brief(`
      30/04/2026 INTEREST 21,205.00 30,16,050.00
      05/05/2026 EMI 26,500.00 29,89,550.00
      02/05/2026 CHEQUE 10,000.00 29,79,550.00
      31/05/2026 INTEREST 21,900.00 30,01,450.00`).map((e) => e[0]);
    expect(days).toEqual(['2026-04-30', '2026-05-05', '2026-05-05', '2026-05-31']);
  });
});

describe('dates', () => {
  const first = (date: string): string => {
    const text = `${date} EMI 26,500.00 29,94,845.00\n${date} INTEREST 21,205.00 30,16,050.00`;
    return dayText(read(text).entries[0]?.day ?? 0);
  };
  it('can be written in any of the usual ways', () => {
    for (const date of [
      '05/04/2026',
      '5.4.2026',
      '05-04-26',
      '2026-04-05',
      '5 Apr 2026',
      '05-APR-26',
      '05Apr2026',
      '5 April, 2026',
      'Apr 5, 2026',
      '05/04/2026 10:42:07 am',
    ]) {
      expect(first(date), date).toBe('2026-04-05');
    }
    expect(first('Sept 2026')).toBe('2026-09-01');
  });

  it('put the month first only if the dates make no sense otherwise', () => {
    const days = (dates: string[]) => {
      let balance = 1_00_000;
      const text = dates.map((d) => `${d},INTEREST,1000,${(balance += 1000)}`).join('\n');
      return read(text).entries.map((e) => dayText(e.day));
    };
    // 13 can't be a month.
    expect(days(['1/13/2026', '2/12/2026', '3/12/2026'])[1]).toBe('2026-02-12');
    // Both readings are possible, but interest comes every month, not on three days in a row.
    expect(days(['4/5/2026', '5/5/2026', '6/5/2026'])).toEqual([
      '2026-04-05',
      '2026-05-05',
      '2026-06-05',
    ]);
    expect(days(['05/04/2026', '05/05/2026', '05/06/2026'])[0]).toBe('2026-04-05');
  });
});

describe('text that is no use', () => {
  it('says why', () => {
    expect(readStatement('')).toBe('no-dates');
    expect(readStatement('Dear customer,\nyour loan is approved.')).toBe('no-dates');
    expect(readStatement('01/02/2026 hello\n02/02/2026 world')).toBe('no-dates');
    expect(readStatement('01/02/2026 500.00 700.00\n02/02/2026 20.00 90.00')).toBe('no-balance');
    // A list of dues, not of what the loan stands at.
    expect(
      readStatement(`
        05/04/2026 Due for instalment 10,871.00 10,871.00
        05/04/2026 Payment received 10,871.00 0.00
        05/05/2026 Due for instalment 10,871.00 10,871.00
        05/05/2026 Payment received 10,871.00 0.00`),
    ).toBe('no-interest');
  });

  it('never throws, whatever is pasted', async () => {
    const piece = fc.oneof(
      fc.string({ maxLength: 12 }),
      fc.constantFrom(
        '05/04/2026',
        '31-02-26',
        '1,234.00',
        '-5.00 Dr',
        '\t',
        '\n',
        '"',
        ',',
        'INT',
      ),
    );
    await fc.assert(
      fc.property(fc.array(piece, { maxLength: 40 }), (pieces) => {
        const result = readStatement(pieces.join(' '));
        if (typeof result === 'string') return;
        for (const e of result.entries) {
          expect(Number.isInteger(e.day) && Number.isFinite(e.balance)).toBe(true);
        }
      }),
      { numRuns: 500 },
    );
  });
});
