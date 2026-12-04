import { describe, expect, it } from 'vitest';
import { describeRetention } from './retention';

describe('describeRetention', () => {
  it('describes Klio retention.latest', () => {
    expect(describeRetention(undefined)).toBe('Keep all backups');
    expect(describeRetention({ latest: 0 })).toBe('Keep all backups');
    expect(describeRetention({ latest: 1 })).toBe('Keep the latest backup');
    expect(describeRetention({ latest: 7 })).toBe('Keep the latest 7 backups');
  });
});
