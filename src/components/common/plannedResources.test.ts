import { describe, expect, it, vi } from 'vitest';
import { createAllOrNothing, findNameConflicts, PlannedCreate } from './plannedResources';

const certificate = {
  kind: 'Certificate',
  metadata: { name: 'srv-server-tls', namespace: 'ns' },
  spec: { secretName: 'srv-server-tls-secret' },
};
const issuer = { kind: 'Issuer', metadata: { name: 'srv-ca-issuer', namespace: 'ns' } };

describe('findNameConflicts', () => {
  it('flags taken names, including the Secret a Certificate writes to', () => {
    expect(
      findNameConflicts([certificate, issuer], {
        Certificate: new Set(['other']),
        Issuer: new Set(['srv-ca-issuer']),
        Secret: new Set(['srv-server-tls-secret']),
      })
    ).toEqual([
      'Secret "srv-server-tls-secret" already exists in this namespace — pick another name.',
      'Issuer "srv-ca-issuer" already exists in this namespace — pick another name.',
    ]);
  });

  it('does not block on kinds it could not list', () => {
    expect(findNameConflicts([certificate, issuer], { Certificate: null })).toEqual([]);
  });
});

function fakeClass(fail?: string) {
  return {
    apiEndpoint: {
      post: vi.fn(async (body: any) => {
        if (body.metadata.name === fail) {
          throw new Error('conflict');
        }
        return body;
      }),
      delete: vi.fn(async () => undefined),
    },
  };
}

describe('createAllOrNothing', () => {
  it('rolls back what it created, in reverse order, when a later create fails', async () => {
    const cls = fakeClass('server');
    const plan: PlannedCreate[] = [
      { resource: issuer, cls },
      { resource: certificate, cls },
      { resource: { kind: 'Server', metadata: { name: 'server', namespace: 'ns' } }, cls },
    ];

    await expect(createAllOrNothing(plan)).rejects.toThrow(
      'Creating Server "server" failed: conflict (objects created before it were rolled back)'
    );
    expect(cls.apiEndpoint.delete.mock.calls).toEqual([
      ['ns', 'srv-server-tls'],
      ['ns', 'srv-ca-issuer'],
    ]);
  });

  it('passes dryRun through and never deletes on a dry-run', async () => {
    const cls = fakeClass('srv-server-tls');
    await expect(
      createAllOrNothing(
        [
          { resource: issuer, cls },
          { resource: certificate, cls },
        ],
        true
      )
    ).rejects.toThrow('Creating Certificate "srv-server-tls" failed');
    expect(cls.apiEndpoint.post).toHaveBeenCalledWith(issuer, { dryRun: 'All' });
    expect(cls.apiEndpoint.delete).not.toHaveBeenCalled();
  });
});
