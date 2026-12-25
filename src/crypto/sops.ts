import { ageDecrypt, ageEncrypt } from './age';
import { emitDotenv, flattenMetadata, nestMetadata, parseDotenv } from './dotenv';
import { DekryptError, fail } from './errors';
import { emitJson, parseJson } from './json';
import { Comment, containerPaths, leafText, MapNode, Time, walk, type Leaf, type Value } from './tree';
import { emitYaml, parseYaml } from './yaml';

export type SopsFormat = 'yaml' | 'json' | 'dotenv' | 'binary';

type Bytes = Uint8Array<ArrayBuffer>;
const encoder = new TextEncoder();
const utf8 = (text: string): Bytes => encoder.encode(text);

/** Strict UTF-8 that keeps a leading BOM, since every byte counts towards the MAC. */
export function decodeUtf8(bytes: Uint8Array): string | undefined {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return undefined;
  }
}

const toBase64 = (bytes: Uint8Array): string => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
const fromBase64 = (text: string): Bytes => {
  const s = atob(text);
  const bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  return bytes;
};

// ---------------------------------------------------------------- values

const integrity = (): never => fail('integrity', 'Integrity check failed: the file was altered or is damaged. Nothing was decrypted.');

const ENC = /^ENC\[AES256_GCM,data:([^,]*),iv:([^,]+),tag:([^,]+),type:(\w+)\]$/;

async function encryptValue(value: Leaf | Comment, key: CryptoKey, aad: string): Promise<string> {
  const type =
    value instanceof Comment ? 'comment'
    : value instanceof Time ? 'time'
    : typeof value === 'bigint' ? 'int'
    : typeof value === 'number' ? 'float'
    : typeof value === 'boolean' ? 'bool'
    : 'str';
  const plain = leafBytes(value instanceof Comment ? value.text : value);
  if (!plain.length) return '';
  const iv = crypto.getRandomValues(new Uint8Array(32));
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: utf8(aad), tagLength: 128 }, key, plain));
  const split = sealed.length - 16;
  return `ENC[AES256_GCM,data:${toBase64(sealed.subarray(0, split))},iv:${toBase64(iv)},tag:${toBase64(sealed.subarray(split))},type:${type}]`;
}

async function decryptValue(text: string, key: CryptoKey, aad: string): Promise<Leaf | Comment> {
  if (!text) return '';
  const m = ENC.exec(text);
  if (!m) return fail('malformed', 'A value that should be encrypted is not in the SOPS format.');
  let bytes: Uint8Array;
  try {
    const [data, iv, tag] = [m[1], m[2], m[3]].map(fromBase64);
    if (tag.length !== 16) throw 0;
    const sealed = new Uint8Array(data.length + 16);
    sealed.set(data);
    sealed.set(tag, data.length);
    bytes = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: utf8(aad), tagLength: 128 }, key, sealed));
  } catch {
    return integrity();
  }
  const plain = decodeUtf8(bytes);
  if (m[4] === 'str' || m[4] === 'bytes') return plain ?? bytes;
  if (plain === undefined) return integrity();
  switch (m[4]) {
    case 'int':
      return /^[-+]?\d+$/.test(plain) ? BigInt(plain.replace(/^\+/, '')) : integrity();
    case 'float': {
      const value = { '+Inf': Infinity, '-Inf': -Infinity, NaN: NaN }[plain] ?? Number(plain);
      return plain === 'NaN' || !Number.isNaN(value) ? value : integrity();
    }
    case 'bool':
      return /^(true|false)$/i.test(plain) ? plain.toLowerCase() === 'true' : integrity();
    case 'time':
      return new Time(plain);
    case 'comment':
      return new Comment(plain);
  }
  return fail('unsupported', 'The file uses a SOPS value type this app does not know.');
}

const leafBytes = (value: Leaf): Bytes => (value instanceof Uint8Array ? new Uint8Array(value) : utf8(leafText(value)));

// SHA-256("sops"): keeps a MAC over encrypted values only distinct from a full one.
const MAC_ONLY_ENCRYPTED_PREFIX = '8a3fd2ad54ce66527b1034f3d147be0b0b975b3bf44f72c6fdadec8176f27d69';

class Mac {
  private readonly parts: Bytes[] = [];
  constructor(onlyEncrypted: boolean) {
    if (onlyEncrypted) this.parts.push(Uint8Array.from(MAC_ONLY_ENCRYPTED_PREFIX.match(/../g)!, (h) => parseInt(h, 16)));
  }
  add(value: Leaf) {
    this.parts.push(leafBytes(value));
  }
  async digest(): Promise<string> {
    const hash = await crypto.subtle.digest('SHA-512', await new Blob(this.parts).arrayBuffer());
    return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  }
}

// ---------------------------------------------------------------- rules

const RULES = ['unencrypted_suffix', 'encrypted_suffix', 'unencrypted_regex', 'encrypted_regex'] as const;
interface Rule {
  name: (typeof RULES)[number];
  value: string;
}

/** SOPS uses Go regular expressions. Anything the two engines could read differently is refused, never guessed. */
export function compileRegex(source: string): RegExp {
  const flags = /^\(\?([ims]+)\)/.exec(source);
  const body = flags ? source.slice(flags[0].length) : source;
  const goOnlyRejects = /\(\?(?!:|P?<[A-Za-z_])|\\[1-9kcu]|\[\^?\]/;
  try {
    if (goOnlyRejects.test(body)) throw 0;
    return new RegExp(body.replaceAll('(?P<', '(?<'), `u${[...new Set(flags?.[1] ?? '')].join('')}`);
  } catch {
    return fail('unsupported', 'The regular expression is invalid or uses syntax that Go and JavaScript do not share.');
  }
}

function matcher({ name, value }: Rule): (path: string[]) => boolean {
  const regex = name.endsWith('regex') ? compileRegex(value) : undefined;
  const hit = (path: string[]) => path.some((p) => (regex ? regex.test(p) : p.endsWith(value)));
  return name.startsWith('un') ? (path) => !hit(path) : hit;
}

// ---------------------------------------------------------------- files

function parse(input: Uint8Array, format: SopsFormat, encrypted: boolean): MapNode[] {
  const text = decodeUtf8(input);
  if (format === 'binary' && !encrypted) return [new MapNode([['data', text ?? input]])];
  if (text === undefined) return fail('malformed', 'The file is not valid UTF-8 text.');
  if (format === 'yaml') return parseYaml(text, encrypted);
  if (format === 'dotenv') return [nestMetadata(parseDotenv(text))];
  return [parseJson(text, encrypted)];
}

function emit(docs: MapNode[], format: SopsFormat): string {
  if (format === 'yaml') return emitYaml(docs);
  if (format === 'dotenv') return emitDotenv(docs[0]);
  return emitJson(docs[0]);
}

export async function sopsEncrypt(
  input: Uint8Array,
  format: SopsFormat,
  recipients: string[],
  encryptedRegex = '',
): Promise<string> {
  const docs = parse(input, format, false);
  if (docs.some((d) => d.get('sops') !== undefined)) fail('input', 'This file already has a "sops" section, so it is already encrypted. Use Decrypt instead.');
  if (!docs.some((d) => d.items.some((i) => !(i instanceof Comment)))) fail('input', 'There is nothing to encrypt in this file.');

  const rule: Rule = encryptedRegex
    ? { name: 'encrypted_regex', value: encryptedRegex }
    : { name: 'unencrypted_suffix', value: '_unencrypted' };
  const shouldEncrypt = matcher(rule);

  const rawKey = crypto.getRandomValues(new Uint8Array(32));
  const key = await crypto.subtle.importKey('raw', rawKey, 'AES-GCM', false, ['encrypt']);
  const age: MapNode[] = [];
  // One age file per recipient: SOPS stores each separately. Keys are alphabetical, as the sops CLI writes them.
  for (const recipient of recipients) {
    const enc = await ageEncrypt(rawKey, [recipient]);
    age.push(new MapNode([['enc', enc.endsWith('\n') ? enc : `${enc}\n`], ['recipient', recipient]]));
  }
  rawKey.fill(0);

  const mac = new Mac(false);
  let matched = false;
  const out: MapNode[] = [];
  for (const doc of docs) {
    out.push(
      await walk(doc, async (leaf, path) => {
        if (!(leaf instanceof Comment)) mac.add(leaf);
        else if (!leaf.text) return leaf;
        const owner = leaf instanceof Comment && leaf.owner !== undefined ? [leaf.owner] : [];
        if (!shouldEncrypt([...path, ...owner])) return leaf;
        if (!(leaf instanceof Comment)) matched = true;
        return encryptValue(leaf, key, `${path.join(':')}:`);
      }),
    );
  }
  if (encryptedRegex && !matched) fail('input', 'The encrypted_regex matches no key with a value, so the whole file would stay in plaintext.');

  const lastmodified = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  const metadata: [string, Value][] = [
    ['age', age],
    [rule.name, rule.value],
    ['lastmodified', lastmodified],
    ['mac', await encryptValue(await mac.digest(), key, lastmodified)],
    ['version', '3.9.0'],
  ];
  const meta = new MapNode(metadata.sort(([a], [b]) => (a < b ? -1 : 1)));
  for (const doc of out) doc.items.push(...(format === 'dotenv' ? flattenMetadata(meta) : [['sops', meta] as [string, Value]]));
  return emit(out, format);
}

function readMetadata(docs: MapNode[]) {
  const sops = docs[0]?.get('sops');
  if (!(sops instanceof MapNode)) return fail('malformed', 'No SOPS metadata was found in this file.');
  const text = (key: string): string => {
    const value = sops.get(key);
    if (value === undefined || value === null) return '';
    if (typeof value === 'string') return value;
    return value instanceof Time ? value.text : fail('malformed', 'The SOPS metadata is damaged.');
  };
  if (sops.get('key_groups') !== undefined || Number(sops.get('shamir_threshold') ?? 0) > 0)
    fail('unsupported', 'This file uses Shamir key groups, which are not supported.');
  if (text('unencrypted_comment_regex') || text('encrypted_comment_regex'))
    fail('unsupported', 'This file selects values with comment rules, which are not supported.');

  const age = sops.get('age');
  if (!Array.isArray(age) || !age.length) return fail('unsupported', 'This file has no age recipient. Only age keys are supported.');
  const enc = age.map((entry) => {
    const value = entry instanceof MapNode ? entry.get('enc') : undefined;
    return typeof value === 'string' ? value : fail('malformed', 'The SOPS metadata is damaged.');
  });

  const rules = RULES.map((name): Rule => ({ name, value: text(name) })).filter((r) => r.value);
  if (rules.length > 1) fail('malformed', 'The SOPS metadata sets more than one encryption rule.');
  return {
    enc,
    rule: rules[0] ?? ({ name: 'unencrypted_suffix', value: '_unencrypted' } as Rule),
    mac: text('mac'),
    lastmodified: text('lastmodified'),
    macOnlyEncrypted: [true, 'true'].includes(sops.get('mac_only_encrypted') as string | boolean),
  };
}

export async function sopsDecrypt(input: Uint8Array, format: SopsFormat, identities: string[]): Promise<Uint8Array> {
  const docs = parse(input, format, true);
  const meta = readMetadata(docs);
  const shouldEncrypt = matcher(meta.rule);

  let rawKey: Uint8Array | undefined;
  let damaged: unknown;
  for (const enc of meta.enc) {
    try {
      rawKey = await ageDecrypt(enc, identities);
    } catch (e) {
      damaged = e;
    }
    if (rawKey) break;
  }
  if (!rawKey) {
    if (damaged) throw damaged;
    return fail('no-match', "Your key does not match any of this file's recipients.");
  }
  if (rawKey.length !== 32) return fail('malformed', 'The SOPS data key has an unexpected size.');
  const key = await crypto.subtle.importKey('raw', new Uint8Array(rawKey), 'AES-GCM', false, ['decrypt']);
  rawKey.fill(0);

  const mac = new Mac(meta.macOnlyEncrypted);
  const out: MapNode[] = [];
  let retries = 20_000;
  for (const doc of docs) {
    const body = new MapNode(doc.items.filter((i) => i instanceof Comment || i[0] !== 'sops'));
    let paths: Set<string> | undefined;
    // go-yaml and this app can attach a comment between two blocks to a different block, and the
    // block's path authenticates it. So try the other blocks, with a limit for hostile files.
    const decryptComment = async (text: string, aad: string): Promise<Leaf | Comment> => {
      for (const path of [aad, ...(paths ??= containerPaths(body))]) {
        if (retries-- <= 0) break;
        const value = await decryptValue(text, key, path).catch(() => undefined);
        if (value !== undefined) return value;
      }
      return integrity();
    };
    out.push(
      await walk(body, async (leaf, path) => {
        const aad = `${path.join(':')}:`;
        // Comments are outside the MAC, and may be in plaintext whatever the rule says.
        if (leaf instanceof Comment) return ENC.test(leaf.text) ? decryptComment(leaf.text, aad) : leaf;
        const encrypted = shouldEncrypt(path);
        if (encrypted && typeof leaf !== 'string') fail('malformed', 'A value that should be encrypted is not.');
        const value = encrypted ? await decryptValue(leaf as string, key, aad) : leaf;
        if (!(value instanceof Comment) && (encrypted || !meta.macOnlyEncrypted)) mac.add(value);
        return value;
      }),
    );
  }

  const expected = await decryptValue(meta.mac, key, meta.lastmodified).catch((e: unknown) => {
    if (e instanceof DekryptError && e.code === 'malformed') return integrity();
    throw e;
  });
  if (!expected || expected !== (await mac.digest())) integrity();

  if (format === 'binary') {
    const data = out[0].get('data');
    if (data instanceof Uint8Array) return data;
    return typeof data === 'string' ? utf8(data) : fail('malformed', 'This is not a SOPS binary file: it has no "data" text.');
  }
  return utf8(emit(out, format));
}
