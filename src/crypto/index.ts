import { ageDecrypt, ageEncrypt, parseIdentities, parseRecipients } from './age';
import { fail } from './errors';
import { decodeUtf8, sopsDecrypt, sopsEncrypt, type SopsFormat } from './sops';

export { compileRegex, decodeUtf8 } from './sops';
export { generateKeyPair, parseRecipients } from './age';
export { DekryptError } from './errors';

export type Format = SopsFormat | 'age';
export type Mode = 'decrypt' | 'encrypt';

const ARMOR = '-----BEGIN AGE ENCRYPTED FILE-----';
const AGE_BINARY = 'age-encryption.org/v1\n';

const isAge = (text: string) => text.trimStart().startsWith(ARMOR);
const isAgeBinary = (bytes: Uint8Array) => decodeUtf8(bytes.subarray(0, AGE_BINARY.length)) === AGE_BINARY;

export function detectFormat(input: Uint8Array, mode: Mode): Format {
  if (isAgeBinary(input)) return 'age';
  const text = decodeUtf8(input);
  if (text === undefined) return 'binary';
  if (isAge(text)) return 'age';
  if (text.trimStart().startsWith('{')) {
    try {
      const root = JSON.parse(text) as Record<string, unknown>;
      return mode === 'decrypt' && Object.keys(root).sort().join() === 'data,sops' && typeof root.data === 'string' ? 'binary' : 'json';
    } catch {
      // Not JSON: may still be a YAML flow mapping.
    }
  }
  const lines = text.split(/\r?\n/).filter((l) => l.trim() && !l.startsWith('#'));
  if (lines.length && lines.every((l) => /^[A-Za-z_][\w.-]*=/.test(l))) return 'dotenv';
  if (lines.some((l) => /^(?:"[^"]*"|'[^']*'|[^\s#:][^:]*):(?:\s|$)/.test(l)) || text.trimStart().startsWith('{')) return 'yaml';
  return mode === 'decrypt' ? 'yaml' : 'age';
}

export async function decrypt(input: Uint8Array, format: Format, keys: string): Promise<Uint8Array> {
  if (!input.length) fail('input', 'Paste or drop a file first.');
  const identities = parseIdentities(keys);
  if (format !== 'age') return sopsDecrypt(input, format, identities);
  const text = decodeUtf8(input);
  if (!isAgeBinary(input) && !(text !== undefined && isAge(text))) fail('malformed', 'This is not an age encrypted file.');
  const plain = await ageDecrypt(isAgeBinary(input) ? input : text!, identities);
  return plain ?? fail('no-match', "Your key does not match any of this file's recipients.");
}

export async function encrypt(input: Uint8Array, format: Format, recipients: string, encryptedRegex = ''): Promise<string> {
  if (!input.length) fail('input', 'Paste or drop a file first.');
  const keys = parseRecipients(recipients);
  const text = decodeUtf8(input);
  if (isAgeBinary(input) || (text !== undefined && isAge(text))) fail('input', 'This is already an age encrypted file. Use Decrypt instead.');
  if (format === 'binary' && detectFormat(input, 'decrypt') === 'binary' && text !== undefined) {
    fail('input', 'This is already a SOPS encrypted file. Use Decrypt instead.');
  }
  if (format === 'age') return ageEncrypt(input, keys);
  return sopsEncrypt(input, format, keys, format === 'binary' ? '' : encryptedRegex);
}
