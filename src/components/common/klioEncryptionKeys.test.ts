import { armor, Decrypter } from 'age-encryption';
import { describe, expect, it } from 'vitest';
import { generateKlioEncryptionKeys } from './klioEncryptionKeys';

describe('generateKlioEncryptionKeys', () => {
  it('produces an armored key file that the identity decrypts to a 32-byte hex key', async () => {
    const keys = await generateKlioEncryptionKeys();

    expect(keys.recipient).toMatch(/^age1pq1[0-9a-z]+$/);
    expect(keys.identity).toContain(`# public key: ${keys.recipient}`);
    expect(keys.encryptionKey).toMatch(/^-----BEGIN AGE ENCRYPTED FILE-----/);

    // Same parsing Klio does: comment lines are skipped, the secret key line is the identity.
    const secretKey = keys.identity
      .split('\n')
      .find(line => line.startsWith('AGE-SECRET-KEY-PQ-1'));
    expect(secretKey).toBeDefined();
    const decrypter = new Decrypter();
    decrypter.addIdentity(secretKey!);
    const plain = await decrypter.decrypt(armor.decode(keys.encryptionKey), 'text');
    expect(plain).toMatch(/^[0-9a-f]{64}$/);
  });

  it('never reuses key material', async () => {
    const [a, b] = await Promise.all([generateKlioEncryptionKeys(), generateKlioEncryptionKeys()]);
    expect(a.recipient).not.toBe(b.recipient);
  });
});
