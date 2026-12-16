import { describe, expect, it } from 'vitest';
import { describeRetention } from './retention';

describe('describeRetention', () => {
  it('describes Klio retention.latest', () => {
    expect(describeRetention(undefined)).toBe('Keep all backups');
    expect(describeRetention({ latest: 0 })).toBe('Keep all backups');
    expect(describeRetention({ latest: 1 })).toBe('Keep the latest backup');
    expect(describeRetention({ latest: 7 })).toBe('Keep the latest 7 backups');
  });

  it('describes Klio retention.recoveryWindowDays', () => {
    expect(describeRetention({ recoveryWindowDays: 0 })).toBe('Keep all backups');
    expect(describeRetention({ recoveryWindowDays: 1 })).toBe('Keep a 1-day recovery window');
    expect(describeRetention({ recoveryWindowDays: 30 })).toBe('Keep a 30-day recovery window');
    expect(describeRetention({ latest: 3, recoveryWindowDays: 30 })).toBe(
      'Keep the latest 3 backups, keep a 30-day recovery window'
    );
  });
});
