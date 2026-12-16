import { describe, expect, it } from 'vitest';
import { compactTimestamp, defaultBackupName } from './defaultName';

describe('defaultBackupName', () => {
  const date = new Date('2022-01-02T15:04:05.678Z');

  it('formats the timestamp like kubectl cnpg (compact ISO8601, UTC)', () => {
    expect(compactTimestamp(date)).toBe('20220102150405');
  });

  it('prefixes the cluster name', () => {
    expect(defaultBackupName('pg-main', date)).toBe('pg-main-20220102150405');
  });
});
