// The help manual's markup (M10-17): its text is data, so the pages, the search and the tests read
// one source. Five marks, chosen to stay out of the way of the prose:
//   `code`          a value as typed (`@10<45`, `acad.pgp`)
//   {NAME}          a command, linked to its row in the command reference (upper case only)
//   [[Ctrl+S]]      a key
//   [label](#href)  a link to a topic, a section or a site
//   **bold**
// Anything else, `{lower case}` and a lone `[x]` included, is text.

export type RichKind = 'text' | 'code' | 'command' | 'key' | 'link' | 'bold';

export interface RichToken {
  readonly kind: RichKind;
  readonly text: string;
  /** A link's target. */
  readonly href?: string;
}

const MARK =
  /`([^`]+)`|\{(-?[A-Z][A-Z0-9]*)\}|\[\[([^\]]+)\]\]|\[([^\]]+)\]\(([^)\s]+)\)|\*\*(.+?)\*\*/g;

/** `text` as tokens, in order; neighbouring plain text is one token. */
export function richText(text: string): RichToken[] {
  const out: RichToken[] = [];
  let at = 0;
  const plain = (to: number) => {
    if (to > at) out.push({ kind: 'text', text: text.slice(at, to) });
  };
  for (const m of text.matchAll(MARK)) {
    plain(m.index);
    const [, code, command, key, label, href, bold] = m;
    if (code !== undefined) out.push({ kind: 'code', text: code });
    else if (command !== undefined) out.push({ kind: 'command', text: command });
    else if (key !== undefined) out.push({ kind: 'key', text: key });
    else if (label !== undefined) out.push({ kind: 'link', text: label, href: href! });
    else out.push({ kind: 'bold', text: bold! });
    at = m.index + m[0].length;
  }
  plain(text.length);
  return out;
}

/** `text` without its marks, as the search reads it. */
export const plainText = (text: string): string =>
  richText(text)
    .map((t) => t.text)
    .join('');
