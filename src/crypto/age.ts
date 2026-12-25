import { armor, Decrypter, Encrypter, generateX25519Identity, identityToRecipient } from 'age-encryption';
import { fail } from './errors';

/** Reads one key per line, as in a keys.txt file. Blank lines and # comments are ignored. */
export function parseIdentities(text: string): string[] {
  const keys: string[] = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    try {
      new Decrypter().addIdentity(line);
    } catch {
      fail('invalid-key', `Line ${i + 1} is not a valid age private key (AGE-SECRET-KEY-1... or AGE-SECRET-KEY-PQ-1...).`);
    }
    keys.push(line);
  });
  if (!keys.length) fail('invalid-key', 'Enter an age private key.');
  return keys;
}

export function parseRecipients(text: string): string[] {
  const keys = [...new Set(text.split(/[\s,]+/).filter(Boolean))];
  if (!keys.length) fail('invalid-key', 'Enter at least one age public key.');
  keys.forEach((key, i) => {
    if (/^AGE-SECRET-KEY-/i.test(key)) fail('invalid-key', `Recipient ${i + 1} is a private key. Enter the matching public key (age1...).`);
    try {
      // Hardware token recipients (age1tag...) are valid age but not something SOPS or this app can decrypt.
      if (/^age1tag/.test(key)) throw 0;
      new Encrypter().addRecipient(key);
    } catch {
      fail('invalid-key', `Recipient ${i + 1} is not a valid age public key (age1... or age1pq1...).`);
    }
  });
  const pq = keys.filter((k) => k.startsWith('age1pq1')).length;
  if (pq && pq !== keys.length) fail('invalid-key', 'Do not mix age1... and age1pq1... recipients: the file would lose its post-quantum protection.');
  return keys;
}

export async function ageEncrypt(data: Uint8Array, recipients: string[]): Promise<string> {
  const e = new Encrypter();
  for (const r of recipients) e.addRecipient(r);
  return armor.encode(await e.encrypt(data));
}

/** Returns undefined when no key matches. */
export async function ageDecrypt(file: string | Uint8Array, identities: string[]): Promise<Uint8Array | undefined> {
  let data: Uint8Array;
  try {
    data = typeof file === 'string' ? armor.decode(file) : file;
  } catch {
    return fail('malformed', 'The armored age data is damaged or incomplete.');
  }
  const d = new Decrypter();
  for (const i of identities) d.addIdentity(i);
  try {
    return await d.decrypt(data);
  } catch (e) {
    if (e instanceof Error && e.message.startsWith('no identity matched')) return undefined;
    return fail('integrity', 'Integrity check failed: the age data was altered or is damaged.');
  }
}

/** Classic keys: post-quantum ones only work with recent versions of sops and age. */
export async function generateKeyPair(): Promise<{ identity: string; recipient: string }> {
  const identity = await generateX25519Identity();
  return { identity, recipient: await identityToRecipient(identity) };
}
