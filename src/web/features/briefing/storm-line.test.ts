import { describe, expect, it } from 'vitest';
import type { Block, NwsDay, PointForecast } from '../../../shared/types.ts';
import { weekDates, weekRows } from '../conditions/index.ts';
import { stormLine } from './storm-line.ts';

const TODAY = '2027-01-05'; // a Tuesday
const DATES = weekDates(TODAY);
const grid = (snow: number[]) =>
  ({
    data: { days: snow.map((snowIn, i) => ({ date: DATES[i], snowIn, snowDayIn: snowIn, snowNightIn: 0 }) as NwsDay) },
  }) as unknown as Block<PointForecast>;

const rows = (summit: number[], base = summit.map((v) => v / 2)) =>
  weekRows({ 'alta:summit': grid(summit), 'alta:base': grid(base) }, DATES, 'imperial');

describe('stormLine', () => {
  it('names the run of snowy days around the peak and the leader week, as §06 prints it', () => {
    expect(stormLine(rows([0.5, 8, 14, 3, 0, 0, 1]), TODAY)).toBe('Storm Wed–Fri · Alta 13–27″');
    expect(stormLine(rows([7, 0, 0, 0, 0, 0, 0]), TODAY)).toBe('Storm today · Alta 3.5–7″');
  });

  it('says nothing on a light or dry week, or without NWS rows', () => {
    expect(stormLine(rows([1, 2, 1, 0, 0, 0, 0]), TODAY)).toBeNull();
    expect(stormLine(rows([0, 0, 0, 0, 0, 0, 0]), TODAY)).toBeNull();
    expect(stormLine(weekRows(undefined, DATES, 'imperial'), TODAY)).toBeNull();
  });
});
