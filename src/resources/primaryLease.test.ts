import { describe, expect, it } from 'vitest';
import { describePosition, heartbeatState, parseLeasePosition } from './primaryLease';

describe('parseLeasePosition', () => {
  it('reads the annotation the instance manager writes', () => {
    expect(
      parseLeasePosition('{"lsn":"0/08000000","timeline":1,"state":"in production","pod":"c-1"}')
    ).toEqual({ lsn: '0/08000000', timeline: 1, state: 'in production', pod: 'c-1' });
  });

  it('ignores a missing or unreadable annotation', () => {
    expect(parseLeasePosition(undefined)).toBeNull();
    expect(parseLeasePosition('not json')).toBeNull();
    expect(parseLeasePosition('{"lsn":"0/1"}')).toBeNull();
  });

  it('describes a position without an LSN', () => {
    expect(describePosition({ state: 'unknown' })).toBe('unknown');
  });
});

describe('heartbeatState', () => {
  const held = { holder: 'c-1', durationSeconds: 15, beats: 1, secondsUnchanged: 4 };

  it('beats while renewals arrive', () => {
    expect(heartbeatState(held)).toBe('beating');
  });

  it('does not assume the holder is alive before seeing a renewal', () => {
    expect(heartbeatState({ ...held, beats: 0 })).toBe('waiting');
  });

  it('goes silent past the lease duration', () => {
    expect(heartbeatState({ ...held, secondsUnchanged: 16 })).toBe('silent');
    expect(heartbeatState({ ...held, beats: 0, secondsUnchanged: 16 })).toBe('silent');
  });

  it('reports a released lease', () => {
    expect(heartbeatState({ ...held, holder: '' })).toBe('released');
  });
});
