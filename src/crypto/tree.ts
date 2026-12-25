import { fail } from './errors';

export class Comment {
  constructor(
    readonly text: string,
    readonly inline = false,
    /** Set when the comment was moved out of this key's empty value: the key's rule still applies to it. */
    readonly owner?: string,
  ) {}
}

/** RFC 3339 timestamp, kept as text because Date would drop its offset and nanoseconds. */
export class Time {
  constructor(readonly text: string) {}
}

export class MapNode {
  constructor(readonly items: (Comment | [key: string, value: Value])[] = []) {}

  get(key: string): Value | undefined {
    for (const item of this.items) if (!(item instanceof Comment) && item[0] === key) return item[1];
  }
}

/** bigint is a SOPS int, number is a SOPS float, Uint8Array is a SOPS str that is not valid UTF-8. */
export type Leaf = string | bigint | number | boolean | Time | Uint8Array;
export type Value = Leaf | null | MapNode | (Value | Comment)[];

const INT64_MIN = -(2n ** 63n);
const INT64_MAX = 2n ** 63n - 1n;

/** SOPS stores integers as int64. It writes larger ones as rounded floats, so only a file it wrote may contain them. */
export function toInt(value: bigint, allowLarge: boolean): bigint | number {
  if (value >= INT64_MIN && value <= INT64_MAX) return value;
  if (!allowLarge) fail('unsupported', 'An integer is too large for SOPS and would lose precision. Put it in quotes.');
  return Number(value);
}

/** Same output as Go's strconv.FormatFloat(n, 'f', -1, 64). */
export function formatFloat(n: number): string {
  if (Number.isNaN(n)) return 'NaN';
  if (!Number.isFinite(n)) return n > 0 ? '+Inf' : '-Inf';
  if (Object.is(n, -0)) return '-0';
  const [, sign, int, frac = '', exp] = /^(-?)(\d+)(?:\.(\d+))?(?:e([+-]\d+))?$/.exec(String(n))!;
  if (!exp) return String(n);
  const digits = int + frac;
  const point = int.length + Number(exp);
  if (point <= 0) return `${sign}0.${'0'.repeat(-point)}${digits}`;
  if (point >= digits.length) return sign + digits.padEnd(point, '0');
  return `${sign}${digits.slice(0, point)}.${digits.slice(point)}`;
}

/** The text SOPS encrypts and hashes for a value. */
export function leafText(value: Exclude<Leaf, Uint8Array>): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return formatFloat(value);
  if (typeof value === 'boolean') return value ? 'True' : 'False';
  if (value instanceof Time) return value.text;
  return value.toString();
}

type Visitor = (leaf: Leaf | Comment, path: string[]) => Promise<Leaf | Comment>;

/** Rebuilds the tree in document order, replacing every leaf and comment. Nulls are left alone, as SOPS does. */
export async function walk(node: MapNode, visit: Visitor, path: string[] = []): Promise<MapNode> {
  const items: MapNode['items'] = [];
  for (const item of node.items) {
    if (item instanceof Comment) {
      items.push(asComment(await visit(item, path), item.inline));
    } else {
      const value = await walkValue(item[1], visit, [...path, item[0]]);
      if (value instanceof Comment) fail('malformed', 'The file has a comment where a value is expected.');
      items.push([item[0], value]);
    }
  }
  return new MapNode(items);
}

function asComment(value: Leaf | Comment, inline: boolean): Comment {
  if (value instanceof Comment) return new Comment(value.text, inline);
  if (typeof value === 'string') return new Comment(value, inline);
  return fail('malformed', 'The file has a value where a comment is expected.');
}

async function walkValue(value: Value, visit: Visitor, path: string[]): Promise<Value | Comment> {
  if (value === null) return null;
  if (value instanceof MapNode) return walk(value, visit, path);
  if (Array.isArray(value)) {
    const list: (Value | Comment)[] = [];
    // Array indexes are not part of the path. As in SOPS, an encrypted comment becomes a list item.
    for (const item of value) list.push(item instanceof Comment ? await visit(item, path) : await walkValue(item, visit, path));
    return list;
  }
  return visit(value, path);
}

/** The ":"-joined path of every mapping and list, the root first. */
export function containerPaths(root: MapNode): Set<string> {
  const paths = new Set<string>();
  const visit = (value: Value | Comment, path: string[]) => {
    if (value instanceof MapNode) {
      paths.add(`${path.join(':')}:`);
      for (const item of value.items) if (!(item instanceof Comment)) visit(item[1], [...path, item[0]]);
    } else if (Array.isArray(value)) {
      paths.add(`${path.join(':')}:`);
      for (const item of value) visit(item, path);
    }
  };
  visit(root, []);
  return paths;
}
