/**
 * Checks both directions against the real sops command line. Skipped when sops is not installed.
 * Set SOPS_FUZZ to change the number of generated YAML files.
 */
import { execFile, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { decrypt, encrypt, generateKeyPair, type Format } from '../src/crypto';
import { parseJson } from '../src/crypto/json';
import { Comment, MapNode, type Value } from '../src/crypto/tree';
import { parseYaml } from '../src/crypto/yaml';

const SOPS = process.env.SOPS_BIN ?? 'sops';
const installed = spawnSync(SOPS, ['--help']).status === 0;
if (process.env.REQUIRE_SOPS && !installed) throw new Error('sops is required but not installed');

const pair = await generateKeyPair();
const bytes = (s: string) => new TextEncoder().encode(s);

function sops(args: string[], input: string | Uint8Array): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      SOPS,
      args,
      { encoding: 'buffer', env: { PATH: process.env.PATH, HOME: '/nonexistent', SOPS_AGE_KEY: pair.identity } },
      (error, stdout, stderr) => (error ? reject(new Error(`${error.message}\n${stderr}\n${input}`)) : resolve(stdout)),
    );
    child.stdin!.end(input);
  });
}
const type = (f: Format) => ['--input-type', f, '--output-type', f];
const sopsEncrypt = (f: Format, input: string | Uint8Array, ...extra: string[]) =>
  sops(['encrypt', '--filename-override', 'stdin', '--age', pair.recipient, ...type(f), ...extra], input);
const sopsDecrypt = (f: Format, input: string) => sops(['decrypt', ...type(f)], input);

/** Values with their types and order. Whole floats compare as ints because the sops CLI prints 3.0 as 3. */
function shape(value: Value): unknown {
  if (value instanceof MapNode) return value.items.filter((i) => !(i instanceof Comment)).map((i) => [(i as [string, Value])[0], shape((i as [string, Value])[1])]);
  if (Array.isArray(value)) return { list: value.filter((i) => !(i instanceof Comment)).map((i) => shape(i as Value)) };
  if (typeof value === 'number') return `n:${Number.isInteger(value) ? BigInt(value) : value}`;
  if (typeof value === 'bigint') return `n:${value}`;
  return value;
}
function commentsOf(value: Value | Comment): string[] {
  if (value instanceof Comment) return [value.text];
  if (value instanceof MapNode) return value.items.flatMap((i) => (i instanceof Comment ? [i.text] : commentsOf(i[1])));
  return Array.isArray(value) ? value.flatMap(commentsOf) : [];
}
const yaml = (text: string) => {
  const docs = parseYaml(text, true);
  return { values: docs.map(shape), comments: docs.flatMap(commentsOf).sort() };
};

const YAML = `# top comment
db:
    # nested comment
    user: admin # inline comment
    password: "p@ss: 'w' #1"
    port: 5432
    ratio: 0.1
    whole: 3.0
    tiny: 1.5e-9
    huge: 1.5e+30
    big: 9007199254740993
    enabled: true
    disabled: False
    nothing: null
    empty: ""
    when: 2024-02-29
    at: 2024-02-29T10:11:12.120+02:00
octal: 0777
hex: 0xFF
grouped: 1_000
yes_text: yes
quoted: "0777"
unicode: "héé 日本 🎉"
multi: |
    line 1
      line 2

    line 4
list:
    # in list
    - a
    - 2
    - name: x
      items: [1, "2", {k: v}]
    - []
    - {}
base: &base
    a: 1
copy: *base
plain_unencrypted: 12.50
last: end
# foot comment
---
second: doc
`;
const JSON_TEXT = `{"10":"b","2":"a","n":{"i":9007199254740993,"f":1.5,"w":2.0,"e":1e-7,"t":true,"z":null,"s":"","u":"\\ud83c\\udf89 <&> \\"q\\" \\n"},"l":[1,[2,"3"],{"a":false}],"x_unencrypted":[1.0,"clear"]}`;
const DOTENV = '# comment\nA=1\nB=x=y z\nEMPTY=\nMULTI=a\\nb\nQ="quoted"\nC_unencrypted=clear\n';

describe.skipIf(!installed)('sops CLI', () => {
  it('YAML, both directions', async () => {
    expect(yaml(new TextDecoder().decode(await decrypt(await sopsEncrypt('yaml', YAML), 'yaml', pair.identity)))).toEqual(yaml(YAML));
    const ours = await encrypt(bytes(YAML), 'yaml', pair.recipient);
    expect(yaml((await sopsDecrypt('yaml', ours)).toString())).toEqual(yaml(YAML));
  });

  it('JSON, both directions', async () => {
    const expected = shape(parseJson(JSON_TEXT, true));
    const read = (b: Uint8Array) => shape(parseJson(new TextDecoder().decode(b), true));
    expect(read(await decrypt(await sopsEncrypt('json', JSON_TEXT), 'json', pair.identity))).toEqual(expected);
    expect(read(await sopsDecrypt('json', await encrypt(bytes(JSON_TEXT), 'json', pair.recipient)))).toEqual(expected);
  });

  it('dotenv, both directions', async () => {
    expect(new TextDecoder().decode(await decrypt(await sopsEncrypt('dotenv', DOTENV), 'dotenv', pair.identity))).toBe(DOTENV);
    expect((await sopsDecrypt('dotenv', await encrypt(bytes(DOTENV), 'dotenv', pair.recipient))).toString()).toBe(DOTENV);
  });

  it('binary, both directions', async () => {
    const data = Uint8Array.from({ length: 1000 }, (_, i) => (i * 7) % 256);
    expect(Buffer.from(await decrypt(await sopsEncrypt('binary', data), 'binary', pair.identity))).toEqual(Buffer.from(data));
    expect(await sopsDecrypt('binary', await encrypt(data, 'binary', pair.recipient))).toEqual(Buffer.from(data));
  });

  it.each([
    ['--unencrypted-suffix', '_clear'],
    ['--encrypted-suffix', 'word'],
    ['--unencrypted-regex', '^(user|list)$'],
    ['--encrypted-regex', '(?i)^(PASS|li).*'],
  ])('honors %s %s', async (...flags) => {
    const file = await sopsEncrypt('yaml', YAML, ...flags);
    expect(yaml(new TextDecoder().decode(await decrypt(file, 'yaml', pair.identity)))).toEqual(yaml(YAML));
  });

  it('honors mac_only_encrypted', async () => {
    const config = join(mkdtempSync(join(tmpdir(), 'dekrypt-')), 'sops.yaml');
    writeFileSync(config, `creation_rules:\n  - age: ${pair.recipient}\n    encrypted_regex: ^db$\n    mac_only_encrypted: true\n`);
    const file = (await sops(['--config', config, 'encrypt', '--filename-override', 'x.yaml', ...type('yaml')], YAML)).toString();
    expect(file).toContain('mac_only_encrypted: true');
    expect(yaml(new TextDecoder().decode(await decrypt(bytes(file), 'yaml', pair.identity)))).toEqual(yaml(YAML));
  });

  it('encrypted_regex and several recipients', async () => {
    const other = await generateKeyPair();
    const file = await encrypt(bytes(YAML), 'yaml', `${other.recipient}\n${pair.recipient}`, '^(password|list)$');
    expect(file).toContain('user: admin');
    expect(yaml((await sopsDecrypt('yaml', file)).toString())).toEqual(yaml(YAML));
  });

  it('generated YAML files, both directions', { timeout: 120_000 }, async () => {
    const run = async (seed: number) => {
      const text = randomYaml(seed);
      const expected = yaml(text);
      const theirs = await sopsEncrypt('yaml', text);
      const opened = yaml(new TextDecoder().decode(await decrypt(theirs, 'yaml', pair.identity)));
      const label = `sops -> app, seed ${seed}\n${text}\n${theirs}`;
      expect(opened.values, label).toEqual(expected.values);
      // sops drops some comments when it encrypts, so count the ones it kept.
      expect(opened.comments.length, label).toBe(theirs.toString().split('type:comment]').length - 1);
      expect(expected.comments, label).toEqual(expect.arrayContaining(opened.comments));
      const ours = await encrypt(bytes(text), 'yaml', pair.recipient);
      // With a rule, a comment that sops encrypts may only stay readable when its indentation puts it
      // outside every matching block (go-yaml sometimes pulls such comments into the block above).
      const regex = '^k\\d*[1-5]$';
      const readable = (file: string) => yaml(file).comments.filter((c) => !c.startsWith('ENC['));
      const [a, b] = await Promise.all([
        encrypt(bytes(text), 'yaml', pair.recipient, regex).catch((e) => (e.code === 'input' ? '' : Promise.reject(e))),
        sopsEncrypt('yaml', text, '--encrypted-regex', regex),
      ]);
      const theirsReadable = readable(b.toString());
      const leaked = readable(a).filter((c) => !theirsReadable.includes(c) && enclosingKeys(text, c).some((k) => new RegExp(regex).test(k)));
      expect(leaked, `rule, seed ${seed}\n${text}\n${a}\n${b}`).toEqual([]);
      if (a) {
        await sopsDecrypt('yaml', a);

        expect(yaml(new TextDecoder().decode(await decrypt(bytes(a), 'yaml', pair.identity)))).toEqual(expected);
      }

      // sops prints an empty collection that has comments as invalid YAML: undo that before reading it.
      const back = (await sopsDecrypt('yaml', ours)).toString().replace(/\n((?:#.*\n)+)(\{\}|\[\])/g, ' $2\n$1');
      const label2 = `app -> sops, seed ${seed}\n${text}\n${ours}\n${back}`;
      // sops also changes the number of trailing newlines when a comment follows, so compare without them.
      // The exact bytes are covered by the MAC that sops has just verified.
      const trim = (v: unknown) => JSON.stringify(v).replace(/(\\n)+"/g, '"');
      expect(trim(yaml(back).values), label2).toBe(trim(expected.values));
      expect(ours.split('type:comment]').length - 1, label2).toBe(expected.comments.length);
      expect(back, label2).not.toContain('ENC[');
    };
    const total = Number(process.env.SOPS_FUZZ ?? 60);
    const first = Number(process.env.SOPS_SEED ?? 1);
    for (let i = 0; i < total; i += 8) {
      await Promise.all(Array.from({ length: Math.min(8, total - i) }, (_, j) =>
        run(first + i + j).catch((e: Error) => {
          throw new Error(`seed ${first + i + j}: ${e.message}`);
        }),
      ));
    }
  });
});

/** Keys of the blocks around a comment, judged by indentation alone. */
function enclosingKeys(text: string, comment: string): string[] {
  const lines = text.split('\n');
  let at = lines.findIndex((l) => l.endsWith(`#${comment}`));
  let indent = lines[at].search(/\S/);
  const keys: string[] = [];
  while (at-- > 0 && lines[at] !== '---') {
    const own = lines[at].search(/\S/);
    if (own < 0 || own >= indent || lines[at][own] === '#') continue;
    indent = own;
    const key = /^\s*(k\d+):/.exec(lines[at]);
    if (key) keys.push(key[1]);
  }
  return keys;
}

function randomYaml(seed: number): string {
  let state = seed * 2654435761;
  const rnd = (n: number) => {
    state = (Math.imul(state ^ (state >>> 15), 2246822519) + 0x9e3779b9) | 0;
    return ((state ^ (state >>> 13)) >>> 0) % n;
  };
  const pick = <T>(list: T[]) => list[rnd(list.length)];
  let id = 0;
  const step = pick([2, 4]);
  const scalars = [
    'text', '"q: #x"', "'it''s'", '42', '-7', '0o17', '0777', '089', '1_000', '0x1F', '1.50', '-0.0', '1e3', '.5', '.inf', '1e400', 'true', 'no', 'null', '~', '""',
    '2024-1-2', '2024-13-40', '2024-01-02 03:04:05', '12:30:45', '"\\ttab"', '"a\\nb"', '" lead"', '"trail "', '"- x"', '"1e3"', '"true"', '"\\u0007"', '"a\\n\\n"', '"\\n"', '"a \\nb"', '[]', '{}', '[1, a]', '{x: 1}', '"é"', '"<<"', '"yes"',
  ];
  const lines: string[] = [];
  const noise = (pad: string) => {
    if (!rnd(6)) lines.push('');
    if (!rnd(4)) for (let n = rnd(2) + 1; n--; ) lines.push(`${pad}# c${id++}`);
    if (!rnd(12)) lines.push('');
  };
  const block = (depth: number, isList: boolean) => {
    const pad = ' '.repeat(depth * step);
    for (let n = 1 + rnd(4); n--; ) {
      noise(pad);
      const head = isList ? '-' : `k${id++}:`;
      if (depth < 3 && !rnd(3)) {
        lines.push(pad + head);
        block(depth + 1, !rnd(2));
      } else {
        lines.push(`${pad}${head} ${pick(scalars)}${rnd(5) ? '' : ` # i${id++}`}`);
      }
    }
    noise(pad);
  };
  block(0, false);
  if (!rnd(4)) {
    lines.push('---');
    block(0, false);
  }
  return `${lines.join('\n')}\n`;
}
