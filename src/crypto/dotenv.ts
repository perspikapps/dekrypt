import { fail } from './errors';
import { Comment, leafText, MapNode, type Value } from './tree';

export function parseDotenv(text: string): MapNode {
  const items: MapNode['items'] = [];
  text.split('\n').forEach((line, i) => {
    if (!line) return;
    if (line[0] === '#') return void items.push(new Comment(line.slice(1)));
    const eq = line.indexOf('=');
    if (eq < 0) fail('malformed', `Line ${i + 1} is not a valid dotenv line (KEY=value).`);
    items.push([line.slice(0, eq), line.slice(eq + 1).replaceAll('\\n', '\n')]);
  });
  return new MapNode(items);
}

export function emitDotenv(root: MapNode): string {
  return root.items
    .map((item) => {
      if (item instanceof Comment) return `#${item.text}\n`;
      const [key, value] = item;
      if (value === null || Array.isArray(value) || value instanceof MapNode || value instanceof Uint8Array)
        fail('unsupported', 'Dotenv files can only hold text values.');
      return `${key}=${leafText(value).replaceAll('\n', '\\n')}\n`;
    })
    .join('');
}

/** Moves flattened sops_* entries into a nested "sops" map, so that every format shares one metadata reader. */
export function nestMetadata(root: MapNode): MapNode {
  const items: MapNode['items'] = [];
  const meta: [string, Value][] = [];
  const age: MapNode[] = [];
  for (const item of root.items) {
    if (item instanceof Comment || !item[0].startsWith('sops_')) {
      items.push(item);
      continue;
    }
    const key = item[0].slice(5);
    const ageEntry = /^age__list_(\d{1,4})__map_(\w+)$/.exec(key);
    if (ageEntry) (age[Number(ageEntry[1])] ??= new MapNode()).items.push([ageEntry[2], item[1]]);
    else meta.push([key.split('__')[0], item[1]]);
  }
  if (age.length) meta.push(['age', age.filter(Boolean)]);
  if (meta.length) items.push(['sops', new MapNode(meta)]);
  return new MapNode(items);
}

export function flattenMetadata(meta: MapNode): MapNode['items'] {
  return (meta.items as [string, Value][]).flatMap(([key, value]): MapNode['items'] =>
    Array.isArray(value)
      ? value.flatMap((entry, i) =>
          (entry as MapNode).items.map((e): [string, Value] => {
            const [k, v] = e as [string, Value];
            return [`sops_${key}__list_${i}__map_${k}`, v];
          }),
        )
      : [[`sops_${key}`, value]],
  );
}
