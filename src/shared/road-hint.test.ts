import { describe, expect, it } from 'vitest';
import { roadHintState } from './road-hint.ts';

describe('roadHintState', () => {
  it('reads Alta road-status values', () => {
    expect(roadHintState('4x4 or Chains Req')).toBe('traction');
    expect(roadHintState('Closed: avalanche control')).toBe('closed');
    expect(roadHintState('Interlodge in effect')).toBe('interlodge');
    expect(roadHintState('Open')).toBe('open');
    expect(roadHintState('See UDOT')).toBe('unknown');
  });

  it('reads Brighton road comments', () => {
    expect(roadHintState('SR-190 is open with no traction restrictions.')).toBe('open');
    expect(roadHintState('Traction law in effect: 4WD/AWD required')).toBe('traction');
    expect(roadHintState('SR-190 is closed for avalanche control')).toBe('closed');
    expect(roadHintState('Check conditions before you go')).toBe('unknown');
  });

  it('never reads a future closure or a lifted restriction as closed, interlodge or traction', () => {
    expect(roadHintState('SR-210 will close at 5 pm for avalanche control')).toBe('unknown');
    expect(roadHintState('Interlodge has been lifted')).toBe('open');
    expect(roadHintState('The traction law has been lifted')).toBe('open');
    expect(roadHintState('Road closure lifted at 9:15')).toBe('open');
  });

  it('a future interlodge is unknown; a current one is interlodge, also when it names its end (pick exclusions)', () => {
    for (const t of [
      'Interlodge possible tonight after 10pm',
      'Interlodge is expected Saturday morning',
      'Interlodge likely overnight',
      'Interlodge will be in effect at 6 PM',
      'Possible interlodge tonight',
      'Interlodge possible tomorrow morning',
      'Interlodge expected tomorrow morning',
      'Interlodge expected tonight at 10 PM',
      'Interlodge possible tonight until 2 AM',
    ]) {
      expect(roadHintState(t), t).toBe('unknown');
    }
    for (const t of [
      'Interlodge in effect at Snowbird, expected to reopen 8 AM',
      'Interlodge expected to lift at 8 AM',
      'Interlodge is expected to remain in effect until 10 AM',
      'Interlodge may lift around 9 AM',
      'Interlodge could end by 10 AM',
      'Interlodge likely until 9 AM',
      'Snowbird is under interlodge until roughly 9am, may extend',
      'Interlodge will remain in effect until 10 AM',
      'Interlodge will be lifted at 8 AM',
      'Interlodge Interlodge in effect until further notice',
    ]) {
      expect(roadHintState(t), t).toBe('interlodge');
    }
    expect(roadHintState('The Town of Alta lifted interlodge at 8:30')).toBe('open');
  });

  it('per sentence: interlodge still on anywhere in the alert wins over a lifted one', () => {
    expect(roadHintState('Interlodge in effect at Snowbird. The Town of Alta lifted interlodge at 8:30.')).toBe(
      'interlodge',
    );
    expect(
      roadHintState('Interlodge lifted for the Town of Alta. Snowbird remains under interlodge until 9:30 AM.'),
    ).toBe('interlodge');
    expect(roadHintState('Interlodge has been lifted. Roads open at 9 AM.')).toBe('open');
  });
});
