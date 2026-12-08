import { describe, expect, it } from 'vitest';
import { sourceLabel, weatherSrcLabel } from './source-label.ts';

describe('source names (review pick#13, weather#13)', () => {
  it('names source rows for people, passing an unknown id through', () => {
    expect(sourceLabel('resort:deer-valley')).toBe('Deer Valley report');
    expect(sourceLabel('nws:alta:summit')).toBe('NWS Alta summit');
    expect(sourceLabel('roads:lcc')).toBe('UDOT Little Cottonwood');
    expect(sourceLabel('avy:uac')).toBe('Utah Avalanche Center');
    expect(sourceLabel('obs')).toBe('NWS weather stations');
    expect(sourceLabel('new:thing')).toBe('new:thing');
  });

  it("names a resort row's weather source", () => {
    expect(weatherSrcLabel('snowbird-sensors')).toBe('Snowbird sensors');
    expect(weatherSrcLabel('none')).toBe('no live observation');
    expect(weatherSrcLabel('mtnpowder')).toBe('resort report');
  });
});
