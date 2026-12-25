import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { compileRegex, decrypt, detectFormat, encrypt, generateKeyPair, parseRecipients, type Format } from '../src/crypto';
import { formatFloat } from '../src/crypto/tree';
import { resolvePlain } from '../src/crypto/yaml';

const pair = await generateKeyPair();
const bytes = (s: string) => new TextEncoder().encode(s);
const text = (b: Uint8Array) => new TextDecoder().decode(b);
const seal = (s: string, f: Format, regex?: string) => encrypt(bytes(s), f, pair.recipient, regex);
const open = async (s: string, f: Format, key = pair.identity) => text(await decrypt(bytes(s), f, key));
const code = (code: string) => expect.objectContaining({ code });

const YAML = `# remark
db:
    user: admin # inline
    port: 5432
    ratio: 1.5
    big: 9007199254740993
    enabled: true
    none: null
    empty: ""
    text: "0777"
    emoji: é 🎉
    list:
        - a
        - 2
        - k: v
    lines: |
        one
        two
open_unencrypted: readable
`;
const JSON_TEXT = '{\n\t"b": {\n\t\t"n": 9007199254740993,\n\t\t"f": 1.5\n\t},\n\t"2": [\n\t\ttrue,\n\t\tnull,\n\t\t"é 🎉",\n\t\t""\n\t],\n\t"1": {},\n\t"0": []\n}\n';
const DOTENV = '# remark\nA=1\nB=x=y\nEMPTY=\nLINES=one\\ntwo\n';

afterEach(() => vi.unstubAllGlobals());

describe('round trips', () => {
  it.each<[Format, string]>([
    ['yaml', YAML],
    ['yaml', 'a: 1\n---\nb: 2\n'],
    ['json', JSON_TEXT],
    ['dotenv', DOTENV],
    ['binary', 'any text\n'],
    ['age', 'any text é\n'],
  ])('%s', async (format, plain) => {
    const sealed = await seal(plain, format);
    expect(sealed).not.toMatch(/admin|remark|inline|any text|5432/);
    expect(detectFormat(bytes(sealed), 'decrypt')).toBe(format);
    expect(await open(sealed, format)).toBe(plain);
  });

  it('bytes that are not text', async () => {
    const data = Uint8Array.from({ length: 256 }, (_, i) => i);
    for (const format of ['binary', 'age'] as const) {
      expect(await decrypt(bytes(await encrypt(data, format, pair.recipient)), format, pair.identity)).toEqual(data);
    }
  });

  it('uses a new data key and new IVs each time', async () => {
    const all = (await seal('a: x\nb: x\n', 'yaml')) + (await seal('a: x\nb: x\n', 'yaml'));
    const ivs = [...all.matchAll(/iv:([^,]+)/g)].map((m) => m[1]);
    expect(new Set(ivs).size).toBe(6);
  });
});

describe('rules', () => {
  it('encrypted_regex', async () => {
    const sealed = await seal(YAML, 'yaml', '^user$');
    expect(sealed).not.toContain('admin');
    expect(sealed).toContain('port: 5432');
    expect(await open(sealed, 'yaml')).toBe(YAML);
  });

  it('keeps comments of a matching block encrypted', async () => {
    for (const s of ['a:\n    # hush\n    b: 1\n', 'a: # hush\n    b: 1\n', 'a:\n    b: 1\n    # hush\nc: 1\n', 'a: [] # hush\nd:\n    a: 1\n']) {
      expect(await seal(s, 'yaml', '^a$')).not.toContain('hush');
    }
  });

  it('refuses a regex that matches nothing, or that Go reads differently', async () => {
    await expect(seal(YAML, 'yaml', '^typo$')).rejects.toEqual(code('input'));
    for (const r of ['(?=a)', '(?<!a)b', '(a)\\1', '[[:alpha:]]', '\\Aa', '(', '[]a]']) expect(() => compileRegex(r), r).toThrow();
    expect(compileRegex('(?i)^pass').test('PASSWORD')).toBe(true);
  });
});

describe('tampering', () => {
  const SEALED = seal('a: one\nb: two\nc_unencrypted: open\nl:\n    - x\n    - y\n', 'yaml');
  it.each<[string, (s: string) => string]>([
    ['changed ciphertext', (s) => s.replace(/data:(.)/, (_, c) => `data:${c === 'A' ? 'B' : 'A'}`)],
    ['changed readable value', (s) => s.replace('open', 'shut')],
    ['swapped values', (s) => s.replace(/^a: (.*)\nb: (.*)$/m, 'a: $2\nb: $1')],
    ['reordered list', (s) => s.replace(/( +- ENC.*\n)( +- ENC.*\n)/, '$2$1')],
    ['renamed key', (s) => s.replace(/^a:/m, 'z:')],
    ['removed key', (s) => s.replace(/^a:.*\n/m, '')],
    ['changed MAC', (s) => s.replace(/(mac: ENC\[AES256_GCM,data:)(.)/, (_, p, c) => p + (c === 'A' ? 'B' : 'A'))],
    ['removed MAC', (s) => s.replace(/mac: .*/, 'mac: ""')],
    ['changed date', (s) => s.replace(/lastmodified: "\d{4}/, 'lastmodified: "1999')],
  ])('%s', async (_, tamper) => {
    const sealed = await SEALED;
    expect(tamper(sealed)).not.toBe(sealed);
    await expect(open(tamper(sealed), 'yaml')).rejects.toEqual(code('integrity'));
  });

  it('damaged age file', async () => {
    const sealed = await seal('text', 'age');
    const lines = sealed.split('\n');
    lines[3] = lines[3].replace(/^./, (c) => (c === 'A' ? 'B' : 'A'));
    await expect(open(lines.join('\n'), 'age')).rejects.toEqual(code('integrity'));
  });
});

describe('keys', () => {
  it('wrong key', async () => {
    const other = await generateKeyPair();
    for (const f of ['yaml', 'age'] as const) await expect(open(await seal('a: 1\n', f), f, other.identity)).rejects.toEqual(code('no-match'));
  });

  it('finds the right key in a keys.txt file', async () => {
    const other = await generateKeyPair();
    const file = `# created: today\r\n# public key: x\r\n${other.identity}\r\n\r\n${pair.identity}\r\n`;
    expect(await open(await seal('a: 1\n', 'yaml'), 'yaml', file)).toBe('a: 1\n');
  });

  it('invalid keys, without repeating them', async () => {
    const bad = pair.identity.slice(0, -1);
    const error = await open(await seal('a: 1\n', 'yaml'), 'yaml', bad).catch((e: Error) => e);
    expect(error).toEqual(code('invalid-key'));
    expect((error as Error).message).not.toContain(bad.slice(16));
    for (const r of ['', 'age1abc', pair.identity, `${pair.recipient}x`]) expect(() => parseRecipients(r)).toThrow();
  });
});

describe('refusals', () => {
  const swap = async (from: RegExp, to: string) => (await seal('a: 1\n', 'yaml')).replace(from, to);
  it('unsupported metadata', async () => {
    await expect(open(await swap(/ {4}age:/, '    pgp:'), 'yaml')).rejects.toEqual(code('unsupported'));
    await expect(open(await swap(/^sops:/m, 'sops:\n    shamir_threshold: 2'), 'yaml')).rejects.toEqual(code('unsupported'));
    await expect(open(await swap(/^sops:/m, 'sops:\n    encrypted_comment_regex: x'), 'yaml')).rejects.toEqual(code('unsupported'));
  });

  it('input that is already encrypted', async () => {
    for (const f of ['yaml', 'json', 'dotenv', 'binary', 'age'] as const) {
      const sealed = await seal(f === 'json' ? '{"a":1}' : f === 'dotenv' ? 'A=1' : 'a: 1', f);
      await expect(seal(sealed, f), f).rejects.toEqual(code('input'));
    }
  });

  it('input SOPS cannot represent', async () => {
    const cases: [Format, string][] = [
      ['yaml', '- a\n'], ['yaml', '1: a\n'], ['yaml', 'a: !custom b\n'], ['yaml', 'a: 99999999999999999999\n'], ['yaml', 'a: [\n'], ['yaml', 'a: 1\na: 2\n'],
      ['json', '[1]'], ['json', '{"a":99999999999999999999}'], ['json', '{'], ['dotenv', 'nope'],
      ['yaml', `a: &a [x,x,x,x,x,x,x,x,x]\n${[...'bcdefghi'].map((c, i) => `${c}: &${c} [${Array(9).fill(`*${'abcdefgh'[i]}`)}]`).join('\n')}\n`],
      ['yaml', 'a: &a\n  b: *a\n'],
    ];
    for (const [f, s] of cases) await expect(seal(s, f), s.slice(0, 40)).rejects.toEqual(expect.objectContaining({ code: expect.stringMatching(/malformed|unsupported/) }));
  });
});

describe('go-compatible scalars', () => {
  it.each([
    [0.1, '0.1'], [1e21, '1000000000000000000000'], [1.5e-9, '0.0000000015'], [-1.25e22, '-12500000000000000000000'], [-0, '-0'], [3, '3'], [Infinity, '+Inf'],
  ])('formats %s', (n, s) => expect(formatFloat(n)).toBe(s));

  it.each([
    ['0777', 511n], ['0o17', 15n], ['-0x1F', -31n], ['1_000', 1000n], ['089', 89], ['1e3', 1000], ['yes', 'yes'], ['~', null], ['1e999', '1e999'], ['2023-02-29', '2023-02-29'],
  ])('resolves %s', (s, v) => expect(resolvePlain(s, false)).toBe(v));

  it('normalizes dates', () => {
    expect(resolvePlain('2024-1-2', false)).toEqual({ text: '2024-01-02T00:00:00Z' });
    expect(resolvePlain('2024-01-02T03:04:05.120+02:00', false)).toEqual({ text: '2024-01-02T03:04:05.12+02:00' });
  });
});

it('never touches the network, storage or the console', async () => {
  const touched: string[] = [];
  const trap = (name: string) =>
    new Proxy(function () {}, {
      get: () => touched.push(name) && undefined,
      apply: () => void touched.push(name),
      construct: () => (touched.push(name), {}),
    });
  for (const name of ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'navigator', 'localStorage', 'sessionStorage', 'indexedDB', 'caches', 'document', 'history', 'location', 'console']) {
    vi.stubGlobal(name, trap(name));
  }
  for (const [f, s] of [['yaml', YAML], ['json', JSON_TEXT], ['dotenv', DOTENV], ['binary', 'x'], ['age', 'x']] as const) await open(await seal(s, f), f);
  vi.unstubAllGlobals();
  expect(touched).toEqual([]);
});

describe('files made by the sops CLI (test/fixtures)', () => {
  const dir = new URL('./fixtures/', import.meta.url);
  const keys = readFileSync(new URL('keys.txt', dir), 'utf8');
  it.each(readdirSync(dir).filter((f) => f.includes('.enc')))('%s', async (name) => {
    const file = new Uint8Array(readFileSync(new URL(name, dir)));
    const plain = text(await decrypt(file, detectFormat(file, 'decrypt'), keys));
    expect(plain).toContain('fixture-secret');
    expect(plain).not.toContain('ENC[');
  });
});
