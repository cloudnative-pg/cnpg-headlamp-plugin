import { armor, Encrypter, generateX25519Identity, identityToRecipient } from 'age-encryption';

/** Key material for one Klio tier, generated in the browser. */
export interface GeneratedKlioKeys {
  /** Age identity file contents (what `age-keygen` writes): decrypts `encryptionKey`. */
  identity: string;
  /** ASCII-armored Age file holding the random encryption key. */
  encryptionKey: string;
  /** The identity's public key, shown so users can tell key pairs apart. */
  recipient: string;
}

/** Secret keys the generated material is stored under (and the file names Klio reads). */
export const GENERATED_ENCRYPTION_KEY_PATH = 'encryption-key';
export const GENERATED_IDENTITY_PATH = 'identity';

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Browser-side equivalent of the Klio quickstart's
 * `age-keygen -o identity.txt` + `openssl rand -hex 32 | age -e -i identity.txt`.
 *
 * Deliberately X25519 rather than age-encryption's default `generateIdentity()`, which creates
 * a post-quantum hybrid identity: X25519 is what `age-keygen` and the Klio docs produce, and
 * what every Klio release can parse.
 */
export async function generateKlioEncryptionKeys(): Promise<GeneratedKlioKeys> {
  const identity = await generateX25519Identity();
  const recipient = await identityToRecipient(identity);
  const key = toHex(crypto.getRandomValues(new Uint8Array(32)));

  const encrypter = new Encrypter();
  encrypter.addRecipient(recipient);
  const encryptionKey = armor.encode(await encrypter.encrypt(key));

  return {
    identity: `# created: ${new Date().toISOString()}\n# public key: ${recipient}\n${identity}\n`,
    encryptionKey,
    recipient,
  };
}
