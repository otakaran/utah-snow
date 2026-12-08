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

  it('a future interlodge is not interlodge; a current one stays so, also with its expected end', () => {
    for (const t of [
      'Interlodge possible tonight after 10pm',
      'Interlodge is expected Saturday morning',
      'Interlodge likely overnight',
      'Interlodge will be in effect at 6 PM',
      'Possible interlodge tonight',
    ]) {
      expect(roadHintState(t), t).toBe('unknown');
    }
    expect(roadHintState('Interlodge in effect at Snowbird, expected to reopen 8 AM')).toBe('interlodge');
    expect(roadHintState('Interlodge expected to lift at 8 AM')).toBe('interlodge');
    expect(roadHintState('Interlodge Interlodge in effect until further notice')).toBe('interlodge');
  });
});
