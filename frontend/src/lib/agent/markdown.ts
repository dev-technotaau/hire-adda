/**
 * Writing Markdown for agents (lib/agent/site.ts): text escaped so it reads
 * as the words it is (a job title that starts with "#" is no heading, a
 * description can't open a link of its own), YAML front matter, and the
 * token estimate that goes out as `x-markdown-tokens`.
 */

/**
 * Text as Markdown inline content: characters that would start emphasis,
 * code, links or raw HTML are escaped; an entity-looking "&name;" too.
 */
export function escapeInline(text: string): string {
  return text.replace(/[\\`*_[\]<>|~]/g, (c) => `\\${c}`).replace(/&(?=#?[a-z0-9]+;)/gi, '\\&');
}

/** A line that would otherwise start a block (heading, quote, list, rule, fence) */
const BLOCK_START = /^(\s{0,3})(#{1,6}(?=\s|$)|>|[-+*](?=\s|$)|=+\s*$|`{3,}|~{3,})/;
/** "1. " or "2) ": an ordered list's item, escaped at its dot or bracket */
const NUMBERED = /^(\s{0,3}\d{1,9})([.)])(?=\s|$)/;

/** Each line of a text block made safe to start a line with. */
export function escapeLineStarts(text: string): string {
  return text
    .split('\n')
    .map((line) =>
      NUMBERED.test(line)
        ? line.replace(
            NUMBERED,
            (_m, number: string, delimiter: string) => `${number}\\${delimiter}`,
          )
        : line.replace(BLOCK_START, (_m, space: string, marker: string) => `${space}\\${marker}`),
    )
    .join('\n');
}

/** Plain text as one safe Markdown paragraph line. */
export function markdownText(text: string): string {
  return escapeLineStarts(escapeInline(text.replace(/\s+/g, ' ').trim()));
}

const IN_LINK_TARGET: Record<string, string> = {
  ' ': '%20',
  '(': '%28',
  ')': '%29',
  '<': '%3C',
  '>': '%3E',
  '|': '%7C',
};

/**
 * A URL as a Markdown link destination: spaces, brackets and pipes
 * percent-encoded (encodeURIComponent leaves brackets alone), nothing else changed.
 */
export function linkTarget(url: string): string {
  return url.replace(/[ ()<>|]/g, (c) => IN_LINK_TARGET[c]);
}

/** `[text](url)`, with the text escaped */
export function markdownLink(text: string, url: string): string {
  return `[${escapeInline(text.replace(/\s+/g, ' ').trim())}](${linkTarget(url)})`;
}

/** A YAML scalar: always double-quoted (JSON's form is valid YAML), one line. */
export function yamlString(value: string): string {
  return JSON.stringify(value.replace(/[\r\n\p{Zl}\p{Zp}]+/gu, ' '));
}

export type FrontMatterValue = string | number | boolean | null | undefined;
export type FrontMatter = Record<string, FrontMatterValue | Record<string, FrontMatterValue>>;

/**
 * YAML front matter: `---`, one `key: value` a line (nested one level, two
 * spaces in), `---`. Keys without a value are left out, and so is the whole
 * block when nothing is left.
 */
export function frontMatter(fields: FrontMatter): string {
  const scalar = (v: FrontMatterValue): string | null => {
    if (v === null || v === undefined || v === '') return null;
    if (typeof v === 'number') return Number.isFinite(v) ? String(v) : null;
    if (typeof v === 'boolean') return v ? 'true' : 'false';
    return yamlString(v);
  };
  const lines: string[] = [];
  for (const [key, value] of Object.entries(fields)) {
    if (value !== null && typeof value === 'object') {
      const nested = Object.entries(value)
        .map(([k, v]) => [k, scalar(v)] as const)
        .filter(([, v]) => v !== null);
      if (nested.length === 0) continue;
      lines.push(`${key}:`);
      for (const [k, v] of nested) lines.push(`  ${k}: ${v}`);
    } else {
      const v = scalar(value);
      if (v !== null) lines.push(`${key}: ${v}`);
    }
  }
  return lines.length > 0 ? `---\n${lines.join('\n')}\n---\n` : '';
}

/** Roughly how many tokens a text is (its UTF-8 bytes over 4, as Cloudflare counts) */
export function markdownTokens(markdown: string): number {
  return Math.ceil(new TextEncoder().encode(markdown).length / 4);
}
