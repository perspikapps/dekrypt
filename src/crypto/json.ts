import { fail } from './errors';
import { Comment, formatFloat, MapNode, Time, toInt, type Value } from './tree';

/**
 * JSON.parse only checks the syntax here. Its result is unusable for SOPS because it reorders
 * integer-like keys, drops duplicates and rounds large integers.
 */
export function parseJson(text: string, encrypted: boolean): MapNode {
  try {
    JSON.parse(text);
  } catch {
    fail('malformed', 'This is not valid JSON.');
  }
  const tokens = text.match(/"(?:[^"\\]|\\.)*"|[{}[\]:,]|[^\s{}[\]:,"]+/g)!;
  let at = 0;
  const read = (): Value => {
    const token = tokens[at++];
    if (token === '{') {
      const items: MapNode['items'] = [];
      while (tokens[at] !== '}') {
        const key = JSON.parse(tokens[at]) as string;
        at += 2; // key and colon
        items.push([key, read()]);
        if (tokens[at] === ',') at++;
      }
      at++;
      return new MapNode(items);
    }
    if (token === '[') {
      const list: Value[] = [];
      while (tokens[at] !== ']') {
        list.push(read());
        if (tokens[at] === ',') at++;
      }
      at++;
      return list;
    }
    if (/^-?\d+$/.test(token)) return toInt(BigInt(token), encrypted);
    return JSON.parse(token) as string | number | boolean | null;
  };
  const root = read();
  if (!(root instanceof MapNode)) fail('unsupported', 'SOPS only supports JSON files whose top level is an object.');
  return root;
}

export function emitJson(root: MapNode): string {
  const emit = (value: Value, indent: string): string => {
    const inner = `${indent}\t`;
    const wrap = (open: string, parts: string[], close: string) =>
      parts.length ? `${open}\n${parts.map((p) => inner + p).join(',\n')}\n${indent}${close}` : open + close;
    if (value instanceof MapNode) {
      const entries = value.items.filter((i) => !(i instanceof Comment)) as [string, Value][];
      return wrap('{', entries.map(([k, v]) => `${JSON.stringify(k)}: ${emit(v, inner)}`), '}');
    }
    if (Array.isArray(value)) {
      const list = value.filter((i) => !(i instanceof Comment)) as Value[];
      return wrap('[', list.map((v) => emit(v, inner)), ']');
    }
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) fail('unsupported', 'JSON cannot represent infinite or NaN numbers.');
      const s = formatFloat(value);
      return s.includes('.') ? s : `${s}.0`;
    }
    if (typeof value === 'bigint') return value.toString();
    if (value instanceof Time) return JSON.stringify(value.text);
    if (value instanceof Uint8Array) fail('unsupported', 'A value is not valid UTF-8 text.');
    return JSON.stringify(value);
  };
  return `${emit(root, '')}\n`;
}
