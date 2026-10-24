import fs from 'fs';
import { SaxesParser } from 'saxes';
import type { PathGetter } from './field-map';

/**
 * Streaming XML: one plain object per item element, memory flat whatever
 * the feed's size (master §6.3 parse stage).
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Inside an item, an element with only text becomes a string, attributes are
 * `@name` keys, repeated elements become arrays, and an element with both
 * text and children or attributes keeps its text under `#text`. Namespaced
 * names keep their prefix (`content:encoded`). Paths read it with `a/b`,
 * `@id` and `a/@href` (xmlGetter).
 */

type Node = Record<string, unknown>;

interface Frame {
  name: string;
  node: Node;
  text: string;
}

function attach(parent: Node, name: string, value: unknown): void {
  const existing = parent[name];
  if (existing === undefined) parent[name] = value;
  else if (Array.isArray(existing)) existing.push(value);
  else parent[name] = [existing, value];
}

function finish(frame: Frame): unknown {
  const text = frame.text.trim();
  const keys = Object.keys(frame.node);
  if (keys.length === 0) return text;
  if (text) frame.node['#text'] = text;
  return frame.node;
}

/**
 * Parse XML chunks, calling `onItem` for every `itemTag` element (matched on
 * the local name, so `job` also matches `ns:job`). `onRoot` sees the closing
 * of the document's root (a completeness check for whole-feed snapshots).
 */
export async function streamXmlItems(
  chunks: AsyncIterable<Buffer | Uint8Array | string>,
  itemTag: string,
  onItem: (item: Node) => Promise<void> | void,
  opts: { maxItems?: number } = {}
): Promise<{ items: number; closedRoot: boolean; errors: number }> {
  const parser = new SaxesParser();
  const stack: Frame[] = [];
  let depth = 0;
  let items = 0;
  let errors = 0;
  let closedRoot = false;
  const pending: Node[] = [];
  const localName = (name: string) => name.split(':').pop() ?? name;

  parser.on('error', () => {
    errors++;
  });
  parser.on('opentag', (tag) => {
    depth++;
    if (stack.length === 0 && localName(tag.name) !== itemTag) return;
    const node: Node = {};
    for (const [key, attr] of Object.entries(tag.attributes)) {
      node[`@${key}`] = typeof attr === 'string' ? attr : (attr as { value: string }).value;
    }
    stack.push({ name: tag.name, node, text: '' });
  });
  const onText = (t: string) => {
    if (stack.length) stack[stack.length - 1].text += t;
  };
  parser.on('text', onText);
  parser.on('cdata', onText);
  parser.on('closetag', () => {
    depth--;
    if (depth === 0) closedRoot = true;
    if (stack.length === 0) return;
    const frame = stack.pop()!;
    const value = finish(frame);
    if (stack.length === 0) {
      if (opts.maxItems === undefined || items < opts.maxItems) {
        pending.push(typeof value === 'object' ? (value as Node) : { '#text': value });
      }
      items++;
    } else {
      attach(stack[stack.length - 1].node, frame.name, value);
    }
  });

  const decoder = new TextDecoder('utf-8');
  for await (const chunk of chunks) {
    parser.write(typeof chunk === 'string' ? chunk : decoder.decode(chunk, { stream: true }));
    while (pending.length) await onItem(pending.shift()!);
    if (opts.maxItems !== undefined && items >= opts.maxItems) break;
  }
  parser.write(decoder.decode());
  parser.close();
  while (pending.length) await onItem(pending.shift()!);
  return { items, closedRoot, errors };
}

/** Read an XML file or string as chunks. */
export function xmlChunks(source: {
  file?: string;
  text?: string;
}): AsyncIterable<Buffer | string> {
  if (source.file) return fs.createReadStream(source.file, { highWaterMark: 256 * 1024 });
  const text = source.text ?? '';
  return (async function* () {
    for (let i = 0; i < text.length; i += 256 * 1024) yield text.slice(i, i + 256 * 1024);
  })();
}

/** XML paths: `a/b`, `@id`, `a/@href`, `content:encoded`; repeated elements read as arrays. */
export const xmlGetter: PathGetter = (item, path) => {
  const parts = path.split('/').filter(Boolean);
  let current: unknown[] = [item];
  for (const part of parts) {
    const next: unknown[] = [];
    for (const value of current) {
      if (!value || typeof value !== 'object') continue;
      const node = value as Record<string, unknown>;
      const hit = node[part] ?? (part.includes(':') ? undefined : findLocal(node, part));
      if (hit === undefined) continue;
      if (Array.isArray(hit)) next.push(...hit);
      else next.push(hit);
    }
    current = next;
  }
  const values = current
    .map((v) =>
      v && typeof v === 'object' && '#text' in (v as object)
        ? (v as Record<string, unknown>)['#text']
        : v
    )
    .filter((v) => v !== undefined && v !== null && v !== '');
  if (values.length === 0) return undefined;
  return values.length === 1 ? values[0] : values;
};

/** `encoded` finds `content:encoded`: feeds vary in their prefixes. */
function findLocal(node: Record<string, unknown>, local: string): unknown {
  for (const key of Object.keys(node)) {
    if (key.split(':').pop() === local) return node[key];
  }
  return undefined;
}
